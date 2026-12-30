// "Meu catálogo" da agência (montado em /api/operator/catalogo, já autenticado).
//   GET    /                       tudo o que ela criou + opções dos formulários
//   POST   /passeios|rotas|veiculos          cria → nasce 'pending' e desligado
//   PUT    /passeios|rotas|veiculos/:id      edita; texto ou foto novos pedem nova aprovação
//   POST   /passeios|rotas|veiculos/:id/ativo  { ativo } pausa ou volta (já aprovado)
//   DELETE /passeios|rotas|veiculos/:id      arquiva
//   POST|PUT|DELETE /temporadas, /cupons     sem aprovação: só mexem no preço dela
//   PUT    /dias-fechados          { dias: ['AAAA-MM-DD'] } a partir de hoje
// Tudo filtrado por owner_operator_id = quem está logado. As regras de quem
// enxerga e compra ficam em services/catalogoAgencia.js.
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { supabase } from '../supabase.js';
import { colunaFaltante } from '../lib/colunaFaltante.js';
import { slugServico } from '../lib/servicoAgencia.js';
import { hojeFortaleza } from '../lib/mensalidade.js';
import { lerLoja } from '../lib/lojaAgencia.js';
import { cupomSchema, diasSchema, passeioSchema, rotaSchema, temporadaSchema, veiculoSchema } from '../lib/catalogoAgencia.js';
import { catalogoPronto, cupomDeLojaLiberado, diasFechados, temporadasDaAgencia } from '../services/catalogoAgencia.js';
import { foraDaLoja } from '../services/lojaPedidos.js';
import { tipoBloqueado } from '../services/escolhas.js';
import { TIPO_BLOQUEADO } from '../lib/tiposLiberados.js';
import { modaisDesligados } from '../services/modalidades.js';
import { NO_COMPLETO, semCotacao } from '../services/mensalidade.js';
import { avisarAdmins, enviarFoto, regioesDaAgencia } from './agencyServices.js';
import { COLUNA_OUTROS, colunasDoEmbarque, colunasDosOutros, embarqueDe, embarquesDe } from '../lib/embarque.js';
import { embarquePronto, variosEmbarquesProntos } from '../services/embarque.js';
import { regioesSelecionadas, regioesDoCadastro } from '../lib/regioesServicoAgencia.js';

export const catalogoDaAgencia = Router();
const erro = (status, message) => Object.assign(new Error(message), { status, cliente: true });
const agora = () => new Date().toISOString();
const num = (v) => (v == null ? null : Number(v));
const hhmm = (v) => (v ? String(v).slice(0, 5) : null);
const rota = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };
const ler = (schema, body) => {
  const r = schema.safeParse(body || {});
  if (!r.success) throw erro(400, r.error.issues[0]?.message || 'Dados inválidos');
  return r.data;
};

// Escrita: só conta de agência, e só com o banco pronto.
catalogoDaAgencia.use(async (req, res, next) => { try {
  const ok = await catalogoPronto();
  if (req.method === 'GET') { if (!ok) return res.json({ available: false }); return next(); }
  if (req.user.user_type !== 'operator') throw erro(409, 'Esta é uma conta de administração. Entre com a conta da agência para criar serviços.');
  if (!ok) throw erro(503, 'O catálogo da agência ainda não foi liberado no banco. Avise o administrador.');
  next();
} catch (e) { next(e); } });

// Colunas que podem faltar num banco atrasado; qualquer outra falta é erro.
const OPCIONAIS = new Set(['category_ids', 'min_advance_hours', 'service_window_start', 'service_window_end', 'cover_image_url', 'description', 'meeting_point_name', 'meeting_latitude', 'meeting_longitude', COLUNA_OUTROS]);
const SEM_VARIOS = 'Mais de um local de embarque ainda não foi liberado no banco. Deixe só um local ou avise o administrador.';
async function gravar(montar, linha) {
  let l = { ...linha };
  for (let i = 0; i < 8; i++) {
    const { data, error } = await montar(l);
    if (!error) return data;
    const falta = colunaFaltante(error);
    // Só o principal ficaria gravado: melhor avisar do que fingir que salvou os outros.
    if (falta === COLUNA_OUTROS && l[falta]?.length) throw erro(409, SEM_VARIOS);
    if (falta && OPCIONAIS.has(falta) && falta in l) { delete l[falta]; continue; }
    throw error;
  }
  throw erro(500, 'Não foi possível salvar.');
}
const criar = (tabela, linha) => gravar((l) => supabase.from(tabela).insert(l).select('*').single(), linha);
const mudar = (tabela, id, dono, linha) => gravar((l) => supabase.from(tabela).update({ ...l, updated_at: agora() }).eq('id', id).eq('owner_operator_id', dono).select('*').single(), linha);

async function meu(tabela, id, dono) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw erro(404, 'Item não encontrado');
  const { data, error } = await supabase.from(tabela).select('*').eq('id', id).eq('owner_operator_id', dono).maybeSingle();
  if (error) throw error;
  if (!data || data.approval_status === 'archived') throw erro(404, 'Item não encontrado');
  return data;
}
async function comFoto(dono, id, foto) {
  if (!foto) return undefined;
  const r = await enviarFoto(dono, id, foto);
  if (r.error) throw erro(400, r.error);
  return r.url;
}

// Veículos que a agência pode precificar: os da Turiva com que ela trabalha e os
// dela (os que ainda esperam aprovação aparecem, mas só vendem depois).
export async function veiculosUsaveis(dono) {
  const [{ data, error }, fora] = await Promise.all([
    supabase.from('vehicles').select('*').or(`owner_operator_id.is.null,owner_operator_id.eq.${dono}`).order('display_order'),
    foraDaLoja(dono),
  ]);
  if (error) throw error;
  const desligados = new Set(fora?.veiculos || []);
  return (data || []).filter((v) => (v.owner_operator_id ? v.approval_status !== 'archived' && v.approval_status !== 'rejected' && (v.is_active || v.approval_status === 'pending') : v.is_active && !desligados.has(v.id)));
}

// Preço de cada veículo no serviço. Quem saiu da lista é desligado, não apagado.
async function salvarPrecos(tipo, id, lista, permitidos) {
  const porId = new Map(permitidos.map((v) => [v.id, v]));
  for (const v of lista) if (!porId.has(v.id)) throw erro(400, 'Um dos veículos não está disponível para a sua agência.');
  const { data: atuais, error } = await supabase.from('vehicle_pricing_rules').select('id, vehicle_id, base_price, is_active').eq('service_type', tipo).eq('service_id', id);
  if (error) throw error;
  const novo = new Map(lista.map((v) => [v.id, v.preco]));
  for (const r of atuais || []) {
    const preco = novo.get(r.vehicle_id);
    novo.delete(r.vehicle_id);
    const linha = preco == null ? { is_active: false } : { is_active: true, base_price: preco };
    if (r.is_active === linha.is_active && (preco == null || Number(r.base_price) === preco)) continue;
    const { error: e } = await supabase.from('vehicle_pricing_rules').update(linha).eq('id', r.id);
    if (e) throw e;
  }
  if (novo.size) {
    const { error: e } = await supabase.from('vehicle_pricing_rules').insert([...novo].map(([vehicle_id, base_price]) => ({ vehicle_id, base_price, service_type: tipo, service_id: id, region_id: null, pricing_mode: 'per_vehicle', is_active: true })));
    if (e) throw e;
  }
}
// O veículo precisa servir ao serviço e ser do mesmo meio (terra, água, ar);
// senão o app o esconderia e o passeio ficaria sem preço.
function conferirVeiculos(lista, veiculos, campo, modal) {
  const porId = new Map(veiculos.map((v) => [v.id, v]));
  const escolhidos = (lista || []).map((v) => porId.get(v.id)).filter(Boolean);
  if (escolhidos.length !== (lista || []).length) throw erro(400, 'Um dos veículos não está disponível para a sua agência.');
  for (const v of escolhidos) {
    if (v[campo] === false) throw erro(400, `"${v.name}" não é usado ${campo === 'is_tour_allowed' ? 'em passeios' : 'em translados'}.`);
    if (modal && v.modal && v.is_transport !== false && v.modal !== modal) throw erro(400, `"${v.name}" não combina com esta categoria.`);
  }
  if (escolhidos.length && !escolhidos.some((v) => v.is_transport !== false)) throw erro(400, 'Escolha pelo menos um veículo, além dos serviços opcionais.');
  return escolhidos;
}
const menorPreco = (lista, veiculos) => {
  const carro = new Set(veiculos.filter((v) => v.is_transport !== false).map((v) => v.id));
  const p = (lista || []).filter((v) => carro.has(v.id)).map((v) => v.preco);
  return p.length ? Math.min(...p) : null;
};

// Texto ou foto novos voltam para a aprovação; preço e horário, não. O que foi
// recusado volta sempre: a agência corrigiu e precisa de nova resposta.
export const revisao = (antes, depois, campos) => (antes.approval_status === 'rejected' || campos.some((k) => k in depois && (depois[k] ?? null) !== (antes[k] ?? null))
  ? { approval_status: 'pending', approval_note: null, is_active: false } : {});
// Só mexe no local de embarque quando a tela mandou.
const colunasDeEmbarque = (f) => (f.embarque === undefined ? {} : { ...colunasDoEmbarque(f.embarque), ...colunasDosOutros(f.embarque, f.outros_embarques) });
const nomeDe = (req) => req.user.full_name || 'Uma agência';
// Passeios e translados são liberados pela Turiva, agência por agência.
const exigirTipo = async (user, tipo) => { if (user.user_type === 'operator' && await tipoBloqueado(user.id, tipo)) throw erro(403, TIPO_BLOQUEADO); };

const operacao = (f) => ({ min_advance_hours: f.min_advance_hours ?? null, booking_cutoff_time: f.booking_cutoff_time ?? null, service_window_start: f.service_window_start ?? null, service_window_end: f.service_window_end ?? null });
const operacaoPainel = (t) => ({ min_advance_hours: t?.min_advance_hours ?? null, booking_cutoff_time: hhmm(t?.booking_cutoff_time), service_window_start: hhmm(t?.service_window_start), service_window_end: hhmm(t?.service_window_end) });
const situacao = (x) => ({ status: x.approval_status || 'pending', approval_note: x.approval_note || null, is_active: x.is_active === true });

const passeioPainel = (t, precos) => ({ id: t.id, region_ids: regioesDoCadastro(t), name: t.name, short_description: t.short_description || '', full_description: t.full_description || '', category_id: t.category_id || null,
  duration_hours: num(t.duration_hours), max_people: t.max_people ?? null, includes_text: t.includes_text || '', excludes_text: t.excludes_text || '', cancellation_policy_text: t.cancellation_policy_text || '',
  sob_cotacao: t.quote_only === true, privativo: t.quote_only !== true && t.is_private_enabled === true, compartilhado: t.quote_only !== true && t.is_shared_enabled === true,
  preco_pessoa: num(t.shared_price_per_person), preco_a_partir: num(t.price_from_hint), cover_image_url: t.cover_image_url || null, embarque: embarqueDe(t), outros_embarques: embarquesDe(t).slice(1), veiculos: precos, ...operacaoPainel(t), ...situacao(t) });
const rotaPainel = (r, precos) => ({ id: r.id, region_ids: regioesDoCadastro(r.transfers), origin_name: r.origin_name, destination_name: r.destination_name, description: r.description || '', sob_cotacao: r.quote_only === true,
  cover_image_url: r.cover_image_url || null, preco_a_partir: Number(r.default_price) || null, veiculos: precos, ...operacaoPainel(r.transfers), ...situacao(r) });
const veiculoPainel = (v) => ({ id: v.id, name: v.name, vehicle_type: v.vehicle_type, description: v.description || '', seat_capacity: v.seat_capacity, luggage_capacity: v.luggage_capacity ?? null,
  modal: v.modal || 'terrestre', opcional: v.is_transport === false, passeios: v.is_tour_allowed !== false, translados: v.is_transfer_allowed !== false, image_url: v.image_url || null, ...situacao(v) });
const cupomPainel = (c) => ({ id: c.id, code: c.code, discount_type: c.discount_type, discount_value: Number(c.discount_value), valid_until: c.valid_until ? new Date(new Date(c.valid_until).getTime() - 3 * 36e5).toISOString().slice(0, 10) : null,
  usage_limit_total: c.usage_limit_total ?? null, usage_limit_per_user: c.usage_limit_per_user ?? null, min_order_amount: num(c.min_order_amount), applicable_service_type: c.applicable_service_type || null, ...('so_na_loja' in c ? { so_na_loja: c.so_na_loja === true } : {}), is_active: c.is_active, usos: c.coupon_redemptions?.[0]?.count ?? 0 });

async function precosDe(tipo, ids) {
  if (!ids.length) return new Map();
  const { data, error } = await supabase.from('vehicle_pricing_rules').select('service_id, vehicle_id, base_price').eq('service_type', tipo).eq('is_active', true).in('service_id', ids);
  if (error) throw error;
  const m = new Map();
  for (const r of data || []) { if (!m.has(r.service_id)) m.set(r.service_id, []); m.get(r.service_id).push({ id: r.vehicle_id, preco: Number(r.base_price) }); }
  return m;
}
// Preço marcado só em veículo fora do ar: o cliente não tem o que escolher.
export const semVeiculo = (precos, noAr) => !precos.some((p) => noAr.has(p.id));
const lista = async (q) => { const { data, error } = await q; if (error) throw error; return data || []; };

catalogoDaAgencia.get('/', rota(async (req, res) => {
  const op = req.user.id;
  const dela = (tabela, campos = '*') => supabase.from(tabela).select(campos).eq('owner_operator_id', op);
  const [passeios, rotas, veiculos, cupons, temporadas, fechados, usaveis, categorias, modais, u] = await Promise.all([
    lista(dela('tours').neq('approval_status', 'archived').order('created_at', { ascending: false })),
    lista(dela('transfer_routes', '*, transfers ( * )').neq('approval_status', 'archived').order('created_at', { ascending: false })),
    lista(dela('vehicles').neq('approval_status', 'archived').order('created_at', { ascending: false })),
    lista(dela('coupons', '*, coupon_redemptions ( count )').order('created_at', { ascending: false })),
    temporadasDaAgencia(op), diasFechados(op, hojeFortaleza()), veiculosUsaveis(op),
    lista(supabase.from('categories').select('*').eq('is_active', true).order('sort_order')),
    supabase.from('service_modals').select('slug, name').eq('is_active', true).order('sort_order').then((r) => r.data || []),
    supabase.from('users').select('store_settings').eq('id', op).maybeSingle().then((r) => r.data),
  ]);
  const [pt, pr, off] = await Promise.all([precosDe('tour', passeios.map((t) => t.id)), precosDe('transfer', rotas.map((r) => r.id)), modaisDesligados([op]).then((m) => m.get(op) || new Set())]);
  // Serviço próprio de modalidade desligada também sai do ar: a tela diz qual é.
  const meioOff = (slug) => (off.has(slug) ? { meio_desligado: modais.find((m) => m.slug === slug)?.name || slug } : {}), modalDe = new Map(categorias.map((c) => [c.id, c.modal]));
  const noAr = new Set(usaveis.filter((v) => v.is_active && v.is_transport !== false).map((v) => v.id));
  res.json({
    available: true, conta_agencia: req.user.user_type === 'operator', personalizada: lerLoja(u?.store_settings).personalizada, so_fixos: await semCotacao(req.user), cupom_da_loja: await cupomDeLojaLiberado(), embarque: await embarquePronto(), varios_embarques: await variosEmbarquesProntos(),
    passeios: passeios.map((t) => { const p = passeioPainel(t, pt.get(t.id) || []); return { ...p, sem_veiculo: p.privativo && semVeiculo(p.veiculos, noAr), ...meioOff(modalDe.get(t.category_id)) }; }),
    rotas: rotas.map((r) => { const p = rotaPainel(r, pr.get(r.id) || []); return { ...p, sem_veiculo: !p.sob_cotacao && semVeiculo(p.veiculos, noAr), ...meioOff(r.transfers?.modal) }; }),
    veiculos: veiculos.map((v) => ({ ...veiculoPainel(v), ...(v.is_transport === false ? {} : meioOff(v.modal)) })),
    temporadas: temporadas.map((t) => ({ ...t, additional_value: Number(t.additional_value) })), cupons: cupons.map(cupomPainel), dias_fechados: fechados,
    opcoes: {
      categorias: categorias.filter((c) => !c.category_type || c.category_type === 'tour').map((c) => ({ id: c.id, nome: c.name, modal: c.modal || null })),
      veiculos: usaveis.map((v) => ({ id: v.id, nome: v.name, lugares: v.seat_capacity, foto: v.image_url || null, modal: v.modal || null, opcional: v.is_transport === false,
        passeios: v.is_tour_allowed !== false, translados: v.is_transfer_allowed !== false, meu: !!v.owner_operator_id, pendente: v.approval_status === 'pending' })),
      modais: modais.length ? modais : [{ slug: 'terrestre', name: 'Terrestre' }],
    },
  });
}));

// ── Passeios ────────────────────────────────────────────────────────────────
async function linhaDoPasseio(req, f) {
  await exigirTipo(req.user, 'tour');
  if (f.sob_cotacao && await semCotacao(req.user)) throw erro(409, NO_COMPLETO);
  const { data: cat, error } = await supabase.from('categories').select('*').eq('id', f.category_id).eq('is_active', true).maybeSingle();
  if (error) throw error;
  if (!cat) throw erro(400, 'Escolha a categoria');
  const usaveis = await veiculosUsaveis(req.user.id);
  const precos = f.privativo && !f.sob_cotacao ? f.veiculos : [];
  conferirVeiculos(precos, usaveis, 'is_tour_allowed', cat.modal);
  const minimos = [menorPreco(precos, usaveis), f.compartilhado ? f.preco_pessoa : null].filter(Boolean);
  return { precos, usaveis, linha: {
    name: f.name, short_description: f.short_description, full_description: f.full_description ?? null, category_id: f.category_id, category_ids: [f.category_id],
    duration_hours: f.duration_hours ?? null, max_people: f.max_people ?? null, includes_text: f.includes_text ?? null, excludes_text: f.excludes_text ?? null, cancellation_policy_text: f.cancellation_policy_text ?? null,
    quote_only: f.sob_cotacao, is_private_enabled: !f.sob_cotacao && f.privativo, is_shared_enabled: !f.sob_cotacao && f.compartilhado,
    shared_price_per_person: !f.sob_cotacao && f.compartilhado ? f.preco_pessoa : null,
    price_from_hint: f.sob_cotacao ? f.preco_a_partir ?? null : minimos.length ? Math.min(...minimos) : null, ...operacao(f), ...colunasDeEmbarque(f),
  } };
}
catalogoDaAgencia.post('/passeios', rota(async (req, res) => {
  const { foto, ...f } = ler(passeioSchema, req.body);
  const { linha, precos, usaveis } = await linhaDoPasseio(req, f);
  const id = randomUUID();
  const regiao = regioesSelecionadas(await regioesDaAgencia(req.user.id), f.region_ids);
  const capa = await comFoto(req.user.id, id, foto);
  const t = await criar('tours', { id, ...regiao, slug: slugServico(f.name, id), ...linha, cover_image_url: capa || null, is_active: false, owner_operator_id: req.user.id, approval_status: 'pending', display_order: 900 });
  await salvarPrecos('tour', id, precos, usaveis);
  avisarAdmins('Novo passeio para aprovar', `${nomeDe(req)} cadastrou "${t.name}".`);
  res.status(201).json(passeioPainel(t, precos));
}));
catalogoDaAgencia.put('/passeios/:id', rota(async (req, res) => {
  const { foto, ...f } = ler(passeioSchema, req.body);
  const atual = await meu('tours', req.params.id, req.user.id);
  const regiao = f.region_ids === undefined ? {} : regioesSelecionadas(await regioesDaAgencia(req.user.id), f.region_ids, atual.region_id);
  const { linha, precos, usaveis } = await linhaDoPasseio(req, f);
  const capa = await comFoto(req.user.id, atual.id, foto);
  if (capa) linha.cover_image_url = capa;
  // De "sob cotação" para preço (ou o contrário) também muda onde ele aparece.
  const rev = revisao(atual, linha, ['name', 'short_description', 'full_description', 'cover_image_url', 'quote_only']);
  await salvarPrecos('tour', atual.id, precos, usaveis);
  const t = await mudar('tours', atual.id, req.user.id, { ...linha, ...regiao, ...rev });
  if (rev.approval_status) avisarAdmins('Passeio alterado para aprovar', `${nomeDe(req)} alterou "${t.name}".`);
  res.json(passeioPainel(t, precos));
}));

// ── Rotas de translado ──────────────────────────────────────────────────────
// Prazo e horário moram no "translado" pai; cada rota da agência tem o seu.
async function linhaDaRota(req, f) {
  await exigirTipo(req.user, 'transfer');
  if (f.sob_cotacao && await semCotacao(req.user)) throw erro(409, NO_COMPLETO);
  const usaveis = await veiculosUsaveis(req.user.id);
  const precos = f.sob_cotacao ? [] : f.veiculos;
  const escolhidos = conferirVeiculos(precos, usaveis, 'is_transfer_allowed', null);
  if (escolhidos.some((v) => v.is_transport === false)) throw erro(400, 'Translado leva só veículos, sem serviço opcional.');
  const meios = [...new Set(escolhidos.map((v) => v.modal).filter(Boolean))];
  if (meios.length > 1) throw erro(400, 'Use veículos do mesmo tipo (terra, água ou ar) nesta rota.');
  return { precos, usaveis, modal: meios[0] || 'terrestre',
    linha: { origin_name: f.origin_name, destination_name: f.destination_name, description: f.description ?? null, quote_only: f.sob_cotacao, default_price: menorPreco(precos, usaveis) || 0 } };
}
async function criarRota(req, f, base, capa, regiao) {
  const id = randomUUID(), idPai = randomUUID();
  const { booking_cutoff_time, min_advance_hours, service_window_start, service_window_end } = operacao(f);
  await criar('transfers', { id: idPai, ...regiao, name: 'Translado', slug: slugServico('translado-agencia', idPai), base_price: base.linha.default_price, pricing_mode: base.linha.quote_only ? 'manual_quote' : 'fixed_route',
    modal: base.modal, booking_cutoff_time, min_advance_hours, service_window_start, service_window_end, is_active: true, owner_operator_id: req.user.id, display_order: 900 });
  const r = await criar('transfer_routes', { id, transfer_id: idPai, ...base.linha, cover_image_url: capa || null, is_active: false, owner_operator_id: req.user.id, approval_status: 'pending' });
  await salvarPrecos('transfer', id, base.precos, base.usaveis);
  return rotaPainel({ ...r, transfers: { ...operacao(f), ...regiao } }, base.precos);
}
catalogoDaAgencia.post('/rotas', rota(async (req, res) => {
  const { foto, criar_volta, ...f } = ler(rotaSchema, req.body);
  const regiao = regioesSelecionadas(await regioesDaAgencia(req.user.id), f.region_ids);
  const base = await linhaDaRota(req, f);
  const capa = await comFoto(req.user.id, randomUUID(), foto);
  const feitas = [await criarRota(req, f, base, capa, regiao)];
  if (criar_volta) feitas.push(await criarRota(req, f, { ...base, linha: { ...base.linha, origin_name: f.destination_name, destination_name: f.origin_name } }, capa, regiao));
  avisarAdmins('Novo translado para aprovar', `${nomeDe(req)} cadastrou ${f.origin_name} → ${f.destination_name}${criar_volta ? ', ida e volta' : ''}.`);
  res.status(201).json(feitas);
}));
catalogoDaAgencia.put('/rotas/:id', rota(async (req, res) => {
  const { foto, criar_volta: _v, ...f } = ler(rotaSchema, req.body);
  const atual = await meu('transfer_routes', req.params.id, req.user.id);
  const pai = await meu('transfers', atual.transfer_id, req.user.id);
  const regiao = f.region_ids === undefined ? {} : regioesSelecionadas(await regioesDaAgencia(req.user.id), f.region_ids, pai.region_id);
  const { linha, precos, usaveis, modal } = await linhaDaRota(req, f);
  const capa = await comFoto(req.user.id, randomUUID(), foto);
  if (capa) linha.cover_image_url = capa;
  const rev = revisao(atual, linha, ['origin_name', 'destination_name', 'description', 'cover_image_url']);
  const paiSalvo = await mudar('transfers', atual.transfer_id, req.user.id, { ...operacao(f), ...regiao, modal, base_price: linha.default_price });
  await salvarPrecos('transfer', atual.id, precos, usaveis);
  const r = await mudar('transfer_routes', atual.id, req.user.id, { ...linha, ...rev });
  if (rev.approval_status) avisarAdmins('Translado alterado para aprovar', `${nomeDe(req)} alterou ${r.origin_name} → ${r.destination_name}.`);
  res.json(rotaPainel({ ...r, transfers: paiSalvo }, precos));
}));

// ── Veículos e serviços opcionais ───────────────────────────────────────────
const linhaDoVeiculo = (f) => ({ name: f.name, vehicle_type: f.vehicle_type, description: f.description ?? null, seat_capacity: f.opcional ? 1 : f.seat_capacity, luggage_capacity: f.luggage_capacity ?? 0,
  modal: f.modal, is_transport: !f.opcional, is_tour_allowed: f.passeios, is_transfer_allowed: !f.opcional && f.translados });
async function conferirModal(modal) {
  const { data, error } = await supabase.from('service_modals').select('slug').eq('slug', modal).maybeSingle();
  if (!error && !data) throw erro(400, 'Escolha onde o veículo anda');
}
catalogoDaAgencia.post('/veiculos', rota(async (req, res) => {
  const { foto, ...f } = ler(veiculoSchema, req.body);
  await conferirModal(f.modal);
  const id = randomUUID(), region_ids = await regioesDaAgencia(req.user.id), region_id = region_ids[0];
  if (!region_id) throw erro(409, 'Escolha uma região ativa de atendimento para o veículo.');
  const image_url = await comFoto(req.user.id, id, foto);
  const v = await criar('vehicles', { id, region_id, region_ids, slug: slugServico(f.name, id), ...linhaDoVeiculo(f), image_url: image_url || null, is_active: false, owner_operator_id: req.user.id, approval_status: 'pending', display_order: 900 });
  avisarAdmins('Novo veículo para aprovar', `${nomeDe(req)} cadastrou "${v.name}".`);
  res.status(201).json(veiculoPainel(v));
}));
catalogoDaAgencia.put('/veiculos/:id', rota(async (req, res) => {
  const { foto, ...f } = ler(veiculoSchema, req.body);
  await conferirModal(f.modal);
  const atual = await meu('vehicles', req.params.id, req.user.id);
  const linha = linhaDoVeiculo(f), image_url = await comFoto(req.user.id, atual.id, foto);
  if (image_url) linha.image_url = image_url;
  const rev = revisao(atual, linha, ['name', 'vehicle_type', 'description', 'seat_capacity', 'modal', 'is_transport', 'image_url']);
  const v = await mudar('vehicles', atual.id, req.user.id, { ...linha, ...rev });
  if (rev.approval_status) avisarAdmins('Veículo alterado para aprovar', `${nomeDe(req)} alterou "${v.name}".`);
  res.json(veiculoPainel(v));
}));

// Pausar, voltar e arquivar: iguais para os três.
for (const [caminho, tabela, tipo] of [['passeios', 'tours', 'tour'], ['rotas', 'transfer_routes', 'transfer'], ['veiculos', 'vehicles']]) {
  catalogoDaAgencia.post(`/${caminho}/:id/ativo`, rota(async (req, res) => {
    const atual = await meu(tabela, req.params.id, req.user.id);
    if (atual.approval_status !== 'approved') throw erro(409, 'Aguarde a aprovação da Turiva para colocar no ar.');
    const ativo = req.body?.ativo === true;
    if (ativo && atual.quote_only && await semCotacao(req.user)) throw erro(409, NO_COMPLETO);
    if (ativo && tipo) await exigirTipo(req.user, tipo);
    await mudar(tabela, atual.id, req.user.id, { is_active: ativo });
    res.json({ ok: true, is_active: ativo });
  }));
  catalogoDaAgencia.delete(`/${caminho}/:id`, rota(async (req, res) => {
    const atual = await meu(tabela, req.params.id, req.user.id);
    await mudar(tabela, atual.id, req.user.id, { approval_status: 'archived', is_active: false });
    res.json({ ok: true });
  }));
}

// ── Temporadas e datas especiais ────────────────────────────────────────────
const daTemporada = async (id, op) => {
  const { data, error } = await supabase.from('agencia_temporadas').select('id').eq('id', id).eq('operator_id', op).maybeSingle();
  if (error && error.code !== '22P02') throw error;
  if (!data) throw erro(404, 'Temporada não encontrada');
};
catalogoDaAgencia.post('/temporadas', rota(async (req, res) => {
  const f = ler(temporadaSchema, req.body);
  const { data, error } = await supabase.from('agencia_temporadas').insert({ ...f, operator_id: req.user.id }).select('*').single();
  if (error) throw error;
  res.status(201).json(data);
}));
catalogoDaAgencia.put('/temporadas/:id', rota(async (req, res) => {
  const f = ler(temporadaSchema, req.body);
  await daTemporada(req.params.id, req.user.id);
  const { data, error } = await supabase.from('agencia_temporadas').update({ ...f, updated_at: agora() }).eq('id', req.params.id).eq('operator_id', req.user.id).select('*').single();
  if (error) throw error;
  res.json(data);
}));
catalogoDaAgencia.delete('/temporadas/:id', rota(async (req, res) => {
  await daTemporada(req.params.id, req.user.id);
  const { error } = await supabase.from('agencia_temporadas').delete().eq('id', req.params.id).eq('operator_id', req.user.id);
  if (error) throw error;
  res.json({ ok: true });
}));

// ── Cupons ──────────────────────────────────────────────────────────────────
const linhaDoCupom = (f) => ({ code: f.code, title: f.code, discount_type: f.discount_type, discount_value: f.discount_value, valid_until: f.valid_until ? `${f.valid_until}T23:59:59-03:00` : null,
  usage_limit_total: f.usage_limit_total ?? null, usage_limit_per_user: f.usage_limit_per_user ?? null, min_order_amount: f.min_order_amount || 0, applicable_service_type: f.applicable_service_type ?? null, is_active: f.is_active });
// Tela antiga não manda o campo: o que já estava marcado não muda.
const ondeVale = async (f) => {
  if (f.so_na_loja === undefined) return {};
  if (await cupomDeLojaLiberado()) return { so_na_loja: f.so_na_loja };
  if (f.so_na_loja) throw erro(503, 'O cupom só da loja ainda não foi liberado. Avise a administração da Turiva.');
  return {};
};
const cupomRepetido = (e) => (e?.code === '23505' ? erro(409, 'Este código já existe. Escolha outro.') : e);
catalogoDaAgencia.post('/cupons', rota(async (req, res) => {
  const f = ler(cupomSchema, req.body);
  const { data, error } = await supabase.from('coupons').insert({ ...linhaDoCupom(f), ...await ondeVale(f), owner_operator_id: req.user.id }).select('*').single();
  if (error) throw cupomRepetido(error);
  res.status(201).json(cupomPainel(data));
}));
catalogoDaAgencia.put('/cupons/:id', rota(async (req, res) => {
  const f = ler(cupomSchema, req.body);
  await meu('coupons', req.params.id, req.user.id);
  const { data, error } = await supabase.from('coupons').update({ ...linhaDoCupom(f), ...await ondeVale(f), updated_at: agora() }).eq('id', req.params.id).eq('owner_operator_id', req.user.id).select('*').single();
  if (error) throw cupomRepetido(error);
  res.json(cupomPainel(data));
}));
catalogoDaAgencia.delete('/cupons/:id', rota(async (req, res) => {
  await meu('coupons', req.params.id, req.user.id);
  const { error } = await supabase.from('coupons').delete().eq('id', req.params.id).eq('owner_operator_id', req.user.id);
  // Cupom já usado faz parte do histórico da reserva: só dá para desligar.
  if (error?.code === '23503') throw erro(409, 'Este cupom já foi usado e não pode ser apagado. Desligue-o.');
  if (error) throw error;
  res.json({ ok: true });
}));

// ── Dias em que a loja não atende ───────────────────────────────────────────
catalogoDaAgencia.put('/dias-fechados', rota(async (req, res) => {
  const hoje = hojeFortaleza();
  const dias = [...new Set(ler(diasSchema, req.body).dias)].filter((d) => d >= hoje);
  const antes = await diasFechados(req.user.id, hoje);
  const novos = dias.filter((d) => !antes.includes(d)), saem = antes.filter((d) => !dias.includes(d));
  if (novos.length) {
    const { error } = await supabase.from('agencia_dias_fechados').insert(novos.map((dia) => ({ operator_id: req.user.id, dia })));
    if (error && error.code !== '23505') throw error;
  }
  if (saem.length) {
    const { error } = await supabase.from('agencia_dias_fechados').delete().eq('operator_id', req.user.id).in('dia', saem);
    if (error) throw error;
  }
  res.json({ dias_fechados: dias.sort() });
}));



// Admin corrige o cadastro em nome da agência sem assumir sua identidade.
// O dono é obtido da própria linha; nunca vem de parâmetro enviado pelo cliente.
const TIPOS_ADMIN = { passeio: 'tours', rota: 'transfer_routes', veiculo: 'vehicles' };
async function alvoAdmin(req) {
  if (req.user?.user_type !== 'admin') throw erro(403, 'Acesso exclusivo do Admin.');
  const tipo = req.query.tipo, tabela = typeof tipo==='string'&&Object.hasOwn(TIPOS_ADMIN,tipo)?TIPOS_ADMIN[tipo]:null;
  if (!tabela || !/^[0-9a-f-]{36}$/i.test(req.params.id)) throw erro(404, 'Serviço não encontrado.');
  const { data: item, error } = await supabase.from(tabela).select(tipo === 'rota' ? '*, transfers (*)' : '*')
    .eq('id', req.params.id).not('owner_operator_id', 'is', null).in('approval_status', ['pending', 'approved', 'rejected']).maybeSingle();
  if (error) throw error;
  if (!item) throw erro(404, 'Serviço de agência não encontrado.');
  const { data: agencia, error: e } = await supabase.from('users').select('id, full_name, user_type, is_active').eq('id', item.owner_operator_id).maybeSingle();
  if (e) throw e;
  if (!agencia || agencia.user_type !== 'operator') throw erro(409, 'Não foi possível identificar a agência proprietária.');
  if (tipo === 'rota' && item.transfers?.owner_operator_id !== agencia.id) throw erro(409, 'O translado não pertence à agência.');
  return { tipo, item, agencia };
}

export async function lerEdicaoAdmin(req, res) {
  const { tipo, item, agencia } = await alvoAdmin(req);
  const [veiculos, categorias, modais, precos] = await Promise.all([
    veiculosUsaveis(agencia.id),
    lista(supabase.from('categories').select('id, name, modal, category_type').eq('is_active', true).order('sort_order')),
    lista(supabase.from('service_modals').select('slug, name').eq('is_active', true).order('sort_order')),
    tipo === 'veiculo' ? new Map() : precosDe(tipo === 'passeio' ? 'tour' : 'transfer', [item.id]),
  ]);
  const p = precos.get(item.id) || [];
  const dados = tipo === 'passeio' ? passeioPainel(item, p) : tipo === 'rota' ? rotaPainel(item, p) : veiculoPainel(item);
  res.set('Cache-Control', 'no-store').json({ tipo, item: dados, revisao: item.updated_at,
    agencia: { id: agencia.id, nome: agencia.full_name || 'Agência' }, so_fixos: await semCotacao(agencia), embarque: tipo === 'passeio' && await embarquePronto(), varios_embarques: tipo === 'passeio' && await variosEmbarquesProntos(),
    opcoes: { categorias: categorias.filter(c=>!c.category_type||c.category_type==='tour').map(c=>({id:c.id,nome:c.name,modal:c.modal})),
      modais: modais.length?modais:[{slug:'terrestre',name:'Terrestre'}], veiculos: veiculos.map(v=>({id:v.id,nome:v.name,modal:v.modal,opcional:v.is_transport===false,passeios:v.is_tour_allowed!==false,translados:v.is_transfer_allowed!==false,ativo:v.is_active,pendente:v.approval_status==='pending'})) } });
}

export async function salvarEdicaoAdmin(req, res) {
  const { tipo, item, agencia } = await alvoAdmin(req);
  const { revisao: revisaoEsperada, dados } = req.body || {};
  if (!revisaoEsperada || Date.parse(revisaoEsperada) !== Date.parse(item.updated_at) || typeof dados !== 'object' || !dados) throw erro(409, 'O serviço mudou. Reabra a edição.');
  const { foto, ...f } = ler(tipo === 'passeio' ? passeioSchema : tipo === 'rota' ? rotaSchema : veiculoSchema, dados);
  let linha, precos = null, pai = null;
  // Usa a mesma validação de preço, modalidades, plano e veículos do formulário da agência.
  const contexto = { user: agencia };
  if (tipo === 'passeio') {
    // A função do banco tem lista fechada de campos: o local de embarque é gravado depois dela.
    const { embarque: _local, outros_embarques: _outros, ...semLocal } = f;
    const r = await linhaDoPasseio(contexto, semLocal); linha = r.linha; precos = r.precos || [];
    if (item.approval_status === 'approved' && item.is_active && !f.sob_cotacao && !f.compartilhado &&
      !precos.some(p=>r.usaveis.some(v=>v.id===p.id&&v.is_active&&v.is_transport!==false))) throw erro(409, 'Escolha pelo menos um veículo aprovado para manter o passeio no ar.');
  } else if (tipo === 'rota') {
    const r = await linhaDaRota(contexto, f); linha = r.linha; precos = r.precos || [];
    if (item.approval_status === 'approved' && item.is_active && !f.sob_cotacao && !precos.some(p=>r.usaveis.some(v=>v.id===p.id&&v.is_active&&v.is_transport!==false))) throw erro(409, 'Escolha pelo menos um veículo aprovado para manter o translado no ar.');
    // Nomes corrigidos não podem apontar para coordenadas antigas.
    if (linha.origin_name !== item.origin_name) Object.assign(linha,{origin_latitude:null,origin_longitude:null,origin_place_id:null,origin_place_name:null});
    if (linha.destination_name !== item.destination_name) Object.assign(linha,{destination_latitude:null,destination_longitude:null,destination_place_id:null,destination_place_name:null});
    pai = {...operacao(f),modal:f.sob_cotacao?(item.transfers.modal||'terrestre'):r.modal,base_price:linha.default_price,pricing_mode:f.sob_cotacao?'manual_quote':'fixed_route'};
  } else {
    await conferirModal(f.modal);
    linha = linhaDoVeiculo(f);
    const estruturais = ['vehicle_type','seat_capacity','luggage_capacity','modal','is_transport','is_tour_allowed','is_transfer_allowed'];
    if (estruturais.some(k=>linha[k]!==item[k])) {
      const { count, error } = await supabase.from('vehicle_pricing_rules').select('id',{count:'exact',head:true}).eq('vehicle_id',item.id).eq('is_active',true);
      if(error)throw error;
      if(count)throw erro(409,'Este veículo é usado em serviços ativos. Ajuste os serviços antes de mudar sua capacidade, modalidade ou tipo.');
    }
  }
  if (foto) {
    // Uma chave nova preserva a foto antiga em documentos e registros anteriores.
    const imagem = await comFoto(agencia.id, randomUUID(), foto);
    if (imagem) linha[tipo==='veiculo'?'image_url':'cover_image_url']=imagem;
  }
  const { data, error } = await supabase.rpc('turiva_admin_editar_servico_agencia', {
    p_actor:req.user.id,p_tipo:tipo,p_id:item.id,p_revisao:revisaoEsperada,p_linha:linha,p_pai:pai,p_precos:precos,
  });
  if (error) {
    if (error.code==='40001') throw erro(409,'O serviço mudou. Reabra a edição.');
    if (error.code==='22023'||error.code==='P0002'||error.code==='42501') throw erro(409,error.message);
    if (error.code==='PGRST202'||error.code==='42883') throw erro(503,'A edição administrativa ainda está sendo ativada.');
    throw error;
  }
  if (tipo === 'passeio' && f.embarque !== undefined) await mudar('tours', item.id, agencia.id, colunasDeEmbarque(f));
  res.json(data);
}

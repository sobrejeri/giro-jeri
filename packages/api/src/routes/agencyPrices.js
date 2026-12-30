// Tela "Preços" da agência (montada em /api/operator/catalogo/precos, já autenticada
// e fora do alcance do vendedor).
//   GET /   os serviços que ela vende, a frota dela e o valor de cada combinação
//   PUT /   { itens: [{ tipo, servico_id, veiculo_id | null, preco | null, ativo }] }
//   PUT /sinal   { tipo, servico_id, pct | null }   o sinal deste serviço (null = o de sempre)
// veiculo_id vazio = valor por pessoa do passeio compartilhado.
//   • serviço da Turiva: grava em agencia_precos e vale na loja dela, no balcão e na
//     disputa do site oficial, que mostra o menor valor entre as agências (`site` na
//     célula; `primeira` = é ela quem recebe o pedido antes; `empate` = ela e outras).
//     preco vazio e ligado = volta ao preço da Turiva;
//   • o que a Turiva deixou sob cotação também entra: com o valor da agência, sai com
//     preço fixo na loja, no balcão e no site, em qualquer plano (`sob_cotacao`);
//   • sem valor nenhum: no plano Completo o veículo sai sob cotação (`cotacao` no
//     serviço). preco vazio e desligado = "não faço": some até da cotação;
//   • serviço que ela criou: é o preço dele (vehicle_pricing_rules), em todo lugar.
import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { catalogoPronto } from '../services/catalogoAgencia.js';
import { foraDaLoja, passeiosDaLoja } from '../services/lojaPedidos.js';
import { filtrarRotasDaRegiao, regioesDaAgencia } from '../services/regionScope.js';
import { PESSOA, precosDaLoja, precosLiberados, serve } from '../services/precosAgencia.js';
import { mercadoDe, quemVendePorMenos } from '../services/precoDeMercado.js';
import { lerTudo } from '../services/escolhas.js';
import { semCotacao as planoSemCotacao } from '../services/mensalidade.js';
import { escolhasDeSinal, escolheSinal, sinaisDasAgencias, sinalEscolhidoNaLoja, sinalLivre, sinalPadraoDe } from '../services/sinal.js';
import { veiculosUsaveis } from './agencyCatalog.js';

export const precosDaAgencia = Router();
const erro = (status, message) => Object.assign(new Error(message), { status, cliente: true });
const rota = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };
const agora = () => new Date().toISOString();
const MAX = 400;

export const precosSchema = z.object({
  itens: z.array(z.object({
    tipo: z.enum(['tour', 'transfer']),
    servico_id: z.string().uuid(),
    veiculo_id: z.string().uuid().nullable(),
    preco: z.coerce.number().positive('Informe um valor maior que zero').max(999_999.99, 'Valor alto demais').transform((v) => Math.round(v * 100) / 100).nullable(),
    ativo: z.boolean().default(true),
  }).strict()).min(1, 'Nada para salvar').max(MAX, `Salve até ${MAX} valores por vez`),
}).strict();

/** Os serviços que ela vende: os da Turiva ligados em Serviços e os que ela criou. */
async function servicosDaAgencia(agencia, { comCotacao = false } = {}) {
  // Sem contar a tela Preços: serviço com todos os veículos desligados aqui precisa
  // continuar na lista, senão ela não teria como ligar de novo.
  const fora = await foraDaLoja(agencia, supabase, { comPrecos: false });
  const off = new Set(fora?.rotas), semPasseio = new Set(fora?.passeios), vivos = (q) => q.eq('owner_operator_id', agencia).neq('approval_status', 'archived').neq('approval_status', 'rejected').order('created_at', { ascending: false });
  const ok = async (q) => { const { data, error } = await q; if (error) throw error; return data || []; };
  const [turiva, meusPasseios, minhasRotas, rotas] = await Promise.all([
    passeiosDaLoja(agencia, { fora }),
    ok(vivos(supabase.from('tours').select('*'))),
    ok(vivos(supabase.from('transfer_routes').select('*'))),
    lerTudo(() => supabase.from('transfer_routes').select('*').is('owner_operator_id', null).eq('is_active', true)),
  ]);
  const daqui = await filtrarRotasDaRegiao(supabase, { id: agencia, user_type: 'operator' }, rotas.filter((r) => !off.has(r.id)));
  // O que ela criou sob cotação segue sem valor: ela muda isso em Serviços.
  const comValor = (x) => comCotacao || x.quote_only !== true, meus = (tipo, l) => (fora?.bloqueados.includes(tipo) ? [] : l.filter(comValor));
  return {
    passeios: [...meus('tour', meusPasseios), ...turiva.filter((t) => !semPasseio.has(t.id))],
    rotas: [...meus('transfer', minhasRotas), ...daqui.sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0) || a.origin_name.localeCompare(b.origin_name))],
  };
}

precosDaAgencia.use(async (req, res, next) => { try {
  if (!await catalogoPronto()) { if (req.method === 'GET') return res.json({ available: false }); throw erro(503, 'Os preços da agência ainda não foram liberados no banco. Avise a Turiva.'); }
  if (req.user.user_type !== 'operator') throw erro(409, 'Esta é uma conta de administração. Entre com a conta da agência para ver os preços dela.');
  next();
} catch (e) { next(e); } });

async function painel(agencia) {
  const [{ passeios, rotas }, veiculos, liberado, categorias, soFixos] = await Promise.all([
    servicosDaAgencia(agencia), veiculosUsaveis(agencia), precosLiberados(),
    lerTudo(() => supabase.from('categories').select('*')), planoSemCotacao(agencia),
  ]);
  const [t, r] = await Promise.all([precosDaLoja('tour', passeios.map((x) => x.id), { agencia }), precosDaLoja('transfer', rotas.map((x) => x.id), { agencia })]);
  // O menor valor no site oficial, nas cidades dela, e se é ela quem recebe primeiro.
  const cidades = [...await regioesDaAgencia(supabase, { id: agencia, user_type: 'operator' })], mercado = new Map();
  if (liberado) for (const [tipo, lista] of [['tour', passeios], ['transfer', rotas]]) for (const [id, item] of await mercadoDe(tipo, lista.map((x) => x.id), { cidades })) mercado.set(id, item);
  const noSite = (s, v) => { const i = mercado.get(s), m = i?.mercado.get(v); if (!m) return {};
    const quem = quemVendePorMenos(i, [v]), dela = quem.includes(agencia);
    return { site: m.preco, primeira: dela && quem.length === 1, ...(dela && quem.length > 1 ? { empate: true } : {}) }; };
  const cat = new Map(categorias.map((c) => [c.id, c])), naFrota = new Set(veiculos.map((v) => v.id)), celulas = [];
  const servicos = [...passeios.map((x) => [x, t.get(x.id), 'tour']), ...rotas.map((x) => [x, r.get(x.id), 'transfer'])].filter(([, item]) => item && (liberado || !item.cotada)).map(([x, item, tipo]) => {
    if (tipo === 'tour' && x.is_shared_enabled) celulas.push({ s: x.id, v: PESSOA, turiva: item.pessoa_turiva, meu: item.pessoa_minha, ativo: true, ...noSite(x.id, PESSOA) });
    for (const [v, e] of item.veiculos) if (naFrota.has(v)) celulas.push({ s: x.id, v, turiva: e.turiva, meu: e.meu, ativo: e.ativo, ...noSite(x.id, v) });
    for (const v of item.naoFaz) if (naFrota.has(v)) celulas.push({ s: x.id, v, turiva: null, meu: null, ativo: false });
    const c = tipo === 'tour' ? cat.get(x.category_id) : null;
    return { id: x.id, tipo, nome: tipo === 'tour' ? x.name : `${x.origin_name} → ${x.destination_name}`, proprio: item.propria, categoria: c?.name || null, categoria_id: c?.id || null,
      modal: item.servico.modal || null, por_pessoa: tipo === 'tour' && x.is_shared_enabled === true, em_analise: item.propria && x.approval_status !== 'approved',
      sob_cotacao: item.cotada, cotacao: !soFixos && liberado && (item.cotada || !(tipo === 'tour' && x.is_private_enabled === false)), sem_cotacao: [...item.turivaTirou] };
  });
  return {
    available: true, proprios_liberado: liberado, sinal: await sinalDaTela(agencia, servicos), mercado: liberado, servicos, celulas,
    veiculos: veiculos.map((v) => ({ id: v.id, nome: v.name, imagem: v.image_url || null, lugares: v.seat_capacity || null, modal: v.modal || null, opcional: v.is_transport === false,
      proprio: !!v.owner_operator_id, em_analise: !!v.owner_operator_id && v.approval_status !== 'approved', passeios: v.is_tour_allowed !== false, translados: v.is_transfer_allowed !== false })),
  };
}
precosDaAgencia.get('/', rota(async (req, res) => { res.json(await painel(req.user.id)); }));

// ── Sinal de cada serviço ───────────────────────────────────────────────────
// `escolhe`: plano Completo ou cooperativa; as outras combinam com a Turiva. `servicos`:
// só os que têm outro sinal. O de sempre: `tipos` no site oficial (aéreo pode ter outro) e
// `loja` na loja dela, se ela escolheu. Sem o SQL, null: a tela não mostra o assunto.
async function sinalDaTela(agencia, lista = null) {
  if (!await sinalLivre()) return null;
  const [escolhe, padrao, servicos] = await Promise.all([escolheSinal(agencia), sinalPadraoDe(agencia), escolhasDeSinal(agencia)]);
  const base = { escolhe, padrao, servicos: escolhe ? servicos : {} };
  if (!lista) return base;
  const exemplo = new Map(lista.filter((s) => s.modal && servicos[`${s.tipo}:${s.id}`] == null).map((s) => [s.modal, s]));
  const [tipos, loja] = await Promise.all([
    Promise.all([...exemplo].map(async ([modal, s]) => [modal, (await sinaisDasAgencias([agencia], s.tipo, s.id)).get(agencia)])),
    sinalEscolhidoNaLoja(agencia),
  ]);
  return { ...base, tipos: Object.fromEntries(tipos), loja };
}
const sinalSchema = z.object({ tipo: z.enum(['tour', 'transfer']), servico_id: z.string().uuid(),
  pct: z.number().min(1, 'O sinal precisa ser de pelo menos 1%').max(100, 'O sinal não pode passar de 100%').refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Use no máximo duas casas').nullable() }).strict();
precosDaAgencia.put('/sinal', rota(async (req, res) => {
  const lido = sinalSchema.safeParse(req.body || {}), agencia = req.user.id;
  if (!lido.success) throw erro(400, lido.error.issues[0]?.message || 'Dados inválidos');
  const { tipo, servico_id, pct } = lido.data;
  if (!await sinalLivre()) throw erro(503, 'O sinal por serviço ainda não foi liberado no banco. Avise a Turiva.');
  if (!await escolheSinal(agencia)) throw erro(403, 'Escolher o sinal de cada serviço faz parte do plano Completo.');
  const { passeios, rotas } = await servicosDaAgencia(agencia, { comCotacao: true });
  if (!(tipo === 'tour' ? passeios : rotas).some((x) => x.id === servico_id)) throw erro(404, 'Este serviço não está ligado na sua agência. Ligue em Serviços e tente de novo.');
  const linha = { operator_id: agencia, service_type: tipo, service_id: servico_id };
  const { error } = pct == null ? await supabase.from('agencia_sinais').delete().match(linha)
    : await supabase.from('agencia_sinais').upsert({ ...linha, sinal_pct: pct, updated_at: agora() }, { onConflict: 'operator_id,service_type,service_id' });
  if (error) throw error;
  // A parte da Turiva sai do sinal: escolha menor que ela vale o que ela for.
  const vale = (await sinaisDasAgencias([agencia], tipo, servico_id)).get(agencia);
  res.json({ sinal: await sinalDaTela(agencia), ...(pct != null && vale > pct ? { vale } : {}) });
}));

// ── Gravar ──────────────────────────────────────────────────────────────────
const chave = (l) => `${l.service_type}:${l.service_id}:${l.vehicle_id || PESSOA}`;

/** A linha da agência em cada combinação. Sem valor e ligado = apaga a linha. */
async function gravarLinhas(agencia, itens) {
  const linhas = itens.map((i) => ({ operator_id: agencia, service_type: i.tipo, service_id: i.servico_id, vehicle_id: i.veiculo_id, preco: i.preco, ativo: i.ativo }));
  for (let tentativa = 0; ; tentativa++) {
    const ids = [...new Set(linhas.map((l) => l.service_id))], existe = new Map();
    for (let i = 0; i < ids.length; i += 100) for (const l of await lerTudo(() => supabase.from('agencia_precos').select('*').eq('operator_id', agencia).in('service_id', ids.slice(i, i + 100)))) existe.set(chave(l), l);
    const apagar = [], criar = [], mudar = [];
    for (const l of linhas) {
      const e = existe.get(chave(l));
      if (l.preco == null && l.ativo) { if (e) apagar.push(e.id); }
      else if (!e) criar.push(l);
      else if (Number(e.preco) !== l.preco || (e.preco == null) !== (l.preco == null) || e.ativo !== l.ativo) mudar.push([e.id, { preco: l.preco, ativo: l.ativo, updated_at: agora() }]);
    }
    if (apagar.length) { const { error } = await supabase.from('agencia_precos').delete().eq('operator_id', agencia).in('id', apagar); if (error) throw error; }
    for (let i = 0; i < mudar.length; i += 10) for (const { error } of await Promise.all(mudar.slice(i, i + 10).map(([id, l]) => supabase.from('agencia_precos').update(l).eq('id', id).eq('operator_id', agencia)))) if (error) throw error;
    if (!criar.length) return;
    const { error } = await supabase.from('agencia_precos').insert(criar);
    if (!error) return;
    // Dois toques ao mesmo tempo: a outra gravação já criou a linha; agora é só atualizar.
    if (error.code !== '23505' || tentativa) throw error;
  }
}

/** Serviço que ela criou: o preço dele, e o "a partir de" que sai do novo valor. */
async function gravarNoProprio(agencia, tipo, item, itens, porId) {
  const s = item.servico, valores = new Map([...item.veiculos].map(([v, e]) => [v, { preco: e.preco, ativo: e.ativo }]));
  let pessoa = tipo === 'tour' && s.is_shared_enabled ? Number(s.shared_price_per_person) || null : null;
  for (const i of itens) {
    if (!i.veiculo_id) { if (i.preco == null) throw erro(400, `Informe o valor por pessoa de "${s.name}".`); pessoa = i.preco; } else if (i.preco == null) valores.delete(i.veiculo_id);
    else valores.set(i.veiculo_id, { preco: i.preco, ativo: i.ativo });
  }
  const carros = [...valores].filter(([v, e]) => e.ativo && porId.get(v)?.is_transport !== false).map(([, e]) => e.preco);
  if (!carros.length && !pessoa) throw erro(409, `Deixe pelo menos um veículo com valor em "${tipo === 'tour' ? s.name : `${s.origin_name} → ${s.destination_name}`}". Para parar de vender, pause o serviço em Serviços.`);
  const { data: regras, error } = await supabase.from('vehicle_pricing_rules').select('id, vehicle_id').eq('service_type', tipo).eq('service_id', s.id);
  if (error) throw error;
  const de = new Map((regras || []).map((r) => [r.vehicle_id, r.id]));
  const certo = async (q) => { const { error: e } = await q; if (e) throw e; };
  for (const i of itens.filter((x) => x.veiculo_id)) {
    const id = de.get(i.veiculo_id);
    if (i.preco == null) { if (id) await certo(supabase.from('vehicle_pricing_rules').delete().eq('id', id)); }
    else if (id) await certo(supabase.from('vehicle_pricing_rules').update({ base_price: i.preco, is_active: i.ativo }).eq('id', id));
    else await certo(supabase.from('vehicle_pricing_rules').insert({ vehicle_id: i.veiculo_id, base_price: i.preco, service_type: tipo, service_id: s.id, region_id: null, pricing_mode: 'per_vehicle', is_active: i.ativo }));
  }
  const menor = carros.length ? Math.min(...carros) : null;
  if (tipo === 'tour') {
    await certo(supabase.from('tours').update({ price_from_hint: Math.min(...[menor, pessoa].filter(Boolean)), is_private_enabled: menor != null, ...(s.is_shared_enabled ? { shared_price_per_person: pessoa } : {}), updated_at: agora() }).eq('id', s.id).eq('owner_operator_id', agencia));
  } else {
    await certo(supabase.from('transfer_routes').update({ default_price: menor, updated_at: agora() }).eq('id', s.id).eq('owner_operator_id', agencia));
    await certo(supabase.from('transfers').update({ base_price: menor, updated_at: agora() }).eq('id', s.transfer_id).eq('owner_operator_id', agencia));
  }
}

precosDaAgencia.put('/', rota(async (req, res) => {
  const lido = precosSchema.safeParse(req.body || {});
  if (!lido.success) throw erro(400, lido.error.issues[0]?.message || 'Dados inválidos');
  const agencia = req.user.id;
  // A mesma célula duas vezes: vale a última.
  const itens = [...new Map(lido.data.itens.map((i) => [`${i.tipo}:${i.servico_id}:${i.veiculo_id}`, i])).values()];
  const [{ passeios, rotas }, usaveis] = await Promise.all([servicosDaAgencia(agencia), veiculosUsaveis(agencia)]);
  const vende = { tour: new Set(passeios.map((x) => x.id)), transfer: new Set(rotas.map((x) => x.id)) }, porId = new Map(usaveis.map((v) => [v.id, v]));
  const ids = (tipo) => itens.filter((i) => i.tipo === tipo).map((i) => i.servico_id);
  for (const i of itens) if (!vende[i.tipo].has(i.servico_id)) throw erro(404, 'Este serviço não está ligado na sua agência. Ligue em Serviços e tente de novo.');
  const [t, r] = await Promise.all([precosDaLoja('tour', ids('tour'), { agencia }), precosDaLoja('transfer', ids('transfer'), { agencia })]);
  const turiva = [], proprios = new Map(), liberado = await precosLiberados();
  for (const i of itens) {
    const item = (i.tipo === 'tour' ? t : r).get(i.servico_id);
    if (!i.veiculo_id) {
      if (i.tipo !== 'tour' || !item.servico.is_shared_enabled) throw erro(400, 'Este serviço não é vendido por pessoa.');
      if (!i.ativo) throw erro(400, 'O valor por pessoa não pode ser desligado. Para não vender, desligue o passeio em Serviços.');
    } else {
      const v = porId.get(i.veiculo_id);
      if (!v) throw erro(400, 'Um dos veículos não está disponível para a sua agência.');
      if (!serve(v, i.tipo, item.servico.modal, agencia)) throw erro(400, `"${v.name}" não combina com este serviço.`);
      if (!item.propria && v.owner_operator_id && v.approval_status !== 'approved' && i.preco != null) throw erro(409, `"${v.name}" ainda está em análise. Depois de aprovado, defina o valor dele.`);
    }
    if (item.propria) proprios.set(i.servico_id, [...(proprios.get(i.servico_id) || []), i]);
    else turiva.push(i);
  }
  if (turiva.length && !liberado) throw erro(503, 'Os preços próprios nos serviços da Turiva ainda não foram liberados. Avise a Turiva.');
  // No que ela criou o valor fica no próprio serviço; aqui só o "não faço".
  const naoFaco = liberado ? [...proprios.values()].flat().filter((i) => i.veiculo_id).map((i) => ({ ...i, preco: null, ativo: i.preco != null || i.ativo })) : [];
  if (turiva.length || naoFaco.length) await gravarLinhas(agencia, [...turiva, ...naoFaco]);
  for (const [id, seus] of proprios) await gravarNoProprio(agencia, seus[0].tipo, (seus[0].tipo === 'tour' ? t : r).get(id), seus, porId);
  res.json(await painel(agencia));
}));

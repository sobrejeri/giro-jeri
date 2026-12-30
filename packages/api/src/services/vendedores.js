// Vendedores da agência no banco: quem é, o que atende, quanto vendeu e quem
// avisar. As regras ficam em lib/vendedores.js.
import { supabase } from '../supabase.js';
import { atendeCidades, CIDADE_FORA, cidadesDoVendedor, diferencaCaixa, limiteDoPlano, resumoVendedor, somarEquipe, comissaoDe, situacaoVenda } from '../lib/vendedores.js';
import { vendaEmAberto } from '../lib/mensalidade.js';
import { lerMensalidade } from './mensalidade.js';
import { attachServiceDetails } from './serviceDetails.js';
import { serviceRegionIdsBatch } from './fleet.js';
import { acordar, cooperativaDe, cooperativas, categoriaDaPessoa, motoristasDaReserva, pessoaDaFila, reservasDoMotorista } from './cooperativa.js';

// Sem a migração 20270103100000, tudo segue como antes: ninguém tem vendedor.
export const semVendedores = (e) => !!e && (['42P01', 'PGRST205', 'PGRST200'].includes(e.code)
  || (['42703', 'PGRST204'].includes(e.code) && /seller_id|comissao_pct|conferido/.test(e.message || '')));
let pronto = false, conferir = 0;
export async function vendedoresProntos(db = supabase) {
  if (pronto || Date.now() < conferir) return pronto;
  const { error } = await db.from('agencia_vendedores').select('user_id').limit(1);
  // Falha passageira não vira "sem vendedores": misturaria o caixa de uma pessoa com o de outra.
  if (error && !semVendedores(error)) throw error;
  pronto = !error; conferir = Date.now() + 60_000;
  return pronto;
}

// O banco devolve até 1000 linhas por vez: lê em páginas para o total não sair cortado.
async function todos(montar, ordem = 'id') {
  const linhas = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await montar().order(ordem).range(de, de + 999);
    if (error) throw error;
    linhas.push(...(data || []));
    if ((data || []).length < 1000) return linhas;
  }
}

// ── Identidade ─────────────────────────────────────────────────────────────
const PERFIL = 'id, full_name, email, phone, user_type, is_active, preferred_region_id';
const REGRAS = 'user_id, operator_id, comissao_pct, desconto_max_pct, meta_mensal, pode_despesas, pode_cancelar, pausado_em, removido_em, created_at';

// Vendedores ativos da agência, do mais antigo para o mais novo (desativado não
// ocupa vaga no plano).
async function ativosDaAgencia(operatorId, db = supabase) {
  const { data, error } = await db.from('agencia_vendedores').select('user_id, created_at').eq('operator_id', operatorId).is('removido_em', null).is('pausado_em', null).order('created_at');
  if (error) throw error;
  const ids = (data || []).map((v) => v.user_id);
  if (!ids.length) return [];
  const { data: us, error: e2 } = await db.from('users').select('id').in('id', ids).eq('is_active', true);
  if (e2) throw e2;
  const vivos = new Set((us || []).map((u) => u.id));
  return ids.filter((id) => vivos.has(id));
}
export async function limiteDaAgencia(operatorId, db = supabase) {
  if (await cooperativaDe(operatorId, db)) return null; // a cooperativa cadastra todos os motoristas
  const linha = await lerMensalidade(operatorId, db).catch(() => null);
  return limiteDoPlano(linha?.pacote);
}

/** Vendedor logado + a agência em nome de quem ele trabalha, ou { erro, status }. */
export async function vendedorLogado(perfil, db = supabase) {
  const { data: v, error } = await db.from('agencia_vendedores').select(REGRAS).eq('user_id', perfil.id).maybeSingle();
  if (error) throw error;
  if (!v || v.removido_em) return { status: 403, erro: 'Seu acesso de vendedor foi encerrado. Fale com a agência.' };
  const { data: contas, error: e2 } = await db.from('users').select(PERFIL + ', region_ids').in('id', [v.operator_id, perfil.id]);
  if (e2) throw e2;
  const conta = contas?.find((u) => u.id === v.operator_id), cidades = cidadesDoVendedor(contas?.find((u) => u.id === perfil.id)?.region_ids, conta?.region_ids);
  // Com cidades definidas, `so_cidades` acompanha a agência em toda consulta feita em nome dela (regionScope.js).
  const agencia = conta && { ...conta, ...(cidades ? { so_cidades: cidades } : {}) };
  pronto = true;
  if (!agencia?.is_active || agencia.user_type !== 'operator') return { status: 403, erro: 'O acesso da agência está suspenso. Fale com a agência.' };
  // Passou para um plano menor: continuam os vendedores mais antigos, até o limite.
  const limite = await limiteDaAgencia(v.operator_id, db);
  if (limite !== null && !v.pausado_em && !(await ativosDaAgencia(v.operator_id, db)).slice(0, limite).includes(perfil.id)) {
    return { status: 403, erro: `O plano da agência permite ${limite} vendedor${limite > 1 ? 'es' : ''}. Fale com a agência.` };
  }
  return { agencia, vendedor: { id: perfil.id, nome: perfil.full_name, operator_id: v.operator_id, comissao_pct: Number(v.comissao_pct) || 0,
    desconto_max_pct: v.desconto_max_pct === null ? null : Number(v.desconto_max_pct), meta_mensal: v.meta_mensal === null ? null : Number(v.meta_mensal),
    pode_despesas: v.pode_despesas, pode_cancelar: v.pode_cancelar, pausado: !!v.pausado_em, cidades, motorista: await categoriaDaPessoa(v.operator_id, perfil.id, db) } }; // cooperativa: 'Motorista', 'Guia'...; agência: null
}

// ── Quem atende ────────────────────────────────────────────────────────────
export async function atendeReserva(sellerId, bookingId, db = supabase) {
  const { data, error } = await db.from('reserva_vendedor').select('booking_id').eq('booking_id', bookingId).eq('seller_id', sellerId).maybeSingle();
  if (error) { if (error.code === '22P02') return false; throw error; }
  return !!data || (await motoristasDaReserva(bookingId, db)).includes(sellerId);
}

const emBlocos = async (ids, ler, n = 100) => {
  const linhas = [];
  for (let i = 0; i < ids.length; i += n) { const { data, error } = await ler(ids.slice(i, i + n)); if (error) throw error; linhas.push(...(data || [])); }
  return linhas;
};

// ── Cidades ────────────────────────────────────────────────────────────────
const ONDE = 'id, order_group_id, region_id, service_type, service_id, status_commercial, status_operational';
// Cidades de cada reserva. A que ficou sem cidade gravada vale pelas do serviço.
async function cidadesDasReservas(reservas, db) {
  const sem = reservas.filter((b) => !b.region_id), doServico = sem.length ? await serviceRegionIdsBatch(db, sem) : new Map();
  return new Map(reservas.map((b) => [b.id, b.region_id ? [b.region_id] : [...(doServico.get(b.id) || [])]]));
}
/** Pedidos novos: quem tem cidades definidas só vê os delas. Pedido com um serviço de fora some inteiro, porque o aceite leva tudo. */
export async function dasCidades(req, reservas, db = supabase) {
  const c = req.vendedor?.cidades;
  if (!c || !reservas.length) return reservas;
  const onde = await cidadesDasReservas(reservas, db), pedido = (b) => b.order_group_id || b.id;
  const fora = new Set(reservas.filter((b) => !atendeCidades(c, [onde.get(b.id)])).map(pedido));
  return reservas.filter((b) => !fora.has(pedido(b)));
}
const lerUm = async (consulta) => { const { data, error } = await consulta; if (error) { if (error.code === '22P02') return []; throw error; } return data || []; };
// A reserva e os outros serviços em aberto do mesmo pedido.
async function pedidoDaReserva(id, db) {
  const [b] = await lerUm(db.from('bookings').select(ONDE).eq('id', id));
  if (!b?.order_group_id) return b ? [b] : [];
  return [b, ...(await lerUm(db.from('bookings').select(ONDE).eq('order_group_id', b.order_group_id))).filter((x) => x.id !== b.id && !encerrada(x))];
}
const ALVO = {
  reserva: (id, db) => pedidoDaReserva(id, db),
  pedido: async (id, db) => (await lerUm(db.from('bookings').select(ONDE).eq('order_group_id', id))).filter((b) => !encerrada(b)),
  perna: async (id, db) => { const [l] = await lerUm(db.from('booking_legs').select('booking_id').eq('id', id)); return l ? lerUm(db.from('bookings').select(ONDE).eq('id', l.booking_id)) : []; },
  passeio: (id, db) => lerUm(db.from('tour_quotes').select('id, region_id').eq('id', id)),
  translado: (id, db) => lerUm(db.from('transfer_quotes').select('id, region_id').eq('id', id)),
  idaEVolta: async (id, db) => { const l = await lerUm(db.from('turiva_transfer_quote_group_legs').select('quote_id').eq('group_id', id)); return l.length ? lerUm(db.from('transfer_quotes').select('id, region_id').in('id', l.map((x) => x.quote_id))) : []; },
};
/** Trava do aceite e da resposta: vale também para quem chega pelo link do aviso. O que não existe segue para a rota responder. */
export const soNasCidades = (tipo, campo = 'id') => async (req, res, next) => {
  try {
    const c = req.vendedor?.cidades, linhas = c ? await ALVO[tipo](req.params[campo], supabase) : [];
    if (linhas.length && !atendeCidades(c, [...(await cidadesDasReservas(linhas, supabase)).values()])) return res.status(403).json({ error: CIDADE_FORA, code: 'fora_da_cidade' });
    return next();
  } catch (e) { return next(e); }
};
/** Nome e estado das cidades ativas, na ordem do site. */
export async function nomesDasCidades(ids, db = supabase) {
  if (!ids.length) return [];
  const { data, error } = await db.from('regions').select('id, name, state').in('id', ids).eq('is_active', true).order('sort_order');
  if (error) throw error;
  return (data || []).map((r) => ({ id: r.id, nome: r.name, estado: r.state || null }));
}
// Dos vendedores a avisar, os que trabalham na cidade do pedido. Sem saber a cidade, só quem atende todas.
async function daCidade(vs, { bookingId, regiao }, db) {
  if (!vs.some((v) => v.cidades)) return vs;
  const servicos = bookingId ? [...(await cidadesDasReservas(await pedidoDaReserva(bookingId, db), db)).values()] : regiao ? [[regiao]] : [];
  return vs.filter((v) => atendeCidades(v.cidades, servicos));
}

export async function nomesDe(ids, db = supabase) {
  const us = await emBlocos([...new Set(ids.filter(Boolean))], (l) => db.from('users').select('id, full_name, profile_photo_url').in('id', l));
  return new Map(us.map((u) => [u.id, { id: u.id, nome: u.full_name, foto: u.profile_photo_url || null }]));
}

/** Map reserva → { id, nome, foto } de quem atende. Falha não derruba a tela da agência. */
export async function atendentesDasReservas(ids, db = supabase) {
  if (!ids.length || !(await vendedoresProntos(db))) return new Map();
  const linhas = await emBlocos(ids, (l) => db.from('reserva_vendedor').select('booking_id, seller_id').in('booking_id', l));
  const nomes = await nomesDe(linhas.map((l) => l.seller_id), db);
  return new Map(linhas.map((l) => [l.booking_id, nomes.get(l.seller_id)]).filter(([, v]) => v));
}

/** Reservas: o vendedor recebe só as dele; a agência recebe todas, com o nome de quem atende. */
export async function comVendedor(req, reservas, id = (b) => b.id) {
  if (!reservas.length) return reservas;
  if (!req.vendedor) {
    if (req.user?.user_type !== 'operator') return reservas;
    const m = await atendentesDasReservas(reservas.map(id)).catch((e) => { console.error('[vendedores] nomes:', e.message); return new Map(); });
    return m.size ? reservas.map((b) => (m.has(id(b)) ? { ...b, vendedor: m.get(id(b)) } : b)) : reservas;
  }
  const linhas = await emBlocos(reservas.map(id), (l) => supabase.from('reserva_vendedor').select('booking_id').eq('seller_id', req.vendedor.id).in('booking_id', l));
  const minhas = new Set(linhas.map((l) => l.booking_id)), naFila = await reservasDoMotorista(req.vendedor.id, req.vendedor.operator_id, reservas.map(id));
  return reservas.filter((b) => minhas.has(id(b)) || naFila.has(id(b)));
}

/**
 * Aceite: grava quem ficou com a reserva. Se quem aceitou foi a agência, limpa um
 * dono antigo. O aceite já aconteceu: uma falha aqui não o desfaz, e a agência
 * ainda pode passar a reserva para a pessoa certa. `primeiro`: reserva aceita em
 * partes fica com quem aceitou a primeira.
 */
export async function registrarAtendimento(req, ids, { primeiro = false, db = supabase } = {}) {
  if (!ids.length || (primeiro && !req.vendedor)) return;
  // O aceite já valeu: se o registro falhar, a reserva fica com a agência.
  const { error } = !(await vendedoresProntos(db).catch(() => false)) ? {}
    : req.vendedor ? await darReservas(req.vendedor, ids, { primeiro, db }) : await db.from('reserva_vendedor').delete().in('booking_id', ids);
  if (error) console.error('[vendedores] atendimento não registrado:', ids.join(','), error.message);
}
const darReservas = (v, ids, { primeiro = false, db = supabase } = {}) => db.from('reserva_vendedor')
  .upsert(ids.map((booking_id) => ({ booking_id, operator_id: v.operator_id, seller_id: v.id, venda_de: v.id, comissao_pct: v.comissao_pct, created_at: new Date().toISOString() })), { onConflict: 'booking_id', ignoreDuplicates: primeiro });

/**
 * A agência muda quem atende (`v` null = ela mesma assume). Venda já paga continua
 * de quem vendeu, com a comissão dele; a que ainda não foi paga muda junto.
 */
export async function passarReserva(b, v, db = supabase) {
  const { data: atual, error } = await db.from('reserva_vendedor').select('booking_id').eq('booking_id', b.id).maybeSingle();
  if (error) throw error;
  const r = atual && b.status_commercial === 'paid' ? await db.from('reserva_vendedor').update({ seller_id: v?.id || null }).eq('booking_id', b.id)
    : v ? await darReservas(v, [b.id], { db }) : await db.from('reserva_vendedor').delete().eq('booking_id', b.id);
  if (r.error) throw r.error;
}
/** Cooperativa: a reserva fica com este motorista (null = com a cooperativa). */
export async function atribuirReserva(b, sellerId, db = supabase) {
  const { data: v, error } = sellerId ? await db.from('agencia_vendedores').select('user_id, operator_id, comissao_pct').eq('user_id', sellerId).maybeSingle() : {};
  if (error) throw error;
  await passarReserva(b, v ? { id: v.user_id, operator_id: v.operator_id, comissao_pct: v.comissao_pct } : null, db);
}
const encerrada = (b) => ['completed', 'cancelled'].includes(b.status_operational) || ['cancelled', 'refunded', 'expired'].includes(b.status_commercial);
export async function reservasEmAberto(sellerIds, db = supabase) {
  if (!sellerIds.length) return [];
  const elos = await todos(() => db.from('reserva_vendedor').select('booking_id, seller_id').in('seller_id', sellerIds), 'booking_id'), de = new Map(elos.map((e) => [e.booking_id, e.seller_id]));
  const bs = await emBlocos(elos.map((e) => e.booking_id), (l) => db.from('bookings').select('id, status_commercial, status_operational').in('id', l));
  return bs.filter((b) => !encerrada(b)).map((b) => ({ ...b, seller_id: de.get(b.id) }));
}
/** Vendas do caixa dele que ainda pedem atenção: serviço por fazer, valor a receber ou repasse a pagar. */
export async function vendasEmAberto(operatorId, sellerId, db = supabase) {
  const movs = await todos(() => db.from('pdv_movimentos').select('id, code, description, customer_name, total, status, kind, items, detalhes, service_date').eq('operator_id', operatorId).eq('seller_id', sellerId).neq('status', 'cancelled').neq('kind', 'despesa'));
  return movs.filter((m) => vendaEmAberto(m)).map((m) => ({ id: m.id, codigo: m.code, servico: m.description, cliente: m.customer_name, valor: Number(m.total), a_receber: m.status === 'pending', data: m.service_date || m.detalhes?.data_hora?.slice(0, 10) || null }));
}
/** Desativado, bloqueado ou excluído: a agência assume o que estava em aberto com ele. */
export async function devolverParaAgencia(sellerId, db = supabase) {
  const abertas = await reservasEmAberto([sellerId], db);
  for (const b of abertas) await passarReserva(b, null, db);
  // Cotação respondida que o cliente ainda não aceitou: a reserva nasce com a agência.
  for (const [tipo, tabela] of [['passeio', 'tour_quotes'], ['translado', 'transfer_quotes']]) {
    const minhas = await todos(() => db.from('cotacao_vendedor').select('quote_id').eq('tipo', tipo).eq('seller_id', sellerId), 'quote_id');
    const semReserva = await emBlocos(minhas.map((c) => c.quote_id), (l) => db.from(tabela).select('id').in('id', l).is('booking_id', null));
    for (let i = 0; i < semReserva.length; i += 100) {
      const { error } = await db.from('cotacao_vendedor').delete().eq('tipo', tipo).eq('seller_id', sellerId).in('quote_id', semReserva.slice(i, i + 100).map((c) => c.id));
      if (error) throw error;
    }
  }
  return abertas.length;
}

// Documento e Pix que a agência já usou com esta pessoa (mesmo nome e telefone).
// Pessoa nova: vazios, para não sobrar o Pix de quem estava escalado antes.
export async function executorDaAgencia(operatorId, { driver_name: nome, driver_phone: fone }, db = supabase) {
  const so = (t) => String(t || '').replace(/\D/g, '').slice(-8), chave = String(nome || '').trim().toLowerCase();
  if (!chave) return {};
  // Motorista da cooperativa: valem o CPF e o Pix do cadastro dele.
  const daFila = await pessoaDaFila(operatorId, { driver_name: nome, driver_phone: fone }, db);
  if (daFila) return { driver_document: daFila.document || null, driver_pix_key: daFila.pix_key || null, driver_pix_key_type: daFila.pix_key_type || null };
  const { data, error } = await db.from('operational_assignments').select('driver_name, driver_phone, driver_document, driver_pix_key, driver_pix_key_type')
    .eq('assigned_operator_user_id', operatorId).ilike('driver_name', chave.replace(/[%_\\]/g, '')).order('updated_at', { ascending: false }).limit(50);
  if (error) { if (error.code !== '42703') console.error('[vendedores] executor:', error.message); return {}; }
  const x = (data || []).find((a) => (!so(fone) || so(a.driver_phone) === so(fone)) && (a.driver_document || a.driver_pix_key));
  return { driver_document: x?.driver_document || null, driver_pix_key: x?.driver_pix_key || null, driver_pix_key_type: x?.driver_pix_key_type || null };
}

/** Outro vendedor (ou a agência) chegou antes: diz quem. null = não foi ninguém daqui. */
export async function quemChegouAntes(req, bookingId, db = supabase) {
  if (!req.vendedor) return null;
  const { data: b } = await db.from('bookings').select('operator_id').eq('id', bookingId).maybeSingle();
  if (b?.operator_id !== req.vendedor.operator_id) return null;
  const quem = (await atendentesDasReservas([bookingId], db).catch(() => new Map())).get(bookingId);
  return quem?.id === req.vendedor.id ? 'Você já está atendendo este pedido.' : quem ? `${quem.nome} já está atendendo este pedido.` : 'A agência já está atendendo este pedido.';
}

/** Últimos pedidos que os colegas pegaram (sem dados do cliente). */
export async function comColegas(req, db = supabase) {
  const desde = new Date(Date.now() - 12 * 3600e3).toISOString();
  const { data, error } = await db.from('reserva_vendedor').select('booking_id, seller_id, created_at').eq('operator_id', req.vendedor.operator_id).neq('seller_id', req.vendedor.id)
    .gte('created_at', desde).order('created_at', { ascending: false }).limit(5);
  if (error) throw error;
  if (!data?.length) return [];
  const [nomes, bs] = await Promise.all([nomesDe(data.map((d) => d.seller_id), db),
    emBlocos(data.map((d) => d.booking_id), (l) => db.from('bookings').select('id, service_type, service_id, service_date, service_time, people_count, origin_text, destination_text, status_commercial, status_operational, order_group_id, region_id').in('id', l))]);
  const por = new Map((await dasCidades(req, bs, db)).map((b) => [b.id, b]));
  return data.filter((d) => por.has(d.booking_id) && nomes.has(d.seller_id) && !encerrada(por.get(d.booking_id)))
    .map((d) => ({ ...por.get(d.booking_id), vendedor: nomes.get(d.seller_id), atendida_em: d.created_at }));
}

// ── Cotações ───────────────────────────────────────────────────────────────
/** Já respondida: o vendedor só vê a dele; a agência vê quem respondeu. */
export async function cotacoesDoVendedor(req, tipo, lista) {
  const respondidas = lista.filter((q) => q.status && q.status !== 'pending_quote').map((q) => q.id);
  if (!respondidas.length || (!req.vendedor && req.user?.user_type !== 'operator') || !(await vendedoresProntos())) return lista;
  const linhas = await emBlocos(respondidas, (l) => supabase.from('cotacao_vendedor').select('quote_id, seller_id').eq('tipo', tipo).in('quote_id', l));
  const dono = new Map(linhas.map((l) => [l.quote_id, l.seller_id]));
  if (req.vendedor) return lista.filter((q) => !q.status || q.status === 'pending_quote' || dono.get(q.id) === req.vendedor.id);
  const nomes = await nomesDe([...dono.values()]);
  return lista.map((q) => (nomes.has(dono.get(q.id)) ? { ...q, vendedor: nomes.get(dono.get(q.id)) } : q));
}
export async function registrarCotacao(req, tipo, quoteId, db = supabase) {
  const v = req.vendedor;
  if (!v) return;
  const { error } = await db.from('cotacao_vendedor').upsert({ tipo, quote_id: quoteId, operator_id: v.operator_id, seller_id: v.id, comissao_pct: v.comissao_pct }, { onConflict: 'tipo,quote_id' });
  if (error) throw error;
}

// ── Avisos ─────────────────────────────────────────────────────────────────
const NOVOS = ['new_booking', 'new_transfer_quote'];
const DA_RESERVA = ['payment_received', 'service_soon', 'chat_message', 'booking_cancel_request', 'booking_cancelled', 'booking_cancel_refused', 'booking_confirmed'];
let agencias = { ate: 0, mapa: new Map() };
export const esquecerVendedores = () => { agencias.ate = 0; };
/** Quem trabalha agora nesta agência: [{ id, nome, foto, phone, cidades }]. */
export const equipeAtiva = async (operatorId, db = supabase) => ((await vendedoresPorAgencia(db)).get(operatorId) || []).filter((v) => !v.pausado);
async function vendedoresPorAgencia(db) {
  if (Date.now() < agencias.ate) return agencias.mapa;
  const mapa = new Map();
  if (await vendedoresProntos(db)) {
    const linhas = await todos(() => db.from('agencia_vendedores').select('user_id, operator_id, pausado_em, created_at').is('removido_em', null), 'user_id');
    const us = await emBlocos([...new Set(linhas.flatMap((l) => [l.user_id, l.operator_id]))], (l) => db.from('users').select('id, full_name, phone, region_ids, profile_photo_url').in('id', l).eq('is_active', true));
    const vivos = new Map(us.map((u) => [u.id, u]));
    for (const l of linhas.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) if (vivos.has(l.user_id)) {
      mapa.set(l.operator_id, [...(mapa.get(l.operator_id) || []), { id: l.user_id, pausado: !!l.pausado_em, nome: vivos.get(l.user_id).full_name, foto: vivos.get(l.user_id).profile_photo_url || null, phone: vivos.get(l.user_id).phone,
        cidades: cidadesDoVendedor(vivos.get(l.user_id).region_ids, vivos.get(l.operator_id)?.region_ids) }]);
    }
    // Quem passou do limite do plano não entra no painel: também não recebe aviso.
    for (const [op, vs] of mapa) if (vs.filter((v) => !v.pausado).length > 1) {
      const limite = await limiteDaAgencia(op, db);
      if (limite !== null) { const cabem = new Set(vs.filter((v) => !v.pausado).slice(0, limite)); mapa.set(op, vs.filter((v) => v.pausado || cabem.has(v))); }
    }
  }
  agencias = { ate: Date.now() + 60_000, mapa };
  return mapa;
}
/** Pedido novo vai para os vendedores ativos que trabalham na cidade dele; o resto, só para quem atende a reserva. */
export async function vendedoresParaAvisar(destinos, { templateKey, bookingId, regiao }, db = supabase) {
  const novo = NOVOS.includes(templateKey);
  if (!novo && !(bookingId && DA_RESERVA.includes(templateKey))) return [];
  const coops = await cooperativas(db);
  // Na cooperativa o pedido novo não vai para todos: a fila chama um motorista por vez.
  if (novo) { acordar(destinos.filter((id) => coops.has(id)), [bookingId]); destinos = destinos.filter((id) => !coops.has(id)); }
  const mapa = await vendedoresPorAgencia(db), daqui = destinos.flatMap((id) => mapa.get(id) || []);
  if (!daqui.length || novo) return (await daCidade(daqui.filter((v) => !v.pausado), { bookingId, regiao }, db)).map((v) => v.id);
  const { data } = await db.from('reserva_vendedor').select('seller_id').eq('booking_id', bookingId).maybeSingle();
  const donos = new Set([data?.seller_id, ...(coops.size ? await motoristasDaReserva(bookingId, db) : [])]);
  return daqui.filter((v) => donos.has(v.id)).map((v) => v.id);
}

// ── WhatsApp ───────────────────────────────────────────────────────────────
/** WhatsApp dos vendedores ativos destas agências que trabalham na cidade do pedido (`onde`: { bookingId } ou { regiao }). */
export async function zapsDosVendedores(operatorIds, onde = {}, db = supabase) {
  const mapa = await vendedoresPorAgencia(db), coops = await cooperativas(db);
  const vs = await daCidade(operatorIds.filter((id) => !coops.has(id)).flatMap((id) => (mapa.get(id) || []).filter((v) => !v.pausado && v.phone).map((v) => ({ ...v, da: id }))), onde, db);
  if (!vs.length) return [];
  const agencia = await nomesDe(vs.map((v) => v.da), db);
  return vs.map((v) => ({ id: v.id, nome: v.nome, phone: v.phone, agencia: agencia.get(v.da)?.nome || 'sua agência' }));
}

// ── Desempenho ─────────────────────────────────────────────────────────────
const MOV = 'id, seller_id, comissao_pct, kind, total, status, payment_method, items, detalhes, created_at, paid_at, description, customer_name, code, service_date';
const RES = 'id, booking_code, service_type, service_id, service_date, total_amount, origin_text, destination_text, status_commercial, status_operational, payment_model, operator_id';

// Lançamentos e reservas dos vendedores no intervalo. O que foi pago no Caixa conta
// no dia do pagamento; o que está a receber, no dia da venda; a reserva, no dia em
// que ele assumiu o atendimento.
async function vendasNoPeriodo(operatorId, sellerIds, p, db) {
  if (!sellerIds.length) return { movs: [], reservas: [] };
  const mov = () => db.from('pdv_movimentos').select(MOV).eq('operator_id', operatorId).in('seller_id', sellerIds);
  const elos = () => { let q = db.from('reserva_vendedor').select('booking_id, venda_de, comissao_pct, created_at').eq('operator_id', operatorId).in('venda_de', sellerIds); if (p) q = q.gte('created_at', p.inicio).lt('created_at', p.fim); return q; };
  const [pagos, outros, ligacoes] = await Promise.all([
    todos(() => (p ? mov().eq('status', 'paid').gte('paid_at', p.inicio).lt('paid_at', p.fim) : mov().eq('status', 'paid'))),
    todos(() => (p ? mov().neq('status', 'paid').gte('created_at', p.inicio).lt('created_at', p.fim) : mov().neq('status', 'paid'))),
    todos(elos, 'booking_id'),
  ]);
  const bs = new Map((await emBlocos(ligacoes.map((l) => l.booking_id), (l) => db.from('bookings').select(RES).eq('operator_id', operatorId).in('id', l))).map((b) => [b.id, b]));
  return { movs: [...pagos, ...outros], reservas: ligacoes.filter((l) => bs.has(l.booking_id)).map((l) => ({ ...bs.get(l.booking_id), seller_id: l.venda_de, comissao_pct: l.comissao_pct, atendida_em: l.created_at })) };
}

async function saldosDeComissao(operatorId, sellerIds, db) {
  const [{ movs, reservas }, pagos] = await Promise.all([vendasNoPeriodo(operatorId, sellerIds, null, db),
    sellerIds.length ? todos(() => db.from('vendedor_comissao_pagamentos').select('id, seller_id, valor').eq('operator_id', operatorId).in('seller_id', sellerIds).is('cancelado_em', null)) : []]);
  return new Map(sellerIds.map((id) => {
    const ganha = resumoVendedor({ movs: movs.filter((m) => m.seller_id === id), reservas: reservas.filter((b) => b.seller_id === id) }).comissao;
    const pago = Math.round(pagos.filter((x) => x.seller_id === id).reduce((t, x) => t + Number(x.valor) * 100, 0)) / 100;
    return [id, { ganha, paga: pago, saldo: Math.round((ganha - pago) * 100) / 100 }];
  }));
}

const CAIXA = 'id, operator_id, seller_id, opened_at, closed_at, opening_amount, counted_amount, expected_amount, notes, conferido_em, conferido_valor, conferido_nota';
/** Relatório dos vendedores (todos ou um) no período. */
export async function desempenho(operatorId, sellerIds, p, db = supabase) {
  const [{ movs, reservas }, saldos, caixas, abertos] = await Promise.all([
    vendasNoPeriodo(operatorId, sellerIds, p, db), saldosDeComissao(operatorId, sellerIds, db),
    sellerIds.length ? todos(() => db.from('pdv_caixas').select(CAIXA).eq('operator_id', operatorId).in('seller_id', sellerIds).gte('closed_at', p.inicio).lt('closed_at', p.fim)) : [],
    sellerIds.length ? todos(() => db.from('pdv_caixas').select(CAIXA).eq('operator_id', operatorId).in('seller_id', sellerIds).is('closed_at', null)) : [],
  ]);
  const lista = sellerIds.map((id) => {
    const cx = caixas.filter((c) => c.seller_id === id), dif = cx.map(diferencaCaixa).filter((d) => d !== null);
    return { id, ...resumoVendedor({ movs: movs.filter((m) => m.seller_id === id), reservas: reservas.filter((b) => b.seller_id === id) }),
      comissao_saldo: saldos.get(id), caixa_aberto: abertos.find((c) => c.seller_id === id) || null,
      caixas: { fechados: cx.length, sem_contagem: cx.length - dif.length, a_conferir: cx.filter((c) => !c.conferido_em).length, diferenca: Math.round(dif.reduce((t, d) => t + d * 100, 0)) / 100 } };
  });
  return { lista, total: somarEquipe(lista), movs, reservas, caixas };
}

/** Extrato de vendas de um vendedor, do mais recente para o mais antigo. */
export async function extrato({ movs, reservas }, db = supabase) {
  const nomes = new Map((await attachServiceDetails(db, reservas)).map((b) => [b.id, b.service_name]));
  return [
    ...movs.filter((m) => m.kind !== 'despesa').map((m) => ({ id: m.id, origem: 'balcao', codigo: m.code, servico: m.description, cliente: m.customer_name, valor: Number(m.total), forma: m.payment_method, status: m.status, em: m.paid_at || m.created_at, comissao: comissaoDe(m.total, m.comissao_pct), situacao: situacaoVenda({ origem: 'balcao', status: m.status }) })),
    ...reservas.map((b) => ({ id: b.id, origem: 'site', codigo: b.booking_code, servico: nomes.get(b.id) || (b.service_type === 'transfer' ? 'Translado' : 'Passeio'), cliente: null, valor: Number(b.total_amount), forma: 'site',
      status: situacaoVenda(b) === 'nada' ? 'cancelled' : b.status_commercial === 'paid' ? 'paid' : 'pending', em: b.atendida_em, comissao: comissaoDe(b.total_amount, b.comissao_pct), situacao: situacaoVenda(b) })),
  ].sort((a, b) => String(b.em).localeCompare(String(a.em)));
}

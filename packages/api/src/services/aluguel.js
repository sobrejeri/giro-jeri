// Aluguel de veículos: o que o site e os painéis leem e gravam. A Turiva cadastra os
// modelos e o valor; a agência diz quais tem, quantos e onde entrega. As contas ficam em
// lib/aluguel.js; o pedido, o aceite, a entrega e a devolução são funções do banco (SQL
// 20270111100000). Sem o SQL a lista vem vazia e nada quebra.
import { randomInt } from 'node:crypto';
import { supabase } from '../supabase.js';
import { DIAS_A_FRENTE, TERMO_PADRAO, TIPOS_ALUGUEL, calcularAluguel, diasLivres, horariosDoDia, livresDoModelo, livresNoPeriodo, periodoAluguel, prazoDoAceite, prazoDoPagamento, problemaNaAgencia, situacaoAluguel, diaLocal, diaBR, horaLocal, duracao, reais } from '../lib/aluguel.js';
import { SINAL_PADRAO } from '../lib/taxas.js';
import { TIPO_BLOQUEADO } from '../lib/tiposLiberados.js';
import { agenciasParadas, diasFechados } from './catalogoAgencia.js';
import { ocultarContatoTexto } from './contatoCotacao.js';
import { bloqueiosDasAgencias, tipoBloqueado } from './escolhas.js';
import { agenciaDaLoja, marcarReservasDaLoja } from './lojaPedidos.js';
import { agenciaBloqueada } from './mensalidade.js';
import { podeAtenderRegiao } from './regionScope.js';
import { escolhasDeSinal, escolheSinal, sinaisDasAgencias, sinalLivre, sinalNaLoja, sinalPadraoDe } from './sinal.js';

export const semAluguel = (e) => !!e && ['42P01', '42703', '42883', '22P02', 'PGRST200', 'PGRST202', 'PGRST204', 'PGRST205'].includes(e.code);
export const falha = (status, message, extra) => Object.assign(new Error(message), { status, statusCode: status, ...extra });
export const SEM_SQL = 'O aluguel de veículos ainda não foi liberado no banco. Avise o administrador.';
const ler = async (q) => { const { data, error } = await q; if (error) throw error; return data; };
const rpc = (db, nome, args) => ler(db.rpc(nome, args));
const unicos = (l) => [...new Set(l.filter(Boolean))];
const mapaDe = (l, k = 'id') => new Map((l || []).map((x) => [x[k], x]));

const localDe = (g) => (g?.local_texto ? { nome: g.local_texto, lat: g.lat != null ? Number(g.lat) : null, lon: g.lng != null ? Number(g.lng) : null } : null);
const cartaoDaAgencia = (u) => (u ? { id: u.id, nome: u.full_name, username: u.partner_slug || u.username || null, foto: u.profile_photo_url || null } : null);
const hhmm = (h, padrao) => String(h || padrao).slice(0, 5);
const numero = (n) => (n != null ? Number(n) : null);

// ── Catálogo da Turiva ──────────────────────────────────────────────────────
const CHAVE_TERMO = 'aluguel_termo';
/** O termo é um só, da Turiva: o cliente lê o mesmo texto antes de pedir e ao aceitar. */
export async function termoDoAluguel(db = supabase) {
  const l = await ler(db.from('system_settings').select('setting_value').eq('setting_key', CHAVE_TERMO).maybeSingle());
  return String(l?.setting_value || '').trim() || TERMO_PADRAO;
}
export const gravarTermo = (texto, db = supabase) => ler(db.from('system_settings').upsert({ setting_key: CHAVE_TERMO, setting_value: texto || '' }, { onConflict: 'setting_key' }).select('setting_key'));

/** O modelo como todos veem: valor, condições e fotos. */
export const modeloPublico = (v) => ({
  id: v.id, nome: v.nome, tipo: v.tipo, descricao: v.descricao || null, regras: v.regras || null, fotos: Array.isArray(v.fotos) ? v.fotos : [],
  lugares: v.lugares, cambio: v.cambio, cnh: v.cnh, idade_min: v.idade_min, preco_hora: numero(v.preco_hora), preco_dia: numero(v.preco_dia),
  min_horas: v.min_horas, faixas: v.faixas || [], especiais: v.especiais || [], caucao: Number(v.caucao || 0), km_dia: v.km_dia,
});
const valeNaCidade = (v, regiao) => !v.regioes?.length || v.regioes.includes(regiao);

/** Os modelos no ar, do catálogo da Turiva. */
const modelosNoAr = async (db, id = null) => {
  let q = db.from('aluguel_modelos').select('*').eq('is_active', true).is('arquivado_em', null);
  if (id) q = q.eq('id', id);
  return await ler(q.order('created_at')) || [];
};

// Quem entrega cada modelo agora: agência ligada, em dia e liberada pela Turiva para
// alugar, que atende a cidade em que diz entregar. Cada agência entrega em uma cidade e um lugar.
async function frotasNoAr(db, modelos) {
  if (!modelos.length) return [];
  const linhas = await ler(db.from('aluguel_frota').select('id, modelo_id, operator_id, quantidade').eq('is_active', true).in('modelo_id', modelos.map((v) => v.id))) || [];
  const donos = unicos(linhas.map((f) => f.operator_id));
  if (!donos.length) return [];
  const [usuarios, regras, paradas, bloqueios] = await Promise.all([
    ler(db.from('users').select('id, full_name, username, partner_slug, profile_photo_url, region_ids, is_active, user_type').in('id', donos)),
    ler(db.from('aluguel_agencias').select('*').in('operator_id', donos)), agenciasParadas(db), bloqueiosDasAgencias(donos, db),
  ]);
  const cidades = unicos((regras || []).map((g) => g.region_id));
  const regioes = cidades.length ? await ler(db.from('regions').select('id, name, city, is_active').in('id', cidades)) : [];
  const U = mapaDe(usuarios), G = mapaDe(regras, 'operator_id'), R = mapaDe(regioes), M = mapaDe(modelos);
  return linhas.map((f) => ({ ...f, agencia: U.get(f.operator_id), regras: G.get(f.operator_id), regiao: R.get(G.get(f.operator_id)?.region_id) }))
    .filter((f) => f.agencia?.is_active !== false && f.agencia?.user_type === 'operator' && !paradas.includes(f.operator_id) && !bloqueios.get(f.operator_id)?.has('rental') && f.regras?.local_texto && f.regiao && f.regiao.is_active !== false
      && podeAtenderRegiao(new Set(f.agencia.region_ids || []), f.regiao.id) && valeNaCidade(M.get(f.modelo_id), f.regiao.id));
}

/** A loja que está vendendo, ou null no site oficial. Loja fora do ar não aluga. */
async function lojaVendendo(slug, db) {
  if (!slug) return null;
  const a = await agenciaDaLoja(slug, db);
  if (!a || !a.loja.active || !a.loja.personalizada || await agenciaBloqueada(a.id, db)) throw falha(409, 'Esta loja não está recebendo pedidos agora.');
  return a;
}

/** Cada modelo com as agências que o entregam: { v, frotas (da cidade), minhas (as que vendem aqui) }. */
async function ofertas({ regiao = null, daLoja = null, id = null }, db) {
  const modelos = await modelosNoAr(db, id), todas = await frotasNoAr(db, modelos);
  // Na loja vale a cidade em que a agência entrega, seja qual for a escolhida no site.
  const cidade = daLoja ? todas.find((f) => f.operator_id === daLoja.id)?.regiao.id || regiao : regiao;
  return modelos.map((v) => {
    const frotas = todas.filter((f) => f.modelo_id === v.id && (!cidade || f.regiao.id === cidade));
    return { v, cidade, frotas, minhas: daLoja ? frotas.filter((f) => f.operator_id === daLoja.id) : frotas, daLoja };
  }).filter((o) => o.minhas.length);
}
const publicar = ({ v, minhas, daLoja }) => ({
  ...modeloPublico(v), region_id: minhas[0].regiao.id, cidade: minhas[0].regiao.name || minhas[0].regiao.city,
  abre: minhas.map((f) => hhmm(f.regras.abre, '08:00')).sort()[0], fecha: minhas.map((f) => hhmm(f.regras.fecha, '18:00')).sort().at(-1),
  antecedencia_min: Math.min(...minhas.map((f) => f.regras.antecedencia_min)),
  // No site oficial, quem atende e onde só aparecem depois do aceite.
  agencia: daLoja ? cartaoDaAgencia(minhas[0].agencia) : null, local: daLoja ? localDe(minhas[0].regras) : null,
});

/** Junta a agenda: reservas e bloqueios de cada veículo, dias fechados e pedidos sem resposta. */
async function comAgenda(lista, db) {
  if (!lista.length) return [];
  await encerrarVencidos(db);
  const frotas = lista.flatMap((o) => o.frotas), donos = unicos(frotas.map((f) => f.operator_id)), hoje = diaLocal(Date.now());
  const [usos, pedidos, ...fechados] = await Promise.all([rpc(db, 'turiva_aluguel_usos', { p_frotas: frotas.map((f) => f.id) }), rpc(db, 'turiva_aluguel_pedidos', { p_modelos: lista.map((o) => o.v.id) }), ...donos.map((d) => diasFechados(d, hoje, db))]);
  const cheia = (f) => ({ ...f, usos: (usos || []).filter((u) => u.frota_id === f.id), fechados: fechados[donos.indexOf(f.operator_id)] });
  return lista.map((o) => {
    const naCidade = (pedidos || []).filter((p) => p.modelo_id === o.v.id && (!o.cidade || p.region_id === o.cidade)), cidade = { frotas: o.frotas.map(cheia), esperando: naCidade };
    return { ...o, camadas: o.daLoja ? [{ frotas: o.minhas.map(cheia), esperando: naCidade.filter((p) => p.loja_id === o.daLoja.id) }, cidade] : [cidade] };
  });
}

/** Os modelos para alugar na cidade; na loja, só os que a agência tem. Com `quando`, só os livres no período. */
export async function vitrineAluguel({ regiao = null, loja = null, quando = null } = {}, db = supabase) {
  const daLoja = await lojaVendendo(loja, db);
  try {
    const lista = await ofertas({ regiao, daLoja }, db);
    const saida = quando ? (await comAgenda(lista, db)).map((o) => ({ ...publicar(o), livres: livresDoModelo(o.v, o.camadas, quando), total: calcularAluguel(o.v, quando)?.total })).filter((v) => v.livres > 0) : lista.map(publicar);
    const menor = (v) => v.total ?? Math.min(...[v.preco_hora, v.preco_dia].filter((n) => n > 0));
    return saida.sort((a, b) => menor(a) - menor(b));
  } catch (e) { if (semAluguel(e)) return []; throw e; }
}
/** Os modelos que esta agência entrega agora, para a loja e o perfil dela. */
export async function alugueisDaAgencia(operatorId, db = supabase) {
  try {
    const modelos = await modelosNoAr(db), dela = new Map((await frotasNoAr(db, modelos)).filter((f) => f.operator_id === operatorId).map((f) => [f.modelo_id, f.regiao.id]));
    return modelos.filter((v) => dela.has(v.id)).map((v) => ({ ...modeloPublico(v), region_id: dela.get(v.id) }));
  } catch (e) { if (semAluguel(e)) return []; throw e; }
}
/** As cidades em que há veículo para alugar agora: [{ region_id }]. */
export async function cidadesComAluguel(db = supabase) {
  try { return unicos((await frotasNoAr(db, await modelosNoAr(db))).map((f) => f.regiao.id)).map((region_id) => ({ region_id })); } catch (e) { if (semAluguel(e)) return []; throw e; }
}

async function acharModelo(id, { loja, regiao }, db) {
  const daLoja = await lojaVendendo(loja, db), [o] = await ofertas({ id, regiao, daLoja }, db);
  if (!o) throw falha(404, 'Este veículo não está disponível agora.');
  return o;
}
/** Quanto do total o cliente paga no Pix: { min, max } entre as agências que podem aceitar. */
async function faixaDoAluguel({ v, minhas, daLoja }, db) {
  const servico = { service_type: 'rental', service_id: v.id };
  if (daLoja) { const x = await sinalNaLoja(daLoja.id, daLoja.loja, servico, db); return { min: x, max: x }; }
  const l = await sinalLivre(db) ? [...(await sinaisDasAgencias(minhas.map((f) => f.operator_id), 'rental', v.id, db)).values()] : [];
  return l.length ? { min: Math.min(...l), max: Math.max(...l) } : { min: SINAL_PADRAO, max: SINAL_PADRAO };
}

export async function detalheAluguel(id, { loja = null, regiao = null } = {}, db = supabase) {
  const o = await acharModelo(id, { loja, regiao }, db), [sinal, termo] = await Promise.all([faixaDoAluguel(o, db), termoDoAluguel(db)]);
  return { ...publicar(o), termo, sinal_pct: sinal.max, sinal_min: sinal.min };
}

/** Dias e horários com veículo livre para este período. */
export async function agendaAluguel(id, { loja = null, regiao = null, unidade, quantidade, dia = null }, db = supabase) {
  const [{ v, camadas }] = await comAgenda([await acharModelo(id, { loja, regiao }, db)], db), pedido = { unidade, quantidade: Number(quantidade) };
  const dias = diasLivres(v, camadas, { ...pedido, dias: DIAS_A_FRENTE }), escolhido = dia && dias.some((d) => d.dia === dia) ? dia : dias.find((d) => d.livre)?.dia || dias[0].dia;
  return { dias, dia: escolhido, horarios: horariosDoDia(v, camadas, { ...pedido, dia: escolhido }) };
}

// ── Pedido e aceite ─────────────────────────────────────────────────────────
const RECUSAS = {
  ocupado: 'O último livre neste horário acabou de ser pedido. Escolha outro horário ou outro veículo.',
  tarde: 'Não dá mais tempo de pedir este horário. Escolha um mais tarde.',
  muitas: 'Você já tem 3 aluguéis em aberto. Espere a resposta, pague ou cancele um deles para pedir outro.',
  indisponivel: 'Este veículo não está disponível agora.',
};

/** O pedido: guarda uma vaga na cidade e chama as agências que têm o modelo livre. Nada é cobrado antes do aceite. */
export async function pedirAluguel({ cliente, modelo_id, loja = null, regiao = null, unidade, dia, hora, quantidade, total }, db = supabase) {
  const daVez = await acharModelo(modelo_id, { loja, regiao }, db), { v, minhas, daLoja } = daVez;
  if (!daVez.cidade) throw falha(400, 'Escolha a cidade em que você quer alugar.');
  if (minhas.some((f) => f.operator_id === cliente)) throw falha(409, 'A conta da agência não aluga o próprio veículo. Use "Bloquear dias" para reservar no balcão.');
  const [{ camadas }] = await comAgenda([daVez], db), pedido = { unidade, dia, hora, quantidade }, serve = (f) => !problemaNaAgencia(v, f, pedido);
  if (!camadas[0].frotas.some(serve)) throw falha(409, camadas[0].frotas.length === 1 ? problemaNaAgencia(v, camadas[0].frotas[0], pedido) : 'Nenhuma agência entrega neste horário. Escolha outro.');
  const conta = calcularAluguel(v, pedido), p = periodoAluguel(pedido);
  if (Math.round(conta.total * 100) !== Math.round(Number(total) * 100)) throw falha(409, `O valor deste período agora é ${reais(conta.total)}. Confira e peça de novo.`, { code: 'valor_mudou' });
  const [sinal, termo] = await Promise.all([faixaDoAluguel(daVez, db), termoDoAluguel(db)]);
  const r = await rpc(db, 'turiva_aluguel_pedir', { p: {
    modelo: v.id, cliente, regiao: daVez.cidade, loja: daLoja?.id || null, frotas: camadas.at(-1).frotas.filter(serve).map((f) => f.id), unidade, quantidade: Number(quantidade), inicio: p.inicio, fim: p.fim,
    total: conta.total, conta: conta.conta, termo, sinal_bps: Math.round(sinal.max * 100), aceite_ate: prazoDoAceite(p.inicio), codigo: String(randomInt(1000, 10000)),
    condicoes: { nome: v.nome, tipo: v.tipo, cnh: v.cnh, idade_min: v.idade_min, caucao: Number(v.caucao || 0), km_dia: v.km_dia, regras: v.regras || null },
  } });
  if (r?.estado !== 'ok') throw falha(409, RECUSAS[r?.estado] || RECUSAS.indisponivel, { code: r?.estado });
  if (!r.repetida) {
    if (daLoja) await marcarReservasDaLoja([{ id: r.booking_id, booking_code: r.booking_code, service_type: 'rental' }], daLoja.id, db);
    avisos().then((m) => m.avisarPedidoAluguel(r.booking_id, db)).catch((e) => console.error('[aluguel] aviso do pedido:', e.message));
  }
  return { booking_id: r.booking_id, booking_code: r.booking_code };
}
const avisos = () => import('./avisosAluguel.js');

// Para quais agências vai cada pedido sem resposta: as que têm o modelo livre e entregam
// nesse horário (contando do momento em que o cliente pediu). O da loja é só dela.
async function quemAtende(pedidos, db) {
  const ids = unicos(pedidos.map((p) => p.modelo_id));
  if (!ids.length) return new Map();
  const modelos = (await modelosNoAr(db)).filter((v) => ids.includes(v.id)), M = mapaDe(modelos);
  const lista = await comAgenda((await ofertas({}, db)).filter((o) => ids.includes(o.v.id)), db), saida = new Map();
  for (const p of pedidos) {
    if (p.loja_id) { saida.set(p.booking_id, [p.loja_id]); continue; }
    const o = lista.find((x) => x.v.id === p.modelo_id), v = M.get(p.modelo_id), pedido = { unidade: p.unidade, quantidade: p.quantidade, dia: diaLocal(p.inicio), hora: horaLocal(p.inicio) };
    saida.set(p.booking_id, (o?.camadas[0].frotas || []).filter((f) => f.regiao.id === p.region_id && !problemaNaAgencia(v, f, pedido, Date.parse(p.criado_em))
      && livresNoPeriodo(f.quantidade, f.usos, p.inicio, p.fim, f.regras.intervalo_min) - pedidos.filter((x) => x.loja_id === f.operator_id && x.modelo_id === p.modelo_id && x.inicio < p.fim && x.fim > p.inicio).length > 0).map((f) => f.operator_id));
  }
  return saida;
}
const PEDIDO = 'booking_id, modelo_id, region_id, loja_id, aceite_ate, unidade, quantidade, inicio, fim, criado_em';
async function pedidosAbertos(modelos, db) {
  const abertos = modelos.length ? await rpc(db, 'turiva_aluguel_pedidos', { p_modelos: modelos }) || [] : [];
  return abertos.length ? await ler(db.from('aluguel_reservas').select(PEDIDO).in('booking_id', abertos.map((p) => p.booking_id))) || [] : [];
}
/** As agências que recebem este pedido agora. */
export async function agenciasDoPedido(bookingId, db = supabase) {
  const r = await ler(db.from('aluguel_reservas').select('modelo_id').eq('booking_id', bookingId).maybeSingle());
  return r ? (await quemAtende(await pedidosAbertos([r.modelo_id], db), db)).get(bookingId) || [] : [];
}
/** Os pedidos que esta agência pode aceitar: Map(reserva → { unidade, quantidade, inicio, fim, aceite_ate, da_loja }). */
export async function pedidosDaAgencia(agencia, db = supabase) {
  const saida = new Map();
  try {
    await encerrarVencidos(db);
    const [frota, daLoja] = await Promise.all([ler(db.from('aluguel_frota').select('modelo_id').eq('operator_id', agencia).eq('is_active', true)), ler(db.from('aluguel_reservas').select('modelo_id').eq('loja_id', agencia).is('aceito_em', null).gt('aceite_ate', new Date().toISOString()))]);
    const pedidos = await pedidosAbertos(unicos([...(frota || []), ...(daLoja || [])].map((f) => f.modelo_id)), db), quem = await quemAtende(pedidos, db);
    for (const p of pedidos) if (quem.get(p.booking_id)?.includes(agencia)) saida.set(p.booking_id, { unidade: p.unidade, quantidade: p.quantidade, inicio: p.inicio, fim: p.fim, aceite_ate: p.aceite_ate, da_loja: p.loja_id === agencia });
  } catch (e) { if (!semAluguel(e)) throw e; }
  return saida;
}

const NAO_ACEITOU = {
  negado: [404, 'Pedido não encontrado.'], ja_foi: [409, 'Este pedido não está mais disponível: outra agência aceitou primeiro ou o cliente desistiu.'], ja_aceito: [409, 'Você já aceitou este pedido.'],
  venceu: [409, 'O prazo para aceitar este pedido terminou.'], fora: [409, 'Este pedido é de outra cidade. Confira a cidade em Aluguel → Regras.'],
  sem_veiculo: [409, 'Ligue este veículo em Aluguel → Veículos para aceitar o pedido.'], ocupado: [409, 'Você não tem este veículo livre neste período.'],
};
/** A primeira agência que aceita fica com o pedido, e o cliente recebe o prazo para pagar o sinal. */
export async function aceitarAluguel({ agencia, ator = agencia, reserva }, db = supabase) {
  if (await agenciaBloqueada(agencia, db)) throw falha(409, 'Com a mensalidade vencida não dá para aceitar pedidos novos.');
  const r = await ler(db.from('aluguel_reservas').select('inicio, loja_id').eq('booking_id', reserva).maybeSingle());
  // O pedido feito na loja dela antes do bloqueio continua dela.
  if (r && r.loja_id !== agencia && await tipoBloqueado(agencia, 'rental', db)) throw falha(403, TIPO_BLOQUEADO);
  const estado = r ? await rpc(db, 'turiva_aluguel_aceitar', { p_agencia: agencia, p_ator: ator, p_reserva: reserva, p_pagar_ate: prazoDoPagamento(r.inicio) }) : 'negado';
  if (estado !== 'ok') { const [status, texto] = NAO_ACEITOU[estado] || NAO_ACEITOU.ja_foi; throw falha(status, texto, { code: estado }); }
  avisos().then((m) => m.avisarAceiteAluguel(reserva, db)).catch((e) => console.error('[aluguel] aviso do aceite:', e.message));
}

/** O aluguel dentro da reserva. O código só aparece para quem alugou, com o termo aceito. */
export async function aluguelDaReserva(b, { cliente = false } = {}, db = supabase) {
  const r = await ler(db.from('aluguel_reservas').select('*').eq('booking_id', b.id).maybeSingle());
  if (!r) return null;
  // Quem atende e onde só aparecem depois do aceite; na loja, a agência já é conhecida.
  const quem = r.operator_id || r.loja_id;
  const [v, u, g, cidade] = await Promise.all([
    ler(db.from('aluguel_modelos').select('id, nome, tipo, fotos, lugares, cambio').eq('id', r.modelo_id).maybeSingle()),
    quem ? ler(db.from('users').select('id, full_name, username, partner_slug, profile_photo_url').eq('id', quem).maybeSingle()) : null,
    r.operator_id ? ler(db.from('aluguel_agencias').select('abre, fecha').eq('operator_id', r.operator_id).maybeSingle()) : null,
    ler(db.from('regions').select('name, city').eq('id', r.region_id).maybeSingle()),
  ]);
  const c = r.condicoes || {}, limpa = (x) => (x ? { km: x.km ?? null, combustivel: x.combustivel ?? null, caucao: x.caucao ?? null, extras: x.extras ?? null, caucao_devolvida: x.caucao_devolvida ?? null, obs: x.obs || null } : null);
  return {
    situacao: situacaoAluguel(r, b), unidade: r.unidade, quantidade: r.quantidade, inicio: r.inicio, fim: r.fim, conta: r.conta || [],
    aceite_ate: r.aceite_ate, aceito_em: r.aceito_em, cidade: cidade?.name || cidade?.city || null, sem_aceite: !r.aceito_em && b.status_commercial === 'expired',
    veiculo: { id: r.modelo_id, nome: c.nome || v?.nome, tipo: c.tipo || v?.tipo, foto: v?.fotos?.[0] || null, lugares: v?.lugares ?? null, cambio: v?.cambio ?? null },
    agencia: cartaoDaAgencia(u), local: c.local || null, abre: String(g?.abre || '').slice(0, 5) || null, fecha: String(g?.fecha || '').slice(0, 5) || null,
    cnh: c.cnh || 'B', idade_min: c.idade_min || 18, caucao: Number(c.caucao || 0), km_dia: c.km_dia ?? null, regras: ocultarContatoTexto(c.regras || '') || null,
    termo: r.termo, termo_aceito_em: r.termo_aceito_em, entregue_em: r.entregue_em, entrega: limpa(r.entrega), devolvido_em: r.devolvido_em, devolucao: limpa(r.devolucao),
    ...(cliente && b.status_commercial === 'paid' && r.termo_aceito_em && !r.entregue_em ? { codigo: r.codigo } : {}),
  };
}

export async function aceitarTermo(bookingId, cliente, db = supabase) {
  const b = await ler(db.from('bookings').select('id, status_commercial, status_operational').eq('id', bookingId).eq('user_id', cliente).eq('service_type', 'rental').maybeSingle());
  if (!b) throw falha(404, 'Reserva não encontrada');
  if (b.status_commercial !== 'paid' || b.status_operational === 'cancelled') throw falha(409, 'O termo é aceito depois que o sinal está pago.');
  await ler(db.from('aluguel_reservas').update({ termo_aceito_em: new Date().toISOString() }).eq('booking_id', b.id).is('termo_aceito_em', null).select('booking_id'));
  return aluguelDaReserva(b, { cliente: true }, db);
}

// ── Prazos ──────────────────────────────────────────────────────────────────
// Pedido sem resposta se encerra. Aceito e não pago perde a vaga. Com Pix gerado, o Mercado Pago é consultado antes: se o
// dinheiro entrou, a reserva é confirmada ali mesmo.
let varrendo = null;
export function encerrarVencidos(db = supabase) {
  varrendo ||= varrer(db).catch((e) => { if (!semAluguel(e)) console.error('[aluguel] vencidos:', e.code || e.message); return 0; }).finally(() => { varrendo = null; });
  return varrendo;
}
async function varrer(db) {
  const lista = await rpc(db, 'turiva_aluguel_vencidos', {}) || [];
  let n = 0;
  for (const x of lista) {
    if (x.mp) {
      const { conferirTentativa } = await import('./pixSinalPublico.js');
      const estado = await conferirTentativa(db, x).catch((e) => { console.error('[aluguel] conferir Pix:', e.message); return null; });
      if (estado !== 'expirado') continue;
    }
    const agora = new Date().toISOString();
    const [b] = await ler(db.from('bookings').update({ status_commercial: 'expired', status_operational: 'cancelled', cancelled_at: agora })
      .eq('id', x.booking_id).eq('status_commercial', x.sem_aceite ? 'awaiting_acceptance' : 'awaiting_payment').select('id, user_id, booking_code')) || [];
    if (!b) continue;
    n += 1;
    if (x.sem_aceite) { avisos().then((m) => m.avisarSemAceite(b.id, db)).catch((e) => console.error('[aluguel] aviso sem aceite:', e.message)); continue; }
    const { notifyUser } = await import('./notify.js');
    notifyUser({ userId: b.user_id, bookingId: b.id, templateKey: 'booking_cancelled', title: 'Reserva expirada', body: `O prazo para pagar o sinal do aluguel ${b.booking_code} terminou e o veículo voltou para a lista. Se ainda quiser, peça de novo.` });
  }
  return n;
}

// ── Painel da agência ───────────────────────────────────────────────────────
const RESERVA = 'id, booking_code, user_id, service_id, total_amount, status_commercial, status_operational, payment_deadline_at, created_at';
export async function painelAluguel(agencia, db = supabase) {
  const novos = await pedidosDaAgencia(agencia, db), desde = new Date(Date.now() - 60 * 86400_000).toISOString();
  const [regras, modelos, frota, linhas, eu] = await Promise.all([
    ler(db.from('aluguel_agencias').select('*').eq('operator_id', agencia).maybeSingle()),
    ler(db.from('aluguel_modelos').select('*').order('created_at')),
    ler(db.from('aluguel_frota').select('*').eq('operator_id', agencia)),
    ler(db.from('aluguel_reservas').select('*').eq('operator_id', agencia).gt('fim', desde).order('inicio')),
    ler(db.from('users').select('region_ids').eq('id', agencia).maybeSingle()),
  ]);
  const chegando = novos.size ? await ler(db.from('aluguel_reservas').select('*').in('booking_id', [...novos.keys()]).order('criado_em')) : [];
  const ids = (linhas || []).map((l) => l.booking_id), frotas = (frota || []).map((f) => f.id);
  const [reservas, planos, baixas, bloqueios] = await Promise.all([
    ids.length || novos.size ? ler(db.from('bookings').select(RESERVA).in('id', [...ids, ...novos.keys()])) : [],
    ids.length ? ler(db.from('booking_sinal_plans').select('booking_id, sinal_centavos, saldo_centavos').in('booking_id', ids)) : [],
    ids.length ? rpc(db, 'turiva_aluguel_acertos', { p_ids: ids }) : [],
    frotas.length ? ler(db.from('aluguel_bloqueios').select('*').in('frota_id', frotas).gt('fim', new Date().toISOString()).order('inicio')) : [],
  ]);
  const clientes = unicos((reservas || []).map((b) => b.user_id)), pessoas = clientes.length ? await ler(db.from('users').select('id, full_name, phone').in('id', clientes)) : [];
  const B = mapaDe(reservas), P = mapaDe(planos, 'booking_id'), X = mapaDe(baixas, 'booking_id'), U = mapaDe(pessoas), V = mapaDe(modelos), F = mapaDe(frota, 'modelo_id');
  const [escolhe, padrao, sinais] = await sinalLivre(db) ? await Promise.all([escolheSinal(agencia, db), sinalPadraoDe(agencia, db), escolhasDeSinal(agencia, db)]) : [false, null, {}];
  const cidades = regras?.region_id ? [regras.region_id] : eu?.region_ids || [], noCatalogo = (v) => v.is_active && !v.arquivado_em && (!v.regioes?.length || v.regioes.some((r) => cidades.includes(r)));
  const aberta = (b) => b && (b.status_commercial === 'paid' || (b.status_commercial === 'awaiting_payment' && Date.parse(b.payment_deadline_at) > Date.now()));
  const linha = (l) => {
    const b = B.get(l.booking_id), p = P.get(b.id), x = X.get(b.id), pago = b.status_commercial === 'paid', u = U.get(b.user_id), saldo = Number(p?.saldo_centavos || 0) / 100;
    const { codigo, tentativas, tentativa_em, termo, ...r } = l;
    return { ...r, id: b.id, codigo_reserva: b.booking_code, situacao: situacaoAluguel(l, b), veiculo: l.condicoes?.nome || V.get(l.modelo_id)?.nome || 'Veículo', foto: V.get(l.modelo_id)?.fotos?.[0] || null,
      cliente: pago ? { nome: u?.full_name || 'Cliente', phone: u?.phone || null } : null, total: Number(b.total_amount), sinal: p ? Number(p.sinal_centavos) / 100 : null, saldo,
      saldo_recebido: !!x?.recebido_em || (pago && saldo === 0), cancelamento: x?.em_revisao ? 'em_revisao' : null, vence: b.payment_deadline_at };
  };
  return {
    regras: regras || null, sinal: { escolhe, padrao }, bloqueios: bloqueios || [],
    // O catálogo da Turiva, com o que ela marcou. O que ela tem e saiu do catálogo aparece como fora do ar.
    veiculos: (modelos || []).filter((v) => noCatalogo(v) || F.has(v.id)).map((v) => {
      const f = F.get(v.id);
      return { ...modeloPublico(v), no_ar: noCatalogo(v), frota_id: f?.id || null, quantidade: f?.quantidade || 0, ativo: !!f?.is_active, sinal_pct: sinais[`rental:${v.id}`] ?? null };
    }),
    pedidos: (chegando || []).filter((l) => B.has(l.booking_id)).map((l) => ({ ...linha(l), da_loja: novos.get(l.booking_id).da_loja })),
    reservas: (linhas || []).filter((l) => aberta(B.get(l.booking_id))).map(linha),
  };
}

// ── Admin: o catálogo ───────────────────────────────────────────────────────
/** Todos os modelos, com quantas agências têm e quantos ao todo. */
export async function catalogoDoAdmin(db = supabase) {
  const [modelos, frota, termo] = await Promise.all([ler(db.from('aluguel_modelos').select('*').is('arquivado_em', null).order('created_at')), ler(db.from('aluguel_frota').select('modelo_id, operator_id, quantidade').eq('is_active', true)), termoDoAluguel(db)]);
  const bloqueios = await bloqueiosDasAgencias(null, db), liberada = (f) => !bloqueios.get(f.operator_id)?.has('rental');
  const donos = unicos((frota || []).map((f) => f.operator_id)), nomes = mapaDe(donos.length ? await ler(db.from('users').select('id, full_name').in('id', donos)) : []);
  return {
    termo, termo_padrao: TERMO_PADRAO, tipos: TIPOS_ALUGUEL,
    modelos: (modelos || []).map((v) => { const l = (frota || []).filter((f) => f.modelo_id === v.id && liberada(f)); return { ...modeloPublico(v), regioes: v.regioes || [], is_active: v.is_active, unidades: l.reduce((s, f) => s + f.quantidade, 0), agencias: l.map((f) => ({ id: f.operator_id, nome: nomes.get(f.operator_id)?.full_name || 'Agência', quantidade: f.quantidade })) }; }),
  };
}

/** Textos do período, iguais no app e no WhatsApp. */
export const textoDoPeriodo = (r) => `${duracao(r.unidade, r.quantidade)}: ${diaBR(diaLocal(r.inicio))} às ${horaLocal(r.inicio)} até ${diaBR(diaLocal(r.fim))} às ${horaLocal(r.fim)}`;

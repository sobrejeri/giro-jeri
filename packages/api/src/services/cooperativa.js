// Cooperativa: a fila única no banco. As regras estão em lib/filaCooperativa.js; aqui se
// abrem as vagas de cada pedido, se chama um motorista por vez e se contam os prazos.
//
//   vaga      um veículo de um pedido (dois buggies = duas vagas) ou uma cotação
//   chamada   um motorista chamado para uma vaga
//
// `rodar` faz tudo em sequência e pode ser repetido à vontade: roda a cada 20 segundos e
// logo depois de cada pedido novo, aceite ou recusa. Agência comum não passa por aqui.
import { ehAluguel } from '../lib/tipoServico.js';
import { supabase } from '../supabase.js';
import { aceitesDe, contaNaFila, depoisDaFalta, depoisDaRecusa, emMinutos, horaDeDescanso, impedimento, juntarFilas, ms, ocupacao, ordenar, PADRAO, porEscassez, categoriaDe, categorias, mesmaCategoria, pessoal, proximo, vezDe, vezNaPosicao } from '../lib/filaCooperativa.js';
import { hojeJeri } from './bookingExpiry.js';
import { attachServiceDetails } from './serviceDetails.js';
import { itensPedidos } from './frotaDaCotacao.js';

const semTabela = (e) => !!e && ['42P01', 'PGRST205', 'PGRST200'].includes(e.code);
const unicos = (l) => [...new Set((l || []).filter(Boolean))];
const iso = (t = Date.now()) => new Date(t).toISOString();
async function certo(consulta) { const { data, error } = await consulta; if (error) throw error; return data; }
async function emBlocos(ids, ler, n = 100) {
  const l = unicos(ids), linhas = [];
  for (let i = 0; i < l.length; i += n) linhas.push(...(await certo(ler(l.slice(i, i + n))) || []));
  return linhas;
}
const falhou = (onde) => (e) => { console.error('[cooperativa] %s:', onde, e?.message); };

// ── Quem é cooperativa ──────────────────────────────────────────────────────
let cache = { ate: 0, mapa: new Map() };
export const esquecerCooperativas = () => { cache.ate = 0; };
export async function cooperativas(db = supabase) {
  if (Date.now() < cache.ate) return cache.mapa;
  const { data, error } = await db.from('cooperativas').select('*').eq('ativa', true);
  // Sem o SQL, ninguém é cooperativa. Falha passageira: vale o que já se sabia.
  if (error && !semTabela(error)) { cache.ate = Date.now() + 5_000; falhou('leitura')(error); return cache.mapa; }
  cache = { ate: Date.now() + 30_000, mapa: new Map((data || []).map((c) => [c.operator_id, { ...PADRAO, ...c }])) };
  return cache.mapa;
}
export const cooperativaDe = async (operatorId, db = supabase) => (operatorId ? (await cooperativas(db)).get(operatorId) || null : null);

/** A agência passa a ser cooperativa de motoristas ('driver'), de guias ('guide') ou de outra categoria ('outro'). null = volta a ser agência; o cadastro da fila fica guardado. */
export async function ligarCooperativa(operatorId, papel, db = supabase) {
  const { error } = papel ? await db.from('cooperativas').upsert({ operator_id: operatorId, ativa: true, papel, updated_at: iso() }, { onConflict: 'operator_id' })
    : await db.from('cooperativas').update({ ativa: false, updated_at: iso() }).eq('operator_id', operatorId);
  if (semTabela(error)) throw Object.assign(new Error('O banco ainda não tem a cooperativa. Rode o comando no Supabase.'), { status: 503 });
  if (error) throw error;
  esquecerCooperativas();
}
/** O banco já tem as tabelas? */
export async function cooperativaPronta(db = supabase) { const { error } = await db.from('cooperativas').select('operator_id').limit(1); return !error; }

// ── Retrato da fila ─────────────────────────────────────────────────────────
const RESERVA = 'id, booking_code, user_id, operator_id, order_group_id, service_type, service_id, booking_mode, region_id, service_date, service_time, people_count, total_amount, origin_text, destination_text, special_notes, status_commercial, status_operational, created_at, acceptance_expires_at, preferred_operator_id, priority_until';
const COTACAO = 'id, user_id, region_id, service_date, service_time, people_count, special_notes, status, quoted_by_user_id, booking_id, origin_place_name, created_at';
const TIPOS = {
  passeio: { tabela: 'tour_quotes', service_type: 'tour', campos: `${COTACAO}, tour_id, vehicle_type, stops`, servico: 'tour_id' },
  translado: { tabela: 'transfer_quotes', service_type: 'transfer', campos: `${COTACAO}, route_id, destination_place_name`, servico: 'route_id' },
};
const morta = (b) => b.status_operational === 'cancelled' || ['cancelled', 'refunded', 'expired'].includes(b.status_commercial);
const passou = (b, hoje) => String(b.service_date) < hoje;

// A duração fica no translado a que a rota pertence.
async function duracoes(rotas, db) {
  const linhas = await emBlocos(rotas, (l) => db.from('transfer_routes').select('id, transfer_id').in('id', l)).catch(() => []);
  const pais = new Map((await emBlocos(linhas.map((r) => r.transfer_id), (l) => db.from('transfers').select('id, estimated_duration_minutes').in('id', l)).catch(() => [])).map((t) => [t.id, t.estimated_duration_minutes]));
  return new Map(linhas.map((r) => [r.id, pais.get(r.transfer_id)]));
}
// Os dois trechos de uma ida e volta sob cotação são respondidos juntos: Map(cotação → [ids]).
async function trechos(ids, db) {
  if (!ids.length) return new Map();
  try {
    const ler = (coluna) => (l) => db.from('turiva_transfer_quote_group_legs').select('quote_id, group_id, direction').in(coluna, l);
    const todos = await emBlocos((await emBlocos(ids, ler('quote_id'))).map((p) => p.group_id), ler('group_id')), por = new Map();
    for (const p of todos) por.set(p.group_id, [...(por.get(p.group_id) || []), p]);
    return new Map(todos.map((p) => [p.quote_id, por.get(p.group_id).sort((a) => (a.direction === 'ida' ? -1 : 1)).map((x) => x.quote_id)]));
  } catch { return new Map(); }
}

/** Tudo da cooperativa agora: motoristas, filas em ordem, vagas vivas e quem foi chamado. */
export async function lerFila(coop, db = supabase) {
  const op = coop.operator_id, hoje = hojeJeri();
  const { equipeAtiva } = await import('./vendedores.js');
  const [linhas, ms_, vagas, equipe] = await Promise.all([
    certo(db.from('cooperativa_fila').select('*').eq('operator_id', op)), certo(db.from('cooperativa_motoristas').select('*').eq('operator_id', op)),
    certo(db.from('cooperativa_vagas').select('*').eq('operator_id', op).is('encerrada_em', null).order('created_at').order('unidade').limit(1000)), equipeAtiva(op, db)]);
  const ficha = new Map(ms_.map((m) => [m.user_id, m]));
  const motoristas = new Map(equipe.map((p) => [p.id, { ...p, driver_id: p.id, categoria: categoriaDe(ficha.get(p.id), coop).nome, disponivel: ficha.get(p.id)?.disponivel !== false, motivo: ficha.get(p.id)?.motivo || null, desde: ficha.get(p.id)?.desde || null,
    faltas: ficha.get(p.id)?.faltas || 0, agenda: [], segurando: [], chamado_em: [], veiculos: [] }]));
  const deCotacao = (tipo) => vagas.filter((v) => v.tipo === tipo).map((v) => v.ref_id);
  const pares = await trechos(deCotacao('translado'), db);
  const [veiculos, reservas, passeios, translados, chamadas] = await Promise.all([
    emBlocos([...linhas.map((l) => l.vehicle_id), ...vagas.flatMap((v) => [v.vehicle_id, v.driver_vehicle_id])], (l) => db.from('vehicles').select('*').in('id', l)),
    emBlocos(vagas.map((v) => v.booking_id), (l) => db.from('bookings').select(RESERVA).in('id', l)),
    emBlocos(deCotacao('passeio'), (l) => db.from('tour_quotes').select(TIPOS.passeio.campos).in('id', l)),
    emBlocos(deCotacao('translado').flatMap((id) => pares.get(id) || [id]), (l) => db.from('transfer_quotes').select(TIPOS.translado.campos).in('id', l)),
    emBlocos(vagas.map((v) => v.id), (l) => db.from('cooperativa_chamadas').select('*').in('vaga_id', l).order('ordem')),
  ]);
  const V = new Map(veiculos.map((v) => [v.id, v])), B = new Map(reservas.map((b) => [b.id, b])), Q = new Map([...passeios, ...translados].map((q) => [q.id, q]));
  const dura = await duracoes([...reservas.filter((b) => b.service_type === 'transfer').map((b) => b.service_id), ...translados.map((q) => q.route_id)], db);
  const da = new Map();
  for (const c of chamadas) da.set(c.vaga_id, [...(da.get(c.vaga_id) || []), c]);

  for (const v of vagas) {
    const b = v.booking_id && B.get(v.booking_id), qs = b ? [] : (pares.get(v.ref_id) || [v.ref_id]).map((id) => Q.get(id)).filter(Boolean);
    v.reserva = b || null; v.cotacoes = qs; v.chamadas = da.get(v.id) || [];
    const itens = b ? [b] : qs;
    v.quando = itens.map((x) => ocupacao({ service_type: b ? b.service_type : TIPOS[v.tipo].service_type, service_date: x.service_date, service_time: x.service_time, duracao_min: dura.get(b ? b.service_id : x.route_id) }));
    v.pedido = b ? b.order_group_id || b.id : v.ref_id;
    v.regiao = itens[0]?.region_id || null;
    // Quem escolhe o carro no compartilhado é a cooperativa: tem que caber o grupo.
    v.pessoas = v.vehicle_id ? null : Number(itens[0]?.people_count) || null;
    v.carro = b?.booking_mode === 'shared' && b.service_type === 'tour' && v.driver_id ? [v.driver_id, b.service_id, b.service_date, String(b.service_time || '').slice(0, 5)].join('|') : null;
    v.aberta = !v.driver_id;
    const m = motoristas.get(v.driver_id);
    if (b && m && !morta(b) && !v.contada && b.status_operational !== 'completed') {
      if (contaNaFila(b) || !v.liberada_em) m.agenda.push(...v.quando.map((q) => ({ ...q, vaga: v.id })));
      if (!contaNaFila(b) && !v.liberada_em) m.segurando.push(v.pedido);
    }
    if (v.aberta) for (const c of v.chamadas) if (!c.resposta) motoristas.get(c.driver_id)?.chamado_em.push(v.id);
  }
  await comVendasDoCaixa(motoristas, op, hoje, db).catch(falhou('agenda do caixa'));

  // A vez de cada um: a hora da fila ou a do último serviço pago que aceitou nela.
  const pagas = vagas.filter((v) => v.driver_id && !v.contada && contaNaFila(v.reserva)), quando = aceitesDe(pagas), filas = new Map();
  for (const l of linhas) {
    const m = motoristas.get(l.driver_id), veic = V.get(l.vehicle_id);
    if (!m || !veic) continue;
    m.veiculos.push(l.vehicle_id);
    const vez = vezDe(l.vez_em, pagas.filter((v) => v.driver_id === l.driver_id && v.driver_vehicle_id === l.vehicle_id).map((v) => quando.get(v.id)));
    filas.set(l.vehicle_id, [...(filas.get(l.vehicle_id) || []), { m, driver_id: l.driver_id, vehicle_id: l.vehicle_id, veiculo_texto: l.veiculo_texto, recusas: l.recusas, vez, lugares: veic.is_transport === false ? null : veic.seat_capacity }]);
  }
  for (const [id, l] of filas) filas.set(id, ordenar(l));
  return { coop, op, hoje, motoristas, filas, vagas, veiculos: V, linhas };
}

// Venda no balcão com data marcada em que ele mesmo executa também ocupa o dia.
async function comVendasDoCaixa(motoristas, op, hoje, db) {
  if (!motoristas.size) return;
  const movs = await certo(db.from('pdv_movimentos').select('*').eq('operator_id', op).in('seller_id', [...motoristas.keys()]).neq('status', 'cancelled').neq('kind', 'despesa').gte('service_date', hoje).limit(500));
  for (const x of movs) {
    const m = motoristas.get(x.seller_id), nomes = [x.detalhes, ...(Array.isArray(x.items) ? x.items : [])].map((i) => i?.executor?.nome).filter(Boolean);
    if (!nomes.length || nomes.some((n) => String(n).trim().toLowerCase() === String(m.nome).trim().toLowerCase())) m.agenda.push({ data: String(x.service_date), dia: true });
  }
}

/** Quem disputa esta vaga, em ordem. Quem já vai com o carro do mesmo passeio compartilhado vem primeiro. */
function filaDaVaga(e, v) {
  const deles = (v.vehicle_id ? [v.vehicle_id] : v.opcoes).flatMap((id) => e.filas.get(id) || []);
  const fila = (v.vehicle_id ? deles : juntarFilas(deles)).map((l) => ({ ...l.m, ...l }));
  const b = v.reserva;
  if (b?.booking_mode !== 'shared' || b.service_type !== 'tour') return fila;
  const carros = new Map();
  for (const x of e.vagas) if (x.carro && !morta(x.reserva) && x.carro.slice(x.driver_id.length) === `|${b.service_id}|${b.service_date}|${String(b.service_time || '').slice(0, 5)}`) carros.set(x.driver_id, [...(carros.get(x.driver_id) || []), x]);
  const jaVao = [...carros].map(([id, xs]) => {
    const lugares = e.veiculos.get(xs[0].driver_vehicle_id)?.seat_capacity || 0, m = e.motoristas.get(id);
    return m && { ...m, vehicle_id: xs[0].driver_vehicle_id, agenda: [], segurando: [], lugares: lugares - xs.reduce((t, x) => t + (Number(x.reserva.people_count) || 1), 0) };
  }).filter((m) => m?.lugares > 0);
  return [...jaVao, ...fila.filter((m) => !carros.has(m.driver_id))];
}
const alvo = (v) => ({ id: v.id, pedido: v.pedido, regiao: v.regiao, pessoas: v.pessoas, quando: v.quando, chamados: new Set(v.chamadas.map((c) => c.driver_id)) });

// ── Vagas de um pedido ──────────────────────────────────────────────────────
const doTipo = (service_type) => (v) => v.is_transport !== false && (service_type === 'tour' ? v.is_tour_allowed : v.is_transfer_allowed) !== false;
// Cooperativa só de guias não tem veículo: vale quem faz o serviço opcional.
const qualquerUm = (e, service_type) => {
  const ids = [...e.filas.keys()], carros = ids.filter((id) => doTipo(service_type)(e.veiculos.get(id)));
  return carros.length ? carros : ids.filter((id) => e.veiculos.get(id).is_transport === false);
};
const dirige = (e, id) => e.veiculos.get(id)?.is_transport !== false;
const limpo = (t) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();
// Nome escrito à mão, que não está no cadastro de veículos, não conta.
async function pelosNomes(e, itens, db) {
  if (!itens.length) return [];
  e.nomes ||= new Set((await certo(db.from('vehicles').select('name').limit(1000))).map((v) => limpo(v.name)));
  return itens.filter((i) => e.nomes.has(i.nome)).map((i) => ({ ...i, vehicle_id: [...e.filas.keys()].find((id) => limpo(e.veiculos.get(id).name) === i.nome) || null }));
}

// Um item por veículo do pedido que tem fila aqui: [{ vehicle_id } | { opcoes }].
async function unidadesDaReserva(e, b, db) {
  let itens = (await certo(db.from('booking_vehicles').select('vehicle_id, quantity').eq('booking_id', b.id)) || []).map((x) => ({ vehicle_id: x.vehicle_id, quantidade: x.quantity || 1 }));
  if (!itens.length) {
    // Nasceu de uma cotação: o pedido guarda os nomes.
    const t = TIPOS[b.service_type === 'tour' ? 'passeio' : 'translado'];
    const q = await certo(db.from(t.tabela).select(t.campos).eq('booking_id', b.id).maybeSingle());
    itens = q ? await pelosNomes(e, itensPedidos({ ...q, service_type: b.service_type }), db) : [];
  }
  // A primeira vaga é a de quem vai no despacho: o veículo antes do serviço opcional.
  if (itens.length) return itens.sort((a, b) => dirige(e, b.vehicle_id) - dirige(e, a.vehicle_id)).flatMap((i) => (e.filas.has(i.vehicle_id) ? Array.from({ length: Math.min(i.quantidade, 20) }, () => ({ vehicle_id: i.vehicle_id })) : []));
  const { requiredVehiclesByBooking } = await import('./fleet.js');
  const possiveis = (await requiredVehiclesByBooking(db, [b])).get(b.id);
  const opcoes = (possiveis?.length ? possiveis : qualquerUm(e, b.service_type)).filter((id) => e.filas.has(id));
  return opcoes.length ? [{ opcoes }] : [];
}
async function unidadeDaCotacao(e, tipo, q, db) {
  const { service_type } = TIPOS[tipo], itens = await pelosNomes(e, itensPedidos({ ...q, service_type }), db);
  if (itens.length) {
    // Quem dirige responde o valor; só com serviço opcional, quem faz o serviço.
    const com = itens.filter((i) => i.vehicle_id).sort((a, b) => dirige(e, b.vehicle_id) - dirige(e, a.vehicle_id));
    return com[0] ? { vehicle_id: com[0].vehicle_id } : null;
  }
  const opcoes = qualquerUm(e, service_type);
  return opcoes.length ? { opcoes } : null;
}
const abrirVagas = (e, tipo, refId, unidades, db, primeira = {}) => certo(db.from('cooperativa_vagas').upsert(unidades.map((u, i) => ({
  operator_id: e.op, tipo, ref_id: refId, booking_id: tipo === 'reserva' ? refId : null, unidade: i + 1, vehicle_id: u.vehicle_id || null, opcoes: u.opcoes || [], driver_id: null, driver_vehicle_id: null, aceito_em: null, ...(i ? {} : primeira),
})), { onConflict: 'operator_id,tipo,ref_id,unidade', ignoreDuplicates: true }));

// ── Pedidos que a cooperativa pode atender ──────────────────────────────────
// Os mesmos cortes da tela dela. O que não serve é conferido de novo um minuto depois.
const naoServe = new Map(), ESPERA = 10_000;
const pular = (op, id) => (naoServe.get(`${op}|${id}`) || 0) > Date.now();
function descartar(op, ids) { if (naoServe.size > 5000) naoServe.clear(); for (const id of ids) naoServe.set(`${op}|${id}`, Date.now() + 60_000); }

async function podeAtender(op, bs, db) {
  const [{ operatorMayAcceptBookingsInRegions, reservasSemVeiculo }, { servicosDoOperador, soPara }, { reservasDesligadas }, { scopedAgendaRows }] = await Promise.all([
    import('./fleet.js'), import('./prioridadeAgencia.js'), import('./servicoDesligado.js'), import('./sharedTourAgendaRouting.js')]);
  if (!(await operatorMayAcceptBookingsInRegions(db, op, bs))) return false;
  const donas = await soPara(bs, db);
  if (bs.some((b) => donas.has(b.id) && !donas.get(b.id).includes(op))) return false;
  if ((await scopedAgendaRows(db, bs.map((b) => b.id))).size) return false;
  if ((await reservasDesligadas(bs, op, db)).size) return false;
  return !(await reservasSemVeiculo(db, bs, op, await servicosDoOperador(op, bs, db))).size;
}

async function descobrir(e, prontas, db) {
  const { op, coop, hoje } = e, agora = Date.now();
  if (!e.filas.size) return false;
  const { agenciaBloqueada } = await import('./mensalidade.js');
  if (await agenciaBloqueada(op, db).catch(() => false)) return false;
  const { isPrivateOperatorFixture } = await import('./homologationBookings.js');
  // O pedido é gravado em etapas (reserva, depois os veículos): espera ele ficar pronto.
  const pronta = (b) => prontas.has(b.id) || prontas.has(b.order_group_id) || agora - ms(b.created_at) > ESPERA;
  const [abertas, minhas] = await Promise.all([
    certo(db.from('bookings').select(RESERVA).is('operator_id', null).in('status_commercial', ['awaiting_acceptance', 'paid']).in('status_operational', ['new', 'awaiting_dispatch']).gte('service_date', hoje).order('created_at').limit(300)),
    certo(db.from('bookings').select(RESERVA).eq('operator_id', op).in('status_commercial', ['awaiting_acceptance', 'awaiting_payment', 'paid']).in('status_operational', ['new', 'assigned', 'awaiting_dispatch', 'confirmed'])
      .gte('service_date', hoje).gte('created_at', coop.created_at).order('created_at').limit(300))]);
  const serve = (b) => pronta(b) && !pular(op, b.id) && !isPrivateOperatorFixture(b.id) && (b.operator_id || !b.acceptance_expires_at || ms(b.acceptance_expires_at) > agora);
  let lista = [...abertas, ...minhas].filter((b) => !ehAluguel(b) && serve(b)); // aluguel não tem motorista: quem aceita é a conta da cooperativa
  const jaTem = new Set((await emBlocos(lista.map((b) => b.id), (l) => db.from('cooperativa_vagas').select('ref_id').eq('operator_id', op).in('ref_id', l))).map((v) => v.ref_id));
  // Já despachada pela cooperativa: não precisa de fila.
  for (const a of await emBlocos(lista.filter((b) => b.operator_id && !jaTem.has(b.id)).map((b) => b.id), (l) => db.from('operational_assignments').select('booking_id').in('booking_id', l))) jaTem.add(a.booking_id);
  lista = lista.filter((b) => !jaTem.has(b.id));
  let novas = 0;
  const pedidos = new Map();
  for (const b of lista) pedidos.set(b.order_group_id || b.id, [...(pedidos.get(b.order_group_id || b.id) || []), b]);
  for (const bs of pedidos.values()) {
    if (bs.some((b) => !b.operator_id) && !(await podeAtender(op, bs.filter((b) => !b.operator_id), db))) { descartar(op, bs.map((b) => b.id)); continue; }
    for (const b of bs) {
      const unidades = await unidadesDaReserva(e, b, db);
      if (unidades.length) { await abrirVagas(e, 'reserva', b.id, unidades, db); novas += 1; } else descartar(op, [b.id]);
    }
  }
  for (const tipo of Object.keys(TIPOS)) novas += await descobrirCotacoes(e, tipo, pronta, db);
  return novas > 0;
}

async function descobrirCotacoes(e, tipo, pronta, db) {
  const { op, hoje } = e, t = TIPOS[tipo];
  let lista = (await certo(db.from(t.tabela).select(t.campos).eq('status', 'pending_quote').gte('service_date', hoje).order('created_at').limit(300))).filter((q) => pronta(q) && !pular(op, q.id));
  if (!lista.length) return 0;
  const pares = tipo === 'translado' ? await trechos(lista.map((q) => q.id), db) : new Map();
  lista = lista.filter((q) => !pares.has(q.id) || pares.get(q.id)[0] === q.id);
  const jaTem = new Set((await emBlocos(lista.map((q) => q.id), (l) => db.from('cooperativa_vagas').select('ref_id').eq('operator_id', op).in('ref_id', l))).map((v) => v.ref_id));
  lista = lista.filter((q) => !jaTem.has(q.id));
  if (!lista.length) return 0;
  const { pedidosVisiveis } = await import('./lojaPedidos.js');
  let visiveis = await pedidosVisiveis(tipo, lista, { id: op, user_type: 'operator' }, db);
  if (tipo === 'passeio') {
    const donos = new Map((await emBlocos(visiveis.map((q) => q.tour_id), (l) => db.from('tours').select('id, owner_operator_id').in('id', l)).catch(() => [])).map((x) => [x.id, x.owner_operator_id]));
    visiveis = visiveis.filter((q) => !donos.get(q.tour_id) || donos.get(q.tour_id) === op);
  }
  let novas = 0;
  const vejo = new Set(visiveis.map((q) => q.id));
  for (const q of lista) {
    const u = vejo.has(q.id) ? await unidadeDaCotacao(e, tipo, q, db) : null;
    if (u) { await abrirVagas(e, tipo, q.id, [u], db); novas += 1; } else descartar(op, [q.id]);
  }
  return novas;
}

// ── O que mudou desde a última vez ──────────────────────────────────────────
const mudarVaga = (id, campos, db) => certo(db.from('cooperativa_vagas').update(campos).eq('id', id));
const SEM_MOTORISTA = { driver_id: null, driver_vehicle_id: null, aceito_em: null, liberada_em: null, escalado: false };
// Sem outro serviço no mesmo horário (o próprio não conta).
const livreEm = (m, v) => !!m && impedimento({ ...m, disponivel: true, cidades: null, lugares: null, segurando: [], chamado_em: [], agenda: m.agenda.filter((a) => a.vaga !== v.id) }, { ...alvo(v), chamados: null }) !== 'ocupado';

async function arrumar(e, db) {
  const { op, hoje, coop } = e, agora = Date.now();
  const { atribuirReserva } = await import('./vendedores.js');
  let mudou = false;
  const fechar = async (v, campos = {}) => { mudou = true; v.encerrada_em = iso(); await mudarVaga(v.id, { encerrada_em: v.encerrada_em, ...campos }, db); };
  const pagas = e.vagas.filter((v) => v.driver_id && !v.contada && contaNaFila(v.reserva)), quando = aceitesDe(pagas);
  for (const v of e.vagas) {
    const b = v.reserva;
    if (v.tipo !== 'reserva') { await andarCotacao(e, v, fechar, db); continue; }
    if (!b || morta(b)) { await fechar(v); continue; }
    if (b.operator_id && b.operator_id !== op) { if (v.driver_id) avisar(v.driver_id, 'Outra agência atendeu', 'O pedido foi aceito por outra agência antes de completar a equipe. Você continua no seu lugar da fila.'); await fechar(v); continue; }
    if (!b.operator_id && b.acceptance_expires_at && ms(b.acceptance_expires_at) < agora) { await fechar(v); continue; }
    if (passou(b, hoje)) {
      // O dia passou: a vez fica gravada na fila e a vaga sai da conta.
      if (quando.has(v.id) && !v.contada) await gravarVez(e, v.driver_id, v.driver_vehicle_id, quando.get(v.id), db);
      await fechar(v, { contada: true });
      continue;
    }
    if (!v.driver_id) continue;
    if (!e.motoristas.has(v.driver_id)) { mudou = true; await mudarVaga(v.id, SEM_MOTORISTA, db); continue; }
    const irmas = e.vagas.filter((x) => x.pedido === v.pedido && x.aceito_em), desde = Math.max(...irmas.map((x) => ms(x.aceito_em)));
    if (!contaNaFila(b) && !v.liberada_em && agora - desde > coop.minutos_pagamento * 60_000) {
      mudou = true;
      if (b.operator_id === op) {
        await mudarVaga(v.id, { liberada_em: iso() }, db);
        avisar(v.driver_id, 'Você voltou a receber pedidos', `O cliente ainda não pagou a reserva ${b.booking_code}. Você continua no seu lugar da fila; se ele pagar e você estiver livre, o serviço é seu.`, b.id);
      } else {
        await mudarVaga(v.id, SEM_MOTORISTA, db);
        await certo(db.from('cooperativa_chamadas').update({ resposta: 'sem_resposta' }).eq('vaga_id', v.id).eq('driver_id', v.driver_id));
        avisar(v.driver_id, 'Você voltou a receber pedidos', 'Faltou gente para completar o pedido que você aceitou. Você continua no seu lugar da fila.');
      }
    } else if (contaNaFila(b) && v.liberada_em) {
      // Pagou depois do prazo: segue com ele se ainda estiver livre; senão, a fila chama outro.
      mudou = true;
      if (livreEm(e.motoristas.get(v.driver_id), v)) await mudarVaga(v.id, { liberada_em: null }, db);
      else { await mudarVaga(v.id, SEM_MOTORISTA, db); if (v.unidade === 1) await atribuirReserva(b, null, db); }
    }
  }
  return mudou;
}
const gravarVez = (e, driver, veiculo, vez, db) => {
  const l = e.linhas.find((x) => x.driver_id === driver && x.vehicle_id === veiculo);
  return l && vez > ms(l.vez_em) ? certo(db.from('cooperativa_fila').update({ vez_em: iso(vez) }).eq('driver_id', driver).eq('vehicle_id', veiculo)) : null;
};

// Cotação: o cliente aceitou → vira vaga de reserva, com quem mandou o valor.
async function andarCotacao(e, v, fechar, db) {
  const { atribuirReserva } = await import('./vendedores.js');
  const qs = v.cotacoes;
  if (!qs.length) return fechar(v);
  const deFora = qs.some((q) => q.quoted_by_user_id && q.quoted_by_user_id !== e.op), respondida = qs.every((q) => q.status !== 'pending_quote');
  if (deFora || (!v.driver_id && (respondida || qs.some((q) => passou(q, e.hoje))))) return fechar(v);
  if (!v.driver_id) return null;
  let espera = false;
  for (const q of qs) {
    if (!q.booking_id) { if (['quoted', 'accepted', 'pending_quote'].includes(q.status) && !passou(q, e.hoje)) espera = true; continue; }
    if (e.vagas.some((x) => x.booking_id === q.booking_id)) continue;
    const b = await certo(db.from('bookings').select(RESERVA).eq('id', q.booking_id).maybeSingle());
    if (!b || morta(b)) continue;
    const unidades = await unidadesDaReserva(e, b, db), meu = e.filas.get(v.driver_vehicle_id)?.some((l) => l.driver_id === v.driver_id) ? v.driver_vehicle_id : v.vehicle_id;
    const i = Math.max(0, unidades.findIndex((u) => u.vehicle_id === meu)), m = e.motoristas.get(v.driver_id);
    const ordem = unidades.length ? [unidades[i], ...unidades.filter((_, n) => n !== i)] : [{ vehicle_id: meu }];
    const doPedido = { ...v, quando: [ocupacao({ service_type: b.service_type, service_date: b.service_date, service_time: b.service_time })] };
    // Pegou outro serviço nesse horário enquanto o cliente decidia: a fila chama outro pelo mesmo valor.
    const livre = m && livreEm(m, doPedido);
    await abrirVagas(e, 'reserva', b.id, ordem, db, livre ? { driver_id: v.driver_id, driver_vehicle_id: meu, aceito_em: b.created_at } : {});
    if (!livre) await atribuirReserva(b, null, db);
  }
  return espera ? null : fechar(v);
}

// Passou o prazo sem resposta. A vaga continua aberta para a pessoa: quem voltar a tempo ainda pode aceitar.
async function semResposta(e, db) {
  const agora = Date.now();
  let mudou = false;
  for (const v of e.vagas) if (v.aberta && !v.encerrada_em) for (const c of v.chamadas) {
    if (c.resposta || ms(c.vence_em) > agora) continue;
    const [linha] = await certo(db.from('cooperativa_chamadas').update({ resposta: 'sem_resposta' }).eq('vaga_id', v.id).eq('driver_id', c.driver_id).is('resposta', null).select('vaga_id')) || [];
    if (!linha) continue;
    mudou = true;
    const m = e.motoristas.get(c.driver_id);
    if (!m || horaDeDescanso(ms(c.vence_em))) continue;
    const { faltas, parar } = depoisDaFalta(m.faltas, e.coop.faltas_max);
    m.faltas = faltas;
    await gravarMotorista(e.op, c.driver_id, { faltas, ...(parar ? { disponivel: false, motivo: 'sem_resposta', desde: iso() } : {}) }, db);
    if (parar) avisar(c.driver_id, 'Você ficou indisponível', `Foram ${e.coop.faltas_max} pedidos seguidos sem resposta. O seu lugar na fila está guardado: quando voltar, toque em Disponível.`);
  }
  return mudou;
}
export const gravarMotorista = (op, id, campos, db = supabase) => certo(db.from('cooperativa_motoristas').upsert({ user_id: id, operator_id: op, ...campos, updated_at: iso() }, { onConflict: 'user_id' }));

// ── Chamar ──────────────────────────────────────────────────────────────────
async function chamarPara(e, v, db) {
  const agora = Date.now();
  if (v.chamadas.some((c) => !c.resposta && ms(c.vence_em) > agora)) return;
  const { pessoa, esperar } = proximo(filaDaVaga(e, v), alvo(v));
  if (!pessoa) {
    if (esperar || v.avisada_em) return;
    await mudarVaga(v.id, { avisada_em: iso() }, db);
    avisarFalta(e, v);
    return;
  }
  const c = { vaga_id: v.id, driver_id: pessoa.driver_id, vehicle_id: pessoa.vehicle_id, ordem: v.chamadas.length + 1, chamado_em: iso(agora), vence_em: iso(agora + e.coop.minutos_aceite * 60_000) };
  const { error } = await db.from('cooperativa_chamadas').insert(c);
  if (error) { if (error.code === '23505') return; throw error; }
  v.chamadas.push(c); e.motoristas.get(pessoa.driver_id).chamado_em.push(v.id);
  avisarChamada(e, v, pessoa).catch(falhou('aviso da vez'));
}

// Uma cooperativa por vez, na ordem de chegada: aceite, recusa e chamada não se cruzam.
const trilhos = new Map();
export function naVez(op, fn) {
  const r = (trilhos.get(op) || Promise.resolve()).catch(() => {}).then(fn);
  trilhos.set(op, r.catch(() => {}));
  return r;
}
export const rodar = (op, prontas = [], db = supabase) => naVez(op, async () => {
  const coop = await cooperativaDe(op, db);
  if (!coop) return;
  let e = await lerFila(coop, db);
  const reler = async (mudou) => { if (mudou) e = await lerFila(coop, db); };
  await reler(await arrumar(e, db));
  await reler(await semResposta(e, db));
  await reler(await descobrir(e, new Set(prontas), db));
  for (const v of porEscassez(e.vagas.filter((x) => x.aberta && !x.encerrada_em), (x) => { const a = alvo(x); return filaDaVaga(e, x).filter((m) => [null, 'chamado'].includes(impedimento(m, a))).length; })) await chamarPara(e, v, db);
});
/** Algo aconteceu com estas agências: passa a fila já, sem segurar quem chamou. */
export function acordar(ops, prontas = []) {
  for (const op of unicos([ops].flat())) cooperativaDe(op).then((c) => c && rodar(op, prontas)).catch(falhou('fila'));
}
export async function rodarTodas(db = supabase) {
  for (const op of (await cooperativas(db)).keys()) await rodar(op, [], db).catch(falhou(`fila de ${op}`));
}

// ── Avisos ──────────────────────────────────────────────────────────────────
function avisar(userId, title, body, bookingId = null, templateKey = 'fila', pedidoId = null) {
  const url = pedidoId ? `reservas?pedido=${encodeURIComponent(pedidoId)}` : null;
  import('./notify.js').then((n) => n.notifyUser({ userId, bookingId, templateKey, title, body, onlyApps: ['operador'], url })).catch(falhou('aviso'));
}
const nomeVeiculo = (e, id) => e.veiculos.get(id)?.name || 'veículo';
async function avisarChamada(e, v, pessoa) {
  const { chamarMotorista } = await import('./whatsapp.js');
  const irmas = v.reserva ? e.vagas.filter((x) => x.booking_id === v.booking_id) : [v];
  const veiculo = nomeVeiculo(e, pessoa.vehicle_id) + (irmas.length > 1 ? ` (${irmas.indexOf(v) + 1} de ${irmas.length} vagas)` : '');
  const prazo = emMinutos(e.coop.minutos_aceite);
  avisar(pessoa.driver_id, v.reserva ? 'É a sua vez 🔔' : 'É a sua vez: cotação 🔔', `${v.reserva ? 'Aceite' : 'Envie o valor'} em ${prazo}. Depois, o pedido também vai para o próximo da fila. Veículo: ${veiculo}.`, v.booking_id, 'fila_chamada', v.ref_id);
  await chamarMotorista(supabase, { phone: pessoa.phone, prazo, veiculo, emoji: dirige(e, pessoa.vehicle_id) ? '🚘' : '🧭', reserva: v.reserva, tipo: v.tipo, cotacoes: v.cotacoes });
}
function avisarFalta(e, v) {
  const b = v.reserva, veiculo = v.vehicle_id ? nomeVeiculo(e, v.vehicle_id) : 'este pedido';
  import('./notify.js').then((n) => n.notifyUser({ userId: e.op, bookingId: v.booking_id, templateKey: 'fila_vazia', title: `Nenhum ${pessoal(e.coop.papel).um} aceitou ainda`,
    body: `${b ? `Reserva ${b.booking_code}` : 'Cotação'}, ${veiculo}: a fila chegou ao fim. Quem foi chamado ainda pode aceitar. Abra a Fila para acompanhar ou escalar alguém.`, onlyApps: ['operador'] })).catch(falhou('aviso'));
}

// ── Resposta do motorista ───────────────────────────────────────────────────
/** Fica com a vaga. false = alguém aceitou antes. */
export async function tomar(op, v, driverId, vehicleId, db = supabase, extra = {}) {
  const [linha] = await certo(db.from('cooperativa_vagas').update({ driver_id: driverId, driver_vehicle_id: vehicleId, aceito_em: iso(), liberada_em: null, ...extra }).eq('id', v.id).is('driver_id', null).is('encerrada_em', null).select('id')) || [];
  if (!linha) return false;
  await certo(db.from('cooperativa_chamadas').update({ resposta: 'aceitou', respondida_em: iso() }).eq('vaga_id', v.id).eq('driver_id', driverId));
  await gravarMotorista(op, driverId, { faltas: 0, disponivel: true, motivo: null, desde: null }, db);
  await certo(db.from('cooperativa_fila').update({ recusas: 0 }).eq('driver_id', driverId).eq('vehicle_id', vehicleId));
  return true;
}
/** O aceite não foi em frente (outra agência chegou antes): a vaga reabre para a mesma pessoa. */
export async function largar(v, driverId, db = supabase) {
  await certo(db.from('cooperativa_vagas').update(SEM_MOTORISTA).eq('id', v.id).eq('driver_id', driverId));
  await certo(db.from('cooperativa_chamadas').update({ resposta: 'sem_resposta', respondida_em: null }).eq('vaga_id', v.id).eq('driver_id', driverId));
}
export async function recusar(op, vagaId, driverId, db = supabase) {
  const coop = await cooperativaDe(op, db);
  const c = await certo(db.from('cooperativa_chamadas').select('vehicle_id, resposta').eq('vaga_id', vagaId).eq('driver_id', driverId).maybeSingle());
  if (!c || ['aceitou', 'recusou'].includes(c.resposta)) return null;
  await certo(db.from('cooperativa_chamadas').update({ resposta: 'recusou', respondida_em: iso() }).eq('vaga_id', vagaId).eq('driver_id', driverId));
  const [l] = await certo(db.from('cooperativa_fila').select('recusas').eq('driver_id', driverId).eq('vehicle_id', c.vehicle_id)) || [];
  const { recusas, final } = depoisDaRecusa(l?.recusas, coop.recusas_max);
  if (l) await certo(db.from('cooperativa_fila').update({ recusas, ...(final ? { vez_em: iso() } : {}) }).eq('driver_id', driverId).eq('vehicle_id', c.vehicle_id));
  await gravarMotorista(op, driverId, { faltas: 0 }, db);
  return { recusas, final, max: coop.recusas_max };
}

// ── A cooperativa mexe na fila ──────────────────────────────────────────────
/** Escolhe quem faz uma vaga (ou devolve a vaga para a fila, com `driverId` nulo). */
export async function escalar(op, vagaId, driverId, db = supabase) {
  const e = await lerFila(await cooperativaDe(op, db), db), v = e.vagas.find((x) => x.id === vagaId && !x.encerrada_em), m = e.motoristas.get(driverId);
  const recusa = (msg) => Object.assign(new Error(msg), { status: 409 });
  if (!v) throw recusa('Este serviço já saiu da fila. Atualize a tela.');
  if (!v.reserva) throw recusa('Na cotação, quem está na vez envia o valor. A cooperativa também pode responder em Operações.');
  if (v.reserva.operator_id !== op) throw recusa('Aceite o pedido em Operações antes de escalar alguém.');
  if (driverId && !m) throw recusa(`${pessoal(e.coop.papel).Um} sem acesso ativo.`);
  if (driverId === v.driver_id) return { v, m };
  if (v.driver_id && ['en_route', 'in_progress', 'completed'].includes(v.reserva.status_operational)) throw recusa('O serviço já começou.');
  if (m && !livreEm(m, v)) throw recusa(`${m.nome} já tem um serviço nesta data.`);
  const veiculo = driverId && ([v.vehicle_id, ...v.opcoes].filter(Boolean).find((id) => m.veiculos.includes(id)) || v.vehicle_id || m.veiculos[0] || null);
  await mudarVaga(v.id, driverId ? { driver_id: driverId, driver_vehicle_id: veiculo, aceito_em: iso(), liberada_em: null, escalado: true, contada: false } : SEM_MOTORISTA, db);
  // Quem saiu não é chamado de novo para o mesmo serviço.
  if (v.driver_id) await certo(db.from('cooperativa_chamadas').update({ resposta: 'recusou' }).eq('vaga_id', v.id).eq('driver_id', v.driver_id));
  if (v.unidade === 1) await (await import('./vendedores.js')).atribuirReserva(v.reserva, driverId, db);
  const quando = String(v.reserva.service_date).split('-').reverse().slice(0, 2).join('/');
  if (driverId) avisar(driverId, 'A cooperativa escalou você', `Reserva ${v.reserva.booking_code}, dia ${quando}. Abra Operações para ver os detalhes.`, v.booking_id);
  if (v.driver_id && e.motoristas.has(v.driver_id)) avisar(v.driver_id, 'Serviço passado adiante', `A cooperativa tirou de você a reserva ${v.reserva.booking_code}, dia ${quando}.`);
  return { v, m };
}
/** A vaga principal de uma reserva acompanha a troca feita em Operações. */
export async function vagaPrincipal(op, bookingId, db = supabase) {
  if (!(await cooperativaDe(op, db))) return null;
  return (await certo(db.from('cooperativa_vagas').select('id').eq('operator_id', op).eq('booking_id', bookingId).is('encerrada_em', null).order('unidade').limit(1)))?.[0] || null;
}
/** Põe a pessoa na posição (1 = primeira). Devolve { de, para }. */
export async function reordenar(op, vehicleId, driverId, posicao, db = supabase) {
  const e = await lerFila(await cooperativaDe(op, db), db), fila = e.filas.get(vehicleId) || [], eu = fila.find((l) => l.driver_id === driverId);
  if (!eu) throw Object.assign(new Error('Esta pessoa não está nesta fila.'), { status: 404 });
  const outros = fila.filter((l) => l !== eu), i = Math.min(Math.max(posicao, 1), fila.length) - 1;
  if (i === eu.posicao - 1) return { de: eu.posicao, para: eu.posicao, motorista: eu.m };
  const vez = vezNaPosicao(outros.map((l) => l.vez), i);
  const gravar = async (id, t) => {
    await certo(db.from('cooperativa_vagas').update({ contada: true }).eq('operator_id', op).eq('driver_id', id).eq('driver_vehicle_id', vehicleId).eq('contada', false).in('id', e.vagas.filter((v) => v.driver_id === id && contaNaFila(v.reserva)).map((v) => v.id)));
    await certo(db.from('cooperativa_fila').update({ vez_em: iso(t) }).eq('driver_id', id).eq('vehicle_id', vehicleId));
  };
  if (vez !== null) await gravar(driverId, vez);
  else { // Os vizinhos entraram no mesmo instante: grava a ordem inteira.
    const ordem = [...outros.slice(0, i), eu, ...outros.slice(i)], base = Math.min(...fila.map((l) => l.vez));
    for (const [n, l] of ordem.entries()) await gravar(l.driver_id, base + n * 1000);
  }
  return { de: eu.posicao, para: i + 1, motorista: eu.m };
}

// ── Veículos e Pix de cada motorista ────────────────────────────────────────
/** Map(motorista → { veiculos: [{ id, texto }], pix_key, pix_key_type, disponivel }). */
export async function cadastroDosMotoristas(op, db = supabase) {
  const [linhas, ficha] = await Promise.all([certo(db.from('cooperativa_fila').select('driver_id, vehicle_id, veiculo_texto').eq('operator_id', op)), certo(db.from('cooperativa_motoristas').select('*').eq('operator_id', op))]);
  const por = new Map(), de = (id) => { if (!por.has(id)) por.set(id, { veiculos: [], categoria: null, com_veiculo: false, pix_key: null, pix_key_type: null, disponivel: true }); return por.get(id); };
  for (const m of ficha) Object.assign(de(m.user_id), { categoria: m.categoria || null, com_veiculo: m.com_veiculo === true, pix_key: m.pix_key, pix_key_type: m.pix_key_type, disponivel: m.disponivel, motivo: m.motivo });
  for (const l of linhas) de(l.driver_id).veiculos.push({ id: l.vehicle_id, texto: l.veiculo_texto || '' });
  return por;
}
/** Grava em quais filas a pessoa está. Quem já estava mantém o lugar; fila nova começa no final. */
export async function gravarVeiculos(op, driverId, veiculos, db = supabase) {
  const antes = await certo(db.from('cooperativa_fila').select('vehicle_id').eq('driver_id', driverId)), ficam = new Set(veiculos.map((v) => v.id));
  const saem = antes.filter((l) => !ficam.has(l.vehicle_id)).map((l) => l.vehicle_id);
  if (saem.length) await certo(db.from('cooperativa_fila').delete().eq('driver_id', driverId).in('vehicle_id', saem));
  if (veiculos.length) await certo(db.from('cooperativa_fila').upsert(veiculos.map((v) => ({ driver_id: driverId, vehicle_id: v.id, operator_id: op, veiculo_texto: v.texto || null })), { onConflict: 'driver_id,vehicle_id' }));
}
/**
 * Quem executa, já com os dados do cadastro, para o despacho sair pronto. Para a
 * cooperativa, todos; para o motorista, ele mesmo.
 */
export async function executoresDaFila(op, euId = null, db = supabase) {
  const coop = await cooperativaDe(op, db);
  if (!coop) return [];
  const { equipeAtiva } = await import('./vendedores.js');
  const equipe = (await equipeAtiva(op, db)).filter((m) => !euId || m.id === euId), ficha = await cadastroDosMotoristas(op, db);
  const docs = new Map((await emBlocos(equipe.map((m) => m.id), (l) => db.from('users').select('id, document_number').in('id', l))).map((u) => [u.id, u.document_number]));
  return equipe.map((m) => ({ id: m.id, name: m.nome, phone: m.phone || '', document: docs.get(m.id) || '', pix_key: ficha.get(m.id)?.pix_key || '', pix_key_type: ficha.get(m.id)?.pix_key_type || '',
    motorista: true, ...((c) => ({ papel: c.papel, categoria: c.nome, titulo: c.titulo }))(categoriaDe(ficha.get(m.id), coop)), eu: m.id === euId, veiculos: Object.fromEntries((ficha.get(m.id)?.veiculos || []).map((v) => [v.id, v.texto])) }));
}
/** Quem da cooperativa é o executor do despacho (nome e telefone). undefined = não é cooperativa; null = pessoa de fora. */
export async function pessoaDaFila(op, { driver_name: nome, driver_phone: fone }, db = supabase) {
  if (!(await cooperativaDe(op, db))) return undefined;
  const so = (t) => String(t || '').replace(/\D/g, '').slice(-8), chave = (t) => String(t || '').trim().toLowerCase();
  return (await executoresDaFila(op, null, db)).find((m) => chave(m.name) === chave(nome) && (!so(fone) || so(m.phone) === so(fone))) || null;
}
/** Os veículos e serviços opcionais com que a cooperativa trabalha, para escolher no cadastro. */
export async function frotaDaCooperativa(op, db = supabase) {
  const { leitorDaFrota } = await import('./frotaDaCotacao.js');
  const [veiculos, trabalha] = await Promise.all([certo(db.from('vehicles').select('*').eq('is_active', true).order('display_order').limit(500)), leitorDaFrota([op], db)]);
  return veiculos.filter((v) => (!v.owner_operator_id || v.owner_operator_id === op) && trabalha(op, v)).map((v) => ({ id: v.id, nome: v.name, imagem: v.image_url || null, lugares: v.seat_capacity, opcional: v.is_transport === false }));
}

// ── Para as telas ───────────────────────────────────────────────────────────
const hora = (t) => (t ? String(t).slice(0, 5) : null);
async function servicos(vagas, db) {
  const bs = await attachServiceDetails(db, unicos(vagas.map((v) => v.reserva))).catch(() => vagas.map((v) => v.reserva)), nome = new Map(bs.filter(Boolean).map((b) => [b.id, b.service_name]));
  const tours = new Map((await emBlocos(vagas.flatMap((v) => v.cotacoes.map((q) => q.tour_id)), (l) => db.from('tours').select('id, name').in('id', l)).catch(() => [])).map((t) => [t.id, t.name]));
  return (v) => {
    const b = v.reserva, q = v.cotacoes[0], trajeto = b ? [b.origin_text, b.destination_text].filter(Boolean).join(' → ') : [q?.origin_place_name, q?.destination_place_name].filter(Boolean).join(' → ');
    const x = b || q || {}, passeio = (b ? b.service_type : TIPOS[v.tipo]?.service_type) === 'tour';
    return { servico: passeio ? (b ? nome.get(b.id) : tours.get(q?.tour_id)) || 'Passeio personalizado' : trajeto || 'Translado', passeio, data: x.service_date || null, hora: hora(x.service_time), pessoas: x.people_count || null,
      ...(v.cotacoes.length > 1 ? { volta: { data: v.cotacoes[1].service_date, hora: hora(v.cotacoes[1].service_time) } } : {}) };
  };
}
const POR_QUE = { indisponivel: 'indisponivel', ocupado: 'ocupado', segurando: 'aguardando', chamado: 'chamado' };
/** A tela Fila: `euId` é o motorista; sem ele, é a cooperativa. */
export async function telaDaFila(op, euId = null, db = supabase) {
  const coop = await cooperativaDe(op, db), e = await lerFila(coop, db), nome = (id) => e.motoristas.get(id)?.nome || null;
  const de = await servicos(e.vagas, db), hojeTodo = [{ data: e.hoje, dia: true }];
  const situacao = (m) => POR_QUE[impedimento({ ...m, cidades: null, lugares: null }, { id: null, pedido: null, quando: hojeTodo })] || 'livre';
  const filas = [...e.filas].map(([id, l]) => ({ id, nome: nomeVeiculo(e, id), imagem: e.veiculos.get(id).image_url || null, opcional: e.veiculos.get(id).is_transport === false, ordem: e.veiculos.get(id).display_order || 0,
    motoristas: l.map((x) => ({ id: x.driver_id, nome: x.m.nome, foto: x.m.foto || null, posicao: x.posicao, veiculo: x.veiculo_texto || null, categoria: x.m.categoria, situacao: situacao(x.m), motivo: x.m.disponivel ? null : x.m.motivo, eu: x.driver_id === euId })) }))
    .sort((a, b) => a.opcional - b.opcional || a.ordem - b.ordem || a.nome.localeCompare(b.nome));
  const base = (v) => ({ id: v.id, tipo: v.tipo, ref_id: v.ref_id, reserva_id: v.booking_id || null, codigo: v.reserva?.booking_code || null, veiculo: v.vehicle_id || v.driver_vehicle_id ? nomeVeiculo(e, v.driver_vehicle_id || v.vehicle_id) : null, ...de(v) });
  const vivas = e.vagas.filter((v) => !v.encerrada_em && (v.reserva ? !morta(v.reserva) : v.cotacoes.length));
  const minhaVez = (v) => v.chamadas.find((c) => c.driver_id === euId);
  const chamando = vivas.filter((v) => v.aberta).map((v) => {
    const agora = v.chamadas.filter((c) => !c.resposta).at(-1), minha = euId && minhaVez(v);
    return { ...base(v), chamando: agora ? { nome: nome(agora.driver_id), vence_em: agora.vence_em, eu: agora.driver_id === euId } : null, chamados: v.chamadas.map((c) => ({ id: c.driver_id, nome: nome(c.driver_id), resposta: c.resposta || 'esperando', em: c.chamado_em })),
      posso_aceitar: !!minha && minha.resposta !== 'recusou', aceito_pela_cooperativa: v.reserva?.operator_id === op };
  });
  const placa = (v) => e.linhas.find((l) => l.driver_id === v.driver_id && l.vehicle_id === v.driver_vehicle_id)?.veiculo_texto || null;
  const marcados = vivas.filter((v) => v.driver_id && v.reserva && v.reserva.status_operational !== 'completed').map((v) => ({ ...base(v), unidade: v.unidade, placa: placa(v), motorista: { id: v.driver_id, nome: nome(v.driver_id), foto: e.motoristas.get(v.driver_id)?.foto || null },
    eu: v.driver_id === euId, pago: contaNaFila(v.reserva), situacao: contaNaFila(v.reserva) ? (['en_route', 'in_progress'].includes(v.reserva.status_operational) ? 'andamento' : 'agendado') : v.reserva.operator_id === op ? 'pagamento' : 'completando', escalado: v.escalado }))
    .sort((a, b) => `${a.data}${a.hora}`.localeCompare(`${b.data}${b.hora}`));
  const eu = e.motoristas.get(euId);
  return { papel: coop.papel, regras: { minutos_aceite: coop.minutos_aceite, minutos_pagamento: coop.minutos_pagamento, recusas_max: coop.recusas_max, faltas_max: coop.faltas_max }, agora: iso(),
    eu: eu ? { id: eu.id, disponivel: eu.disponivel, motivo: eu.motivo, situacao: situacao(eu) } : null, filas, chamando, marcados };
}

/**
 * Pedidos novos (reservas ou cotações) com a situação na fila. O motorista fica só com os
 * que chegaram na vez dele; a cooperativa vê todos, com quem está sendo chamado.
 */
export async function comFila(req, lista, { tipo = 'reserva', id = (x) => x.id, soMeus = true } = {}, db = supabase) {
  const coop = lista.length ? await cooperativaDe(req.vendedor?.operator_id || req.user?.id, db) : null;
  if (!coop) return lista;
  const eu = req.vendedor?.id, pares = tipo === 'translado' ? await trechos(lista.map(id), db) : new Map(), chave = (x) => pares.get(id(x))?.[0] || id(x);
  const vagas = await emBlocos(lista.map(chave), (l) => db.from('cooperativa_vagas').select('*').eq('operator_id', coop.operator_id).eq('tipo', tipo).in('ref_id', l).is('encerrada_em', null).order('unidade'));
  if (!vagas.length) return eu && soMeus ? [] : lista;
  const chamadas = await emBlocos(vagas.map((v) => v.id), (l) => db.from('cooperativa_chamadas').select('*').in('vaga_id', l).order('ordem'));
  const { nomesDe } = await import('./vendedores.js');
  const [nomes, veics] = await Promise.all([nomesDe([...chamadas.map((c) => c.driver_id), ...vagas.map((v) => v.driver_id)], db), emBlocos(vagas.map((v) => v.vehicle_id), (l) => db.from('vehicles').select('id, name').in('id', l))]);
  const veiculo = new Map(veics.map((v) => [v.id, v.name])), por = new Map();
  for (const v of vagas) por.set(v.ref_id, [...(por.get(v.ref_id) || []), { ...v, chamadas: chamadas.filter((c) => c.vaga_id === v.id) }]);
  const comInfo = lista.map((x) => {
    const vs = por.get(chave(x));
    if (!vs) return { x, meu: false };
    const abertas = vs.filter((v) => !v.driver_id), minha = eu && abertas.find((v) => v.chamadas.some((c) => c.driver_id === eu && c.resposta !== 'recusou')), garantida = eu && vs.some((v) => v.driver_id === eu);
    const ativa = (minha || abertas.find((v) => v.chamadas.some((c) => !c.resposta)) || {}).chamadas?.filter((c) => (minha ? c.driver_id === eu : !c.resposta)).at(-1);
    return { x, meu: !!(minha || garantida), fila: { vaga_id: (minha || abertas[0] || vs[0]).id, faltam: abertas.length, vagas: vs.length, motoristas: vs.filter((v) => v.driver_id).map((v) => ({ ...nomes.get(v.driver_id), veiculo: veiculo.get(v.vehicle_id) || null })),
      chamando: ativa && !eu ? { nome: nomes.get(ativa.driver_id)?.nome || null, vence_em: ativa.vence_em } : null, chamados: vs.reduce((t, v) => t + v.chamadas.length, 0),
      ...(minha ? { minha: true, vence_em: ativa && !ativa.resposta ? ativa.vence_em : null, veiculo: veiculo.get(minha.vehicle_id) || null } : garantida ? { garantida: true } : {}) } };
  });
  if (!eu || !soMeus) return comInfo.map(({ x, fila }) => (fila ? { ...x, fila } : x));
  // O pedido com vários serviços aparece inteiro para quem foi chamado em um deles.
  const pedido = (x) => x.order_group_id || chave(x), meus = new Set(comInfo.filter((i) => i.meu).map((i) => pedido(i.x)));
  return comInfo.filter((i) => meus.has(pedido(i.x))).map(({ x, fila }) => (fila ? { ...x, fila } : x));
}

/** Cotações: só as que ainda esperam o valor passam pela fila; as respondidas já são de quem respondeu. */
export async function cotacoesNaFila(req, tipo, lista, db = supabase) {
  const espera = (q) => !q.status || q.status === 'pending_quote', novas = lista.filter(espera);
  if (!novas.length || !(await cooperativaDe(req.vendedor?.operator_id || req.user?.id, db))) return lista;
  const por = new Map((await comFila(req, novas, { tipo }, db)).map((q) => [q.id, q]));
  return lista.filter((q) => !espera(q) || por.has(q.id)).map((q) => por.get(q.id) || q);
}

/** A categoria de alguém da cooperativa ('Motorista', 'Guia'...). null = não é de cooperativa. */
export async function categoriaDaPessoa(op, id, db = supabase) {
  const coop = await cooperativaDe(op, db);
  if (!coop) return null;
  const { data } = await db.from('cooperativa_motoristas').select('categoria, com_veiculo').eq('user_id', id).maybeSingle();
  return categoriaDe(data, coop).nome;
}
/** As categorias para escolher no cadastro. */
export async function categoriasDaCooperativa(op, db = supabase) {
  const { equipeAtiva } = await import('./vendedores.js');
  const [ficha, equipe] = await Promise.all([certo(db.from('cooperativa_motoristas').select('user_id, categoria, com_veiculo').eq('operator_id', op).order('created_at')), equipeAtiva(op, db)]);
  const ativos = new Set(equipe.map((m) => m.id));
  return categorias(ficha.filter((f) => ativos.has(f.user_id)));
}
/** O que gravar para a categoria escolhida: escrita igual a uma que já existe, vale a que existe. */
export async function categoriaParaGravar(op, { categoria, com_veiculo }, db = supabase) {
  const igual = categoria && (await categoriasDaCooperativa(op, db)).find((c) => mesmaCategoria(c.nome, categoria));
  return { categoria: igual?.nome || categoria || null, com_veiculo: com_veiculo ?? igual?.com_veiculo ?? false };
}

/** As pessoas que têm uma vaga nesta reserva. */
export async function motoristasDaReserva(bookingId, db = supabase) {
  if (!(await cooperativas(db)).size) return [];
  return unicos((await certo(db.from('cooperativa_vagas').select('driver_id').eq('booking_id', bookingId).not('driver_id', 'is', null)) || []).map((v) => v.driver_id));
}
/** Quem mais vai nesta reserva, fora a pessoa do despacho: [{ nome, phone }]. */
export async function colegasNoServico(bookingId, foneDoDespacho, db = supabase) {
  const ids = await motoristasDaReserva(bookingId, db), fim = (t) => String(t || '').replace(/\D/g, '').slice(-8);
  if (ids.length < 2) return [];
  return (await certo(db.from('users').select('full_name, phone').in('id', ids))).filter((u) => u.phone && fim(u.phone) !== fim(foneDoDespacho)).map((u) => ({ nome: u.full_name, phone: u.phone }));
}
/** Das reservas, as que têm vaga desta pessoa: Set(id). */
export async function reservasDoMotorista(driverId, op, ids, db = supabase) {
  if (!ids.length || !(await cooperativaDe(op, db))) return new Set();
  return new Set((await emBlocos(ids, (l) => db.from('cooperativa_vagas').select('booking_id').eq('driver_id', driverId).in('booking_id', l))).map((v) => v.booking_id));
}

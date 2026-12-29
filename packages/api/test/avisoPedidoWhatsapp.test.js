import test from 'node:test'
import assert from 'node:assert/strict'
import { situacaoDoPedido, avisoDoPedido } from '../../operador/src/lib/pedidoDoLink.mjs'
process.env.ZAPI_INSTANCE_ID = 'i'; process.env.ZAPI_INSTANCE_TOKEN = 't'; process.env.ZAPI_CLIENT_TOKEN = 'c'; process.env.COOP_APP_URL = 'https://painel.example.test/operador'
const { notifyOperatorsNewBooking, notifyAgenciaPedidoLoja, notifyDonoDoServico, notifyOperatorsNewTourQuote } = await import('../src/services/whatsapp.js')
const { esquecerExclusivos } = await import('../src/services/modalidades.js')

// Banco de mentira: filtros eq/in/is; tabela que não existe volta vazia.
const banco = (t) => ({ from: (nome) => {
  let l = [...(t[nome] || [])], um = false
  const c = { select: () => c, order: () => c, limit: () => c, not: () => c, gt: () => c, gte: () => c, lt: () => c, neq: () => c, or: () => c, contains: () => c, range: () => c,
    eq: (k, v) => { l = l.filter((x) => x[k] === undefined || x[k] === v); return c }, in: (k, v) => { l = l.filter((x) => v.includes(x[k])); return c }, is: (k, v) => { l = l.filter((x) => (x[k] ?? null) === v); return c },
    maybeSingle: () => { um = true; return c }, single: () => { um = true; return c }, then: (ok, no) => Promise.resolve({ data: um ? l[0] || null : l, error: null }).then(ok, no) }
  return c
} })
const op = (id, phone, x) => ({ id, phone, user_type: 'operator', is_active: true, operator_segment: 'tours_transfers', region_ids: ['jeri'], ...x })
const reserva = (id, x) => ({ id, booking_code: 'GJ' + id, service_type: 'tour', service_id: 'p' + id, region_id: 'jeri', service_date: '2027-03-10', service_time: '09:00:00', people_count: 2, total_amount: 450, origin_text: 'Pousada Exemplo', status_commercial: 'awaiting_acceptance', operator_id: null, ...x })
async function envia(faz) {
  const de = globalThis.fetch, l = []
  globalThis.fetch = async (_u, o) => { l.push(JSON.parse(o.body)); return { ok: true, status: 200, text: async () => '{}' } }
  try { await faz() } finally { globalThis.fetch = de; esquecerExclusivos() }
  return l
}
const base = { users: [op('A', '+5588981110001'), op('B', '+5588981110002'), op('C', '+5588981110003', { region_ids: ['salvador'] })],
  tours: [{ id: 'p1', name: 'Litoral Exemplo' }, { id: 'p2', name: 'Lagoa Exemplo' }], booking_vehicles: [{ booking_id: '1', vehicle_id: 'v', vehicle_name_snapshot: 'Buggy', quantity: 2 }] }
const linkSozinho = (texto, id) => texto.split('\n').includes('https://painel.example.test/operador/reservas?pedido=' + id)

test('reserva nova: só as agências da cidade, com o que precisam para decidir e o link do pedido', async () => {
  const b = reserva('1'), m = await envia(() => notifyOperatorsNewBooking(banco({ ...base, bookings: [b] }), b))
  assert.deepEqual(m.map((x) => x.phone).sort(), ['5588981110001', '5588981110002'])
  for (const t of ['Nova solicitação', '*Litoral Exemplo*', '10/03/2027 às 09:00', '2 pessoas', '2x Buggy', '450,00', 'GJ1', 'quem aceitar primeiro atende']) assert.ok(m[0].message.includes(t), t)
  assert.ok(linkSozinho(m[0].message, '1')); assert.doesNotMatch(m[0].message, /24h/)
})
test('carrinho: um WhatsApp por pedido, com todos os serviços', async () => {
  const l = [reserva('1', { order_group_id: 'g' }), reserva('2', { order_group_id: 'g', service_date: '2027-03-11', total_amount: 500 })]
  const m = await envia(() => notifyOperatorsNewBooking(banco({ ...base, bookings: l }), l[0], { reservas: l, exceto: 'B' }))
  assert.equal(m.length, 1); assert.match(m[0].message, /\*Pedido com 2 serviços\*\n1\. Litoral Exemplo, 10\/03\/2027 às 09:00\n2\. Lagoa Exemplo, 11\/03\/2027 às 09:00/); assert.match(m[0].message, /950,00/)
})
test('loja e serviço próprio: quem atende, prazo e link; cotação sem o contato do cliente', async () => {
  const db = banco({ ...base, bookings: [reserva('1')] })
  let [m] = await envia(() => notifyAgenciaPedidoLoja(db, { id: 'A', loja: { whatsapp: '+5588981119999' } }, { reservas: [reserva('1')] }))
  assert.equal(m.phone, '5588981119999'); assert.match(m.message, /Novo pedido na sua loja/); assert.ok(linkSozinho(m.message, '1'));
  [m] = await envia(() => notifyAgenciaPedidoLoja(db, { id: 'A', loja: {} }, { id: 'q1', titulo: 'Translado', rota: 'Hotel 88 9 9999-0001 → Aeroporto', quando: '10/03 às 09:00', pessoas: 1 }))
  assert.equal(m.phone, '5588981110001'); assert.match(m.message, /Nova cotação na sua loja/); assert.match(m.message, /1 pessoa\n/); assert.doesNotMatch(m.message, /9999-0001/); assert.ok(linkSozinho(m.message, 'q1'));
  [m] = await envia(() => notifyDonoDoServico(db, 'B', { reservas: [reserva('2')], minutos: 15, menor: true }))
  assert.match(m.message, /o menor do site/); assert.match(m.message, /\*15 minutos\*/); assert.ok(linkSozinho(m.message, '2'))
})
test('cotação do site oficial: mesmo formato e link da cotação', async () => {
  const m = await envia(() => notifyOperatorsNewTourQuote(banco(base), { id: 'q9', region_id: 'jeri', origin_place_name: 'Pousada Exemplo', stops: [{ name: 'Barrinha' }], service_date: '2027-03-10', service_time: '08:30:00', people_count: 4 }))
  assert.ok(m.length >= 1); assert.match(m[0].message, /Nova cotação de passeio/); assert.match(m[0].message, /Pousada Exemplo → Barrinha/); assert.match(m[0].message, /10\/03\/2027 às 08:30/); assert.ok(linkSozinho(m[0].message, 'q9'))
})
test('o link abre o que ainda dá para fazer com o pedido', () => {
  const agora = new Date('2027-03-01T12:00:00Z'), q = { id: 'q', status: 'pending_quote', service_date: '2027-03-10', service_time: '09:00' }
  const s = (x) => situacaoDoPedido(x.id || 'b', { agora, ...x })
  assert.equal(s({ bookings: { pending: [{ id: 'b' }] } }).tipo, 'aceitar'); assert.equal(s({ bookings: { pending: [{ kind: 'leg', leg_id: 'l', booking_id: 'b' }] } }).tipo, 'aceitar')
  assert.equal(s({ id: 'q', passeios: [q] }).tipo, 'cotar'); assert.equal(s({ id: 'q', translados: { data: [q] } }).tipo, 'cotar')
  assert.equal(s({ id: 'q', passeios: [{ ...q, service_date: '2027-02-10' }] }).tipo, 'fora'); assert.equal(s({ id: 'q', passeios: [{ ...q, status: 'quoted' }] }).tipo, 'respondida')
  assert.deepEqual(s({ id: 'q', bookings: { mine: [{ id: 'z', service_id: 'q', booking_code: 'GJ1' }] } }), { tipo: 'minha', codigo: 'GJ1', aba: 'active' })
  assert.equal(s({ reservas: [{ id: 'b', status_operational: 'completed' }] }).aba, 'done'); assert.equal(s({ canceladas: [{ id: 'b' }] }).aba, 'cancelled')
  const c = s({ bookings: { colegas: [{ id: 'b', vendedor: { nome: 'Ana Exemplo' } }] } }); assert.match(avisoDoPedido(c).texto, /^Ana Exemplo pegou/)
  assert.match(avisoDoPedido(s({})).titulo, /não está mais disponível/); assert.equal(avisoDoPedido({ tipo: 'aceitar' }), null)
})

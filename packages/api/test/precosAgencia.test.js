import { test } from 'node:test'
import assert from 'node:assert/strict'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { aVenda, cartoesDeVeiculo, lugaresNaLoja, menorNaLoja, precosDaLoja, precosProprios, serve, veiculosComAEscolha } = await import('../src/services/precosAgencia.js')
const { precosSchema } = await import('../src/routes/agencyPrices.js')
const { abaixoDoMinimo } = await import('../src/routes/pdv.js')
const { itemSchema, textoRecibo, textoOS } = await import('../src/lib/pdv.js')
const { calcularSubtotalVeiculosTransfer } = await import('../src/services/transferRoutePricing.js')

const AG = 'ag', OUTRA = 'outra'
const VEIC = [
  { id: 'buggy', name: 'Buggy', modal: 'terrestre', seat_capacity: 4, is_active: true, is_transfer_allowed: true }, { id: 'hilux', name: 'Hilux', modal: 'terrestre', seat_capacity: 5, is_active: true, is_transfer_allowed: true },
  { id: 'guia', name: 'Guia', is_transport: false, is_active: true, modal: 'terrestre' }, { id: 'heli', name: 'Helicóptero', modal: 'aereo', seat_capacity: 3, is_active: true, requires_opt_in: true },
  { id: 'meu', name: 'Buggy azul', modal: 'terrestre', seat_capacity: 3, is_active: true, owner_operator_id: AG }, { id: 'alheio', name: 'Outro', modal: 'terrestre', is_active: true, owner_operator_id: OUTRA },
]
const regra = (service_id, vehicle_id, base_price, x = {}) => ({ id: service_id + vehicle_id, service_type: 'tour', service_id, vehicle_id, base_price, region_id: null, is_active: true, ...x })
const preco = (service_id, vehicle_id, valor, x = {}) => ({ id: 'p' + service_id + vehicle_id, operator_id: AG, service_type: 'tour', service_id, vehicle_id, preco: valor, ativo: true, ...x })
function banco(t = {}) {
  const dados = { vehicles: VEIC, categories: [{ id: 'c', modal: 'terrestre' }], tours: [{ id: 't', category_id: 'c', is_shared_enabled: true, shared_price_per_person: 90 }, { id: 'dela', category_id: 'c', owner_operator_id: AG }],
    transfers: [{ id: 'pai', modal: 'terrestre' }], transfer_routes: [{ id: 'r', transfer_id: 'pai', default_price: 200 }], vehicle_pricing_rules: [regra('t', 'buggy', 500), regra(null, 'guia', 150), regra('dela', 'meu', 80), regra('dela', 'hilux', 70, { is_active: false })], ...t }
  return { from: (nome) => { let l = dados[nome] || [], erro = dados[nome] === null ? { code: 'PGRST205' } : null
    const q = { select: () => q, order: () => q, limit: () => q, range: () => q, eq: (c, v) => { l = l?.filter((x) => x[c] === v); return q }, is: (c, v) => { l = l?.filter((x) => (x[c] ?? null) === v); return q }, in: (c, v) => { l = l?.filter((x) => v.includes(x[c])); return q },
      maybeSingle: async () => ({ data: l?.[0] || null, error: erro }), then: (ok, no) => Promise.resolve({ data: erro ? null : l, error: erro }).then(ok, no) }
    return q } }
}
const passeio = async (precos, id = 't') => (await precosDaLoja('tour', [id], { agencia: AG, db: banco({ agencia_precos: precos }) })).get(id)

test('sem valor próprio (ou sem a tabela no banco) vale o preço da Turiva', async () => {
  for (const linhas of [[], null]) { const i = await passeio(linhas); assert.deepEqual(aVenda(i).map((x) => [x.id, x.preco]), [['buggy', 500], ['guia', 150]]); assert.equal(i.pessoa, 90); assert.equal(menorNaLoja(i), 500, 'opcional não vira "a partir de"') }
  assert.equal((await precosProprios(null, 'tour', ['t'], banco())).size, 0)
})
test('o valor da agência ganha, acrescenta veículo e desliga', async () => {
  const i = await passeio([preco('t', 'buggy', 620), preco('t', 'hilux', 700), preco('t', 'meu', 480), preco('t', 'guia', null, { ativo: false }), preco('t', null, 99)])
  assert.deepEqual(aVenda(i).map((x) => [x.id, x.preco]), [['buggy', 620], ['hilux', 700], ['meu', 480]]); assert.deepEqual([i.pessoa, i.pessoa_turiva], [99, 90])
  assert.deepEqual([menorNaLoja(i), menorNaLoja(i, ['meu'])], [480, 620], 'veículo fora da frota não conta'); assert.equal(lugaresNaLoja(i), 5); assert.equal(i.veiculos.get('buggy').turiva, 500)
  assert.deepEqual(cartoesDeVeiculo(i).map((v) => v.base_price), [620, 700, 480])
})
test('não atravessa meio, dono nem agência', async () => {
  const i = await passeio([preco('t', 'heli', 900), preco('t', 'alheio', 10), preco('t', 'hilux', 5, { operator_id: OUTRA })])
  assert.deepEqual(aVenda(i).map((x) => x.id), ['buggy', 'guia'])
  assert.equal(serve(VEIC[2], 'transfer', null, AG), false, 'opcional não faz translado'); assert.equal(serve(VEIC[4], 'tour', 'terrestre', OUTRA), false)
})
test('no que ela criou, o preço é o dela e a tabela nova não mexe', async () => {
  const i = await passeio([preco('dela', 'meu', 1)], 'dela'); assert.equal(i.propria, true); assert.deepEqual(aVenda(i).map((x) => [x.id, x.preco]), [['meu', 80]]); assert.equal(i.veiculos.get('hilux').ativo, false, 'desligado guarda o valor')
})
test('rota: valor da agência por veículo e o da rota no resto', async () => {
  const linhas = [preco('r', 'buggy', 260, { service_type: 'transfer' }), preco('r', 'hilux', null, { service_type: 'transfer', ativo: false })], db = banco({ agencia_precos: linhas })
  const i = (await precosDaLoja('transfer', ['r'], { agencia: AG, db })).get('r'); assert.deepEqual(aVenda(i).map((x) => [x.id, x.preco]), [['buggy', 260]]); assert.equal(i.matriz, true)
  const total = async (v, agencia) => { const r = await calcularSubtotalVeiculosTransfer(db, { routeId: 'r', vehicles: [{ vehicle_id: v, qty: 2 }], agencia }); return typeof r === 'number' ? r : r.subtotal ?? r.subtotalAmount }
  assert.equal(await total('buggy', AG), 520); assert.equal(await total('buggy', null), 400); await assert.rejects(total('hilux', AG), (e) => e.status === 400); assert.equal(await total('hilux', null), 400)
})
test('quem faz o serviço, com o que ela tirou e pôs', () => {
  assert.deepEqual(veiculosComAEscolha(['a', 'b'], new Map([['a', { ativo: false }], ['c', { ativo: true, preco: 5 }], ['pessoa', { ativo: true, preco: 9 }]])), ['b', 'c'])
})
test('o que a tela Preços pode mandar', () => {
  const V = '11111111-1111-4111-8111-111111111111', item = (x) => ({ tipo: 'tour', servico_id: V, veiculo_id: V, preco: 10, ativo: true, ...x }), ok = (...i) => precosSchema.safeParse({ itens: i }).success
  assert.equal(ok(item({})), true); assert.equal(ok(item({ preco: null, ativo: false })), true); assert.equal(ok(item({ veiculo_id: null })), true)
  for (const x of [{ preco: 0 }, { preco: -1 }, { preco: 'x' }, { tipo: 'cupom' }, { operator_id: V }, { servico_id: 'x' }]) assert.equal(ok(item(x)), false, JSON.stringify(x)); assert.equal(ok(), false)
})
test('desconto do vendedor: pelo veículo escolhido ou por pessoa', async () => {
  const i = await passeio([preco('t', 'buggy', 600)]), min = (x) => abaixoDoMinimo({ nome: 'x', preco: 0, total: 0, ...x }, i, 10)
  assert.equal(min({ veiculo: 'Buggy', porVeiculo: true, preco: 540, total: 540 }), null); assert.equal(min({ veiculo: 'Buggy', porVeiculo: true, preco: 539, total: 1078 }), 540)
  assert.equal(min({ preco: 81, total: 162 }), null); assert.equal(min({ preco: 80, total: 160 }), 81)
  assert.equal(min({ veiculo: 'Buggy', preco: 90, total: 180 }), null, 'por pessoa, no valor de tabela'); assert.equal(min({ veiculo: 'Buggy', preco: 50, total: 600 }), null, 'total cobre o veículo')
})
test('venda por veículo: total não multiplica pelas pessoas, e elas saem no recibo e na OS', () => {
  const i = itemSchema.parse({ name: 'Litoral Leste', qty: 1, unit_price: 500, pessoas: 3, veiculo: 'Buggy' }), mov = { code: 'X1', created_at: '2026-12-01T12:00:00Z', total: 500, payment_method: 'pix', status: 'paid', items: [i] }
  assert.match(textoRecibo(mov, 'Agência'), /1x Litoral Leste \(Buggy, 3 pessoas\) — R\$ 500,00/); assert.match(textoOS(mov, 'Agência'), /Pessoas: 3/)
  assert.equal(itemSchema.safeParse({ name: 'x', qty: 1, unit_price: 5, pessoas: 0 }).success, false)
})

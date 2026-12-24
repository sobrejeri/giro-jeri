// Veículo que a agência desligou: no privativo ela precisa trabalhar com o que o
// cliente escolheu; no compartilhado, com pelo menos um dos que fazem o passeio;
// no carrinho, com o pedido inteiro. Lista, avisos e aceite usam a mesma conta.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { eligibleOperatorsForBooking, explicarRoteamento, requiredVehiclesByBooking, reservasSemVeiculo } = await import('../src/services/fleet.js')
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')

function banco(tabelas, erros = {}) {
  return { from(nome) {
    const filtros = []; let um = false
    const q = new Proxy({}, { get: (_, k) => {
      if (k === 'then') return (ok) => {
        if (erros[nome]) return ok({ data: null, error: erros[nome] })
        const r = (tabelas[nome] || []).filter((l) => filtros.every((f) => f(l)))
        ok({ data: um ? r[0] || null : r, error: null })
      }
      if (k === 'eq') return (c, v) => (filtros.push((l) => l[c] === v), q)
      if (k === 'in') return (c, v) => (filtros.push((l) => v.includes(l[c])), q)
      if (k === 'maybeSingle') return () => (um = true, q)
      return () => q
    } })
    return q
  } }
}
const A = 'ag-a', B = 'ag-b', C = 'ag-c'
const users = [A, B, C].map((id) => ({ id, full_name: id, phone: '1', user_type: 'operator', is_active: true, operator_segment: 'fleet', accepts_combos: id !== C }))
const v = (id, extra = {}) => ({ id, name: id, modal: 'terrestre', is_transport: true, is_active: true, requires_opt_in: false, owner_operator_id: null, ...extra })
const vehicles = [v('buggy2'), v('buggy4'), v('hilux'), v('utv'), v('velho', { is_active: false }), v('da-b', { owner_operator_id: B }), v('guia', { is_transport: false }), v('heli', { modal: 'aereo', requires_opt_in: true }), v('barco', { modal: 'nautico' })]
const service_modals = [{ id: 'm-t', slug: 'terrestre' }, { id: 'm-a', slug: 'aereo' }, { id: 'm-n', slug: 'nautico' }]
const preco = (service_id, ...ids) => ids.map((vehicle_id) => ({ service_id, vehicle_id, is_active: true }))
const vehicle_pricing_rules = [...preco('lagoa', 'buggy2', 'buggy4', 'hilux', 'velho', 'da-b', 'guia'), ...preco('voo', 'heli'), ...preco('terra-mar', 'buggy2', 'buggy4', 'barco'), ...preco('so-velho', 'velho')]
const pref = (operator_id, entity_id, is_active = false, entity_type = 'vehicle') => ({ operator_id, entity_type, entity_id, is_active })
const reserva = (id, service_id, extra = {}) => ({ id, service_type: 'tour', service_id, operator_id: null, status_commercial: 'awaiting_acceptance', status_operational: 'new', ...extra })
const montar = (prefs, bookings, booking_vehicles = []) => banco({ users, vehicles, service_modals, vehicle_pricing_rules, operator_service_preferences: prefs, bookings, booking_vehicles })
const fora = async (db, lista, op, minhas) => [...await reservasSemVeiculo(db, lista, op, minhas)]
const avisados = async (db, id) => (await eligibleOperatorsForBooking(db, id)).map((o) => o.id)

test('compartilhado: basta um dos veículos do passeio', async () => {
  const r = reserva('r1', 'lagoa')
  const sem1 = montar([pref(A, 'buggy2')], [r]); assert.deepEqual(await fora(sem1, [r], A), []); assert.deepEqual(await avisados(sem1, 'r1'), [A, B, C])
  const semTudo = montar([pref(A, 'buggy2'), pref(A, 'buggy4'), pref(A, 'hilux')], [r])
  assert.deepEqual(await fora(semTudo, [r], A), ['r1'], 'veículo inativo, da outra agência ou guia não contam como opção'); assert.deepEqual(await avisados(semTudo, 'r1'), [B, C])
})
test('privativo: precisa trabalhar com todos os que o cliente escolheu', async () => {
  const r = reserva('r1', 'lagoa'), bv = [{ booking_id: 'r1', vehicle_id: 'buggy2' }, { booking_id: 'r1', vehicle_id: 'hilux' }]
  const db = montar([pref(A, 'buggy2')], [r], bv)
  assert.deepEqual(await fora(db, [r], A), ['r1']); assert.deepEqual(await fora(db, [r], B), []); assert.deepEqual(await avisados(db, 'r1'), [B, C])
})
test('carrinho: um item que ela não faz tira o pedido inteiro, e o aviso acompanha', async () => {
  const g = { order_group_id: 'g' }, r1 = reserva('r1', 'lagoa', g), r2 = reserva('r2', 'lagoa', g), solta = reserva('r3', 'lagoa')
  const bv = [{ booking_id: 'r1', vehicle_id: 'utv' }], db = montar([pref(A, 'utv')], [r1, r2, solta], bv)
  assert.deepEqual(await fora(db, [r1, r2, solta], A), ['r1', 'r2']); assert.deepEqual(await fora(db, [r2, solta], A), ['r2'], 'mesmo que o outro item não esteja na lista')
  for (const id of ['r1', 'r2']) assert.deepEqual(await avisados(db, id), [B, C])
  assert.deepEqual(await avisados(montar([A, B, C].map((o) => pref(o, 'utv')), [r1, r2], bv), 'r2'), [], 'ninguém faz tudo: só o admin')
  for (const x of [{ operator_id: A }, { status_commercial: 'cancelled' }]) assert.deepEqual(await fora(montar([pref(A, 'utv')], [{ ...r1, ...x }, r2], bv), [r2], A), [])
})
test('voo só para quem foi liberado; passeio terra e mar exige um veículo de cada meio', async () => {
  const voo = reserva('r1', 'voo'); assert.deepEqual(await avisados(montar([pref(C, 'heli', true)], [voo]), 'r1'), [C])
  const tm = reserva('r1', 'terra-mar')
  assert.deepEqual(await avisados(montar([pref(A, 'buggy2')], [tm]), 'r1'), [A, B], 'C não aceita combinado')
  assert.deepEqual(await avisados(montar([pref(A, 'barco'), pref(B, 'm-n', false, 'modal')], [tm]), 'r1'), [A, B, C], 'ninguém: rede de segurança do pedido avulso continua')
  assert.deepEqual(await fora(montar([pref(A, 'barco')], [tm]), [tm], A), ['r1'])
})
test('serviço da própria agência fica, e falha de leitura não esconde nada', async () => {
  const r = reserva('r1', 'lagoa'), prefs = [pref(A, 'buggy2'), pref(A, 'buggy4'), pref(A, 'hilux')]
  assert.deepEqual(await fora(montar(prefs, [r]), [r], A, new Set(['lagoa'])), [])
  assert.deepEqual(await fora(banco({ operator_service_preferences: prefs, vehicle_pricing_rules }, { bookings: { code: '08006' } }), [{ ...r, order_group_id: 'g' }], A), [])
  assert.deepEqual(await fora(montar([pref(A, 'velho')], [reserva('r1', 'so-velho')]), [reserva('r1', 'so-velho')], A), [], 'sem opção válida: abre para todas')
  const ex = await requiredVehiclesByBooking(montar([], []), [r]); assert.deepEqual(ex.get('r1'), ['buggy2', 'buggy4', 'hilux']); assert.ok(ex.opcoes.has('r1'))
})
test('a explicação do admin segue a mesma conta', async () => {
  const g = { order_group_id: 'g' }, r1 = reserva('r1', 'lagoa', g), r2 = reserva('r2', 'lagoa', g), bv = [{ booking_id: 'r1', vehicle_id: 'utv' }]
  const ex = async (id) => (await explicarRoteamento(montar([pref(A, 'utv')], [r1, r2], bv), id)).operadores.map((o) => [o.recebeu, o.motivo])
  assert.deepEqual((await ex('r1'))[0], [false, 'veículo desativado para este operador']); assert.deepEqual((await ex('r2'))[0], [false, 'não atende outro serviço do mesmo carrinho']); assert.equal((await ex('r2'))[1][0], true)
  const semPreco = reserva('r2', 'sem-preco', g), r = await explicarRoteamento(montar([pref(A, 'utv')], [r1, semPreco], bv), 'r2')
  assert.equal(r.motivo_geral, 'filtrado'); assert.equal(r.operadores[0].recebeu, false); assert.equal((await explicarRoteamento(montar([], [reserva('r9', 'sem-preco')]), 'r9')).motivo_geral, 'sem_veiculo')
})
test('regras aplicadas nas rotas', () => {
  const o = ler('../src/routes/operator.js'), p = ler('../src/routes/payments.js')
  assert.match(o, /reservasSemVeiculo\(supabase, acceptanceRows, req\.user\.id, meus\)/); assert.match(o, /reservasSemVeiculo\(supabase, abertos, req\.user\.id, meus\)[^\n]+VEICULO_DESLIGADO/)
  assert.match(o, /status_commercial === 'awaiting_acceptance' && \(await reservasSemVeiculo\(supabase, \[bookingRegiao\]/)
  const carrinho = p.slice(p.indexOf('const porDono = new Map()')); assert.ok(carrinho.indexOf('insertBookingVehicles') < carrinho.indexOf('for (const b of bookings) {\n      const src'), 'veículos do pedido inteiro antes do primeiro aviso')
})

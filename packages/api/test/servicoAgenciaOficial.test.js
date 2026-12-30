// Serviço criado por agência, vendido no turivabrasil.com oficial.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { conferirCompra, marcarAgencia, rotasDoSite } from '../src/services/catalogoAgencia.js'
import { destinoDaReserva, liberarPrioridades, prioridadeDoDono, reservadaParaOutra, servicosDoOperador } from '../src/services/prioridadeAgencia.js'
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const T0 = Date.parse('2026-12-23T12:00:00Z'), iso = (min) => new Date(T0 + min * 6e4).toISOString()
const banco = (tabelas) => ({ from: (t) => { let l = tabelas[t] || [], muda = null
  const f = (fn) => { l = l.filter(fn); return q }
  const q = { select: () => q, order: () => q, limit: () => q, range: () => q, update: (v) => { muda = v; return q }, eq: (k, v) => f((x) => x[k] === v), in: (k, v) => f((x) => v.includes(x[k])), is: (k, v) => f((x) => (x[k] ?? null) === v),
    not: (k) => f((x) => x[k] != null), lt: (k, v) => f((x) => x[k] != null && x[k] < v), gte: (k, v) => f((x) => x[k] != null && x[k] >= v), then: (ok, no) => Promise.resolve().then(() => { if (muda) l.forEach((x) => Object.assign(x, muda)); return { data: l.map((x) => ({ ...x })) } }).then(ok, no) }
  return q } })
const catalogo = () => ({ tours: [{ id: 'tA', owner_operator_id: 'A', approval_status: 'approved', is_active: true }, { id: 'tB', owner_operator_id: 'B', approval_status: 'approved', is_active: true }, { id: 'espera', owner_operator_id: 'A', approval_status: 'pending', is_active: false }, { id: 'turiva', owner_operator_id: null, is_active: true }],
  vehicles: [{ id: 'quadri', owner_operator_id: 'A', approval_status: 'approved', is_active: true }, { id: 'buggy', owner_operator_id: null }], users: [], agencia_mensalidades: [] })
const item = (id, v) => ({ service_type: 'tour', service_id: id, vehicles: v ? [{ vehicle_id: v }] : [] })
const recusa = (p) => assert.rejects(p, (e) => e.status === 409)

test('site oficial compra o que a agência criou; só o veículo dela dá exclusividade', async () => {
  const db = banco(catalogo()), oficial = { oficial: true }
  const d = await conferirCompra([item('tA', 'quadri'), item('tB', 'buggy'), item('turiva', 'buggy')], null, db, oficial)
  assert.deepEqual([...d], [['tA', 'A'], ['tB', 'B']]); assert.deepEqual([...d.exclusivos], ['A'])
  assert.equal((await conferirCompra([item('tA', 'buggy')], null, db, oficial)).exclusivos.size, 0)
  await recusa(conferirCompra([item('espera')], null, db, oficial)); await recusa(conferirCompra([item('turiva', 'quadri')], null, db, oficial))
  await recusa(conferirCompra([item('tA')], 'B', db)) // na loja de outra agência, nunca
})
test('mensalidade vencida ou conta desligada tira o serviço do site oficial', async () => {
  for (const x of [{ agencia_mensalidades: [{ operator_id: 'A', vence_em: '2020-01-01' }] }, { users: [{ id: 'A', user_type: 'operator', is_active: false }] }]) {
    const db = banco({ ...catalogo(), ...x })
    await recusa(conferirCompra([item('tA')], null, db, { oficial: true })); await conferirCompra([item('tB')], null, db, { oficial: true })
  }
})
test('mesmo trecho aparece uma vez: o de menor valor, seja da Turiva ou de uma agência', () => {
  const r = (id, dono, o, d, p, q = false, x = {}) => ({ id, ...(dono ? { agencia: true } : {}), origin_name: o, destination_name: d, from_price: p, quote_only: q, created_at: '2026-01-0' + (id % 10), transfers: { modal: 'terrestre' }, ...x })
  const ids = (l) => rotasDoSite(l).map((x) => x.id)
  assert.deepEqual(ids([r(1, 0, 'Vila', 'Preá', 200), r(2, 1, 'vila', 'Preá', 100)]), [2], 'a agência cobra menos')
  assert.deepEqual(ids([r(1, 0, 'Vila', 'Preá', 100), r(2, 1, 'vila', 'Preá', 200)]), [1]); assert.deepEqual(ids([r(2, 1, 'Vila', 'Preá', 100), r(1, 0, 'Vila', 'Preá', 100)]), [1], 'empate: a da Turiva')
  assert.deepEqual(ids([r(4, 1, 'Vila', 'Tatajuba', 250), r(3, 1, 'Vila', 'Tatajuba', 250), r(5, 1, 'Vila', 'Tatajuba', 300)]), [3], 'empate entre agências: a que criou antes')
  assert.deepEqual(ids([r(1, 0, 'Vila', 'Preá', 0, true), r(2, 1, 'Vila', 'Preá', 900)]), [2], 'com valor ganha de sob cotação')
  assert.deepEqual(ids([r(1, 0, 'Vila', 'Preá', 0, true), r(2, 1, 'Vila', 'Preá', 0, true)]), [1]); assert.deepEqual(ids([r(3, 1, 'Vila', 'Preá', 0, true), r(2, 1, 'Vila', 'Preá', 0, true)]), [2])
  assert.deepEqual(ids([r(1, 0, 'Vila', 'Preá', 6000, false, { transfers: { modal: 'aereo' } }), r(2, 1, 'Vila', 'Preá', 100)]), [1, 2], 'meio de transporte diferente não disputa')
  assert.deepEqual(ids([r(1, 0, 'Vila', 'Preá', 200), r(2, 0, 'Vila', 'Preá', 300)]), [1, 2], 'entre as da Turiva, nada muda')
  assert.deepEqual(ids([r(6, 1, 'Preá', 'Vila', 0, true), r(7, 0, 'Vila', 'Preá', 50)]), [7, 6], 'sob cotação de agência no fim')
  assert.deepEqual(marcarAgencia({ id: 1, owner_operator_id: 'A' }), { id: 1, agencia: true }); assert.deepEqual(marcarAgencia({ id: 1, owner_operator_id: null }), { id: 1 })
})
test('para quem a reserva vai ao nascer', () => {
  const esperando = { status_commercial: 'awaiting_acceptance', status_operational: 'new' }
  assert.deepEqual(destinoDaReserva({ dono: 'A', exclusivo: false }), esperando); assert.deepEqual(destinoDaReserva({}), esperando)
  assert.deepEqual(destinoDaReserva({ dono: 'A', exclusivo: true }), { operator_id: 'A', ...esperando })
  assert.deepEqual(destinoDaReserva({ parceiro: { id: 'P' } }), { operator_id: 'P', status_commercial: 'awaiting_payment', status_operational: 'assigned' })
  assert.deepEqual(prioridadeDoDono('A', T0), { preferred_operator_id: 'A', priority_until: iso(15) })
})
test('15 minutos: só quem criou aceita; depois abre e as outras são avisadas uma vez', async () => {
  const b = (id, x) => ({ id, status_commercial: 'awaiting_acceptance', operator_id: null, created_at: iso(0), preferred_operator_id: 'A', priority_until: iso(15), service_type: 'tour', service_id: 'tA', ...x })
  const linhas = [b('1'), b('2', { priority_until: iso(0.75) }), b('3', { operator_id: 'A' }), b('4', { status_commercial: 'cancelled' })], db = banco({ bookings: linhas, ...catalogo() })
  assert.match(await reservadaParaOutra(['1'], 'B', db, T0 + 6e4), /mais 14 min/); assert.equal(await reservadaParaOutra(['1'], 'A', db, T0), null); assert.equal(await reservadaParaOutra(['1'], 'B', db, T0 + 15 * 6e4), null)
  assert.match(await reservadaParaOutra(['2'], 'B', db, T0), /alguns segundos/)
  const avisos = [], avisar = async (x) => { avisos.push(x.id) }
  assert.equal(await liberarPrioridades({ db, avisar, agora: T0 + 14 * 6e4 }), 0); assert.equal(await liberarPrioridades({ db, avisar, agora: T0 + 16 * 6e4 }), 1); assert.equal(await liberarPrioridades({ db, avisar, agora: T0 + 17 * 6e4 }), 0)
  assert.deepEqual(avisos, ['1']); assert.equal(linhas[0].priority_until, null); assert.equal(linhas[0].preferred_operator_id, 'A')
  assert.deepEqual([...await servicosDoOperador('A', linhas, db)], ['tA']); assert.equal((await servicosDoOperador('B', linhas, db)).size, 0)
})
test('os dois aceites respeitam a prioridade, e o carrinho separa o pedido por agência', () => {
  const op = ler('../src/routes/operator.js'), pay = ler('../src/routes/payments.js')
  assert.equal(op.match(/await reservadaParaOutra\(/g).length, 2); assert.match(pay, /if \(!grupos\.has\(dono\)\) grupos\.set\(dono, crypto\.randomUUID\(\)\)/)
  assert.match(ler('../src/index.js'), /liberarPrioridades\(\{ avisar: p\.avisarPedidoAberto \}\)/)
})

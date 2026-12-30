// Veículos de agências diferentes: quem atende sozinha, como o pedido se divide e o
// empate de menor valor (as empatadas recebem juntas).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { DIVIDIR, pessoasPorParte, repartir } = await import('../src/lib/partes.js')
const { empatadas, lembrarEmpate, liberarPrioridades, prioridadeDoDono, reservadaParaOutra, soPara } = await import('../src/services/prioridadeAgencia.js')
const { divisaoDoErro, emPartes, partesDaCotacao, rotuloDaParte } = await import('../../turista/src/lib/pedidoDividido.js')
const ler = (c) => readFileSync(new URL(c, import.meta.url), 'utf8')

test('uma agência que tem tudo atende sozinha', () => {
  assert.deepEqual(repartir([['a', 'c'], ['b', 'c']]), [[0, 1]])
  assert.deepEqual(repartir([['a'], ['a']]), [[0, 1]])
})
test('senão, o menor número de partes; o que ninguém tem fica à parte', () => {
  assert.deepEqual(repartir([['a'], ['b']]), [[0], [1]])
  assert.deepEqual(repartir([['a'], ['b'], ['b']]), [[0], [1, 2]])
  assert.deepEqual(repartir([['a'], [], ['a']]), [[0, 2], [1]])
  assert.deepEqual(repartir([[], []]), [[0], [1]])
  assert.deepEqual(repartir([['a'], ['a']], (_, l) => l.length < 2), [[0], [1]], 'tem os dois, mas não no mesmo pedido')
  assert.deepEqual(repartir([]), [])
})
test('pessoas: cada parte leva ao menos uma e a soma é o grupo; o guia acompanha todos', () => {
  assert.deepEqual(pessoasPorParte(4, [2, 2]), [2, 2]); assert.deepEqual(pessoasPorParte(6, [2, 4]), [2, 4])
  assert.deepEqual(pessoasPorParte(4, [4, 0]), [4, 4]); assert.deepEqual(pessoasPorParte(1, [2, 2]), [1, 1])
  for (const [total, lugares] of [[9, [2, 2, 5]], [5, [16, 2]], [3, [1, 1]], [7, [4, 0, 5]], [20, [5, 5, 5, 5]]]) {
    const p = pessoasPorParte(total, lugares), com = p.filter((_, i) => lugares[i] > 0)
    assert.equal(com.reduce((a, b) => a + b, 0), total); assert.ok(com.every((n) => n >= 1)); lugares.forEach((l, i) => l || assert.equal(p[i], total))
  }
})
test('site: o item dividido vira uma reserva por parte, no lugar dele', () => {
  const partes = [{ vehicles: [{ vehicle_id: 'x', qty: 2 }], people_count: 3, valor: 400, veiculos: [{ nome: 'Buggy', qty: 2 }] }, { vehicles: [{ vehicle_id: 'g', qty: 1 }], people_count: 4, valor: null, veiculos: [{ nome: 'Guia', qty: 1, servico: true }] }]
  const l = emPartes([{ service_id: 'a', people_count: 1 }, { service_id: 'b', people_count: 4, total_price: 550, coupon_code: 'C' }], [{ item: 1, partes }])
  assert.deepEqual(l.map((e) => e.i), [0, 1, 1]); assert.deepEqual(l.map((e) => e.rotulo), [undefined, '2× Buggy', 'Guia'])
  assert.deepEqual(l[1].payload, { service_id: 'b', people_count: 3, total_price: 400, coupon_code: 'C', vehicles: partes[0].vehicles }); assert.equal(l[2].payload.total_price, 550)
  assert.deepEqual(emPartes([{ a: 1 }]), [{ i: 0, payload: { a: 1 } }])
  assert.equal(divisaoDoErro({ payload: { error: 'x' } }), null); assert.equal(divisaoDoErro(new Error('x')), null)
  assert.ok(divisaoDoErro({ payload: { codigo: DIVIDIR, divisao: [1] } }))
})
test('cotação: os nomes voltam a ser as escolhas; sem reconhecer tudo, não divide', () => {
  const buggy = { id: 'b', name: 'Buggy  Turístico', qty: 2, seat_capacity: 2 }, quadri = { id: 'q', name: 'Quadriciclo', qty: 1, seat_capacity: 2 }, guia = { id: 'g', name: 'Guia', qty: 1, is_transport: false }
  const p = partesDaCotacao([{ veiculos: ['Buggy Turístico', 'Guia'] }, { veiculos: ['Quadriciclo'] }], [buggy, quadri, guia], 6)
  assert.deepEqual(p.map((x) => x.escolhas.map((v) => v.id)), [['b', 'g'], ['q']]); assert.deepEqual(p.map((x) => x.people_count), [4, 2]); assert.equal(rotuloDaParte(p[0]), '2× Buggy  Turístico + Guia')
  assert.equal(partesDaCotacao([{ veiculos: ['Buggy Turístico'] }, { veiculos: ['Outro'] }], [buggy, quadri], 4), null)
})

const T0 = Date.parse('2026-12-29T12:00:00Z'), iso = (min) => new Date(T0 + min * 6e4).toISOString()
const banco = (linhas) => ({ from: (t) => { let l = t === 'bookings' ? linhas : [], muda = null
  const q = { select: () => q, order: () => q, limit: () => q, update: (v) => { muda = v; return q } }
  for (const [op, vale] of [['eq', (a, b) => a === b], ['is', (a, b) => (a ?? null) === b], ['in', (a, b) => b.includes(a)], ['lt', (a, b) => a != null && a < b], ['lte', (a, b) => a != null && a <= b], ['gt', (a, b) => a != null && a > b], ['gte', (a, b) => a != null && a >= b], ['not', (a) => a != null]]) q[op] = (c, v) => { l = l.filter((x) => vale(x[c], v)); return q }
  q.then = (ok, no) => { if (muda) l.forEach((x) => Object.assign(x, muda)); return Promise.resolve({ data: l.map((x) => ({ ...x })), error: null }).then(ok, no) }
  return q } })
const b = (id, x) => ({ id, status_commercial: 'awaiting_acceptance', operator_id: null, created_at: iso(0), preferred_operator_id: null, priority_until: iso(15), service_type: 'tour', service_id: 't', ...x })
test('empate: a reserva não guarda ninguém, e só as empatadas veem e aceitam nos 15 minutos', async () => {
  assert.deepEqual(prioridadeDoDono(['A', 'B'], T0), { preferred_operator_id: null, priority_until: iso(15) }); assert.equal(prioridadeDoDono(['A'], T0).preferred_operator_id, 'A')
  const linhas = [b('e1'), b('e2', { preferred_operator_id: 'A' }), b('e3', { priority_until: null })], db = banco(linhas); lembrarEmpate(['e1'], ['A', 'B'])
  assert.deepEqual(Object.fromEntries(await soPara(linhas, db, T0)), { e1: ['A', 'B'], e2: ['A'] })
  assert.equal(await reservadaParaOutra(['e1'], 'A', db, T0), null); assert.equal(await reservadaParaOutra(['e1'], 'B', db, T0), null); assert.match(await reservadaParaOutra(['e1'], 'C', db, T0), /prioridade neste pedido por mais 15 min/)
  assert.equal(await reservadaParaOutra(['e1'], 'C', db, T0 + 15 * 6e4), null); assert.equal((await soPara(linhas, db, T0 + 16 * 6e4)).size, 0)
  const avisos = []; assert.equal(await liberarPrioridades({ db, avisar: async (x) => { avisos.push([x.id, (await empatadas([x], db)).get(x.id)]) }, agora: T0 + 16 * 6e4 }), 2)
  assert.deepEqual(avisos.find(([id]) => id === 'e1'), ['e1', ['A', 'B']], 'as empatadas já foram avisadas: o aviso de "abriu" é só para as outras')
})
test('empate esquecido (servidor reiniciou) e sem dados: aberto para todas, nunca preso', async () => {
  const l = [b('novo')], erro = { from: () => { throw new Error('fora do ar') } }
  assert.equal((await soPara(l, erro, T0)).size, 0); assert.equal(await reservadaParaOutra(['novo'], 'Z', banco(l), T0), null)
})
test('o servidor avisa antes de criar, e as telas mandam só depois da confirmação', () => {
  const pay = ler('../src/routes/payments.js')
  const pedido = pay.slice(pay.indexOf("router.post('/request'"), pay.indexOf("router.post('/cart-request'")), carrinho = pay.slice(pay.indexOf("router.post('/cart-request'"))
  for (const [onde, s] of [['pedido', pedido], ['carrinho', carrinho]]) assert.ok(s.indexOf('responderDivisao(') > 0 && s.indexOf('responderDivisao(') < s.indexOf('.insert('), onde)
  for (const f of ['pages/CartPage.jsx', 'pages/checkout/CheckoutSummary.jsx', 'pages/PasseioPersonalizado.jsx', 'components/OpcoesCotacaoTranslado.jsx']) { const s = ler('../../turista/src/' + f); assert.match(s, /<PedidoDividido\s/, f); assert.match(s, /divisaoDoErro\(/, f) }
  for (const f of ['pages/Transfers.jsx', 'pages/TransfersDesktop.jsx']) assert.match(ler('../../turista/src/' + f), /\{cotacao\.folha\}/, f)
  const chaves = (l) => Object.keys(JSON.parse(ler(`../../turista/src/i18n/locales/${l}.json`)).pedidoDividido).sort()
  assert.deepEqual(chaves('en'), chaves('pt')); assert.deepEqual(chaves('es'), chaves('pt'))
})

test('a agência vê o veículo pedido antes de aceitar; falha de leitura não esconde o pedido', async () => {
  const { comVeiculosPedidos } = await import('../src/services/veiculosDoPedido.js')
  const linhas = [{ booking_id: 'b1', vehicle_name_snapshot: 'Buggy', quantity: 2 }, { booking_id: 'b1', vehicle_name_snapshot: 'Guia', quantity: 1 }]
  const db = (r) => ({ from: () => ({ select: () => ({ in: async () => r }) }) })
  assert.deepEqual(await comVeiculosPedidos([{ id: 'b1' }, { id: 'b2' }], db({ data: linhas })), [{ id: 'b1', veiculos_pedidos: '2× Buggy + 1× Guia' }, { id: 'b2' }])
  assert.deepEqual(await comVeiculosPedidos([{ id: 'b1' }], db({ error: { message: 'fora' } })), [{ id: 'b1' }])
})

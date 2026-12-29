// Serviço desligado na tela Serviços: os pedidos do site oficial deixam de chegar
// para aquela agência (lista, avisos e aceite), e só para ela.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { cotacoesDesligadas, quemDesligou, quemDesligouReserva, reservasDesligadas } = await import('../src/services/servicoDesligado.js')
const { pedidosVisiveis } = await import('../src/services/lojaPedidos.js')
const { eligibleOperatorsForBooking, explicarRoteamento, operadoresDaCotacao } = await import('../src/services/fleet.js')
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
      if (k === 'is') return (c, v) => (filtros.push((l) => (l[c] ?? null) === v), q)
      if (k === 'maybeSingle' || k === 'single') return () => (um = true, q)
      return () => q
    } })
    return q
  } }
}
const A = 'ag-a', B = 'ag-b', C = 'ag-c'
const desligou = (operator_id, entity_type, entity_id) => ({ operator_id, entity_type, entity_id, is_active: false })
const reserva = (id, service_id, extra = {}) => ({ id, service_type: 'tour', service_id, operator_id: null, status_commercial: 'awaiting_acceptance', status_operational: 'new', ...extra })
const agencias = [A, B, C].map((id) => ({ id, full_name: id, phone: '1', user_type: 'operator', is_active: true, operator_segment: 'fleet', region_ids:['regiao'] }))
const op = (id) => ({ id, user_type: 'operator' })

test('reserva de passeio desligado sai da lista só de quem desligou', async () => {
  const db = banco({ operator_service_preferences: [desligou(A, 'tour', 't1'), { ...desligou(A, 'tour', 't2'), is_active: true }] })
  const fila = [reserva('r1', 't1'), reserva('r2', 't2'), reserva('r3', 't3')]
  assert.deepEqual([...await reservasDesligadas(fila, A, db)], ['r1'])
  assert.equal((await reservasDesligadas(fila, B, db)).size, 0)
})
test('o tipo conta: rota desligada não esconde passeio, e veículo segue a regra dele', async () => {
  const db = banco({ operator_service_preferences: [desligou(A, 'transfer', 'x'), desligou(A, 'vehicle', 'y')] })
  const fila = [reserva('r1', 'x'), reserva('r2', 'y'), reserva('r3', 'x', { service_type: 'transfer' })]
  assert.deepEqual([...await reservasDesligadas(fila, A, db)], ['r3'])
  assert.deepEqual([...await quemDesligou([{ service_type: 'tour', service_id: 'x' }], db)], [])
  assert.deepEqual([...await quemDesligou([{ service_type: 'transfer', service_id: 'x' }, null, { service_type: 'tour' }], db)], [A])
})
test('carrinho: um serviço desligado tira o pedido inteiro; o que já tem agência ou foi cancelado não conta', async () => {
  const g = { order_group_id: 'g1' }, prefs = [desligou(A, 'tour', 't1')]
  const db = (r1) => banco({ operator_service_preferences: prefs, bookings: [reserva('r1', 't1', { ...g, ...r1 }), reserva('r2', 't2', g), reserva('r3', 't2')] })
  const fila = [reserva('r2', 't2', g), reserva('r3', 't2')]
  assert.deepEqual([...await reservasDesligadas(fila, A, db())], ['r2'])
  assert.deepEqual([...await quemDesligouReserva('r2', db())], [A], 'o aviso segue a mesma regra')
  assert.equal((await quemDesligouReserva('r3', db())).size, 0)
  for (const r1 of [{ operator_id: B }, { status_commercial: 'cancelled' }, { status_operational: 'cancelled' }]) {
    assert.equal((await reservasDesligadas(fila, A, db(r1))).size, 0)
    assert.equal((await quemDesligouReserva('r2', db(r1))).size, 0)
  }
  assert.equal((await reservasDesligadas(fila, A, db(), { pedido: false })).size, 0, 'motor de pernas: cada serviço sozinho')
})
test('o que a própria agência criou não passa por Serviços', async () => {
  const db = banco({ operator_service_preferences: [desligou(A, 'tour', 't1'), desligou(B, 'tour', 't1')], tours: [{ id: 't1', owner_operator_id: A }] })
  assert.equal((await reservasDesligadas([reserva('r1', 't1')], A, db)).size, 0)
  assert.equal((await reservasDesligadas([reserva('r1', 't1')], B, db)).size, 1)
})
test('falha de leitura nunca esconde pedido nem cala aviso', async () => {
  const e = { operator_service_preferences: { code: '08006', message: 'x' } }
  assert.equal((await reservasDesligadas([reserva('r1', 't1')], A, banco({}, e))).size, 0)
  assert.equal((await quemDesligouReserva('r1', banco({ bookings: [reserva('r1', 't1')] }, e))).size, 0)
  assert.equal((await cotacoesDesligadas('passeio', ['q1'], A, banco({}, e))).size, 0)
  assert.equal((await cotacoesDesligadas('translado', ['q1'], A, banco({ operator_service_preferences: [desligou(A, 'transfer', 'x')] }, { transfer_quotes: { code: '42703' } }))).size, 0)
})

test('cotações: some a do serviço desligado; sob medida, da loja dela e já respondida ficam', async () => {
  const tour_quotes = [{ id: 'q1', tour_id: 't1' }, { id: 'q2', tour_id: 't2' }, { id: 'q3' }, { id: 'q4', tour_id: 't1', quoted_by_user_id: A, status:'quoted' }, { id: 'q5', tour_id: 't1' }].map(q=>({ region_id:'regiao', status:'pending_quote', ...q }))
  const db = banco({ users:agencias, operator_service_preferences: [desligou(A, 'tour', 't1')], tour_quotes, loja_pedidos: [{ tipo: 'passeio', cotacao_id: 'q5', operator_id: A }] })
  const ids = async (u) => (await pedidosVisiveis('passeio', tour_quotes.map(({ id,status }) => ({ id,status })), u, db)).map((q) => q.id)
  assert.deepEqual(await ids(op(A)), ['q2', 'q3', 'q4', 'q5'])
  assert.deepEqual(await ids(op(B)), ['q1', 'q2', 'q3', 'q4'])
  assert.deepEqual(await ids({ id: 'adm', user_type: 'admin' }), ['q1', 'q2', 'q3', 'q4', 'q5'])
})
test('cotação de ida e volta: a volta não guarda a rota e acompanha a ida', async () => {
  const db = banco({ operator_service_preferences: [desligou(A, 'transfer', 'x')], transfer_quotes: [{ id: 'ida', route_id: 'x' }, { id: 'volta' }, { id: 'avulsa' }],
    turiva_transfer_quote_group_legs: [{ quote_id: 'ida', group_id: 'g' }, { quote_id: 'volta', group_id: 'g' }] })
  assert.deepEqual([...await cotacoesDesligadas('translado', ['ida', 'volta', 'avulsa'], A, db)], ['ida', 'volta'])
  assert.deepEqual([...await cotacoesDesligadas('translado', ['volta'], A, db)], ['volta'], 'responder só a volta também não')
})

test('avisos: quem desligou não recebe, nem quando ninguém mais atende', async () => {
  const base = { users: agencias, bookings: [reserva('r1', 't1')] }
  const quem = async (prefs) => (await eligibleOperatorsForBooking(banco({ ...base, operator_service_preferences: prefs }), 'r1')).map((o) => o.id)
  assert.deepEqual(await quem([]), [A, B, C])
  assert.deepEqual(await quem([desligou(A, 'tour', 't1')]), [B, C])
  assert.deepEqual(await quem([A, B, C].map((a) => desligou(a, 'tour', 't1'))), [])
  const db = banco({ ...base, operator_service_preferences: [desligou(B, 'transfer', 'x')] })
  assert.deepEqual((await operadoresDaCotacao(db, 'terrestre', { service_type: 'transfer', service_id: 'x', region_id:'regiao' })).map((o) => o.id), [A, C])
  assert.deepEqual((await operadoresDaCotacao(db, 'terrestre', { service_type: 'transfer', service_id: undefined, region_id:'regiao' })).map((o) => o.id), [A, B, C], 'sob medida vai para todas as agências da região')
  assert.deepEqual((await operadoresDaCotacao(db, 'terrestre')).map((o) => o.id), [], 'sem região não notifica agência')
  assert.deepEqual((await operadoresDaCotacao(db, 'terrestre',{region_id:'outra'})).map((o) => o.id), [])
})
test('a explicação do admin diz a mesma coisa que os avisos', async () => {
  const r = await explicarRoteamento(banco({ users: agencias, bookings: [reserva('r1', 't1')], operator_service_preferences: [desligou(A, 'tour', 't1')] }), 'r1')
  assert.deepEqual(r.operadores.map((o) => o.recebeu), [false, true, true]); assert.match(r.operadores[0].motivo, /desligou este serviço/)
})

test('regras aplicadas nas rotas, nos avisos e na tela', () => {
  const o = ler('../src/routes/operator.js')
  const rota = (ini) => o.slice(o.indexOf(ini), o.indexOf('\nrouter.', o.indexOf(ini) + 10))
  assert.match(rota("router.get('/bookings'"), /isAdmin \? new Set\(\) : await reservasDesligadas\(daFila/)
  assert.match(rota("router.post('/bookings/group/:groupId/accept'"), /reservasDesligadas\(abertos[^\n]+PEDIDO_COM_DESLIGADO/)
  assert.match(rota("router.post('/bookings/:id/accept'"), /!agenda && \(await reservasDesligadas\(\[bookingRegiao\]/); assert.match(rota("router.post('/bookings/:id/accept'"), /service_type, order_group_id, status_commercial'/)
  assert.match(rota("router.post('/legs/:legId/accept'"), /reservasDesligadas\(/)
  for (const [f, t] of [['tourQuotes', 'passeio'], ['transfers', 'translado']]) {
    const s = ler(`../src/routes/${f}.js`)
    assert.match(s, new RegExp(`user_type === 'operator' && !\\(await donoDoPedido\\('${t}', existing\\.id\\)\\) && \\(await cotacoesDesligadas\\('${t}'`)); assert.match(s, /servico: +\{ service_type/)
  }
  const w = ler('../src/services/whatsapp.js'); assert.match(w, /service_id: quote\.route_id/); assert.match(w, /service_id: quote\.tour_id/)
  assert.match(ler('../src/services/notify.js'), /nenhuma agência foi avisada/)
  assert.match(ler('../../operador/src/components/catalogo/ServicosTuriva.jsx'), /você recebe os pedidos do site da Turiva/)
})


// A loja da agência usa as telas do site oficial (turista/src/lib/lojaAberta.js):
// muda a marca e o que se vende, e a compra é sempre da agência.
import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { destinoDaReserva } from '../src/services/prioridadeAgencia.js'
import * as L from '../../turista/src/lib/lojaAberta.js'
import { recolorir } from '../../turista/src/loja/tema.js'
import { agenciaDaCompra, idDoTrecho, marcarReservasDaLoja } from '../src/services/lojaPedidos.js'
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const T = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
const loja = (x = {}) => L.abrirLoja({ id: 'ag', nome: 'Agência Exemplo Jeri', foto: null, cor: '#0e7c86', passeios: new Set(['a', 'c']), proprios: [{ id: 'z' }], veiculosFora: new Set(['v2']), rotasFora: new Set(['r1']), ...x })
beforeEach(() => L.abrirLoja(null))

test('site oficial: nada muda', () => {
  assert.equal(L.passeiosDaLoja(T), T); assert.equal(L.veiculosDaLoja(T), T); assert.equal(L.rotasDaLoja(T), T)
  assert.equal(L.trocarMarca('Fale com a Turiva'), 'Fale com a Turiva'); assert.equal(L.nomeDaMarca('TURIVA'), 'TURIVA'); assert.equal(L.vendePasseio('b'), true)
  assert.match(L.logoDaMarca(), /logo-icon\.jpeg$/)
})
test('na loja: só o que a agência vende, com os serviços dela por cotação', () => {
  loja()
  assert.deepEqual(L.passeiosDaLoja(T), [{ id: 'z', quote_only: true }, { id: 'a' }, { id: 'c' }])
  assert.deepEqual(L.passeiosDaLoja({ data: T, total: 3 }, 2).data.map((t) => t.id), ['z', 'a'])
  assert.deepEqual(L.veiculosDaLoja([{ id: 'v1' }, { id: 'v2' }]), [{ id: 'v1' }]); assert.deepEqual(L.rotasDaLoja([{ id: 'r1' }, { id: 'r2' }]), [{ id: 'r2' }])
  assert.equal(L.vendePasseio('b'), false); assert.equal(L.vendePasseio('z'), true)
  loja({ passeios: null }); assert.equal(L.passeiosDaLoja(T).length, 4, 'sem escolha, todos')
})
test('na loja: os textos citam a agência, com a concordância certa', () => {
  loja()
  for (const [de, para] of [['A Turiva te chama', 'A Agência Exemplo Jeri te chama'], ['Reserve pelo Turiva com', 'Reserve pela loja Agência Exemplo Jeri com'], ['O Turiva é', 'A loja Agência Exemplo Jeri é'], ['© 2026 Turiva · x', '© 2026 Agência Exemplo Jeri · x']]) assert.equal(L.trocarMarca(de), para)
  assert.match(decodeURIComponent(L.logoDaMarca()), />A<\/text>/)
  assert.match(ler('../../turista/src/i18n/index.js'), /legalPg/, 'os termos continuam sendo da Turiva')
})
test('cor: laranjas viram a cor da agência; o resto fica', () => {
  assert.equal(recolorir('#ff6a00', '#0e7c86'), 'rgb(14 124 134)')
  assert.equal(recolorir('rgba(255, 106, 0, 0.2)', '#0e7c86'), 'rgb(14 124 134 / 0.2)')
  for (const c of ['#ffffff', '#111827', '#16a34a', '#dc2626', '#2563eb', 'rgba(0,0,0,.4)', '#9ca3af']) assert.equal(recolorir(c, '#0e7c86'), c)
})

const banco = (ag, { bloqueada = false, prefs = [] } = {}) => { const gravou = []; return { gravou, from: (t) => { const q = { filtro: {} }; let um = false
  const resp = () => (!um && !['operator_service_preferences', 'vehicles', 'loja_mensalidades'].includes(t) ? { data: [] } : t === 'users' ? { data: q.filtro.username === 'agencia.exemplo' ? ag : null } : t === 'operator_service_preferences' ? { data: prefs } : t === 'vehicles' ? { data: [{ id: 'heli' }] } : { data: bloqueada ? { status: 'bloqueada', bloqueada: true } : null })
  Object.assign(q, { select: () => q, eq: (k, v) => { q.filtro[k] = v; return q }, in: () => q, not: () => q, is: () => q, order: () => q, range: () => q, maybeSingle: async () => (um = true, resp()), single: async () => (um = true, resp()), insert: async (x) => { gravou.push(x); return {} }, then: (ok, no) => Promise.resolve(resp()).then(ok, no) }); return q } } }
const AG = { id: 'ag', full_name: 'Agência', username: 'agencia.exemplo', store_settings: { active: true, personalizada: true, whatsapp: '5588999990002' } }
const passeio = (id, vehicles = []) => [{ service_type: 'tour', service_id: id, vehicles }]

test('compra na loja: ou é da agência, ou não acontece (nunca cai na fila geral)', async () => {
  const sim = '11111111-1111-4111-8111-111111111111', prefs = [{ entity_type: 'tour', entity_id: 'desligado', is_active: false }]
  assert.equal((await agenciaDaCompra('agencia.exemplo', passeio(sim), banco(AG))).id, 'ag')
  const nao = (itens, db, slug = 'agencia.exemplo') => assert.rejects(agenciaDaCompra(slug, itens, db), (e) => e.status === 409)
  await nao(passeio(sim), banco(AG), 'nao.existe')
  await nao(passeio(sim), banco({ ...AG, store_settings: { ...AG.store_settings, active: false } }))
  await nao(passeio(sim), banco({ ...AG, store_settings: { ...AG.store_settings, personalizada: false } }))
  await nao(passeio('desligado'), banco(AG, { prefs }))
  assert.equal((await agenciaDaCompra('agencia.exemplo', passeio(sim), banco(AG, { prefs }))).id, 'ag', 'sem linha em Serviços = ligado')
  await nao(passeio(sim, [{ vehicle_id: 'heli', qty: 1 }]), banco(AG))
  const pay = ler('../src/routes/payments.js')
  assert.equal(pay.match(/(?:const|let) partner = compraNaLoja \? await compraNaLoja\.agenciaDaCompra\(/g).length, 2, 'reserva avulsa e carrinho')
})
test('reserva comprada na loja fica marcada como dela', async () => {
  const db = banco(AG); await marcarReservasDaLoja([{ id: 'b1', service_type: 'tour' }, { id: 'b2', service_type: 'transfer' }], 'ag', db)
  assert.deepEqual(db.gravou[0], [{ tipo: 'passeio', cotacao_id: 'b1', operator_id: 'ag' }, { tipo: 'translado', cotacao_id: 'b2', operator_id: 'ag' }])
})
test('ida e volta na loja: reenviar o mesmo pedido não cria outro par', () => {
  const k = '22222222-2222-4222-8222-222222222222', a = idDoTrecho(k, 'ida', 'u')
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.equal(a, idDoTrecho(k, 'ida', 'u')); assert.notEqual(a, idDoTrecho(k, 'volta', 'u')); assert.notEqual(a, idDoTrecho(k, 'ida', 'outro'))
})
test('loja segue a regra do site: a agência aceita, depois o cliente paga; ninguém mais vê o pedido', () => {
  const pay = ler('../src/routes/payments.js'), op = ler('../src/routes/operator.js')
  assert.equal(pay.match(/\.\.\.destinoDaReserva\(\{/g).length, 2, 'reserva avulsa e carrinho'); assert.equal(pay.match(/aguardaAceite = !!compraNaLoja && !pernas/g).length, 2)
  assert.deepEqual(destinoDaReserva({ parceiro: { id: 'ag' }, aceite: true }), { operator_id: 'ag', status_commercial: 'awaiting_acceptance', status_operational: 'new' }, 'nasce no nome da agência')
  assert.match(op, /\.eq\('operator_id', req\.user\.id\)\.eq\('status_commercial', 'awaiting_acceptance'\)\s*\.order/)
  assert.match(op, /acceptQuery = daLoja \? acceptQuery\.eq\('operator_id', req\.user\.id\) : acceptQuery\.is\('operator_id', null\)/)
  assert.match(op, /upd = daLoja \? upd\.eq\('operator_id', req\.user\.id\) : upd\.is\('operator_id', null\)/)
  const recusa = op.slice(op.indexOf("'/bookings/:id/recusar'"), op.indexOf("'/bookings/:id/start'"))
  assert.equal(recusa.match(/eq\('operator_id', req\.user\.id\)\.eq\('status_commercial', 'awaiting_acceptance'\)/g).length, 2, 'só o próprio pedido, antes do aceite')
})

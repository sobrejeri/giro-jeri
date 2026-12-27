// Turnos do PDV de ponta a ponta: as rotas reais sobre um banco em memória.
import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { randomUUID } from 'node:crypto'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { supabase } = await import('../src/supabase.js')
const { default: pdv, fecharCaixasVencidos } = await import('../src/routes/pdv.js')
const { ultimoCorte, corteDoCaixa, periodo, diaDoTurno } = await import('../src/lib/pdv.js')

const db = { pdv_caixas: [], pdv_movimentos: [], pdv_clientes: [], agencia_vendedores: [] }
let falhar = null
const contem = (a, b) => Array.isArray(b) ? Array.isArray(a) && b.every(x => a.some(y => contem(y, x)))
  : b && typeof b === 'object' ? !!a && typeof a === 'object' && Object.entries(b).every(([k, v]) => contem(a[k], v)) : a === b
class Q {
  constructor(t) { this.t = t; this.f = []; this.op = 'select' }
  select() { return this }
  insert(v) { this.op = 'insert'; this.v = v; return this }
  update(v) { this.op = 'update'; this.v = v; return this }
  eq(k, v) { this.f.push(r => r[k] === v); return this }
  neq(k, v) { this.f.push(r => r[k] !== v); return this }
  is(k) { this.f.push(r => r[k] == null); return this }
  not(k) { this.f.push(r => r[k] != null); return this }
  in(k, v) { this.f.push(r => v.includes(r[k])); return this }
  gte(k, v) { this.f.push(r => r[k] != null && new Date(r[k]) >= new Date(v)); return this }
  lt(k, v) { this.f.push(r => r[k] != null && new Date(r[k]) < new Date(v)); return this }
  contains(k, v) { const o = typeof v === 'string' ? JSON.parse(v) : v; this.f.push(r => contem(r[k], o)); return this }
  order() { return this }
  limit(n) { this.n = n; return this }
  range(a, b) { this.r = [a, b]; return this }
  single() { this.um = true; return this }
  maybeSingle() { this.um = true; return this }
  then(ok, no) { return Promise.resolve().then(() => this.rodar()).then(ok, no) }
  rodar() {
    if (falhar === this.t) return { data: null, error: { message: 'queda do banco' } }
    let l
    if (this.op === 'insert') {
      if (this.t === 'pdv_caixas' && db.pdv_caixas.some(c => c.operator_id === this.v.operator_id && !c.closed_at)) return { data: null, error: { code: '23505', message: 'dup' } }
      const agora = new Date().toISOString()
      const linha = { id: randomUUID(), items: [], detalhes: {}, ...(this.t === 'pdv_caixas' ? { opened_at: agora, closed_at: null, counted_amount: null } : { created_at: agora }), ...JSON.parse(JSON.stringify(this.v)) }
      db[this.t].push(linha); l = [linha]
    } else {
      l = db[this.t].filter(r => this.f.every(f => f(r)))
      if (this.op === 'update') l.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(this.v))))
      l = this.r ? l.slice(this.r[0], this.r[1] + 1) : l.slice(0, Math.min(this.n || 1000, 1000))
    }
    return { data: structuredClone(this.um ? l[0] || null : l), error: null }
  }
}
const OP = randomUUID()
let srv, base
test.before(async () => {
  supabase.from = t => new Q(t)
  const app = express(); app.use(express.json(), (q, _r, n) => { q.user = { id: OP, full_name: 'Agência Exemplo' }; n() }, pdv)
  app.use((e, _q, r, _n) => r.status(500).json({ error: e.message }))
  await new Promise(ok => { srv = app.listen(0, ok) }); base = 'http://127.0.0.1:' + srv.address().port
})
test.after(() => srv.close())
test.beforeEach(() => { for (const k in db) db[k].length = 0; falhar = null })
const ir = async (m, p, body) => { const r = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return { s: r.status, d: await r.json() } }
const venda = (o = {}) => ({ payment_method: 'dinheiro', items: [{ name: 'Litoral Leste', qty: 1, unit_price: 300, veiculo: 'Buggy', executor: { nome: 'Motorista Teste' }, repasse: { valor: 100, pago: false, ...o.repasse } }], ...o.v })
// Empurra o caixa e os lançamentos para o turno anterior.
const virarNoite = (dias = 1) => { const d = v => v && new Date(ultimoCorte().getTime() - (dias - 1) * 864e5 - 3 * 3600e3).toISOString()
  for (const c of db.pdv_caixas) if (!c.closed_at) c.opened_at = d(c.opened_at)
  for (const m of db.pdv_movimentos) { m.created_at = d(m.created_at); m.paid_at = d(m.paid_at) } }

test('caixa esquecido fecha nas 00:59 do turno em que foi usado', () => {
  const agora = new Date('2026-12-23T12:00:00Z')
  assert.equal(corteDoCaixa({ opened_at: '2026-12-20T12:00:00Z' }, [], agora).toISOString(), '2026-12-21T03:59:00.000Z')
  assert.equal(corteDoCaixa({ opened_at: '2026-12-20T12:00:00Z' }, [{ created_at: '2026-12-21T15:00:00Z' }], agora).toISOString(), '2026-12-22T03:59:00.000Z', 'não fecha antes do último lançamento')
})

test('esqueceu aberto: abrir hoje fecha o de ontem; a gaveta pode ser contada depois, uma vez', async () => {
  assert.equal((await ir('POST', '/caixa/abrir', { opening_amount: 50 })).s, 201)
  assert.equal((await ir('POST', '/vendas', venda())).s, 201)
  virarNoite()
  assert.equal((await ir('POST', '/caixa/abrir', { opening_amount: 0 })).s, 201, 'não esbarra no caixa de ontem')
  const [t] = (await ir('GET', '/caixas')).d
  assert.deepEqual([t.automatico, t.expected_amount, t.counted_amount, t.lancamentos, t.resumo.liquido], [true, 350, null, 1, 200])
  assert.equal((await ir('POST', `/caixas/${t.id}/contagem`, { counted_amount: 340 })).s, 200)
  assert.equal((await ir('POST', `/caixas/${t.id}/contagem`, { counted_amount: 350 })).s, 409)
  const [t2] = (await ir('GET', '/caixas')).d
  assert.deepEqual([t2.counted_amount, t2.automatico], [340, true])
})

test('venda a receber de ontem, recebida hoje: entra no turno e no dia de hoje, uma vez só', async () => {
  await ir('POST', '/caixa/abrir', { opening_amount: 0 })
  const v = (await ir('POST', '/vendas', venda({ v: { status: 'pending' } }))).d
  let c = (await ir('GET', '/caixa')).d.caixa
  assert.deepEqual([c.resumo.vendas, c.resumo.a_receber, c.resumo.liquido], [0, 300, 0], 'pendente não deixa o líquido negativo')
  virarNoite(); await fecharCaixasVencidos()
  const sem = await ir('PATCH', '/movimentos/' + v.id, { status: 'paid', payment_method: 'pix' })
  assert.deepEqual([sem.s, sem.d.code], [409, 'caixa_fechado'], 'sem caixa o valor sumiria dos turnos')
  await ir('POST', '/caixa/abrir', { opening_amount: 0 })
  assert.equal((await ir('PATCH', '/movimentos/' + v.id, { status: 'paid', payment_method: 'dinheiro' })).s, 200)
  c = (await ir('GET', '/caixa')).d.caixa
  const dia = (await ir('GET', '/movimentos?periodo=diario&data=' + diaDoTurno())).d
  assert.deepEqual([c.resumo.vendas, c.expected_amount, dia.resumo.vendas], [300, 300, 300], 'turno, gaveta e dia batem')
  const ontem = new Date(Date.parse(periodo('diario', diaDoTurno()).inicio) - 864e5 + 3600e3)
  assert.equal((await ir('GET', '/movimentos?periodo=diario&data=' + diaDoTurno(ontem))).d.resumo.vendas, 0)
})

test('repasse em dinheiro sai da gaveta de quem pagou; em Pix, não', async () => {
  await ir('POST', '/caixa/abrir', { opening_amount: 50 })
  await ir('POST', '/vendas', venda({ repasse: { pago: true, forma: 'dinheiro' } }))
  await ir('POST', '/vendas', venda({ repasse: { pago: true } }))
  assert.equal((await ir('GET', '/caixa')).d.caixa.expected_amount, 550)
  const v = (await ir('POST', '/vendas', venda())).d
  virarNoite(); await fecharCaixasVencidos()
  await ir('POST', '/caixa/abrir', { opening_amount: 500 })
  let m = (await ir('GET', '/movimentos')).d
  assert.equal(m.repasses_pendentes.length, 1); assert.equal(m.repasses_pendentes[0].movimento_id, v.id)
  assert.equal((await ir('POST', `/movimentos/${v.id}/repasse-pago`, { indice: 0, forma: 'dinheiro' })).s, 200)
  assert.equal((await ir('POST', `/movimentos/${v.id}/repasse-pago`, { indice: 0, forma: 'dinheiro' })).s, 409, 'não paga duas vezes')
  assert.equal((await ir('GET', '/caixa')).d.caixa.expected_amount, 400, 'venda de ontem, repasse saiu da gaveta de hoje')
  const [ontem] = (await ir('GET', '/caixas')).d
  assert.deepEqual([ontem.expected_amount, ontem.resumo.liquido], [850, 600], 'o turno de ontem não muda')
  m = (await ir('GET', '/movimentos')).d; assert.equal(m.repasses_pendentes.length, 0)
})

test('lançamento livre: repasse pendente também pode ser pago', async () => {
  await ir('POST', '/caixa/abrir', { opening_amount: 0 })
  const v = (await ir('POST', '/vendas-livres', { description: 'Transfer', total: 200, payment_method: 'pix', detalhes: { executor: { nome: 'Motorista Teste' }, repasse: { valor: 80 } } })).d
  assert.equal((await ir('GET', '/movimentos')).d.repasses_pendentes[0].indice, null)
  const d = (await ir('POST', `/movimentos/${v.id}/repasse-pago`, { indice: null, forma: 'pix' })).d
  assert.equal(d.detalhes.repasse.pago, true); assert.equal(d.detalhes.executor.nome, 'Motorista Teste')
})

test('turno fechado não muda: cancelar só no turno aberto', async () => {
  await ir('POST', '/caixa/abrir', { opening_amount: 0 })
  const a = (await ir('POST', '/vendas', venda())).d, b = (await ir('POST', '/vendas', venda())).d
  assert.equal((await ir('PATCH', '/movimentos/' + a.id, { status: 'cancelled' })).s, 200)
  virarNoite()
  const r = await ir('PATCH', '/movimentos/' + b.id, { status: 'cancelled' })
  assert.deepEqual([r.s, r.d.code], [409, 'turno_fechado'])
})

test('mais de 1000 lançamentos não cortam o total; erro no banco não fecha com valor errado', async () => {
  const c = (await ir('POST', '/caixa/abrir', { opening_amount: 0 })).d
  for (let i = 0; i < 1500; i++) db.pdv_movimentos.push({ id: randomUUID(), operator_id: OP, caixa_id: c.id, kind: 'venda', items: [], detalhes: {}, total: 1, status: 'paid', payment_method: 'dinheiro', created_at: c.opened_at, paid_at: c.opened_at })
  assert.equal((await ir('GET', '/caixa')).d.caixa.expected_amount, 1500)
  virarNoite(); falhar = 'pdv_movimentos'
  assert.equal(await fecharCaixasVencidos(), 0); assert.equal(db.pdv_caixas[0].closed_at, null)
  falhar = null
  assert.equal(await fecharCaixasVencidos(), 1); assert.equal(db.pdv_caixas[0].expected_amount, 1500)
})

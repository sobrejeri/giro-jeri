// A agência do plano Completo escolhe quanto o cliente paga pelo Pix na loja dela.
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const { lojaSchema, lerLoja, lojaPublica, OPCOES_SINAL, SINAL_PADRAO } = await import('../src/lib/lojaAgencia.js')
const { anexarPctDoSinal, anexarPctNasCotacoes, sinalDaLoja } = await import('../src/services/lojaPedidos.js')
const { contaDoSinal } = await import('../../operador/src/lib/sinalLoja.js')
const { comparacao } = await import('../../operador/src/lib/mensalidade.js')
const cliente = await import('../../turista/src/lib/sinal.js')
const { sinalEmAberto } = await import('../../turista/src/lib/statusReserva.js')
const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
const SQL = ler('../../../supabase/migrations/20261229100000_turiva_sinal_da_agencia.sql')

const banco = (tabelas) => ({ from: (t) => { const q = new Proxy({}, { get: (_, k) => (k === 'then' ? (f) => f(tabelas[t] || { data: [], error: null }) : () => q) }); return q } })
const emDia = (pacote) => ({ data: { operator_id: 'a', pacote, plano: 'mensal', vence_em: '2099-01-01' }, error: null })

test('só quatro opções, e sem escolha vale 15%', () => {
  assert.deepEqual(OPCOES_SINAL, [15, 30, 50, 100]); assert.equal(SINAL_PADRAO, 15)
  for (const v of OPCOES_SINAL) assert.equal(lojaSchema.safeParse({ sinal_pct: v }).success, true)
  for (const v of [0, 14, 20, 99, 101, -30, '50', null]) assert.equal(lojaSchema.safeParse({ sinal_pct: v }).success, false, String(v))
  assert.equal(lerLoja({}).sinal_pct, 15); assert.equal(lerLoja({ sinal_pct: 77 }).sinal_pct, 15); assert.equal(lerLoja({ sinal_pct: 50 }).sinal_pct, 50)
  assert.equal('sinal_pct' in lojaPublica(lerLoja({ active: true, sinal_pct: 50 })), false, 'a escolha crua não vai para o site: só a que vale')
})

// Uma agência por caso: a leitura do plano fica 30 segundos na memória do servidor.
test('vale só no plano Completo e com o SQL aplicado', async () => {
  const loja = lerLoja({ sinal_pct: 50 }), pronto = { data: [], error: null }
  assert.equal(await sinalDaLoja('a1', loja, banco({ agencia_mensalidades: emDia('completo'), loja_pedidos: pronto })), 50)
  assert.equal(await sinalDaLoja('a2', loja, banco({ agencia_mensalidades: emDia('essencial'), loja_pedidos: pronto })), 15)
  assert.equal(await sinalDaLoja('a3', loja, banco({ agencia_mensalidades: { data: null, error: null }, loja_pedidos: pronto })), 15, 'sem plano')
  assert.equal(await sinalDaLoja('a4', loja, banco({ agencia_mensalidades: emDia('completo'), loja_pedidos: { data: null, error: { code: '42703' } } })), 15, 'sem o SQL')
  assert.equal(await sinalDaLoja('a', lerLoja({}), banco({})), 15)
})

test('reserva e cotação levam a porcentagem gravada no pedido', async () => {
  const db = banco({ loja_pedidos: { data: [{ cotacao_id: 'c1', operator_id: 'a', sinal_bps: 5000 }], error: null } })
  const cotacoes = [{ id: 'c1', status: 'quoted' }, { id: 'c2', status: 'quoted' }]; await anexarPctNasCotacoes(cotacoes, db)
  assert.deepEqual(cotacoes.map((c) => c.sinal_pct), [50, undefined])
  const falha = { from: () => { throw new Error('fora do ar') } }
  assert.deepEqual(await anexarPctNasCotacoes([{ id: 'c1', status: 'quoted' }], falha), [{ id: 'c1', status: 'quoted' }], 'a lista abre mesmo assim')
  const semSql = banco({ loja_pedidos: { data: null, error: { code: '42703' } } }), r = [{ id: 'b1', operator_id: 'a' }]
  await anexarPctDoSinal(r, semSql); assert.equal(r[0].sinal_pct, undefined)
})

test('as contas do painel, do site e do banco fecham em centavos', () => {
  for (const total of [0.01, 1, 10.1, 103.5, 207, 333.33, 1999.99]) for (const pct of OPCOES_SINAL) {
    const c = contaDoSinal(total, pct, 0.0099), cent = (v) => Math.round(v * 100)
    assert.equal(cent(c.sinal) + cent(c.saldo), cent(total)); assert.equal(cent(c.repasse) + cent(c.taxa), cent(c.sinal))
    assert.equal(cliente.sinalDe(total, pct), c.sinal, `${total} a ${pct}%`); assert.equal(cliente.restanteDe(total, pct), c.saldo)
  }
  assert.deepEqual(contaDoSinal(200, 100, 0.0099), { sinal: 200, saldo: 0, taxa: 1.98, repasse: 198.02 })
  assert.equal(cliente.pctSinal({}), 15); assert.equal(cliente.pctSinal({ sinal_pct: 300 }), 15); assert.equal(cliente.pagaTudo({ sinal_pct: 100 }), true)
})

test('pagou tudo: o site não diz que ainda falta pagar', () => {
  const paga = { status_commercial: 'paid', payment_model: 'deposit', status_operational: 'assigned' }
  assert.equal(sinalEmAberto({ ...paga, sinal: { saldo_centavos: 0 } }), false)
  assert.match(ler('../src/services/whatsapp.js'), /não cobre nada no embarque/)
})

test('comparativo dos planos só fala do sinal quando o servidor já deixa escolher', () => {
  const linha = (l) => l.find(([r]) => /Sinal/.test(r))
  assert.equal(linha(comparacao({ min: 15, max: 15 })), undefined)
  assert.deepEqual(linha(comparacao({ min: 15, max: 15 }, true)).slice(1), ['15%', 'Você escolhe'])
})

test('SQL: congela no pedido, aplica duas vezes sem erro e ninguém de fora executa', () => {
  assert.match(SQL, /ADD COLUMN IF NOT EXISTS sinal_bps/i); assert.match(SQL, /^\s*BEGIN;/m); assert.match(SQL, /COMMIT;\s*$/)
  assert.match(SQL, /REVOKE ALL ON FUNCTION public\.turiva_sinal_bps[^;]*anon/i); assert.match(SQL, /RAISE EXCEPTION/i)
  assert.doesNotMatch(SQL, /\b(DROP TABLE|TRUNCATE|DELETE FROM)\b/i)
})

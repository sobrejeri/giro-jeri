// Cupom que a agência cria para valer só na loja dela.
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const { cupomServe, cupomDeLojaLiberado, motivoDaRecusa } = await import('../src/services/catalogoAgencia.js')
const { descontoDoCupom } = await import('../src/services/priceEngine.js')
const { cupomSchema } = await import('../src/lib/catalogoAgencia.js')
const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')

test('só na loja: vale para tudo que a dona vende lá, e em nenhum outro lugar', () => {
  const c = { owner_operator_id: 'a', so_na_loja: true }
  assert.equal(cupomServe(c, null, 'a'), true, 'serviço da Turiva na loja dela'); assert.equal(cupomServe(c, 'a', 'a'), true, 'serviço dela na loja dela')
  assert.equal(cupomServe(c, null, null), false, 'site oficial'); assert.equal(cupomServe(c, 'a', null), false, 'serviço dela no site oficial'); assert.equal(cupomServe(c, 'a'), false)
  assert.equal(cupomServe(c, null, 'b'), false, 'outra loja'); assert.equal(cupomServe({ so_na_loja: true }, null, null), false, 'sem dona')
  assert.match(motivoDaRecusa(c), /só na loja da agência/)
})

test('cupons que já existem seguem a regra de sempre, com ou sem loja', () => {
  for (const loja of [null, 'a', 'b']) {
    assert.equal(cupomServe({ owner_operator_id: 'a', so_na_loja: false }, 'a', loja), true); assert.equal(cupomServe({ owner_operator_id: 'a' }, null, loja), false)
    assert.equal(cupomServe({}, 'a', loja), false)
  }
})

test('cupom da Turiva: só no site oficial, nunca na loja de uma agência', () => {
  assert.equal(cupomServe({}, null), true); assert.equal(cupomServe({ owner_operator_id: null, so_na_loja: false }, null, null), true)
  assert.equal(cupomServe({}, null, 'a'), false); assert.equal(cupomServe({ so_na_loja: false }, null, 'b'), false)
  assert.equal(motivoDaRecusa({}, 'a', true), 'Este cupom não vale nesta loja'); assert.match(motivoDaRecusa({}, null, true), /serviços escolhidos/)
  assert.match(motivoDaRecusa({ owner_operator_id: 'a' }, 'a'), /serviço escolhido/)
  assert.match(ler('../../turista/src/lib/oferta.js'), /if \(lojaAtual\(\)\) return null/)
})

test('desconto: porcentagem arredonda no centavo, valor fixo e teto nunca passam do preço', () => {
  assert.equal(descontoDoCupom({ discount_type: 'percentage', discount_value: 10 }, 103.55), 10.36)
  assert.equal(descontoDoCupom({ discount_type: 'percentage', discount_value: 50, max_discount_amount: 30 }, 200), 30)
  assert.equal(descontoDoCupom({ discount_type: 'fixed', discount_value: 50 }, 200), 50); assert.equal(descontoDoCupom({ discount_type: 'fixed', discount_value: 50 }, 20), 20)
})

test('formulário aceita a escolha e a tela antiga (sem o campo) continua salvando', () => {
  const c = { code: 'LOJA10', discount_type: 'percentage', discount_value: 10 }
  assert.equal(cupomSchema.parse({ ...c, so_na_loja: true }).so_na_loja, true); assert.equal('so_na_loja' in cupomSchema.parse(c), false)
  assert.equal(cupomSchema.safeParse({ ...c, so_na_loja: 'sim' }).success, false); assert.equal(cupomSchema.safeParse({ ...c, owner_operator_id: 'b' }).success, false)
})

test('sem o SQL a opção não aparece; quem diz a loja é o servidor', async () => {
  const db = (error) => ({ from: () => ({ select: () => ({ limit: async () => ({ data: [], error }) }) }) })
  assert.equal(await cupomDeLojaLiberado(db(null)), true); assert.equal(await cupomDeLojaLiberado(db({ code: '42703' })), false)
  const p = ler('../src/routes/payments.js')
  assert.match(p, /lojaId: compraNaLoja \? partner\.id : null/); assert.match(p, /agenciaDaLoja\(loja\)/)
  assert.match(ler('../../turista/src/lib/api.js'), /validate-coupon', \{ method: 'POST', body: naLoja\(body\)/)
  const sql = ler('../../../supabase/migrations/20261230100000_turiva_cupom_da_loja.sql')
  assert.match(sql, /ADD COLUMN IF NOT EXISTS so_na_loja BOOLEAN NOT NULL DEFAULT FALSE/); assert.match(sql, /CHECK \(NOT so_na_loja OR owner_operator_id IS NOT NULL\)/)
})

// Programa de afiliados: código sem curinga, indicação que sobrevive à cotação,
// link que sempre rende comissão e aviso quando a comissão já paga cai.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { resolveAffiliate, guardarIndicacao, indicacaoDaCotacao } from '../src/services/affiliateCommission.js'

const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const ANA = { id: 'ana', full_name: 'Ana Exemplo', affiliate_code: 'ANAAB12' }

// Banco falso: só o que estas funções usam.
function banco({ erroNoUpdate = null } = {}) {
  const feitos = []
  return { feitos, buscas: 0, from(tabela) {
    const db = this
    if (tabela === 'users') return { select: () => ({ ilike: (_c, v) => { db.buscas++; return { eq: () => ({ maybeSingle: async () => ({ data: v.toUpperCase() === ANA.affiliate_code ? ANA : null }) }) } } }) }
    return { update: (linha) => ({ in: async (_c, ids) => { feitos.push({ tabela, linha, ids }); return { error: erroNoUpdate } } }) }
  } }
}

test('código só com letras e números: curinga nem chega ao banco', async () => {
  const db = banco()
  for (const c of ['ANA%', 'ANA____', '%', 'ANA*', '', null, 'a b', { x: 1 }]) assert.equal(await resolveAffiliate(c, db), null, String(c))
  assert.equal(db.buscas, 0)
  assert.equal((await resolveAffiliate(' anaab12 ', db)).id, 'ana')
})

test('pedido de cotação guarda quem indicou, menos a própria pessoa', async () => {
  const db = banco()
  await guardarIndicacao('transfer_quotes', ['ida', 'volta'], 'ANAAB12', 'cliente', db)
  assert.deepEqual(db.feitos, [{ tabela: 'transfer_quotes', linha: { affiliate_id: 'ana' }, ids: ['ida', 'volta'] }])
  await guardarIndicacao('tour_quotes', ['q'], 'ANAAB12', 'ana', db)
  await guardarIndicacao('tour_quotes', ['q'], 'NAOEXISTE', 'cliente', db)
  await guardarIndicacao('tour_quotes', ['q'], undefined, 'cliente', db)
  assert.equal(db.feitos.length, 1)
})

test('sem a coluna no banco (SQL pendente) o pedido de cotação não cai', async () => {
  await guardarIndicacao('tour_quotes', ['q'], 'ANAAB12', 'cliente', banco({ erroNoUpdate: { code: 'PGRST204' } }))
})

test('aceite: vale quem ficou no pedido; sem isso, o código enviado agora', async () => {
  const db = banco(), marca = (id) => ({ affiliate_id: id, source_channel: 'affiliate_link' })
  assert.deepEqual(await indicacaoDaCotacao({ user_id: 'c', affiliate_id: 'beto' }, 'ANAAB12', db), marca('beto'))
  assert.deepEqual(await indicacaoDaCotacao({ user_id: 'c' }, 'ANAAB12', db), marca('ana'))
  assert.deepEqual(await indicacaoDaCotacao({ user_id: 'ana' }, 'ANAAB12', db), {})
  assert.deepEqual(await indicacaoDaCotacao({ user_id: 'c' }, undefined, db), {})
})

test('as duas cotações gravam a indicação no pedido e na reserva', () => {
  for (const rota of ['tourQuotes', 'transfers']) {
    const s = ler(`../src/routes/${rota}.js`)
    assert.match(s, /affiliate_code: indicadoPor/, rota)
    assert.match(s, /await guardarIndicacao\('(tour|transfer)_quotes', \[data\.id\], indicadoPor, req\.user\.id\)/, rota)
    assert.match(s, /\.\.\.await indicacaoDaCotacao\(quote, req\.body\?\.affiliate_code\)/, rota)
  }
  const api = ler('../../turista/src/lib/api.js')
  assert.equal(api.match(/\/accept`, \{ method: 'POST', body: indicacao\(\) \}/g).length, 2)
  assert.match(api, /naLoja\(\{ \.\.\.body, \.\.\.indicacao\(\) \}\)/)
})

test('painel: link do site oficial, taxa zero e dia no relógio de quem vê', () => {
  const s = ler('../../turista/src/pages/Affiliate.jsx')
  assert.match(s, /\$\{window\.location\.origin\}\$\{import\.meta\.env\.BASE_URL\}a\/\$\{code\}/)
  assert.doesNotMatch(s, /linkInterno/)
  assert.match(s, /Number\(data\?\.percent \?\? 5\)/)
  assert.match(s, /format\(c\.quando, 'yyyy-MM-dd'\) === iso/)
})

test('textos novos nos três idiomas', () => {
  for (const l of ['pt', 'en', 'es']) {
    const { affiliatePg: a, miscPg: { affiliateLink: b } } = JSON.parse(ler(`../../turista/src/i18n/locales/${l}.json`))
    for (const k of ['pausedTitle', 'pausedDesc', 'loadError', 'storeNote']) assert.ok(a[k], `${l} ${k}`)
    for (const k of ['couponOrCode', 'haveCoupon', 'haveCouponOrCode', 'registered', 'ownCode']) assert.ok(b[k], `${l} ${k}`)
    assert.match(a.shareText, /\{\{link\}\}/); assert.doesNotMatch(a.shareText, /Jericoacoara/)
  }
})

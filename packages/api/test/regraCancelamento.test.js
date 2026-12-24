// Regra escolhida pelo dono (dez/2026): antes de pagar, sem custo; depois do
// sinal pago, revisão manual. Havia três regras escritas ao mesmo tempo:
// "gratuito até 24h/72h", uma tabela de taxas e a tela do Pix.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'

const raiz = new URL('../../', import.meta.url)
const ler = (p) => readFile(new URL(p, raiz), 'utf8')

test('nenhuma frase promete cancelamento gratuito por prazo', async () => {
  const proibido = /cancel[^".]{0,30}(gratuit|gr[aá]tis|free of charge)|free cancel|(24|72) ?(h|horas|hours) (antes|before)/i
  for (const l of ['pt', 'en', 'es']) {
    assert.doesNotMatch(await ler(`turista/src/i18n/locales/${l}.json`), proibido, l)
  }
  for (const f of ['pages/Legal.jsx', 'pages/Auth.jsx', 'pages/TourDetail.jsx', 'pages/BookingDetail.jsx', 'pages/checkout/CheckoutSummary.jsx']) {
    const codigo = (await ler('turista/src/' + f)).replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    assert.doesNotMatch(codigo, proibido, f)
  }
  assert.doesNotMatch(await ler('api/src/routes/bookings.js'), /Cancelamento gratuito|5 dias úteis/)
})

test('a mesma frase vale para passeio, translado, resumo e detalhe', async () => {
  for (const l of ['pt', 'en', 'es']) {
    const d = JSON.parse(await ler(`turista/src/i18n/locales/${l}.json`))
    assert.deepEqual(Object.keys(d.policy), ['cancel'], l)
  }
  for (const f of ['TourDetail.jsx', 'BookingDetail.jsx', 'checkout/CheckoutSummary.jsx']) {
    assert.match(await ler('turista/src/pages/' + f), /t\('policy\.cancel'\)/, f)
  }
})

test('a página de cancelamento explica a revisão e não tem mais tabela de taxas', async () => {
  const legal = await ler('turista/src/pages/Legal.jsx')
  assert.match(legal, /análise da nossa equipe/)
  assert.match(legal, /direitos garantidos por lei ao consumidor/)
  assert.doesNotMatch(legal, /LinhaTaxa/)
  assert.ok(!(await readdir(new URL('turista/src/lib/', raiz))).includes('cancelamento.js'))
})

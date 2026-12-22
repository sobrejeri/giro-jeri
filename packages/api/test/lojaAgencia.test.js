// Lojinha da agência (/loja/<slug>): mini-site com cotação direto no WhatsApp
// da agência, como a Turiva atende hoje.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { lojaSchema, lerLoja, lojaPublica } from '../src/lib/lojaAgencia.js'
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')

test('WhatsApp: aceita com ou sem 55 e recusa número curto', () => {
  assert.equal(lojaSchema.parse({ whatsapp: '(88) 99999-0002' }).whatsapp, '5588999990002')
  assert.equal(lojaSchema.parse({ whatsapp: '+55 88 99999-0002' }).whatsapp, '5588999990002')
  assert.equal(lojaSchema.parse({ whatsapp: '' }).whatsapp, null)
  assert.equal(lojaSchema.safeParse({ whatsapp: '9999' }).success, false)
  assert.equal(lojaSchema.parse({ instagram: 'https://instagram.com/agencia.x/' }).instagram, 'agencia.x')
  assert.equal(lojaSchema.safeParse({ color: '#123456' }).success, false, 'só as cores da paleta')
  assert.equal(lojaSchema.safeParse({ extra: 1 }).success, false)
})

test('loja só aparece ligada com WhatsApp; desligada não expõe contato', () => {
  assert.equal(lerLoja({ active: true }).active, false)
  const off = lojaPublica({ active: false, whatsapp: '5588999990002', instagram: 'x' }, 'https://c/capa.jpg')
  assert.equal(off.whatsapp, null); assert.equal(off.instagram, null)
  const on = lojaPublica({ active: true, whatsapp: '5588999990002' }, 'http://inseguro')
  assert.equal(on.whatsapp, '5588999990002'); assert.equal(on.cover_url, null)
})

test('página e painel: cotação pelo WhatsApp, sem carrinho', () => {
  assert.match(ler('../../turista/src/App.jsx'), /<Route path="\/loja\/:slug" element=\{<LojaAgencia \/>\} \/>/)
  const loja = ler('../../turista/src/pages/LojaAgencia.jsx')
  assert.match(loja, /https:\/\/wa\.me\/\$\{whatsapp\}\?text=/)
  assert.doesNotMatch(loja, /useCart|upsertItem/)
  assert.match(loja, /if \(!loja\.active \|\| !loja\.whatsapp\)/)
  assert.match(ler('../src/routes/partner.js'), /res\.json\(\{ id: p\.id, slug: p\.partner_slug/)
  const rotas = ler('../src/routes/operator.js')
  assert.ok(rotas.indexOf("router.put('/store'") > rotas.indexOf('router.use(authenticate, requireOperator)'), 'salvar a loja exige login de operador')
  assert.match(ler('../../operador/src/App.jsx'), /<Route path="loja"\s+element=\{<MinhaLoja \/>\} \/>/)
})

test('vitrine: sugestões da Turiva ativadas na loja não mexem nos pedidos', () => {
  assert.deepEqual(lojaSchema.parse({ tour_ids: ['aaaaaaaa-aaaa-4aaa-8aaa-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001'] }).tour_ids, ['aaaaaaaa-aaaa-4aaa-8aaa-000000000001'])
  assert.equal(lerLoja({}).tour_ids, null)
  assert.equal('tour_ids' in lojaPublica({ active: true, whatsapp: '5588999990002', tour_ids: [] }, null), false)
  const rotas = ler('../src/routes/operator.js')
  assert.match(rotas, /store_services,/)
  assert.doesNotMatch(rotas, /operator_service_preferences'\)\s*\.(upsert|update|insert)[^;]*tour_ids/, 'vitrine não grava nas preferências de pedidos')
  assert.match(ler('../../turista/src/pages/LojaAgencia.jsx'), /dados\?\.store_services/)
})

test('endereço da loja é o @ da agência: turivabrasil.com/loja/becodepedra', () => {
  const parceiro = ler('../src/routes/partner.js')
  assert.match(parceiro, /await resolvePartner\(req\.params\.slug\) \|\| await resolverEnderecoDaLoja\(req\.params\.slug\)/)
  assert.match(parceiro, /\.eq\('username', s\)\.eq\('user_type', 'operator'\)/, 'só @ de agência abre loja')
  assert.match(parceiro, /res\.json\(\{ id: p\.id, slug: p\.partner_slug/, 'a venda continua atribuída pelo slug do link /c/')
  assert.doesNotMatch(ler('../src/routes/payments.js'), /resolverEnderecoDaLoja/, 'pagamento não muda')
  assert.match(ler('../src/routes/operator.js'), /slug: data\.username \|\| data\.partner_slug \|\| null/)
  // @ não tem hífen e o slug do /c/ sempre tem: um nunca abre a loja do outro.
  assert.doesNotMatch('becodepedra', /-/)
  assert.match(ler('../../operador/src/pages/MinhaLoja.jsx'), /É o seu @\{data\.username\}/)
})

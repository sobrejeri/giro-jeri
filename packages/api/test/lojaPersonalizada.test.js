// Loja personalizada: o app do Turiva com a marca da agência. O cliente que
// entrou por uma agência não pode cair no Turiva oficial.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
import { lojaSchema, lerLoja, lojaPublica } from '../src/lib/lojaAgencia.js'
import { lojaAtual, raizDoApp } from '../../turista/src/lib/lojaAtual.js'
import { linkCotacao, paraCartao } from '../../turista/src/loja/cotacao.js'
import { tonsDaCor } from '../../turista/src/loja/tema.js'
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')

test('quem decide a loja é o endereço, em qualquer tela dela', () => {
  for (const c of ['/loja/agencia.x', '/loja/agencia.x/', '/loja/agencia.x/eventos', '/loja/agencia.x/passeio/1']) {
    assert.equal(lojaAtual(c, '/'), 'agencia.x'); assert.equal(raizDoApp(c, '/'), '/loja/agencia.x/')
  }
  for (const c of ['/', '/passeios', '/loja', '/loja/', '/lojas/x', '/eventos/loja/x', '/loja/<script>']) {
    assert.equal(lojaAtual(c, '/'), null, c); assert.equal(raizDoApp(c, '/'), '/')
  }
  assert.equal(raizDoApp('/giro-jeri/loja/x1/login', '/giro-jeri/'), '/giro-jeri/loja/x1/')
})

test('a loja personalizada é o próprio site oficial, com a vitrine da agência', () => {
  const app = ler('../../turista/src/loja/AppDaLoja.jsx'), oficial = ler('../../turista/src/App.jsx')
  assert.match(app, /if \(personalizada\) return <AppOficial\/>/)
  // Links da primeira versão da loja continuam abrindo.
  assert.match(oficial, /path="\/passeio\/:id"/); assert.match(oficial, /path="\/translado" element=\{<Navigate to="\/transfers" replace \/>\}/)
  const main = ler('../../turista/src/main.jsx')
  assert.match(main, /loja \? <AppDaLoja \/> : <App \/>/); assert.match(main, /popstate', \(\) => \{ if \(lojaAtual\(\) !== loja\)/)
  assert.match(ler('../../turista/src/lib/api.js'), /const base = raizDoApp\(\)/, 'login vencido continua na loja')
  assert.match(ler('../../turista/index.html'), /\.na-loja #splash > \* \{ display: none !important; \}/)
})

test('só o admin libera a loja personalizada; salvar a loja não desfaz', () => {
  assert.equal(lojaSchema.safeParse({ personalizada: true }).success, false)
  assert.equal(lerLoja({}).personalizada, false); assert.equal(lerLoja({ personalizada: 'sim' }).personalizada, false)
  const salva = { ...lerLoja({ personalizada: true, whatsapp: '5588999990002' }), ...lojaSchema.parse({ bio: 'oi' }) }
  assert.equal(lerLoja(salva).personalizada, true)
  assert.equal(lojaPublica({ active: true, personalizada: true, whatsapp: '5588999990002' }, null).personalizada, true)
  assert.match(ler('../src/routes/admin.js'), /router\.use\('\/agency-stores', requireAdmin, adminStores\)/)
})

test('pedido vai preenchido para o WhatsApp da agência', () => {
  const u = decodeURIComponent(linkCotacao('5588999990002', 'Agência X', { passeio: 'Litoral', data: '2027-01-05', pessoas: 3 }))
  assert.match(u, /^https:\/\/wa\.me\/5588999990002\?text=Olá, Agência X!/); assert.match(u, /Litoral\.\nData: 05\/01\/2027\nNúmero de pessoas: 3$/)
  assert.match(decodeURIComponent(linkCotacao('55', 'X')), /Data:\nNúmero de pessoas:$/)
  assert.equal(paraCartao({ price_from: null }).quote_only, true)
  assert.equal(paraCartao({ price_from: 90, own: true }).is_shared_enabled, false, 'serviço próprio não diz "por pessoa"')
})

test('cor da agência gera os tons; o padrão continua o laranja do Turiva', () => {
  const t = tonsDaCor('#0e7c86'); assert.equal(t.DEFAULT, '14 124 134'); assert.match(t[50], /^24\d 2\d\d 2\d\d$/)
  assert.match(ler('../../turista/src/index.css'), /--brand: 255 106 0;/); assert.match(ler('../../turista/src/index.css'), /--orange-500: 249 115 22;/)
})

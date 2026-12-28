// Pedido de cotação sem cadastro: entrada só com WhatsApp + código.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

process.env.SUPABASE_URL ||= 'http://x'
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'chave-de-teste-com-mais-de-32-caracteres'

const { assinarLoginToken, lerLoginToken, emailTecnico, telefonePodeEntrar } = await import('../src/routes/whatsappLogin.js')
const { mesmoNumero } = await import('../src/lib/phone.js')
const fonte = fs.readFileSync(new URL('../src/routes/whatsappLogin.js', import.meta.url), 'utf8')

test('token do código: vale 15 min, não aceita adulteração nem outro propósito', () => {
  const agora = Date.parse('2026-12-16T12:00:00Z')
  const t = assinarLoginToken({ user_id: 'u1', e164: '+5588999990002' }, agora)
  assert.equal(lerLoginToken(t, agora).user_id, 'u1')
  assert.equal(lerLoginToken(t, agora + 16 * 60_000), null, 'expira')
  const [corpo, sig] = t.split('.')
  const outro = Buffer.from(JSON.stringify({ purpose: 'whatsapp-login', user_id: 'u2', exp: 9e9 })).toString('base64url')
  assert.equal(lerLoginToken(`${outro}.${sig}`, agora), null, 'troca de conta barrada')
  assert.equal(lerLoginToken(`${corpo}.x`, agora), null)
  assert.equal(lerLoginToken('', agora), null)
})

test('número: variações de contas antigas e e-mail técnico que nunca vai para o perfil', () => {
  for (const v of ['+5588999990002', '5588999990002', '88999990002', '(88) 99999-0002', '+55 88 99999-0002', '8899990002']) assert.equal(mesmoNumero(v, '+5588999990002'), true, v)
  for (const v of ['88999990003', '85999990002', '', null, '0002']) assert.equal(mesmoNumero(v, '+5588999990002'), false, String(v))
  assert.equal(mesmoNumero('8836210002', '+5588936210002'), false, 'fixo não é celular')
  assert.equal(emailTecnico('+5588999990002'), '5588999990002@wa.girojeri.app')
  assert.doesNotMatch(fonte, /email:\s+emailTecnico/, 'users.email não recebe o e-mail técnico')
})

test('sessão só sai DEPOIS do código certo; no painel, só agência com número confirmado', () => {
  const verify = fonte.slice(fonte.indexOf("router.post('/verify'"))
  assert.ok(verify.indexOf('verifyOtp(') > 0)
  assert.ok(verify.indexOf('verifyOtp(') < verify.indexOf('abrirSessao('), 'código antes da sessão')
  assert.ok(verify.indexOf('verifyOtp(') < verify.indexOf('auth.admin.createUser('), 'acesso só nasce no código certo')
  const start = fonte.slice(fonte.indexOf("router.post('/start'"), fonte.indexOf("router.post('/verify'"))
  assert.doesNotMatch(start, /abrirSessao\(|createUser\(/)
  assert.match(start, /user_type !== 'tourist'/)
  assert.match(fonte, /const PAINEL = \['operator', 'seller'\];/)
  assert.match(verify, /const agencia = claims\.painel === true, tipo = conta\.user_type;/); assert.match(verify, /!\(agencia \? PAINEL : \['tourist'\]\)\.includes\(tipo\) \|\| !perfilAtivoParaLogin\(conta\) \|\| !\(confirmar \|\| telefonePodeEntrar\(conta, claims\.e164\)\)/)
  assert.match(verify, /const confirmar = agencia && claims\.confirmar === true && podeConfirmar\(conta, claims\.e164\)/, 'número não confirmado: só com o CNPJ/CPF depois do código')
  assert.match(verify, /if \(!emailAuth && agencia\) return usarOutroLogin\(res\)/, 'o acesso da agência não é mexido')
  const painel = fonte.slice(fonte.indexOf('async function comecarNoPainel'), fonte.indexOf("router.post('/start'"))
  assert.match(painel, /filter\(\(u\) => PAINEL\.includes\(u\.user_type\)\)/, 'admin, empresa e financeiro só com senha')
  assert.match(painel, /if \(!conta\?\.auth_id \|\| !telefonePodeEntrar\(conta, e164\)\) return usarOutroLogin\(res\);\s+return mandarCodigo/)
  assert.match(fonte.slice(fonte.indexOf('async function mandarCodigo'), fonte.indexOf('async function comecarNoPainel')), /!envio\?\.delivered/, 'sem atalho quando o WhatsApp não entrega')
})

test('rota montada com limite próprio; cadastro normal reaproveita contato não confirmado', () => {
  const idx = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')
  assert.ok(idx.indexOf("app.use('/api/auth/whatsapp', rateLimit(") < idx.indexOf("app.use('/api/auth/whatsapp', whatsappLoginRoutes)"))
  const auth = fs.readFileSync(new URL('../src/routes/auth.js', import.meta.url), 'utf8')
  assert.match(auth, /donas = contas\.filter\(\(u\) => !contatoSolto\(u\)\);\s+if \(donas\.length\) return res\.status\(409\)/); assert.match(auth, /contatoParaReusar = contas\[0\]\?\.id/)
  assert.doesNotMatch(auth, /from\('users'\)\.delete\(\)/, 'nada é apagado')
})

test('turista: pedido de passeio sem cadastro e entrada por WhatsApp', () => {
  const pag = fs.readFileSync(new URL('../../turista/src/pages/PasseioPersonalizado.jsx', import.meta.url), 'utf8')
  assert.doesNotMatch(pag, /navigate\('\/login'/, 'não manda mais para o cadastro')
  assert.match(pag, /\(!!token \|\| contatoCompleto\(contatoNome, contatoTel\)\)/)
  assert.match(pag, /onEntrou=\{async \(\) => \{ setEnvioCodigo\(null\); await enviarPedido\(\) \}\}/)
  const auth = fs.readFileSync(new URL('../../turista/src/pages/Auth.jsx', import.meta.url), 'utf8')
  assert.match(auth, /useState\('whatsapp'\)/)
  assert.match(auth, /<EntrarComWhatsApp/)
})

test('login existente exige número verificado e vinculado ao perfil', () => {
 const e164 = '+5588999990002'
 const cadastro = { auth_id:'usuario-teste', email:'pessoa@example.test', phone:e164 }
 assert.equal(telefonePodeEntrar(cadastro,e164),false)
 assert.equal(telefonePodeEntrar({...cadastro,phone_verified:true},e164),true)
 assert.equal(telefonePodeEntrar({...cadastro,phone_verified:true,phone_e164:'+5588999990003'},e164),false)
 assert.equal(telefonePodeEntrar({phone:e164,phone_verified:false},e164),true)
 assert.equal(telefonePodeEntrar({phone:e164,email:'pessoa@example.test'},e164),false)
 assert.doesNotMatch(fonte,/update\(\{ auth_id: null \}\)/)
 assert.match(fonte,/destination: claims.e164, skipProfileVerification: true/)
})

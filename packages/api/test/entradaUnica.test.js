// Uma tela de entrar para todos: o WhatsApp diz se a pessoa vai para o site ou
// para o painel da agência.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'chave-de-teste-com-mais-de-32-caracteres'
const { acessoDoPainel, podeConfirmar } = await import('../src/routes/whatsappLogin.js')
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8'), N = '+5588977001234'
const ag = { id: 'a', user_type: 'operator', auth_id: 'x', is_active: true, phone: N, phone_verified: true, document_number: '11222333000181' }, vend = { ...ag, id: 'v', user_type: 'seller', phone_verified: false, document_number: '39053344705' }, cli = { ...ag, id: 'c', user_type: 'tourist' }

test('reconhece agência e vendedor; o número confirmado vem primeiro', () => {
  assert.equal(acessoDoPainel([cli, ag], N).id, 'a'); assert.equal(acessoDoPainel([vend, ag], N).id, 'a'); assert.equal(acessoDoPainel([vend], N).id, 'v')
  for (const fora of [cli, { ...ag, user_type: 'admin' }, { ...ag, user_type: 'finance' }, { ...ag, is_active: false }, { ...ag, auth_id: null }, { ...ag, phone: '88977009999' }, { ...vend, document_number: null }]) assert.equal(acessoDoPainel([fora], N), null, JSON.stringify(fora))
})
test('número não confirmado só passa se a conta tem CNPJ/CPF para conferir', () => {
  assert.equal(podeConfirmar(vend, N), true); assert.equal(podeConfirmar({ ...vend, phone_e164: '+5588977005555' }, N), false, 'vale o número atual')
  for (const doc of [null, '', 'TESTE000001', '123']) assert.equal(podeConfirmar({ ...vend, document_number: doc }, N), false)
  assert.equal(podeConfirmar(ag, N), false, 'confirmado não passa pelo documento')
})
test('a sessão só sai depois do código e, na primeira vez, do documento', () => {
  const f = ler('../src/routes/whatsappLogin.js'), verify = f.slice(f.indexOf("router.post('/verify'"), f.indexOf("router.post('/documento'")), doc = f.slice(f.indexOf("router.post('/documento'"), f.indexOf('async function entrar('))
  assert.ok(verify.indexOf('await verifyOtp(') < verify.indexOf('falta_documento: true') && verify.indexOf('falta_documento: true') < verify.indexOf('await entrar('))
  assert.match(doc, /claims\?\.etapa !== 'documento'/); assert.ok(doc.indexOf('numero !== documentoDe(conta)') < doc.indexOf('await entrar('))
  assert.equal(f.match(/await abrirSessao\(/g).length, 1)
})
test('perfil da agência: e-mail é só contato e o WhatsApp novo é confirmado de novo', () => {
  const o = ler('../src/routes/operator.js'); assert.match(o, /!entraPeloDocumento\(atual\) && novo !==/); assert.match(o, /Object\.assign\(body, \{ phone_e164: null, phone_verified: false \}\)/)
})
test('site abre o painel com as chaves de sessão do painel, só no mesmo domínio', async () => {
  const { CHAVES_SESSAO } = await import('../../operador/src/lib/chavesSessao.js'), { entrarNoPainel, painelAqui } = await import('../../turista/src/lib/chegadaLogin.js')
  const guardado = {}; let foi = ''; globalThis.localStorage = { setItem: (k, v) => { guardado[k] = v } }; globalThis.window = { location: { origin: 'https://turivabrasil.com', replace: (u) => { foi = u } } }
  try { assert.equal(painelAqui(), false, 'sem endereço do painel, não arrisca'); entrarNoPainel({ user: { id: 'a' }, token: 't', refresh_token: 'r' }) } finally { delete globalThis.localStorage; delete globalThis.window }
  assert.deepEqual(guardado, { [CHAVES_SESSAO.user]: '{"id":"a"}', [CHAVES_SESSAO.token]: 't', [CHAVES_SESSAO.refresh]: 'r' }); assert.match(foi, /\/$/)
  const tela = ler('../../turista/src/components/EntrarComWhatsApp.jsx'); assert.match(tela, /entrada: painelAqui\(\)/); assert.match(tela, /if \(atual\.painel\) return irParaOPainel\(r\)/)
  assert.match(ler('../../turista/public/sw.js'), /\(\?:operador\|admin\)/, 'o painel não vira a cópia sem internet do site')
})
test('cliente pode ser vendedor com o mesmo WhatsApp; outro acesso ao painel, não', async () => {
  const { numeroDeVendedor } = await import('../src/services/numeroEmUso.js'), gravou = []
  const db = (contas) => ({ from: () => { let up = false; const c = { select: () => c, eq: () => c, ilike: () => c, is: () => c, limit: async () => ({ data: contas, error: null }), update: (x) => { up = true; gravou.push(x); return c }, then: (r) => r({ error: null, up }) }; return c } })
  const cliente = { ...cli, phone_e164: N }, solto = { id: 's', user_type: 'tourist', auth_id: null, phone: N, phone_verified: false, phone_e164: N }
  assert.deepEqual(await numeroDeVendedor(N, null, db([])), { ocupado: false, phone_e164: N })
  assert.deepEqual(await numeroDeVendedor(N, null, db([cliente])), { ocupado: false, phone_e164: null }, 'o campo único fica com o cliente')
  assert.deepEqual(await numeroDeVendedor(N, null, db([solto])), { ocupado: false, phone_e164: N }); assert.deepEqual(gravou.at(-1), { phone_e164: null })
  assert.deepEqual(await numeroDeVendedor(N, null, db([cliente, ag])), { ocupado: true }); assert.deepEqual(await numeroDeVendedor(N, 'a', db([ag])), { ocupado: false, phone_e164: N }, 'o próprio número')
})
test('cliente promovido com o site aberto vai para o painel, sem interromper reserva ou pagamento', () => {
  const t = ler('../../turista/src/components/VirouAgencia.jsx'), livre = new RegExp(t.match(/const OCUPADO = \/(.+)\/\n/)[1])
  for (const p of ['/checkout/sinal/1', '/minhas-reservas/1', '/estacionamento/1/pagar', '/login']) assert.ok(livre.test(p), p)
  for (const p of ['/', '/passeios', '/perfil', '/eventos', '/estacionamento']) assert.ok(!livre.test(p), p)
  assert.match(ler('../../turista/src/App.jsx'), /!loja && <VirouAgencia \/>/)
})

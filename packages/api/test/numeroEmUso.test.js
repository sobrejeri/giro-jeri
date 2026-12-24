// Um WhatsApp, uma conta: vale para o cliente, para a agência pelo link e para
// a conta criada pelo admin.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { contasDoNumero, contatoSolto, donoDoNumero, donoDoNumeroNovo } = await import('../src/services/numeroEmUso.js')
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8'), N = '+5588977001234'
const db = (users) => ({ from: () => { let f = () => true; const q = { select: () => q, limit: () => q, eq: (c, v) => (f = (u) => u[c] === v, q),
  ilike: (c, v) => { const r = new RegExp('^' + v.replace(/%/g, '.*') + '$'); f = (u) => r.test(u[c] || ''); return q }, maybeSingle: async () => ({ data: users.find(f) || null, error: null }), then: (ok) => ok({ data: users.filter(f), error: null }) }; return q } })
const cliente = { id: 'c', full_name: 'Cliente Teste', user_type: 'tourist', auth_id: 'x', phone_verified: true }, agencia = { id: 'a', full_name: 'Agência Teste', user_type: 'operator', auth_id: 'y' }

test('acha a conta com o número salvo em qualquer formato', async () => {
  for (const phone of ['+5588977001234', '88977001234', '(88) 97700-1234', '+55 88 97700-1234', '8877001234']) assert.deepEqual(await donoDoNumero(N, db([{ ...cliente, phone }])), { id: 'c', nome: 'Cliente Teste', tipo: 'cliente' }, phone)
  assert.equal((await donoDoNumero(N, db([{ ...cliente, phone: null, phone_e164: N }]))).tipo, 'cliente')
  assert.equal(await donoDoNumero(N, db([{ ...cliente, phone: '85977001234' }])), null, 'outro DDD é outro número')
  assert.equal(await donoDoNumero('', db([cliente])), null)
})
test('contato que nunca confirmou não trava; a agência aparece antes do cliente', async () => {
  const solto = { id: 's', user_type: 'tourist', phone: N, phone_e164: N }
  assert.equal(contatoSolto(solto), true); assert.equal(await donoDoNumero(N, db([solto])), null); assert.equal((await contasDoNumero(N, { db: db([solto]) })).length, 1, 'não repete quem casa pelos dois campos')
  assert.equal((await donoDoNumero(N, db([solto, { ...cliente, phone: N }, { ...agencia, phone: N }]))).tipo, 'painel')
})
test('perfil: salvar o próprio número passa; trocar para o de outra conta, não', async () => {
  const dois = db([{ ...cliente, phone: '(88) 97700-1234' }, { ...agencia, phone: '+5588977009999' }])
  assert.equal(await donoDoNumeroNovo('c', N, dois), null); assert.equal((await donoDoNumeroNovo('a', '88977001234', dois)).id, 'c'); assert.equal(await donoDoNumeroNovo('a', '88977005555', dois), null); assert.equal(await donoDoNumeroNovo('a', '123', dois), null)
  assert.equal(await donoDoNumeroNovo('a', N, db([{ ...cliente, phone: N }, { ...agencia, phone: '88977001234' }])), null, 'par antigo continua salvando o perfil')
  for (const f of ['auth', 'operator', 'admin']) assert.match(ler(`../src/routes/${f}.js`), /await donoDoNumeroNovo\(req\./, f)
})
test('número conhecido leva ao login certo, já no código, sem ir para o endereço', async () => {
  const { lerChegada } = await import('../../turista/src/lib/chegadaLogin.js')
  for (const [h, t] of [['#zap=88977001234&de=agencia', '+5588977001234'], ['#zap=5588977001234', '+5588977001234'], ['#zap=%2B351912345678', '+351912345678']]) assert.equal(lerChegada(h).telefone, t)
  assert.equal(lerChegada('#zap=88977001234&de=agencia').de, 'agencia'); for (const h of ['', '#zap=', '#zap=123', '#topo']) assert.equal(lerChegada(h), null, h)
  const cad = ler('../../operador/src/pages/CadastroAgencia.jsx'), zap = ler('../../operador/src/components/EntrarZap.jsx'), site = ler('../../turista/src/components/EntrarComWhatsApp.jsx')
  assert.match(cad, /if \(tipo !== 'cliente'\) return navigate\('\/login', \{ state: \{ zap: phone \} \}\)/); assert.match(cad, /window\.location\.assign\(loginDoCliente\(phone, 'agencia'\)\)/)
  assert.match(zap, /code === 'conta_cliente'/); assert.match(zap, /code === 'use_senha'/); assert.match(site, /code === 'conta_painel'\) \{ window\.location\.assign\(loginDoPainel\(telefone\)\)/)
})
test('todo caminho de cadastro confere o número', () => {
  const c = ler('../src/routes/cadastroAgencia.js'), adm = ler('../src/routes/admin.js'), zap = ler('../src/routes/whatsappLogin.js'), tela = ler('../../operador/src/pages/CadastroAgencia.jsx')
  assert.equal(c.match(/await seguir\(phone\)/g).length, 4, 'pedir código, conferir, voltar à tela e enviar'); assert.match(c, /if \(dono\) throw numeroEmUso\(dono\)/); assert.match(c, /const dono = await donoDoNumero\(c\.phone_e164\);\s+if \(dono\) throw/, 'aprovação')
  assert.match(adm, /const dono = numero \? await donoDoNumero\(numero\) : null/); assert.match(zap, /Number\(contatoSolto\(a\)\) - Number\(contatoSolto\(b\)\)/)
  assert.match(tela, /onTrocar=/); assert.match(tela, /etapa < 2, planos = mostra/, 'planos nas etapas 1 e 2')
})

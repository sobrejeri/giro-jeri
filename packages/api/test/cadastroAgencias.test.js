// Cadastro de agência por link: dados, prova do WhatsApp e quem pode o quê.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { assinarCadastro, lerCadastro, cadastroSchema, paraAgencia, situacaoDoCadastro } = await import('../src/lib/cadastroAgencia.js')
const { contaDoOperador, emailDeAcesso, entraPeloDocumento } = await import('../src/services/acessoOperador.js')
const { signResetToken, verifyResetToken, DIAS_PRIMEIRO_ACESSO } = await import('../src/lib/resetToken.js')
const { arrobaDe, formatDoc, mascaraFone } = await import('../../operador/src/lib/documento.js')
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const CIDADE = '11111111-1111-4111-8111-111111111111'
const base = { agencia: 'Agência Exemplo', responsavel: 'Pessoa Exemplo', documento: '529.982.247-25', email: 'Agencia@Example.test', username: '@AgenciaExemplo', region_ids: [CIDADE, CIDADE], aceite: true }
const erros = (x) => { const r = cadastroSchema.safeParse({ ...base, ...x }); return r.success ? [] : r.error.issues.map((i) => i.path[0] ?? i.code) }

test('dados: normaliza e aceita CPF ou CNPJ', () => {
  const d = cadastroSchema.parse(base)
  assert.deepEqual([d.documento, d.email, d.username, d.region_ids, d.pacote, d.instagram], ['52998224725', 'agencia@example.test', 'agenciaexemplo', [CIDADE], null, null])
  assert.equal(cadastroSchema.parse({ ...base, documento: '11.222.333/0001-81', instagram: '@agencia.exemplo' }).instagram, 'agencia.exemplo')
})
test('dados: cada erro aponta o campo, e nada além do formulário entra', () => {
  assert.deepEqual(erros({ documento: '529.982.247-24' }), ['documento']); assert.deepEqual(erros({ documento: '123' }), ['documento'])
  assert.deepEqual(erros({ region_ids: [] }), ['region_ids']); assert.deepEqual(erros({ aceite: false }), ['aceite'])
  assert.deepEqual(erros({ username: 'a b' }), ['username']); assert.deepEqual(erros({ email: 'x' }), ['email'])
  assert.deepEqual(erros({ instagram: 'https://x.y/z' }), ['instagram']); assert.deepEqual(erros({ pacote: 'gratis' }), ['pacote'])
  for (const extra of [{ user_type: 'admin' }, { status: 'aprovado' }, { phone: '+5588999990000' }]) assert.equal(erros(extra).length, 1)
})
test('prova do WhatsApp: vale 2 horas, só para o próprio número e não serve em outro lugar', () => {
  const agora = Date.now(), t = assinarCadastro('+5588999990000', agora)
  assert.equal(lerCadastro(t, agora), '+5588999990000'); assert.equal(lerCadastro(t, agora + 7201e3), null)
  const outro = Buffer.from(JSON.stringify({ p: 'agencia-cadastro', phone: '+5588900000000', exp: 9e9 })).toString('base64url')
  assert.equal(lerCadastro(outro + '.' + t.split('.')[1]), null)
  for (const ruim of [null, '', 'a.b', signResetToken('u1', 0)]) assert.equal(lerCadastro(ruim), null)
  assert.throws(() => verifyResetToken(t))
})
test('a agência só vê o necessário do próprio pedido', () => {
  const c = { id: 'x', status: 'pendente', agencia: 'A', enviado_em: '2027-01-02', motivo: 'antigo', document_number: '1', revisado_por: 'adm', user_id: 'u' }
  assert.deepEqual(paraAgencia(c), { status: 'pendente', agencia: 'A', enviado_em: '2027-01-02', motivo: null })
  assert.equal(paraAgencia({ ...c, status: 'correcao' }).dados.documento, '1'); assert.equal(paraAgencia(null), null)
  assert.equal(situacaoDoCadastro([{ status: 'recusado', enviado_em: '2027-02-01' }, { status: 'pendente', enviado_em: '2027-01-01' }]).status, 'pendente')
  assert.equal(situacaoDoCadastro([]), null)
})
test('link de primeiro acesso dura 7 dias; o de senha esquecida continua em 30 minutos', () => {
  const falta = (t) => verifyResetToken(t).exp - Date.now() / 1000
  assert.ok(Math.abs(falta(signResetToken('u', 0)) - 1800) < 5)
  assert.ok(Math.abs(falta(signResetToken('u', 0, DIAS_PRIMEIRO_ACESSO * 1440)) - 7 * 86400) < 5)
})
test('senha do operador vai para a conta do documento, nunca para a do e-mail de contato', async () => {
  const mudou = []
  const contas = [{ id: 'turista', email: 'agencia@example.test' }, { id: 'painel', email: emailDeAcesso('529.982.247-25') }]
  const q = (o) => ({ eq: () => q(o), neq: () => q(o), then: (f) => { mudou.push(o); f({ error: null }) } })
  const db = { from: () => ({ update: q }), auth: { admin: { getUserById: async (id) => ({ data: { user: contas.find((c) => c.id === id) } }), listUsers: async () => ({ data: { users: contas } }) } } }
  assert.equal(await contaDoOperador({ id: 'u', auth_id: 'painel', document_number: '52998224725' }, 'x', db), 'painel'); assert.equal(mudou.length, 0)
  assert.equal(await contaDoOperador({ id: 'u', auth_id: 'turista', document_number: '52998224725' }, 'x', db), 'painel'); assert.deepEqual(mudou.at(-1), { auth_id: 'painel' })
  assert.equal(entraPeloDocumento({ user_type: 'tourist', document_number: '52998224725' }), false)
})
test('telas: máscaras e sugestão do @', () => {
  assert.equal(mascaraFone('5588999990000'), '(88) 99999-0000'); assert.equal(mascaraFone('8836690000'), '(88) 3669-0000'); assert.equal(mascaraFone('+351 912 345 678'), '+351912345678')
  assert.equal(formatDoc('11222333000181'), '11.222.333/0001-81'); assert.equal(arrobaDe('Maré & Vento Passeios'), 'mareventopasseios')
})
test('mês grátis e comparativo antes do WhatsApp, só com o que o admin cadastrou', () => {
  const tela = ler('../../operador/src/pages/CadastroAgencia.jsx'), rota = ler('../src/routes/cadastroAgencia.js')
  assert.match(tela, /const planos = !token && info\.data\?\.aberto \? info\.data\.planos/); assert.match(tela, /gratis = !token && info\.data\?\.aberto \? info\.data\.dias_gratis \|\| 0 : 0/)
  assert.match(tela, /pacote: ler\(\)\.rascunho\.pacote/, 'a escolha chega marcada na etapa 2')
  assert.match(rota, /dias_gratis: prontos \? diasGratis\(/); assert.match(rota, /anual: precoAnual\(p\.valor, desconto\)/)
})
test('ligações: público sem login, aprovação só no admin, telas abertas', () => {
  const app = ler('../../operador/src/App.jsx')
  assert.ok(app.indexOf('path="/cadastro"') < app.indexOf('<PrivateRoute>')); assert.ok(app.indexOf('path="/criar-senha"') < app.indexOf('<PrivateRoute>'))
  assert.ok(ler('../src/routes/admin.js').includes("router.use('/cadastros', requireAdmin, cadastroAdmin)"))
  const sql = ler('../../../supabase/migrations/20261228100000_turiva_cadastro_agencias.sql')
  for (const t of ['agencia_cadastros', 'agencia_cadastro_codigos']) assert.match(sql, new RegExp(`${t}\\s+enable row level security`, 'i'))
})

test('agência ativada pelo admin é avisada no WhatsApp: aprovada, criada à mão ou reativada', () => {
  const adm = ler('../src/routes/admin.js'), zap = ler('../src/services/whatsapp.js')
  assert.match(adm, /antes\?\.is_active === false && data\.is_active && data\.user_type === 'operator'/, 'salvar a ficha de quem já está ativo não avisa')
  assert.match(adm, /if \(foneOperador\) \{\s+const envio = await avisar\('aprovado'/); assert.match(adm, /await avisar\('reativado'/)
  assert.match(zap, /if \(tipo === 'reativado'\)/); assert.match(zap, /if \(res\.ok\) return true/, 'só diz enviado quando saiu')
})

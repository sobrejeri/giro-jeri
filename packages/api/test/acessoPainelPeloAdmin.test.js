// O admin promove uma conta a agência: sem CNPJ/CPF não há login no painel.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { conferirDocumento, liberarPainel, emailDeAcesso } = await import('../src/services/acessoOperador.js')
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const CPF = '390.533.447-05', numero = '39053344705'
const comContas = (lista) => { const c = { select: () => c, neq: (_k, v) => { lista = lista.filter((u) => u.user_type !== v); return c }, not: () => Promise.resolve({ data: lista.filter((u) => u.document_number), error: null }) }; return { from: () => c } }

test('documento: normaliza, valida e não repete o login de outra conta do painel', async () => {
  assert.deepEqual(await conferirDocumento(CPF, 'eu', comContas([])), { document_number: numero, document_type: 'cpf' })
  assert.equal((await conferirDocumento('11.222.333/0001-81', 'eu', comContas([]))).document_type, 'cnpj')
  for (const ruim of [null, '', '-', '123', 'TESTE000001']) await assert.rejects(conferirDocumento(ruim, 'eu', comContas([])), (e) => e.status === 400 && e.cliente)
  await assert.rejects(conferirDocumento('390.533.447-06', 'eu', comContas([])), /inválido/)
  await assert.rejects(conferirDocumento(CPF, 'eu', comContas([{ id: 'b', full_name: 'Agência Exemplo', user_type: 'operator', document_number: CPF }])), (e) => e.status === 409 && /Agência Exemplo/.test(e.message))
  for (const livre of [{ id: 'eu', user_type: 'operator', document_number: numero }, { id: 'b', user_type: 'tourist', document_number: numero }]) assert.ok(await conferirDocumento(CPF, 'eu', comContas([livre])))
})
test('acesso antigo com o mesmo documento perde a senha; a própria conta mantém a dela', async () => {
  const contas = [{ id: 'cliente', email: 'cliente@example.test' }], senhas = []
  const q = { eq: () => q, neq: () => q, then: (f) => f({ error: null }) }
  const db = { from: () => ({ update: () => q }), auth: { admin: { getUserById: async (id) => ({ data: { user: contas.find((c) => c.id === id) } }), listUsers: async () => ({ data: { users: contas } }),
    updateUserById: async (id, m) => { const c = contas.find((x) => x.id === id); Object.assign(c, m.email ? { email: m.email } : {}); if (m.password) senhas.push(id); return { data: { user: c }, error: null } } } } }
  const alvo = { id: 'u', auth_id: 'cliente', document_number: numero }
  assert.equal(await liberarPainel(alvo, db), 'cliente'); assert.equal(contas[0].email, emailDeAcesso(CPF)); assert.deepEqual(senhas, [])
  contas[0].email = 'cliente@example.test'; contas.push({ id: 'velha', email: emailDeAcesso(CPF) })
  assert.equal(await liberarPainel(alvo, db), 'velha'); assert.deepEqual(senhas, ['velha'])
})
test('a função antiga "Agência" não é mais oferecida e vira a que abre o painel', () => {
  const tela = ler('../../admin/src/pages/Usuarios.jsx'), rota = ler('../src/routes/admin.js')
  assert.ok(!/const USER_TYPES = \[[^\]]*'agency'/.test(tela)); assert.match(tela, /operator:\s+'Agência'/)
  assert.equal(rota.match(/user_type === 'agency'\) \w+(\.\w+)*\.user_type = 'operator'/g).length, 3, 'criar, importar e editar')
  assert.match(rota, /document_number: `\*\*\*\$\{/, 'o histórico não guarda o número inteiro')
})

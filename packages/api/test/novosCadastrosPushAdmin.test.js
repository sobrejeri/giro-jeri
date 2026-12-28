import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const ler = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8')
const fonte = ler('../src/routes/whatsappLogin.js')
const verify = fonte.slice(fonte.indexOf("router.post('/verify'"), fonte.indexOf('export default router;'))

// Executa o handler real com os serviços de OTP, banco e push substituídos
// por falsos locais. Nenhuma mensagem ou conta de verdade é criada.
async function verificar({ novo = true, painel = false, codigoOk = true, conflito = false, sessaoFalha = false } = {}) {
  let handler, avisos = [], status = 200, resposta, erro
  const conta = { id: 'u-teste', auth_id: novo ? null : 'auth-existente', user_type: painel ? 'operator' : 'tourist',
    phone_verified: !novo, is_active: true, full_name: 'Pessoa Teste' }
  const q = { select: () => q, eq: () => q, is: () => q, update: () => q,
    single: async () => ({ data: conta }),
    maybeSingle: async () => ({ data: conflito ? null : { ...conta, auth_id: 'auth-confirmado' }, error: null }) }
  const contexto = {
    router: { post: (path, fn) => { if (path === '/verify') handler = fn } },
    verifySchema: { parse: (x) => x }, lerLoginToken: () => ({ painel, user_id: conta.id, e164: '+5588999990000' }),
    supabase: { from: () => q, auth: { admin: {
      createUser: async () => ({ data: { user: { id: 'auth-confirmado' } } }),
      getUserById: async () => ({ data: { user: { email: 'teste@example.test' } } }),
    } } },
    PAINEL: ['operator', 'seller'], perfilAtivoParaLogin: () => true, telefonePodeEntrar: () => true,
    usarOutroLogin: (res) => res.status(403).json({}),
    verifyOtp: async () => ({ ok: codigoOk }),
    emailTecnico: () => 'teste@example.test', PERFIL: 'id', PERFIL_SAIDA: (x) => x,
    notifyAdmins: async (x) => { avisos.push(x) },
    abrirSessao: async () => { if (sessaoFalha) throw Error('sessão simulada'); return { access_token: 'token', refresh_token: 'refresh' } },
    z: { ZodError: class extends Error {} }, console: { error: () => {} }
  }
  vm.runInNewContext(verify, contexto)
  const res = { status: (s) => { status = s; return res }, json: (x) => { resposta = x; return res } }
  await handler({ body: {} }, res, (e) => { erro = e })
  return { avisos, status, resposta, erro }
}
test('novo turista confirmado pelo WhatsApp dispara exatamente um aviso interno', async () => {
  const r = await verificar()
  assert.equal(r.avisos.length, 1); assert.equal(r.avisos[0].templateKey, 'admin_new_user')
  assert.equal(r.avisos[0].body.includes('Pessoa Teste'), false)
  assert.equal(r.resposta.new_account, true)
})
test('login repetido, painel, código errado e corrida rejeitada não avisam', async () => {
  for (const caso of [{ novo: false }, { novo: false, painel: true }, { codigoOk: false }, { conflito: true }]) {
    assert.equal((await verificar(caso)).avisos.length, 0, JSON.stringify(caso))
  }
})
test('conta criada continua avisada mesmo se a sessão não abre', async () => {
  const r = await verificar({ sessaoFalha: true })
  assert.equal(r.avisos.length, 1); assert.ok(r.erro)
})
test('preserva os avisos de cadastro por senha e agência e restringe push ao admin ativo', () => {
  assert.match(ler('../src/routes/auth.js'), /notifyAdmins\(\{\s*templateKey: 'admin_new_user'/)
  assert.match(ler('../src/routes/cadastroAgencia.js'), /notifyAdmins\(\{ templateKey: 'admin_nova_agencia'/)
  const notify = ler('../src/services/notify.js').split('export async function notifyAdmins(')[1].split('export async function notifyOperatorsAndAdmin(')[0]
  assert.match(notify, /\.eq\('user_type', 'admin'\)\s*\.eq\('is_active', true\)/)
  assert.match(notify, /onlyApps: \['admin'\]/)
})
test('PWA fechado: cada cadastro tem push próprio e abre a tela correta', async () => {
  const handlers = {}, recebidos = []
  const self = {
    addEventListener: (name, fn) => { handlers[name] = fn },
    registration: { scope: 'https://example.test/admin/', showNotification: async (title, options) => { recebidos.push({ title, options }) } },
    navigator: { setAppBadge: async () => {}, clearAppBadge: async () => {} }
  }
  vm.runInNewContext(ler('../../admin/public/sw.js'), { self })
  for (const templateKey of ['admin_new_user', 'admin_new_user', 'admin_nova_agencia', 'booking_paid']) {
    let promessa; handlers.push({ data: { json: () => ({ title: 'Teste', templateKey, badge: 2 }) }, waitUntil: (p) => { promessa = p } })
    await promessa
  }
  assert.equal(recebidos.length, 4)
  for (const r of recebidos.slice(0, 3)) assert.equal(r.options.tag, undefined)
  assert.equal(recebidos[0].options.data.url, 'https://example.test/admin/usuarios')
  assert.equal(recebidos[1].options.data.url, 'https://example.test/admin/usuarios')
  assert.equal(recebidos[2].options.data.url, 'https://example.test/admin/cadastros')
  assert.equal(recebidos[3].options.data.url, 'https://example.test/admin/reservas')
  assert.equal(recebidos[3].options.tag, 'booking_paid')
  assert.match(ler('../../admin/src/components/NotificationBell.jsx'), /admin_new_user: '\/usuarios', admin_nova_agencia: '\/cadastros'/)
})

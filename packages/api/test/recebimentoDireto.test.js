import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { readFileSync } from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
process.env.TURIVA_SINAL_REAL_RECEBEDOR_MP = '1000001'; process.env.MP_CLIENT_ID = '1'; process.env.MP_CLIENT_SECRET = 'x'
const { contaDaAgencia, emitirSinal, liquidoDoPagamento, recebedorDaTentativa } = await import('../src/services/recebimentoDireto.js')
const { linhasDaReserva, repasseDoSinal } = await import('../src/services/razaoSinal.js')

const DIA = 864e5, em = (ms) => new Date(Date.now() + ms).toISOString()
const V = { tentativa: '11111111-1111-4111-8111-111111111111', total: 100000, sinal: 15000 }, DADOS = { amount: 150, sinalKey: V.tentativa }
let t, rpcs, gravados, avisos = 0
const agencia = (x = {}) => ({ id: 'ag', is_active: true, mp_user_id: '555', mp_access_token: 'tok', mp_refresh_token: 'ref', mp_token_expires_at: em(100 * DIA), platform_split_pct: 5, ...x })
beforeEach(() => {
  rpcs = []; gravados = []
  t = { system_settings: [{ setting_key: 'sinal_recebimento_direto', setting_value: 'true' }], bookings: [{ id: 'b', operator_id: 'ag' }], booking_legs: [], users: [agencia()], service_modals: [], loja_pedidos: [], turiva_pix_sinal: [] }
})
const linha = {}
const db = {
  from(tabela) {
    let l = t[tabela] || [], mudar = null
    const q = new Proxy({}, { get: (_, k) => {
      const fim = () => { if (mudar) { gravados.push([tabela, mudar]); for (const x of l) Object.assign(x, mudar) } return { data: l, error: null } }
      if (k === 'then') return (ok) => ok(fim())
      if (k === 'maybeSingle' || k === 'single') return async () => ({ data: fim().data[0] || null, error: null })
      if (k === 'eq') return (c, v) => { l = l.filter((x) => !(c in x) || x[c] === v); return q }
      if (k === 'update' || k === 'insert') return (v) => { mudar = v; if (k === 'insert') { gravados.push([tabela, v]); mudar = null } return q }
      return () => q
    } })
    return q
  },
  async rpc(nome, args) {
    rpcs.push([nome, args])
    if (nome === 'turiva_pix_recebedor') return { data: Object.assign(linha, linha.decidido ? {} : { decidido: true, id: args.quem || null, conta: args.conta || null, turiva: args.turiva ?? null }), error: null }
    return { data: true, error: null }
  },
}
const emitir = (criar) => { for (const k of Object.keys(linha)) delete linha[k]; avisos = 0; return emitirSinal(db, V, 'b', DADOS, { criar, avisar: async () => { avisos++ } }) }
const mp = (status, causes = []) => Object.assign(new Error('recusado'), { status, causes })

test('cobra na conta da agência, com a comissão sobre o total', async () => {
  const feitos = []; await emitir(async (d) => { feitos.push(d); return { mp_id: '1' } })
  assert.equal(feitos.length, 1); assert.equal(feitos[0].sellerAccessToken, 'tok'); assert.equal(feitos[0].applicationFee, 50); assert.equal(feitos[0].sinalRecebedor, '555')
  assert.match(feitos[0].sinalKey, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/); assert.notEqual(feitos[0].sinalKey, V.tentativa)
})
test('a Turiva cobra quando: desligado, sem conta, vencida, conta da própria Turiva, vários executores ou nada sobra', async () => {
  const casos = {
    desligado: () => { t.system_settings = [] }, 'sem conta': () => { t.users = [agencia({ mp_user_id: null })] }, inativa: () => { t.users = [agencia({ is_active: false })] },
    vencida: () => { t.users = [agencia({ mp_token_expires_at: em(-DIA), mp_refresh_token: null })] }, 'conta da Turiva': () => { t.users = [agencia({ mp_user_id: '1000001' })] },
    'trecho de outra agência': () => { t.booking_legs = [{ booking_id: 'b', operator_id: 'outra' }] }, 'comissão leva o sinal todo': () => { t.users = [agencia({ platform_split_pct: 15 })] }, 'empresa recebe por ela': () => { t.users = [agencia({ company_id: 'emp' })] }, 'sem agência': () => { t.bookings = [{ id: 'b', operator_id: null }] },
  }
  for (const [nome, monta] of Object.entries(casos)) {
    t.booking_legs = []; t.bookings = [{ id: 'b', operator_id: 'ag' }]; t.users = [agencia()]; t.system_settings = [{ setting_key: 'sinal_recebimento_direto', setting_value: 'true' }]; monta()
    const feitos = []; await emitir(async (d) => { feitos.push(d); return { mp_id: '1' } }); assert.deepEqual(feitos, [DADOS], nome)
  }
})
test('recusa do Mercado Pago passa para a Turiva; demora ou queda não troca de conta', async () => {
  for (const e of [mp(400, [{ code: 13253 }]), mp(401), mp(403), mp(404)]) {
    const feitos = []; await emitir(async (d) => { feitos.push(d); if (d.sellerAccessToken) throw e; return { mp_id: '1' } })
    assert.equal(feitos.length, 2); assert.deepEqual(feitos[1], DADOS); assert.equal(rpcs.at(-1)[0], 'turiva_pix_recebedor_recusado'); assert.equal(avisos, 1)
  }
  for (const e of [mp(429), mp(503), mp(409), new Error('timeout'), Object.assign(new Error('Informe o e-mail'), { status: 422 })]) {
    const feitos = []; await assert.rejects(emitir(async (d) => { feitos.push(d); throw e })); assert.equal(feitos.length, 1, String(e.status || e.message)); assert.equal(avisos, 0)
  }
})
test('autorização: renova perto do fim, guarda a nova e não confia em conta trocada', async () => {
  t.users = [agencia({ mp_token_expires_at: em(5 * DIA) })]; let c = await contaDaAgencia('ag', { db, renovar: async () => ({ access_token: 'novo', refresh_token: 'r2', user_id: 555, expires_in: 180 * 86400 }) })
  assert.equal(c.token, 'novo'); assert.equal(t.users[0].mp_refresh_token, 'r2')
  t.users = [agencia({ mp_token_expires_at: em(5 * DIA) })]; c = await contaDaAgencia('ag', { db, renovar: async () => ({ access_token: 'de outra', user_id: 999 }) }); assert.equal(c.token, 'tok')
  t.users = [agencia({ mp_token_expires_at: em(-DIA) })]; assert.equal(await contaDaAgencia('ag', { db, renovar: async () => { throw new Error('invalid_grant') } }), null)
})
test('sem o SQL, a cobrança é da Turiva; outra falha não é tratada como "da Turiva"', async () => {
  const com = (error) => ({ from: () => new Proxy({}, { get: (_, k) => (k === 'then' ? undefined : k === 'maybeSingle' ? async () => ({ data: null, error }) : function f() { return this }) }) })
  assert.equal(await recebedorDaTentativa(com({ code: '42703' }), 'x'), null); await assert.rejects(recebedorDaTentativa(com({ code: '57014', message: 'demorou' }), 'x'))
})
test('contas: a taxa do Mercado Pago sai da agência e a comissão chega inteira na Turiva', () => {
  const r = { booking: { id: 'b' }, origem: 'pix', em: em(0), total: 100000, sinal: 15000, saldo: 85000, comissao: 5000, taxa: 149, direto: true }
  assert.equal(repasseDoSinal(r), 15000 - 5000 - 149); assert.equal(repasseDoSinal({ ...r, direto: false }), 10000)
  const l = linhasDaReserva(r).filter((x) => !x.presencial), soma = (k) => l.filter((x) => x.entry_type === k).reduce((s, x) => s + Math.round(x.amount * 100), 0)
  assert.equal(soma('commission_platform'), 5000); assert.equal(soma('gateway_fee'), 0); assert.equal(soma('taxa_agencia'), 149); assert.equal(soma('payout_operator'), 9851)
  assert.equal(liquidoDoPagamento({ transaction_amount: 150, transaction_details: { net_received_amount: 98.51 } }, 5000), 9851)
  assert.equal(liquidoDoPagamento({ transaction_amount: 150, transaction_details: { net_received_amount: 148.51 } }, 5000), null, 'valor sem a comissão descontada não serve')
})
test('SQL: começa desligado, só o servidor usa e pode rodar de novo', () => {
  const sql = readFileSync(new URL('../../../supabase/migrations/20270110100000_turiva_recebimento_direto.sql', import.meta.url), 'utf8')
  assert.match(sql, /'sinal_recebimento_direto', 'false'/); assert.match(sql, /ON CONFLICT \(setting_key\) DO NOTHING/); assert.doesNotMatch(sql, /GRANT [^;]*(anon|authenticated)/); assert.equal((sql.match(/ADD COLUMN(?! IF NOT EXISTS)/g) || []).length, 0)
})

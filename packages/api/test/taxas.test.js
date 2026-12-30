// Taxas da Turiva: % do valor TOTAL, tirada do sinal. Regra pura, ordem de quem vale,
// proteção do que já foi vendido e conferência dos repasses.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SINAL_PADRAO, dividir, lerPct, pctDaAgencia, taxaDe, textoPct } from '../src/lib/taxas.js'
import { SINAL_PADRAO as daLoja } from '../src/lib/lojaAgencia.js'
import { chaveDoAviso, guardarTaxasDasVendas, reservasDeSinal } from '../src/services/razaoSinal.js'
import { garantirRepassesDaLoja } from '../src/services/sinalConfirmado.js'

test('R$ 1.000 com sinal de 15%: 5% do total para a Turiva, 10% para a agência, 85% no embarque', () => {
  assert.equal(SINAL_PADRAO, 15); assert.equal(daLoja, SINAL_PADRAO, 'uma definição só')
  const d = dividir(1000, 5, { pix: 0.0099, afiliado: 5 })
  assert.deepEqual(d, { total: 1000, sinal: 150, turiva: 50, agencia: 100, embarque: 850, pix: 1.49, afiliado: 50 })
})

test('as partes fecham o total em qualquer valor e taxa, sem centavo perdido', () => {
  for (const total of [0.01, 1, 99.99, 333.33, 890, 1234.57]) for (const pct of [0, 0.5, 5, 7.25, 14.99, 15, 20]) {
    const d = dividir(total, pct), c = (v) => Math.round(v * 100)
    assert.equal(c(d.turiva) + c(d.agencia), c(d.sinal), `${total} a ${pct}%`)
    assert.equal(c(d.sinal) + c(d.embarque), c(d.total)); assert.ok(d.agencia >= 0)
  }
})

test('campo de porcentagem: aceita vírgula e recusa o que não é número', () => {
  assert.equal(lerPct('5'), 5); assert.equal(lerPct(' 7,5% '), 7.5); assert.equal(lerPct('0'), 0); assert.equal(lerPct('4.25'), 4.25)
  for (const x of ['', null, 'abc', '-1', '1,234', ',5', '5,']) assert.equal(lerPct(x), null, String(x))
  assert.equal(textoPct(7.5), '7,5%'); assert.equal(pctDaAgencia(4.9), 10.1); assert.equal(pctDaAgencia(20), 0)
})

test('taxa de cada agência: acordo próprio, tipo de serviço e, por fim, o padrão', () => {
  const t = { padrao: 5, categorias: [{ slug: 'terrestre', pct: null }, { slug: 'aereo', pct: 8 }], agencias: { a: 3, z: 0 } }
  const so = (v) => ({ min: v, max: v }), conta = (propria, turiva, sinal, agencia) => ({ propria, ...turiva, sinal, agencia })
  assert.deepEqual(taxaDe(t, 'a'), conta(true, so(3), so(15), so(12)))
  assert.deepEqual(taxaDe(t, 'z'), conta(true, so(0), so(15), so(15)), 'zero é uma taxa combinada, não "sem taxa"')
  assert.deepEqual(taxaDe(t, 'b'), conta(false, { min: 5, max: 8 }, so(15), { min: 7, max: 10 }))
  assert.equal(taxaDe({}, 'a'), null); assert.equal(taxaDe(undefined), null)
})

test('o sinal é a soma das duas partes, com qualquer valor', () => {
  const t = { padrao: 5, sinal: 10, categorias: [{ slug: 'terrestre' }, { slug: 'aereo', pct: 5, sinal: 7.5 }], agencias: { a: 12 }, sinais: { b: 50 } }
  const p = (id) => { const x = taxaDe(t, id); return [x.propria, x.min, x.max, x.sinal.min, x.sinal.max, x.agencia.min, x.agencia.max] }
  assert.deepEqual(p('c'), [false, 5, 5, 7.5, 10, 2.5, 5], 'casa 5 + 5 = 10%; aéreo 5 + 2,5 = 7,5%')
  assert.deepEqual(p('a'), [true, 12, 12, 12, 12, 0, 0], 'o sinal nunca fica abaixo da parte da Turiva')
  assert.deepEqual(p('b'), [true, 5, 5, 50, 50, 45, 45], 'só o sinal combinado também é acordo próprio')
  for (const [turiva, sinal, esperado] of [[5, 10, [100, 50, 50, 900]], [5, 7.5, [75, 50, 25, 925]], [5, 100, [1000, 50, 950, 0]]]) {
    const d = dividir(1000, turiva, { sinal }); assert.deepEqual([d.sinal, d.turiva, d.agencia, d.embarque], esperado)
  }
})

// Banco em memória com o mínimo que as consultas usam.
function banco(tabelas) {
  const db = { tabelas, from(t) {
    let linhas = tabelas[t] || [], uma = false
    const q = { select: () => q, order: () => q, range: () => q, not: () => q, limit: () => q,
      eq: (c, v) => { if (linhas.some((l) => c in l)) linhas = linhas.filter((l) => l[c] === v); return q },
      neq: () => q, gte: (c, v) => { linhas = linhas.filter((l) => !(l[c] < v)); return q }, in: (c, v) => { linhas = linhas.filter((l) => v.includes(l[c])); return q },
      maybeSingle: () => { uma = true; return q },
      insert: async (v) => { const novas = [].concat(v); if (tabelas.quebra) return { error: { code: 'XX000' } }
        if (novas.some((n) => tabelas[t].some((l) => l.gateway_event_id === n.gateway_event_id))) return { error: { code: '23505' } }
        tabelas[t].push(...novas); return {} },
      upsert: async (v) => { tabelas[t].push(...v); return {} },
      then: (ok, ko) => Promise.resolve({ data: uma ? linhas[0] || null : linhas, error: null }).then(ok, ko) }
    return q
  } }
  return db
}
const ha = (horas) => new Date(Date.now() - horas * 3600e3).toISOString()
const reserva = (id, op = 'o1') => ({ id, operator_id: op, service_type: 'tour', service_id: null, status_commercial: 'paid', payment_status: 'approved' })
const cenario = (x = {}) => banco({
  turiva_pix_sinal: [{ booking_id: 'velha', aprovado: ha(24 * 40) }, { booking_id: 'semana', aprovado: ha(24 * 5) }, { booking_id: 'agora', aprovado: ha(1) }],
  turiva_sinais_externos: [], turiva_fechamentos_whatsapp: [{ booking_id: 'zap', total_centavos: 100000, pago_centavos: 15000, registrado_em: ha(2) }],
  bookings: [reserva('velha'), reserva('semana', 'o2'), reserva('agora'), reserva('zap', 'admin')],
  booking_sinal_plans: ['velha', 'semana', 'agora'].map((booking_id) => ({ booking_id, total_centavos: 100000, sinal_centavos: 15000 })),
  payment_events: [{ gateway_event_id: chaveDoAviso('semana'), event_payload_json: { pct: 5 } }],
  users: [{ id: 'o1', platform_split_pct: null }, { id: 'o2', platform_split_pct: null }], service_modals: [], booking_payouts: [],
  system_settings: [{ setting_key: 'payment_split_admin_pct', setting_value: '15' }], ...x,
})
const taxas = async (db) => Object.fromEntries((await reservasDeSinal({ db })).map((r) => [r.booking.id, r.pct]))

test('mudar a taxa não reescreve venda antiga', async () => {
  const db = cenario()
  assert.deepEqual(await taxas(db), { velha: 15, semana: 5, agora: 15, zap: 15 })
  await assert.rejects(guardarTaxasDasVendas({ db }), { code: 'TAXA_PENDENTE' })
  assert.equal(db.tabelas.payment_events.length, 1, 'espera o aviso sem gravar parcialmente nem mudar taxa')
  db.tabelas.payment_events.push({ gateway_event_id: chaveDoAviso('agora'), event_payload_json: { pct: 15 } })
  assert.equal(await guardarTaxasDasVendas({ db }), 2, 'a antiga e a do WhatsApp; a de agora já tem a taxa do aviso')
  db.tabelas.system_settings[0].setting_value = '5'
  assert.deepEqual(await taxas(db), { velha: 15, semana: 5, agora: 15, zap: 15 })
  assert.equal(await guardarTaxasDasVendas({ db }), 0, 'repetir não grava de novo')
})

test('a conta da reserva segue a mesma ordem da tela', async () => {
  const db = cenario(); db.tabelas.users[1].platform_split_pct = 0; db.tabelas.payment_events = []
  const r = await taxas(db), t = { padrao: 15, categorias: [], agencias: { o2: 0 } }
  assert.deepEqual([r.semana, r.velha], [taxaDe(t, 'o2').min, taxaDe(t, 'o1').min]); assert.deepEqual([r.semana, r.velha], [0, 15])
})

test('se não der para guardar as taxas antigas, sobe o erro e a taxa não muda', async () => {
  const db = cenario({ quebra: true }); db.tabelas.payment_events.push({ gateway_event_id: chaveDoAviso('agora'), event_payload_json: { pct: 15 } })
  await assert.rejects(guardarTaxasDasVendas({ db }), { code: 'XX000' })
  const semLeitura = { from: () => { throw new Error('banco fora') } }
  await assert.rejects(guardarTaxasDasVendas({ db: semLeitura }), /banco fora/)
})

test('a conferência de hora em hora lança só o repasse que faltou', async () => {
  const db = cenario()
  assert.equal(await garantirRepassesDaLoja({ db }), 1)
  assert.deepEqual(db.tabelas.booking_payouts, [{ booking_id: 'semana', kind: 'commission', payee_user_id: 'o2', amount: 100, status: 'pending' }],
    'R$ 100 = sinal de R$ 150 menos 5% de R$ 1.000; sem taxa guardada ou fechada pela Turiva no WhatsApp não gera dívida')
  assert.equal(await garantirRepassesDaLoja({ db }), 0, 'repetir não duplica')
})

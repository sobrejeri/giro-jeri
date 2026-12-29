// Reserva paga por sinal precisa aparecer nos números, nos avisos e em Repasses,
// e um Pix não pode herdar a chave de outro.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
process.env.MP_ACCESS_TOKEN = 'APP_USR-teste'

const { linhasDaReserva, chaveDoAviso } = await import('../src/services/razaoSinal.js')
const { montarLinhaFila, conciliarReserva } = await import('../src/services/payoutQueue.js')
const { toZapiPhone } = await import('../src/services/whatsapp.js')
const { aposSinalConfirmado } = await import('../src/services/sinalConfirmado.js')

const soma = (l, tipo, f = () => true) => Math.round(l.filter((r) => r.entry_type === tipo && f(r)).reduce((s, r) => s + r.amount, 0) * 100) / 100
const base = { booking: { id: 'b1', booking_code: 'GJ1', operator_id: 'o1' }, origem: 'pix', em: '2026-12-23T01:30:00.000Z',
  total: 60000, sinal: 9000, saldo: 51000, taxa: 89 }

test('sinal: comissão de 15% sai inteira do sinal e o saldo é todo do operador', () => {
  const l = linhasDaReserva({ ...base, comissao: 9000 })
  assert.equal(soma(l, 'booking_gross'), 600)
  assert.equal(soma(l, 'commission_platform'), 90)
  assert.equal(soma(l, 'payout_operator'), 510)
  assert.equal(soma(l, 'payout_operator', (r) => !r.presencial), 0)
  assert.equal(l[0].effective_date, '2026-12-22', 'às 22h30 em Jeri ainda é o dia 22')
})

test('sinal: comissão diferente de 15% continua fechando a conta', () => {
  for (const comissao of [6000, 12000]) {
    const l = linhasDaReserva({ ...base, comissao })
    assert.equal(soma(l, 'commission_platform') + soma(l, 'payout_operator'), 600)
    assert.equal(soma(l, 'commission_platform'), comissao / 100)
  }
})

test('Repasses: concluída por sinal é "recebido no embarque", não "aguardando pagamento"', () => {
  const r = { id: 'b1', status_commercial: 'paid', status_operational: 'completed', completed_at: '2026-12-23T10:00:00Z',
    total_amount: 600, operator: { id: 'o1', full_name: 'Teste' }, booking_payouts: [],
    sinal: { total: 600, saldo: 510, comissao: 90 }, payments: [{ status: 'approved', gateway_name: 'mercado_pago', amount_gross: 90 }] }
  const l = montarLinhaFila(r)
  assert.equal(l.situacao, 'recebido_no_embarque')
  assert.equal(l.elegivel_liberar, false)
  assert.equal(l.operador_valor, 510)
  assert.equal(l.plataforma_valor, 90)
  assert.deepEqual(conciliarReserva(r), [])
})

test('WhatsApp: telefone só com DDD ganha o 55; os demais não mudam', () => {
  assert.equal(toZapiPhone('(88) 99999-9999'), '5588999999999')
  assert.equal(toZapiPhone('+5588999999999'), '5588999999999')
  assert.equal(toZapiPhone('5588999999999'), '5588999999999')
  assert.equal(toZapiPhone('+13055550100'), '13055550100')
})

function banco({ jaAvisado = false } = {}) {
  const gravados = []
  const linhas = {
    bookings: { id: 'b9', status_commercial: 'paid', payment_status: 'approved', operator_id: 'o1', service_type: 'tour', total_amount: 600 },
    booking_sinal_plans: { total_centavos: 60000, sinal_centavos: 9000, saldo_centavos: 51000 },
    system_settings: { setting_value: '10' },
  }
  const db = { from: (t) => {
    const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: linhas[t] || null }),
      insert: async (v) => { if (t === 'payment_events' && jaAvisado) return { error: { code: '23505' } }; gravados.push([t, v]); return {} },
      upsert: async (v) => { gravados.push([t, v]); return {} }, update: (v) => { gravados.push([t, v]); return q }, then: (ok) => ok({ data: null }) }
    return q
  } }
  return { db, gravados }
}
const efeitos = (feitos) => ({ notifyBookingPaid: (b, p) => feitos.push(['avisos', p.sinal]),
  sendConfirmationEmail: async () => feitos.push(['email']), recordAffiliateCommission: async () => feitos.push(['afiliado']) })

test('sinal confirmado avisa uma vez só e lança a diferença do operador', async () => {
  const feitos = [], { db, gravados } = banco()
  assert.deepEqual(await aposSinalConfirmado('b9', { db, efeitos: efeitos(feitos) }), { feito: true })
  assert.deepEqual(feitos.map((f) => f[0]).sort(), ['afiliado', 'avisos', 'email'])
  assert.deepEqual(feitos.find((f) => f[0] === 'avisos')[1], { sinal: 9000, saldo: 51000, total: 60000, repasse: 3000, semComissao: false },
    'a agência é avisada da parte dela: 5% do total, não do sinal')
  assert.equal(gravados.find(([t]) => t === 'payment_events')[1].gateway_event_id, chaveDoAviso('b9'))
  assert.equal(gravados.find(([t]) => t === 'booking_payouts')[1][0].amount, 30, '15% de sinal menos 10% de comissão')

  const outra = []
  const r = await aposSinalConfirmado('b9', { db: banco({ jaAvisado: true }).db, efeitos: efeitos(outra) })
  assert.equal(r.motivo, 'repetido'); assert.deepEqual(outra, [])
  assert.equal((await aposSinalConfirmado('b9', { aprovadoEm: '2020-01-01T00:00:00Z', db, efeitos: efeitos(outra) })).motivo, 'antigo')
})

test('Mercado Pago: a chave de um Pix não passa para o seguinte', () => {
  const src = readFileSync(new URL('../src/services/mercadoPago.js', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /^const mp\b/m, 'nada de um config único para todas as cobranças')
  assert.doesNotMatch(src, /new Payment\(mp\)/)
  assert.equal((src.match(/new MercadoPagoConfig\(/g) || []).length, 1, 'só dentro de configMp, que cria um por chamada')
})

test('migração: carrinho, Pix vencido, fechamento e retirada da vaga', () => {
  const sql = readFileSync(new URL('../../../supabase/migrations/20261226100000_turiva_sinal_carrinho_e_pix_vencido.sql', import.meta.url), 'utf8')
  assert.match(sql, /or b\.order_group_id is not null/)
  assert.match(sql, /turiva_pix_renovar[\s\S]*v\.aprovado is not null[\s\S]*return false/)
  assert.match(sql, /grant execute on function public\.turiva_pix_renovar\(uuid, text\) to service_role/)
  assert.match(sql, /alter function public\.turiva_fechar_cotacao_whatsapp[\s\S]*set search_path/)
  assert.match(sql, /#variable_conflict use_column/)
})

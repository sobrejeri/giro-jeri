// ── parking/pix.js — Pagamento via Pix (Mercado Pago) do estacionamento ──────
//
// Reaproveita o mesmo gerador de Pix dos passeios/translados (Mercado Pago), mas
// com external_reference próprio (parking:<reservation_id>) para o webhook saber
// que a cobrança é de estacionamento e confirmar via parking_confirm_payment —
// sem tocar no fluxo de bookings. A confirmação vem por webhook E por polling
// (conferirPix), então não depende do app ficar aberto.

import { supabase } from '../../supabase.js'
import { isParkingSandbox } from '../../lib/parkingSandbox.js'
import { claimInitialParkingPayment, confirmarReserva, finishInitialParkingPayment } from './payments.js'

export const PARKING_REF_PREFIX = 'parking:'

// ── Split (divisão automática) ───────────────────────────────────────────────
// Quando o split está ligado (system_settings.payment_platform_receives_all =
// 'false') E o DONO do lote conectou a conta Mercado Pago (OAuth), a cobrança
// Pix nasce NA CONTA DELE com a comissão da plataforma retida (application_fee).
// Fail-closed: qualquer incerteza (flag lida com erro, sem conta conectada,
// comissão que não fecha) → devolve null e o valor cai inteiro na plataforma,
// que repassa pela tela de Repasses. Errar para "fica com a plataforma" se
// corrige com repasse; mandar para conta de terceiro é irreversível.
async function contextoSplit(reserva) {
  if (isParkingSandbox()) return null
  try {
    if (!reserva?.lot_id) return null
    const { data: lot } = await supabase.from('parking_lots')
      .select('owner_user_id, commission_pct').eq('id', reserva.lot_id).maybeSingle()
    if (!lot?.owner_user_id) return null

    // Mesma chave que o admin liga em Configurações ("Dividir a cobrança no ato").
    // Estacionamento é sempre de UM operador (o dono do lote) e sem executor
    // fixo, então basta essa chave ligada (ou o antigo payment_platform_receives_all
    // = 'false') para dividir. Fail-closed: na dúvida, não divide.
    const { data: cfgRows } = await supabase.from('system_settings')
      .select('setting_key, setting_value')
      .in('setting_key', ['payment_split_single_operator', 'payment_platform_receives_all'])
    const cfg = Object.fromEntries((cfgRows || []).map((s) => [s.setting_key, s.setting_value]))
    const splitLigado = String(cfg.payment_split_single_operator) === 'true'
    const recebeTudo = cfg.payment_platform_receives_all == null || cfg.payment_platform_receives_all === ''
      ? true : String(cfg.payment_platform_receives_all) !== 'false'
    if (!splitLigado && recebeTudo) return null

    const { getOperatorMp } = await import('../../routes/payments.js')
    const mp = await getOperatorMp(lot.owner_user_id)
    if (!mp?.token) return null

    const pct = lot.commission_pct != null ? Number(lot.commission_pct)
      : (mp.platformPct != null ? Number(mp.platformPct) : 0)
    const total = Number(reserva.total_amount)
    const applicationFee = Math.round(total * (pct / 100) * 100) / 100
    if (!(applicationFee > 0) || applicationFee >= total) return null
    return { sellerAccessToken: mp.token, applicationFee, operatorId: lot.owner_user_id }
  } catch (e) {
    console.error('[parking split] falhou, caindo na plataforma:', e.message)
    return null
  }
}

// Cria (ou reusa) a cobrança Pix da reserva. Idempotente pela idempotency_key.
export async function criarPixEstacionamento({ reserva, cliente, email }) {
  const payerEmail = email || cliente?.email
  if (!payerEmail) { const e = new Error('Informe um e-mail para emitir o Pix.'); e.status = 400; throw e }

  // Uma tentativa em andamento bloqueia outro Pix ou cartão. Se já existir
  // um QR válido, devolva exatamente o mesmo, sem consultar o gateway.
  const tentativa = await claimInitialParkingPayment(reserva, 'mercadopago', Number(reserva.total_amount))
  if (tentativa?.result !== 'claimed') {
    const existing = tentativa?.raw_response
    if (tentativa?.result === 'pending' && tentativa.gateway === 'mercadopago' &&
        existing?.pix_code && tentativa.external_ref &&
        (!existing.expires_at || Date.parse(existing.expires_at) > Date.now())) {
      return { pix_code: existing.pix_code, qr_base64: existing.qr_base64,
        expires_at: existing.expires_at, mp_id: tentativa.external_ref }
    }
    return { checkout: tentativa?.result || 'unavailable' }
  }

  const split = await contextoSplit(reserva)
  const { createPixPayment } = await import('../../services/mercadoPago.js')
  const pix = await createPixPayment({
    amount: Number(reserva.total_amount),
    description: `Estacionamento ${reserva.code}`,
    payerEmail,
    payerName: cliente?.full_name,
    payerDoc: cliente?.document_number,
    externalRef: `${PARKING_REF_PREFIX}${reserva.id}`,
    sellerAccessToken: split?.sellerAccessToken,
    applicationFee: split?.applicationFee,
  }).catch(() => {
    console.warn('[parking] resultado inicial do Pix indeterminado; tentativa preservada', tentativa.id)
    return null
  })
  if (!pix) return { checkout:'pending' }
  const raw = { pix_code: pix.pix_code, qr_base64: pix.qr_base64, expires_at: pix.expires_at, split_operator_id: split?.operatorId || null }
  const failed = ['rejected','cancelled'].includes(pix.status)
  const recorded = await finishInitialParkingPayment(tentativa.id, {
    status: failed ? 'failed' : 'pending', external_ref: pix.mp_id, raw_response: raw,
  })
  if (!recorded || (!failed && !pix.pix_code)) return { checkout:'pending' }
  if (failed) return { checkout:'failed' }
  return { pix_code: pix.pix_code, qr_base64: pix.qr_base64, expires_at: pix.expires_at, mp_id: pix.mp_id }
}

// Registra uma única cobrança oficial antes da confirmação. Se a capacidade
// acabou ou o processo falhou depois de registrar, preserva o recibo para
// revisão humana; nunca transforma outra tentativa pendente em aprovada.
export async function confirmarPixAprovado(reservationId, mp) {
  if (mp?.status !== 'approved' || !mp.id || mp.currency_id !== 'BRL'
      || mp.external_reference !== PARKING_REF_PREFIX + reservationId) {
    return { ok: false, error: 'unmatched_payment' }
  }
  const paymentQuery = () => supabase.from('parking_payments')
  const { data: attempt, error: readError } = await paymentQuery()
    .select('id, amount, status').eq('reservation_id', reservationId)
    .eq('gateway', 'mercadopago').eq('external_ref', String(mp.id)).maybeSingle()
  if (readError) throw readError
  const received = Math.round(Number(mp.transaction_amount) * 100)
  if (!attempt || received <= 0 || received !== Math.round(Number(attempt.amount) * 100)) {
    return { ok: false, error: 'unmatched_payment' }
  }
  if (attempt.status === 'approved') return { ok: false, error: 'payment_review_required' }

  const { data: receipt, error: writeError } = await paymentQuery()
    .update({ status: 'approved', updated_at: new Date().toISOString() })
    .eq('id', attempt.id).eq('status', 'pending').select('id').maybeSingle()
  if (writeError) throw writeError
  if (!receipt) return { ok: false, error: 'payment_review_required' }

  let conf
  try { conf = await confirmarReserva(reservationId) } catch {
    return { ok: false, error: 'payment_review_required' }
  }
  if (conf.ok) {
    try { const { garantirCodigoEntrada } = await import('./entry.js'); await garantirCodigoEntrada(reservationId) } catch { /* melhor-esforço */ }
  }
  return conf
}

// Polling: consulta o MP pela cobrança da reserva e confirma se já aprovou.
export async function conferirPix(reservationId) {
  const { data: r } = await supabase.from('parking_reservations')
    .select('id, status, payment_status').eq('id', reservationId).maybeSingle()
  if (!r) return { paid: false, error: 'not_found' }
  if (r.payment_status === 'paid') return { paid: true }

  const { data: pay } = await supabase.from('parking_payments')
    .select('external_ref, status, raw_response').eq('reservation_id', reservationId).eq('gateway', 'mercadopago')
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (pay?.status === 'approved') return { paid: false, payment_review_required: true }
  if (!pay?.external_ref) return { paid: false }

  try {
    const { getMpPaymentCompleto } = await import('../../services/mercadoPago.js')
    // Com split, a cobrança nasceu na conta do operador → consulta com o token dele.
    let sellerToken
    const opId = pay.raw_response?.split_operator_id
    if (opId) {
      try {
        const { getOperatorMp } = await import('../../routes/payments.js')
        const mp = await getOperatorMp(opId)
        sellerToken = mp?.token
      } catch { /* cai na conta da plataforma abaixo */ }
    }
    const mp = await getMpPaymentCompleto(pay.external_ref, sellerToken)
    if (mp?.status === 'approved') {
      const conf = await confirmarPixAprovado(reservationId, mp)
      return conf.ok ? { paid: true } : { paid: false, payment_review_required: true }
    }
    return { paid: false, status: mp?.status || 'pending' }
  } catch {
    return { paid: false }
  }
}

// ── parking/payments.js — Pagamento do estacionamento (fase 4) ───────────────
//
// Reaproveita o gateway existente (Pagar.me, cartão inline) e centraliza a
// CONFIRMAÇÃO atômica (hold → confirmado) via a função SQL. A confirmação só
// acontece depois do estado verificado pelo backend junto ao gateway — nunca
// por retorno do navegador. Idempotente: webhook duplicado / dupla tentativa
// não confirmam duas vezes.

import { supabase } from '../../supabase.js'
import { isParkingSandbox } from '../../lib/parkingSandbox.js'
import { isPrivateParkingReservation, requireCommercialParkingPayment } from './pilotIsolation.js'

// Lê as configurações de pagamento (mesma fonte do fluxo de passeios/translados).
async function getPaymentSettings() {
  const { data = [] } = await supabase
    .from('system_settings')
    .select('setting_key, setting_value')
    .like('setting_key', 'payment_%')
  return Object.fromEntries((data || []).map((s) => [s.setting_key, s.setting_value]))
}

// Uma cobrança já aprovada não deve abrir outra cobrança, mesmo que a
// confirmação operacional tenha falhado depois (vaga expirada, cancelamento etc.).
export async function existeReciboAprovado(reservationId) {
  const { data, error } = await supabase.from('parking_payments')
    .select('id').eq('reservation_id', reservationId).eq('status', 'approved').limit(1).maybeSingle()
  if (error) throw error
  return Boolean(data)
}

// O banco reserva a única tentativa inicial antes de qualquer chamada externa.
export async function claimInitialParkingPayment(reserva, gateway, amount) {
  requireCommercialParkingPayment(reserva)
  const { data, error } = await supabase.rpc('parking_claim_initial_payment', {
    p_reservation_id: reserva.id, p_buyer_id: reserva.user_id, p_gateway: gateway, p_amount: amount,
  })
  if (error) throw error
  return data
}

// Em caso de falha de rede ou estado desconhecido, não solte a tentativa por
// tempo nem abra outra cobrança. Só um resultado terminal pode liberá-la.
export async function finishInitialParkingPayment(id, patch) {
  const { data, error } = await supabase.from('parking_payments')
    .update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id).eq('status','pending')
    .select('id').maybeSingle()
  if (error) throw error
  return Boolean(data)
}

// Registra/atualiza uma tentativa de extensão pela chave.
export async function registrarTentativa({ reservationId, gateway, amount, idempotencyKey }) {
  const { data, error } = await supabase
    .from('parking_payments')
    .upsert(
      { reservation_id: reservationId, gateway, amount, idempotency_key: idempotencyKey, status: 'pending' },
      { onConflict: 'idempotency_key', ignoreDuplicates: false },
    )
    .select('id, status')
    .single()
  if (error) throw error
  return data
}

export async function marcarTentativa(id, patch) {
  await supabase.from('parking_payments').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)
}

// Confirma a reserva ATOMICAMENTE (hold → confirmado, revalidando a vaga).
// Retorna { ok, already?, no_capacity? }.
export async function confirmarReserva(reservationId) {
  const { data, error } = await supabase.rpc('parking_confirm_payment', { p_reservation_id: reservationId })
  if (error) throw error
  if (data?.ok) {
    // Só na PRIMEIRA confirmação (não em reenvio/extensão, que vêm com
    // already=true): avisa o dono do lote e os admins que a vaga foi paga.
    if (!data.already) notificarReservaPaga(reservationId).catch((e) =>
      console.error('[parking] aviso de pagamento falhou (ignorado):', e?.message))
    return { ok: true, already: !!data.already }
  }
  return { ok: false, no_capacity: data?.error === 'no_capacity', error: data?.error }
}

// Pagamento confirmado → avisa o DONO do lote e os ADMINS (best-effort).
async function notificarReservaPaga(reservationId) {
  const { data: r } = await supabase.from('parking_reservations')
    .select('id, code, lot_id, user_id, start_at, total_amount, policy_snapshot').eq('id', reservationId).maybeSingle()
  if (!r || isPrivateParkingReservation(r)) return
  const { data: lot } = await supabase.from('parking_lots')
    .select('owner_user_id, name').eq('id', r.lot_id).maybeSingle()
  const { notifyUser, notifyAdmins } = await import('../notify.js')
  const title = 'Reserva de vaga paga ✅'
  const body  = `A reserva ${r.code} foi paga e está confirmada.`
  if (lot?.owner_user_id) await notifyUser({ userId: lot.owner_user_id, templateKey: 'parking_paid', title, body })
  await notifyAdmins({ templateKey: 'parking_paid', title, body })
  // WhatsApp: cliente (vaga garantida) + dono (vaga paga). No-op se Z-API off.
  import('../whatsapp.js').then(({ notifyParkingPaid }) =>
    notifyParkingPaid(supabase, { reserva: r, ownerUserId: lot?.owner_user_id, lotName: lot?.name }),
  ).catch((e) => console.error('[parking] whatsapp pagamento falhou (ignorado):', e?.message))
}

// Cartão recusado → aviso financeiro aos ADMINS no WhatsApp (best-effort,
// no-op se Z-API off). O `reserva` traz lot_id/user_id/total_amount/code.
async function notificarReservaRecusada(reserva, cliente, motivo) {
  const { notifyAdminParkingRejected } = await import('../whatsapp.js')
  await notifyAdminParkingRejected(supabase, { reserva, cliente, motivo })
}

// Monta o split do Pagar.me para a reserva de estacionamento. Fail-closed:
// qualquer peça faltando → null (valor inteiro na plataforma, repasse manual).
// Mesma chave master do resto do sistema (payment_split_single_operator).
// `chargedTotal` (quando > base) é o total COM acréscimo de parcelamento: o
// operador continua recebendo o líquido da BASE e o acréscimo fica inteiro com
// a plataforma, que paga a taxa de parcelamento ao gateway.
async function splitPagarmeEstacionamento(reserva, cfg, chargedTotal = null) {
  if (isParkingSandbox()) return null
  try {
    if (String(cfg?.payment_split_single_operator ?? 'false') !== 'true') return null
    if (!reserva?.lot_id) return null
    const { data: lot } = await supabase.from('parking_lots')
      .select('owner_user_id, commission_pct').eq('id', reserva.lot_id).maybeSingle()
    if (!lot?.owner_user_id) return null

    const recebedorPlataforma = String(cfg?.payment_pagarme_platform_recipient_id || '').trim()
    if (!recebedorPlataforma) return null

    const { data: op } = await supabase.from('users')
      .select('gateway_recipient_id, platform_split_pct').eq('id', lot.owner_user_id).maybeSingle()
    const recebedorOperador = String(op?.gateway_recipient_id || '').trim()
    if (!recebedorOperador) return null

    const commissionPct = lot.commission_pct != null ? Number(lot.commission_pct)
      : (op?.platform_split_pct != null ? Number(op.platform_split_pct) : Number(cfg?.payment_split_admin_pct)) || 0

    if (!Number.isFinite(commissionPct) || commissionPct < 0 || commissionPct > 100) return null
    const baseCentavos = Math.round(Number(reserva.total_amount) * 100)
    const totalCentavos = chargedTotal == null ? baseCentavos : Math.round(Number(chargedTotal) * 100)
    if (!Number.isSafeInteger(baseCentavos) || baseCentavos <= 0 || totalCentavos < baseCentavos) return null

    // A comissão usa o mesmo arredondamento do relatório do estacionamento.
    // A parcela do pátio não muda quando há acréscimo ao cliente.
    const comissaoCentavos = Math.round(baseCentavos * commissionPct / 100)
    const { montarSplitFixo } = await import('../../payments/pagarmeSplit.js')
    return montarSplitFixo({
      totalCentavos, operadorCentavos: baseCentavos - comissaoCentavos, recebedorPlataforma, recebedorOperador,
    })
  } catch (e) {
    console.error('[parking split pagarme] falhou, caindo na plataforma:', e.message)
    return null
  }
}

// Cobra no cartão (Pagar.me inline) e, se aprovado, confirma a reserva.
// Divisão automática (split) quando habilitada e o operador tem recebedor
// cadastrado no gateway; caso contrário, a plataforma recebe e repassa manual.
export async function cobrarCartaoEConfirmar({ reserva, cliente, cardToken, parcelas = 1 }) {
  requireCommercialParkingPayment(reserva)
  const cfg = await getPaymentSettings()
  const { chaveDoPagarme } = await import('../../routes/payments.js')
  const apiKey = chaveDoPagarme(cfg)
  if (!apiKey) {
    const e = new Error('Pagamento por cartão indisponível no momento.')
    e.status = 503
    throw e
  }

  // Juros do parcelamento repassado ao cliente (crédito 2x+). O servidor
  // recalcula o total — nunca confia em valor do cliente — e bate com o que o
  // checkout mostrou (WYSIWYG). 1x não tem acréscimo.
  const nParc = Number(parcelas) || 1
  let chargedTotal = Number(reserva.total_amount)
  if (nParc >= 2) {
    const { totalComJuros, tabelaDeParcelas } = await import('../../services/parcelas.js')
    chargedTotal = totalComJuros(chargedTotal, nParc, tabelaDeParcelas(cfg?.payment_installment_fees)).total
  }

  if (!cliente?.email) {
    throw Object.assign(new Error('Adicione um e-mail ao seu perfil antes de pagar.'), { status:422 })
  }
  const tentativa = await claimInitialParkingPayment(reserva, 'pagarme', chargedTotal)
  if (tentativa?.result !== 'claimed') return { checkout: tentativa?.result || 'unavailable' }

  const split = await splitPagarmeEstacionamento(reserva, cfg, chargedTotal)

  const { criarCobrancaCartao } = await import('../../payments/pagarmeCheckout.js')
  const cobranca = await criarCobrancaCartao({
    apiKey,
    amount:        chargedTotal,
    description:   `Estacionamento ${reserva.code}`,
    bookingId:     reserva.code,
    clienteNome:   cliente?.full_name,
    clienteEmail:  cliente?.email,
    clienteDoc:    cliente?.document_number,
    clienteTelefone: cliente?.phone,
    cardToken,
    parcelas:      nParc,
    split,
    item: { id: reserva.id, title: `Estacionamento ${reserva.code}` },
  }).catch(() => {
    console.warn('[parking] resultado inicial do cartão indeterminado; tentativa preservada', tentativa.id)
    return null
  })
  if (!cobranca) return { checkout:'pending' }

  const gravou = await finishInitialParkingPayment(tentativa.id, {
    status: cobranca.estado === 'approved' ? 'approved' : (cobranca.estado === 'failed' ? 'failed' : 'pending'),
    external_ref: cobranca.pedido_id,
    raw_response: cobranca.raw,
  })

  if (!gravou) return { checkout: 'review' }
  if (cobranca.estado !== 'approved') {
    // Só a recusa de fato ('failed') vira aviso ao admin — 'pending'/'in_process'
    // ainda podem aprovar no polling/webhook, então não são recusa.
    if (cobranca.estado === 'failed') {
      notificarReservaRecusada(reserva, cliente, cobranca.motivo).catch((e) =>
        console.error('[parking] aviso de recusa falhou (ignorado):', e?.message))
    }
    return { estado: cobranca.estado, motivo: cobranca.motivo }
  }

  return finalizarAprovado(reserva, cobranca)
}

// Extrai a confirmação pós-aprovação (reusada pela extensão quando delta>0).
async function finalizarAprovado(reserva, cobranca) {
  // Aprovado no gateway → confirma a reserva atomicamente.
  const conf = await confirmarReserva(reserva.id)
  // Gera o código de entrada (não-secreto) para o cliente dar entrada no pátio.
  if (conf.ok) {
    try {
      const { garantirCodigoEntrada } = await import('./entry.js')
      await garantirCodigoEntrada(reserva.id)
    } catch { /* código de entrada é melhor-esforço; não derruba o pagamento */ }
  }
  return { estado: 'approved', ...conf, external_ref: cobranca.pedido_id }
}

// Aplica a extensão atomicamente (cresce bloqueio + janela + total). Retorna
// { ok, already?, no_capacity? }.
export async function aplicarExtensao({ reservationId, newEndAt, newUnits, newTotal }) {
  const { data, error } = await supabase.rpc('parking_apply_extension', {
    p_reservation_id: reservationId, p_new_end_at: newEndAt, p_new_units: newUnits, p_new_total: newTotal,
  })
  if (error) throw error
  if (data?.ok) return { ok: true, already: !!data.already }
  return { ok: false, no_capacity: data?.error === 'no_capacity', error: data?.error }
}

// Cobra a DIFERENÇA da extensão no cartão e, se aprovado, aplica a extensão.
// Quando o delta é zero (mesma faixa de diária), aplica sem cobrar.
export async function cobrarExtensaoEAplicar({ reserva, cliente, novo, cardToken, parcelas = 1, idempotencyKey }) {
  requireCommercialParkingPayment(reserva)
  const delta = Math.round((Number(novo.total) - Number(reserva.total_amount)) * 100) / 100
  if (delta <= 0) {
    const ap = await aplicarExtensao({ reservationId: reserva.id, newEndAt: novo.end_at, newUnits: novo.units, newTotal: novo.total })
    return { estado: 'approved', ...ap, delta: 0 }
  }

  const cfg = await getPaymentSettings()
  const { chaveDoPagarme } = await import('../../routes/payments.js')
  const apiKey = chaveDoPagarme(cfg)
  if (!apiKey) { const e = new Error('Pagamento por cartão indisponível no momento.'); e.status = 503; throw e }

  // Juros do parcelamento sobre o DELTA da extensão (crédito 2x+).
  const nParc = Number(parcelas) || 1
  let chargedDelta = delta
  if (nParc >= 2) {
    const { totalComJuros, tabelaDeParcelas } = await import('../../services/parcelas.js')
    chargedDelta = totalComJuros(delta, nParc, tabelaDeParcelas(cfg?.payment_installment_fees)).total
  }

  const tentativa = await registrarTentativa({ reservationId: reserva.id, gateway: 'pagarme', amount: chargedDelta, idempotencyKey })
  if (tentativa.status === 'approved') {
    const ap = await aplicarExtensao({ reservationId: reserva.id, newEndAt: novo.end_at, newUnits: novo.units, newTotal: novo.total })
    return { estado: 'approved', ...ap, reused: true, delta }
  }

  // A base do split da extensão é o DELTA (não o total da reserva).
  const split = await splitPagarmeEstacionamento({ ...reserva, total_amount: delta }, cfg, chargedDelta)
  const { criarCobrancaCartao } = await import('../../payments/pagarmeCheckout.js')
  const cobranca = await criarCobrancaCartao({
    apiKey, amount: chargedDelta, description: `Extensão estacionamento ${reserva.code}`, bookingId: reserva.code,
    clienteNome: cliente?.full_name, clienteEmail: cliente?.email, clienteDoc: cliente?.document_number,
    clienteTelefone: cliente?.phone, cardToken, parcelas: nParc, split,
    item: { id: reserva.id, title: `Extensão ${reserva.code}` },
  })
  await marcarTentativa(tentativa.id, {
    status: cobranca.estado === 'approved' ? 'approved' : (cobranca.estado === 'failed' ? 'failed' : 'pending'),
    external_ref: cobranca.pedido_id, raw_response: cobranca.raw,
  })
  if (cobranca.estado !== 'approved') return { estado: cobranca.estado, motivo: cobranca.motivo }

  const ap = await aplicarExtensao({ reservationId: reserva.id, newEndAt: novo.end_at, newUnits: novo.units, newTotal: novo.total })
  return { estado: 'approved', ...ap, delta, external_ref: cobranca.pedido_id }
}

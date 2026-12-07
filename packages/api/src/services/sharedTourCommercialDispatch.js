// Stage 11: real proof is required only for explicitly admitted commercial
// shared tours. Private rehearsals are never converted or dispatched.
import {amountToCents, readVerifiedDispatchReceipt} from './dispatchReceiptProof.js'

const out = (ok, state, status=409, commercial=true) => ({ok,state,status,commercial})
export const COMMERCIAL_DISPATCH_HOLD = 'Despacho indisponível até o Turiva confirmar o pagamento desta reserva.'
export const COMMERCIAL_DISPATCH_SELECT = 'id,operator_id,service_type,booking_mode,order_group_id,total_amount,status_commercial,shared_tour_agenda_only,shared_tour_commercial_ready'
const schemaPending = e => ['42703','PGRST204'].includes(e?.code) && /shared_tour_commercial_ready/.test(e.message || '')

const configuration = env => ({
  mercadoPago:{accessToken:env.MERCADO_PAGO_ACCESS_TOKEN || env.MP_ACCESS_TOKEN,
    platformCollectorId:env.SHARED_TOUR_DISPATCH_MP_COLLECTOR_ID},
  pagarme:{secretKey:env.PAGARME_API_KEY,
    platformRecipientId:env.SHARED_TOUR_DISPATCH_PAGARME_RECIPIENT_ID},
})

async function prepareOfficialProof({supabase,booking,env}) {
  const config = configuration(env)
  const cents = amountToCents(booking.total_amount)
  if (!cents || booking.order_group_id) return {verified:false}
  const {data, error} = await supabase.from('payments')
    .select('id,gateway_name,gateway_transaction_id,raw_response_json,amount_gross')
    .eq('booking_id',booking.id).eq('status','approved').is('order_group_id',null).limit(2)
  if (error) throw error
  if (!Array.isArray(data) || data.length!==1) return {verified:false}
  const payment = data[0]
  const provider = payment.gateway_name
  // The live card credential may already exist in the server-side settings.
  // Never fall back to the generic gateway key or client config.
  if (provider==='pagarme' && !config.pagarme.secretKey) {
    const {data:setting,error:settingError}=await supabase.from('system_settings')
      .select('setting_value').eq('setting_key','payment_pagarme_api_key').maybeSingle()
    if (settingError) throw settingError
    config.pagarme.secretKey=setting?.setting_value
  }
  // Provider identity is wired outside this module. Browser-supplied payment
  // metadata can only narrow the result; it cannot be taken as evidence.
  if (amountToCents(payment.amount_gross)!==cents || !['mercado_pago','pagarme'].includes(provider)
    || (provider==='pagarme' && payment.raw_response_json?.pedido_id != null
      && payment.raw_response_json.pedido_id!==payment.gateway_transaction_id)) return {verified:false}
  const {makeDispatchProviderReaders} = await import('./dispatchProviderReaders.js')
  const result = await readVerifiedDispatchReceipt({
    expected:{provider, transactionId:payment.gateway_transaction_id, bookingReference:booking.id,
      capturedAmountCents:cents, collectorId:config.mercadoPago.platformCollectorId,
      merchantId:config.pagarme.platformRecipientId},
    readers:makeDispatchProviderReaders(config),
  })
  return {...result,paymentId:payment.id}
}

// Mutating/notifying routes must take a fresh independent reading; public OS
// lookups may only reuse admissibility that the DB still finds valid. Neither
// mode treats an 'approved' local row as proof.
export async function ensureSharedTourCommercialDispatch({
  supabase, booking, actor, requireFresh=true, env=process.env, prepareProof=prepareOfficialProof,
}={}) {
  if (!booking?.id) return out(false,'unavailable',503)
  const enabled=env.SHARED_TOUR_COMMERCIAL_DISPATCH_ENABLED==='true'
  try {
    if (typeof booking.shared_tour_commercial_ready!=='boolean') {
      const {data,error}=await supabase.from('bookings').select(COMMERCIAL_DISPATCH_SELECT).eq('id',booking.id).maybeSingle()
      if (error) {
        // Migration must be applied first before enabling this candidate.
        if (!enabled && schemaPending(error) && booking.shared_tour_agenda_only!==true) {
          const legacy=await supabase.from('bookings').select('id,shared_tour_agenda_only').eq('id',booking.id).maybeSingle()
          if (!legacy.error && legacy.data?.shared_tour_agenda_only===false) return out(true,'legacy',200,false)
          if (legacy.data?.shared_tour_agenda_only===true) return out(false,'private')
        }
        return out(false,'unavailable',503)
      }
      if (!data || data.id!==booking.id) return out(false,'unavailable',503)
      booking=data
    }
    if (booking.shared_tour_agenda_only===true) return out(false,'private')
    if (booking.shared_tour_commercial_ready===false) return out(true,'legacy',200,false)
    if (booking.shared_tour_commercial_ready!==true) return out(false,'unavailable',503)
    if (actor && actor.user_type!=='admin' && (!booking.operator_id || actor.id!==booking.operator_id)) return out(false,'forbidden',403)
    if (!enabled) return out(false,'disabled')
    if (booking.service_type!=='tour' || booking.booking_mode!=='shared' || booking.order_group_id
        || booking.status_commercial!=='paid') return out(false,'payment_required')
    const check = async () => {
      const {data,error}=await supabase.rpc('check_shared_tour_commercial_dispatch',{p_booking_id:booking.id})
      if (error || !data || typeof data.eligible!=='boolean') return out(false,'unavailable',503)
      if (data.eligible===true && data.state==='verified') return {...out(true,'verified',200),operatorId:booking.operator_id}
      if (['disabled','not_commercial','payment_required'].includes(data.state)) return out(false,data.state)
      return out(false,'unavailable',503)
    }
    const before=await check()
    if (!requireFresh || !['verified','payment_required'].includes(before.state)) return before
    const proof=await prepareProof({supabase,booking,env})
    const receiver=proof?.collectorId || proof?.merchantId
    if (proof?.verified!==true || !proof.paymentId || !receiver || !proof.transactionId
      || proof.bookingReference!==booking.id || proof.currency!=='BRL'
      || proof.capturedAmountCents!==amountToCents(booking.total_amount)
      || !Number.isSafeInteger(proof.approvedAt)) return out(false,'payment_required')
    const {data,error}=await supabase.rpc('record_shared_tour_provider_attestation',{
      p_booking_id:booking.id,p_payment_id:proof.paymentId,p_gateway:proof.provider,
      p_transaction_id:proof.transactionId,p_booking_reference:proof.bookingReference,
      p_collector:receiver,p_amount_cents:proof.capturedAmountCents,p_currency:proof.currency,
      p_paid_at:new Date(proof.approvedAt).toISOString(),
    })
    if (error || !data || typeof data.ok!=='boolean') return out(false,'unavailable',503)
    if (!data.ok || data.state!=='verified') return out(false,data.state==='disabled'?'disabled':'payment_required')
    return await check()
  } catch {
    return out(false,'unavailable',503)
  }
}

// Start/completion can send notices and generate obligations. Require a real
// recorded dispatch as well as payment; a local status label is insufficient.
export async function ensureSharedTourCommercialProgress(input,{assignmentRequired=true}={}) {
  const eligibility=await ensureSharedTourCommercialDispatch(input)
  if (!eligibility.ok || !eligibility.commercial || !assignmentRequired) return eligibility
  try {
    const {data,error}=await input.supabase.from('operational_assignments').select('id')
      .eq('booking_id',input.booking.id).in('assignment_status',['assigned','confirmed','in_service','completed']).limit(1)
    if (error || !Array.isArray(data)) return out(false,'unavailable',503)
    return data.length===1 ? eligibility : out(false,'assignment_required')
  } catch { return out(false,'unavailable',503) }
}

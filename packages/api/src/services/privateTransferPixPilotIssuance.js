// No endpoint is registered here. Requires a specific private authorization
// and an authenticated test buyer; the production checkout remains unchanged.
import { checkPilotPixReceiver } from './parking/pilotPixReceiver.js'
import { assessPrivateTransferPixPilot, privateTransferPixReference } from './transferFleetPixVerification.js'

const base='https://api.mercadopago.com/v1/payments'
const id = x => (typeof x==='string' || Number.isSafeInteger(x)) && /^[1-9][0-9]{0,19}$/.test(String(x)) ? String(x) : null
const keyPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const review=()=>({state:'manual_review'})
const blocked=()=>({state:'unavailable'})

export async function issuePrivateTransferPixPilot({db, config, buyer, payer, token, fetchFn=fetch, now=Date.now}) {
  const {enabled,bookingId,buyerId,collectorId,authorizationEnds}=config||{}
  const reference=privateTransferPixReference(bookingId)
  if (enabled!==true || !reference || !privateTransferPixReference(buyerId) || bookingId===buyerId
    || buyer?.id!==buyerId || buyer.user_type!=='tourist' || buyer.is_active!==true || payer?.userId!==buyerId
    || !id(collectorId) || typeof token!=='string' || !token.startsWith('APP_USR-')
    || !Number.isFinite(authorizationEnds) || authorizationEnds<=now()+36*60_000
    || authorizationEnds>now()+2*60*60_000) return blocked()
  const email=typeof payer.email==='string' ? payer.email.trim() : ''
  const document=typeof payer.document==='string' ? payer.document.replace(/[.\/-]/g,'') : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length>254
    || !/^(?:\d{11}|\d{14})$/.test(document) || /^(\d)\1+$/.test(document)) return blocked()

  const headers={Authorization:'Bearer '+token,Accept:'application/json'}
  const request=(url,init)=>fetchFn(url,{
    ...init, redirect:'error', signal:AbortSignal.timeout(7000),
  })
  try {
    const receiver=await checkPilotPixReceiver({token,expectedCollector:collectorId,fetchFn})
    if (!receiver.verified) return blocked()
    const claim=await db.rpc('claim_private_transfer_pix_pilot',{
      p_booking:bookingId,p_buyer:buyerId,p_verified_collector:String(collectorId),
    })
    if (claim.error) return review()
    if (claim.data?.state==='already_claimed') return {state:'check_existing_attempt'}
    if (claim.data?.state!=='claimed') return blocked()
    const key=claim.data.request_key, expires=Date.parse(claim.data.pix_expires_at)
    const plannedAt=Date.parse(claim.data.planned_at), hold=Date.parse(claim.data.hold_until)
    if (claim.data.amount_cents!==100 || !keyPattern.test(key||'')
      || !(expires>now()+30*60_000 && hold<=authorizationEnds && hold-expires===5*60_000
      && expires-plannedAt===31*60_000)) return review()

    const createdReply=await request(base,{
      method:'POST',headers:{...headers,'Content-Type':'application/json','X-Idempotency-Key':key},
      body:JSON.stringify({transaction_amount:1,external_reference:reference,payment_method_id:'pix',
        description:'Turiva - piloto privado de transfer',
        date_of_expiration:new Date(expires).toISOString().replace('Z','+00:00'),
        payer:{email,identification:{type:document.length===14?'CNPJ':'CPF',number:document}}}),
    })
    if (!createdReply.ok) return review()
    const created=await createdReply.json(), paymentId=id(created?.id)
    if (!paymentId || created.live_mode!==true || created.external_reference!==reference) return review()
    const bound=await db.rpc('bind_transfer_pix_agenda',{p_booking:bookingId,p_key:key,p_payment_id:paymentId})
    if (bound.error || !['bound','already_bound'].includes(bound.data)) return review()

    const reply=await request(base+'/'+paymentId,{method:'GET',headers})
    if (!reply.ok) return review()
    const official=await reply.json(), observedAt=now()
    const verdict=assessPrivateTransferPixPilot({attempt:{bookingId,paymentId,collectorId,
      amountCents:100,currency:'BRL',provider:'mercadopago',plannedAt:new Date(plannedAt).toISOString(),
      pixExpiresAt:new Date(expires).toISOString(),holdUntil:new Date(hold).toISOString()},official,observedAt})
    const code=official?.point_of_interaction?.transaction_data?.qr_code
    const expiresAt=Date.parse(official?.date_of_expiration)
    if (verdict.state!=='unresolved' || official.status!=='pending' || official.status_detail!=='pending_waiting_transfer'
      || expiresAt<=observedAt || typeof code!=='string' || !code.startsWith('000201') || code.length>1024) return review()
    return {state:'awaiting_payment',pixCode:code,expiresAt:new Date(expiresAt).toISOString()}
  } catch {
    // No retry after the claim. No token, document, or raw error in output.
    return review()
  }
}

// Still private: a fresh read from Mercado Pago can settle the pilot evidence
// and protect/release the calendar. It cannot dispatch or book a service.
export async function confirmPrivateTransferPixPilot({db, config, buyer, token, fetchFn=fetch, now=Date.now}) {
  const {verificationEnabled,bookingId,buyerId,collectorId}=config||{}
  if (verificationEnabled!==true || !privateTransferPixReference(bookingId) || !privateTransferPixReference(buyerId)
    || buyer?.id!==buyerId || buyer.user_type!=='tourist' || buyer.is_active!==true || !id(collectorId)
    || typeof token!=='string' || !token.startsWith('APP_USR-')) return blocked()
  try {
    const load=await db.rpc('read_private_transfer_pix_pilot_attempt',{p_booking:bookingId,p_buyer:buyerId})
    const a=load.data, paymentId=id(a?.paymentId)
    if (load.error) return review()
    if (!a) return {state:'not_issued'}
    if (!paymentId || a.bookingId!==bookingId || id(a.collectorId)!==id(collectorId) || a.amountCents!==100) return review()
    const reply=await fetchFn(base+'/'+paymentId,{method:'GET',redirect:'error',signal:AbortSignal.timeout(7000),
      headers:{Authorization:'Bearer '+token,Accept:'application/json'}})
    if (!reply.ok) return review()
    const official=await reply.json()
    const verdict=assessPrivateTransferPixPilot({attempt:a,official,observedAt:now()})
    const result=await db.rpc('settle_transfer_pix_agenda',{
      p_booking:bookingId,p_payment_id:paymentId,p_outcome:verdict.state,p_paid_at:verdict.paidAt||null,
    })
    if(result.error)return review()
    if(result.data==='unresolved' && verdict.state==='unresolved' && official.status==='pending'
      && official.status_detail==='pending_waiting_transfer'){
      const code=official.point_of_interaction?.transaction_data?.qr_code
      const expiresAt=Date.parse(official.date_of_expiration)
      if(typeof code==='string' && code.startsWith('000201') && code.length<=1024 && expiresAt>now()){
        return {state:'unresolved',pixCode:code,expiresAt:new Date(expiresAt).toISOString()}
      }
    }
    if(result.data==='already_recorded' && ['verified_paid','verified_unpaid'].includes(verdict.state)) {
      return {state:verdict.state}
    }
    return ['verified_paid','verified_unpaid','unresolved'].includes(result.data)
      ? {state:result.data} : review()
  } catch {
    return review()
  }
}

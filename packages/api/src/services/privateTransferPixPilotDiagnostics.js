import {assessPrivateTransferPixPilot,privateTransferPixReference} from './transferFleetPixVerification.js'

const base='https://api.mercadopago.com/v1/payments/'
const safeStatus=x=>typeof x==='string' && /^[a-z_]{1,48}$/.test(x) ? x : 'unknown'
const delay=(a,b)=>{
  const delta=Date.parse(a)-Date.parse(b)
  return Number.isFinite(delta) ? Math.round(delta) : null
}
const decimalId=x=>(typeof x==='string'||Number.isSafeInteger(x))&&/^[1-9][0-9]{0,19}$/.test(String(x)) ? String(x) : null

// One temporary read at service startup, optionally recording verified paid evidence.
// The authoritative provider ID can
// only come from the already bound, exact private pilot. Never POST or log
// a raw provider response, Pix code, account, payment ID, document or key.
export async function inspectPrivateTransferPix({db,env,fetchFn=fetch,clock=Date.now}){
  const bookingId=env.TURIVA_TRANSFER_PIX_PILOT_BOOKING_ID,buyerId=env.TURIVA_TRANSFER_PIX_PILOT_BUYER_ID
  const collectorId=env.TURIVA_TRANSFER_PIX_PILOT_COLLECTOR_ID
  const token=env.MERCADO_PAGO_ACCESS_TOKEN||env.MP_ACCESS_TOKEN
  const until=Date.parse(env.TURIVA_TRANSFER_PIX_PILOT_ENDS_AT)
  if(env.TURIVA_TRANSFER_PIX_PRIVATE_PILOT!=='true'||env.TURIVA_TRANSFER_PIX_PILOT_DIAGNOSTIC_ON_START!=='true'
    ||!privateTransferPixReference(bookingId)||!privateTransferPixReference(buyerId)
    ||!decimalId(collectorId)||typeof token!=='string'||!token.startsWith('APP_USR-')
    ||!(until>clock()&&until<=clock()+2*60*60_000))return {state:'disabled'}
  try{
    const {data:a,error}=await db.rpc('read_private_transfer_pix_pilot_attempt',{p_booking:bookingId,p_buyer:buyerId})
    if(error||!a||a.bookingId!==bookingId||decimalId(a.collectorId)!==collectorId||a.amountCents!==100
      ||!decimalId(a.paymentId))return {state:'attempt_unavailable'}
    const response=await fetchFn(base+decimalId(a.paymentId),{
      method:'GET',redirect:'error',signal:AbortSignal.timeout(6500),
      headers:{Authorization:'Bearer '+token,Accept:'application/json'},
    })
    if(!response.ok)return {state:'provider_unavailable',httpStatus:response.status}
    const official=await response.json()
    const now=clock()
    const verdict=assessPrivateTransferPixPilot({attempt:a,official,observedAt:now})
    let settlement=null
    // Explicitly armed for one exact booking. GET is still the only gateway
    // action. Pending/review/expired observations cannot write through here.
    if(env.TURIVA_TRANSFER_PIX_PILOT_RECORD_PAID_BOOKING_ID===bookingId && verdict.state==='verified_paid'){
      const saved=await db.rpc('settle_transfer_pix_agenda',{
        p_booking:bookingId,p_payment_id:decimalId(a.paymentId),p_outcome:'verified_paid',p_paid_at:verdict.paidAt,
      })
      settlement=!saved.error && ['verified_paid','already_recorded'].includes(saved.data) ? saved.data : 'not_recorded'
    }

    return {state:verdict.state,reason:verdict.reason??null,settlement,
      status:safeStatus(official?.status),detail:safeStatus(official?.status_detail),
      expiryAfterIssueMs:delay(official?.date_of_expiration,official?.date_created),
      expiryAfterPlanMs:delay(official?.date_of_expiration,a.pixExpiresAt),
      issueAfterPlanMs:delay(official?.date_created,a.plannedAt),
      updateAfterObservationMs:delay(official?.date_last_updated,new Date(now).toISOString()),
      hasApprovedTimestamp:typeof official?.date_approved==='string',
      approvedFieldIsNull:official?.date_approved===null,
      refundAmountPresent:official?.transaction_amount_refunded!=null,
      refundListPresent:Array.isArray(official?.refunds),
    }
  }catch{return {state:'provider_unavailable'}}
}

// One historical parking pilot only. No route, no gateway mutation, no DB write.
// Use the exact same proof and reader as the shared-tour homologation branch.
import { makeDispatchProviderReaders } from './dispatchProviderReaders.js'
import { readVerifiedDispatchReceipt } from './dispatchReceiptProof.js'
import { privateParkingPixReference } from './parking/pilotPixReconciliation.js'

const origin='https://api.mercadopago.com'
const upperGatingWindow=20*60_000

export async function probePrivateHistoricalPix({db,env=process.env,clock=Date.now,fetchFn=fetch}={}) {
  const stop=Date.parse(env.TURIVA_STAGE11_PIX_READ_ONLY_UNTIL??'')
  const now=clock()
  if (env.TURIVA_STAGE11_PIX_READ_ONLY!=='true'
    || env.SHARED_TOUR_COMMERCIAL_DISPATCH_ENABLED==='true'
    || env.TURIVA_TRANSFER_PIX_PILOT_ISSUE==='true'
    || !Number.isFinite(now) || !(stop>now && stop-now<=upperGatingWindow)) return {state:'disabled'}
  const statuses={}
  try {
    const {data:sample,error}=await db.from('parking_private_pix_pilot')
      .select('reservation_id,collector_id,amount_cents,currency,payment_id,confirmed_at')
      .eq('slot','r1-v1').maybeSingle()
    const ref=privateParkingPixReference(sample?.reservation_id)
    if(error || !ref || !sample.confirmed_at || sample.amount_cents!==100 || sample.currency!=='BRL'
      || !/^[1-9][0-9]{0,19}$/.test(String(sample.payment_id??''))
      || !/^[1-9][0-9]{0,19}$/.test(sample.collector_id??'')) return {state:'sample_unavailable'}
    const tx=String(sample.payment_id)
    const readers=makeDispatchProviderReaders({mercadoPago:{
      accessToken:env.MERCADO_PAGO_ACCESS_TOKEN||env.MP_ACCESS_TOKEN,platformCollectorId:sample.collector_id,
    },fetchFn:async(address,options)=>{
      const url=new URL(address)
      const kind=url.pathname==='/users/me'?'accountHttp':'paymentHttp'
      if(clock()>=stop || url.origin!==origin || url.search || options.method!=='GET'
        || !['/users/me','/v1/payments/'+tx].includes(url.pathname)) throw Error('scope')
      const result=await fetchFn(address,options)
      statuses[kind]=Number.isInteger(result.status)?result.status:null
      return result
    }})
    if (!readers.mercado_pago) return {state:'credential_unavailable'}
    const receipt=await readVerifiedDispatchReceipt({readers,clock,expected:{provider:'mercado_pago',transactionId:tx,
      bookingReference:ref,collectorId:sample.collector_id,capturedAmountCents:100}})
    return {state:receipt.verified===true?'verified':'not_verified',...statuses,reason:receipt.reason??null}
  } catch {
    return {state:'unavailable',...statuses}
  }
}

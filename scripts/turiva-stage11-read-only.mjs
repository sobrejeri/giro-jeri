// Runs only inside an authorized backend with its existing server environment.
// No new payment, webhook, dispatch, deployment, database write or secret output.
import { makeDispatchProviderReaders } from '../packages/api/src/services/dispatchProviderReaders.js'
import { readVerifiedDispatchReceipt } from '../packages/api/src/services/dispatchReceiptProof.js'
import { privateParkingPixReference } from '../packages/api/src/services/parking/pilotPixReconciliation.js'

if (process.argv.length!==3 || process.argv[2]!=='--existing-private-payments') {
  console.error('Use --existing-private-payments on the authorized Turiva backend.')
  process.exit(2)
}

async function run() {
  const url=new URL(process.env.SUPABASE_URL || '')
  if (url.protocol!=='https:' || url.hostname!=='poqiioyadddbuxcohwjy.supabase.co') throw Error('wrong database')
  const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceKey) throw Error('missing server credentials')
  async function getOne(table,q) {
    const resp=await fetch(new URL('/rest/v1/'+table+'?'+new URLSearchParams(q),url),{method:'GET',redirect:'error',
      headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,Accept:'application/json'},signal:AbortSignal.timeout(8000)})
    if (!resp.ok) throw Error('read unavailable')
    const rows=await resp.json()
    if (!Array.isArray(rows)||rows.length!==1) throw Error('sample unavailable')
    return rows[0]
  }
  const [pix, card, recipient, cardCredential]=await Promise.all([
    getOne('parking_private_pix_pilot',{select:'reservation_id,collector_id,amount_cents,payment_id',slot:'eq.r1-v1',confirmed_at:'not.is.null',payment_id:'not.is.null'}),
    getOne('parking_private_card_pilot',{select:'code,recipient_id,amount_cents,order_id',slot:'eq.credit-r1-v1',order_id:'not.is.null'}),
    getOne('system_settings',{select:'setting_value',setting_key:'eq.payment_pagarme_platform_recipient_id'}),
    process.env.PAGARME_API_KEY
      ? Promise.resolve({setting_value:process.env.PAGARME_API_KEY})
      : getOne('system_settings',{select:'setting_value',setting_key:'eq.payment_pagarme_api_key'}),
  ])
  if (card.recipient_id!==recipient.setting_value || pix.amount_cents!==100 || card.amount_cents!==100)
    throw Error('sample scope mismatch')
  const diagnoses={}
  const request=async (address,options)=>{
    const target=new URL(address)
    const source=target.hostname==='api.mercadopago.com'?'mercado_pago':'pagarme'
    if (!['api.mercadopago.com','api.pagar.me'].includes(target.hostname)||target.protocol!=='https:'||options.method!=='GET')
      throw Error('not an allowed GET')
    const r=await fetch(address,options)
    const channel=target.pathname==='/users/me'?'account':target.pathname.endsWith('/payables')?'payables':'payment'
    ;(diagnoses[source]??={})[channel]=r.status
    return r
  }
  const readers=makeDispatchProviderReaders({fetchFn:request,
    mercadoPago:{accessToken:process.env.MERCADO_PAGO_ACCESS_TOKEN||process.env.MP_ACCESS_TOKEN,platformCollectorId:pix.collector_id},
    pagarme:{secretKey:cardCredential.setting_value,platformRecipientId:card.recipient_id},
  })
  const result=await Promise.all([
    readVerifiedDispatchReceipt({readers,expected:{provider:'mercado_pago',transactionId:String(pix.payment_id),
      bookingReference:privateParkingPixReference(pix.reservation_id),collectorId:pix.collector_id,capturedAmountCents:pix.amount_cents}}),
    readVerifiedDispatchReceipt({readers,expected:{provider:'pagarme',transactionId:card.order_id,
      bookingReference:card.code,merchantId:card.recipient_id,capturedAmountCents:card.amount_cents}}),
  ])
  const resultSummary=['mercado_pago','pagarme'].map((provider,index)=>({provider,...diagnoses[provider],
    matched:result[index].verified===true,reason:result[index].reason??null}))
  console.log(JSON.stringify({readOnly:true,samples:'prior_private_payments',result:resultSummary}))
  if (!result.every(row=>row.verified===true)) process.exitCode=1
}
run().catch(()=>{console.error(JSON.stringify({readOnly:true,result:'proof_unavailable'}));process.exitCode=1})

import {privateTransferPixReference} from './transferFleetPixVerification.js'

const unavailable = res => res.status(404).json({error:'Piloto indisponível.'})
function scope(env,id,buyer,clock) {
  const bookingId=env.TURIVA_TRANSFER_PIX_PILOT_BOOKING_ID, buyerId=env.TURIVA_TRANSFER_PIX_PILOT_BUYER_ID
  const collectorId=env.TURIVA_TRANSFER_PIX_PILOT_COLLECTOR_ID
  const authorizationEnds=Date.parse(env.TURIVA_TRANSFER_PIX_PILOT_ENDS_AT)
  const enabled=env.TURIVA_TRANSFER_PIX_PILOT_ISSUE==='true' && authorizationEnds>clock()+36*60_000
    && authorizationEnds<=clock()+2*60*60_000
  const verificationEnabled=env.TURIVA_TRANSFER_PIX_PILOT_CHECK==='true'
  if (env.TURIVA_TRANSFER_PIX_PRIVATE_PILOT!=='true' || (!enabled && !verificationEnabled)
    || !privateTransferPixReference(bookingId) || !privateTransferPixReference(buyerId)
    || !/^[1-9][0-9]{2,19}$/.test(collectorId||'') || id!==bookingId || buyer?.id!==buyerId
    || buyer.user_type!=='tourist' || buyer.is_active!==true) return null
  return {bookingId,buyerId,collectorId,authorizationEnds,enabled,verificationEnabled}
}

export function createPrivateTransferPixPilotAccess({db,env,issue,check,encodeQr,clock=Date.now}, action) {
  return async (req,res)=>{
    res.set('Cache-Control','private, no-store')
    res.set('X-Robots-Tag','noindex, nofollow')
    const runtime=env()
    const config=scope(runtime,req.params.id,req.user,clock)
    if (!config || (action==='issue' && !config.enabled) || (action==='check' && !config.verificationEnabled)) return unavailable(res)
    if ((req.body!=null && (Array.isArray(req.body) || typeof req.body!=='object' || Object.keys(req.body).length>0))
        || Object.keys(req.query||{}).length>0) return res.status(400).json({error:'O piloto não aceita dados na solicitação.'})
    try {
      const {data:ready,error}=await db.rpc('read_private_transfer_pix_pilot_preview',{
        p_booking:config.bookingId,p_buyer:config.buyerId,p_collector:config.collectorId,
      })
      if(error) return res.status(503).json({error:'Piloto temporariamente indisponível.'})
      if(!ready) return unavailable(res)
      if(action==='preview')return res.json({amount:1,currency:'BRL',can_issue:config.enabled&&ready.can_issue===true,
        can_check:config.verificationEnabled&&ready.claimed===true,claimed:ready.claimed===true})
      if(action==='issue' && ready.claimed===true)return res.json({state:'check_existing_attempt'})
      if(action==='issue' && ready.can_issue!==true)return unavailable(res)
      if(action==='check' && ready.claimed!==true)return res.json({state:'not_issued'})
      const token=runtime.MERCADO_PAGO_ACCESS_TOKEN||runtime.MP_ACCESS_TOKEN
      const input={db,config,buyer:req.user,token,now:clock}
      if(action==='issue'){
        const {data:profile,error:failed}=await db.from('users').select('id,email,document_number').eq('id',config.buyerId).maybeSingle()
        if(failed)return res.status(503).json({error:'Piloto temporariamente indisponível.'})
        input.payer={userId:profile?.id,email:profile?.email,document:profile?.document_number}
      }
      const result=await (action==='issue'?issue(input):check(input))
      if(result.state==='unavailable')return unavailable(res)
      if(result.state==='manual_review')return res.status(409).json({state:'manual_review',error:'Pix em revisão. Não tente pagar de novo.'})
      if(result.pixCode && ['awaiting_payment','unresolved'].includes(result.state)){
        const qr=await encodeQr(result.pixCode)
        return res.json({state:result.state,pix_code:result.pixCode,expires_at:result.expiresAt,...(qr?{qr_base64:qr}:{})})
      }
      return res.json({state:result.state})
    }catch{
      return res.status(503).json({error:'Piloto temporariamente indisponível. Não tente criar outro Pix.'})
    }
  }
}

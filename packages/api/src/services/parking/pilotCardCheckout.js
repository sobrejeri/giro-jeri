import { z } from 'zod'
import { readPrivateParkingCardProof } from './pilotCardProof.js'

const ROOT = 'https://api.pagar.me/core/v5'
const RECIPIENT = /^re_[A-Za-z0-9]{6,64}$/
const ORDER = /^or_[A-Za-z0-9]{6,64}$/
const LIVE_SECRET = /^sk_(?!test)[A-Za-z0-9_-]{10,150}$/
const LIVE_PUBLIC = /^pk_(?!test)[A-Za-z0-9_-]{10,150}$/
const bodySchema = z.object({
  card_token: z.string().regex(/^token_[A-Za-z0-9_-]{8,128}$/),
  billing_address: z.object({
    zip_code: z.string().regex(/^\d{8}$/),
    line_1: z.string().trim().min(2).max(250),
    city: z.string().trim().min(2).max(90),
    state: z.string().regex(/^[A-Z]{2}$/),
    country: z.literal('BR'),
  }).strict(),
}).strict()

export function privateCardScope(env, user, now = Date.now()) {
  if (env.RENDER_SERVICE_ID !== 'srv-d7jnvqiqqhas738iu8ig'
    || env.TURIVA_PARKING_SANDBOX === 'true'
    || env.TURIVA_PRIVATE_CARD !== 'true'
    || env.TURIVA_PARKING_PRIVATE_PIX_ISSUE === 'true'
    || !user?.id || user.id !== env.TURIVA_PILOT_BUYER_ID
    || user.is_active !== true || user.user_type !== 'tourist') return null
  const until = Date.parse(env.TURIVA_PRIVATE_CARD_UNTIL || '')
  return { buyer: user.id, until, issue: env.TURIVA_PRIVATE_CARD_ISSUE === 'true'
    && until > now && until <= now + 24*60*60*1000 }
}

export async function privateCardGateway(apiKey, path, options, request = fetch) {
  const response = await request(ROOT + path, {
    method: options?.method || 'GET', redirect: 'error', signal: AbortSignal.timeout(12000),
    headers: {
      Authorization: 'Basic ' + Buffer.from(apiKey + ':').toString('base64'),
      Accept: 'application/json',
      ...(options?.body ? { 'Content-Type': 'application/json', 'Idempotency-Key': options.claimKey } : {}),
    },
    ...(options?.body ? { body: JSON.stringify(options.body) } : {}),
  })
  if (!response.ok) throw new Error('gateway_not_available')
  return response.json()
}

export function privateCardRoutes({ db, env, request = fetch }) {
  function send(res, status, state, extra = {}) { return res.status(status).json({ state, ...extra }) }
  async function config(scope, runtime) {
    const { data, error } = await db.from('system_settings').select('setting_key,setting_value')
      .in('setting_key',['payment_pagarme_api_key','payment_pagarme_platform_recipient_id','payment_pagarme_public_key'])
    if (error) throw new Error('settings_unavailable')
    const m = Object.fromEntries((data || []).map(({setting_key,setting_value})=>[setting_key,String(setting_value||'').trim()]))
    const apiKey = m.payment_pagarme_api_key || runtime.PAGARME_API_KEY
    const publicKey = m.payment_pagarme_public_key || runtime.PAGARME_PUBLIC_KEY
    const recipient = m.payment_pagarme_platform_recipient_id
    if (!LIVE_SECRET.test(apiKey || '') || !LIVE_PUBLIC.test(publicKey || '')
      || !RECIPIENT.test(recipient || '') || recipient !== runtime.TURIVA_PRIVATE_CARD_RECIPIENT) return null
    return {...scope, apiKey, publicKey, recipient}
  }
  async function readSlot(scope) {
    const { data,error } = await db.from('parking_private_card_pilot').select('recipient_id,order_id,code,claimed_at')
      .eq('slot','credit-r1-v1').eq('buyer_id',scope.buyer).maybeSingle()
    if (error) throw new Error('status_unavailable')
    return data
  }
  async function proof(scope, slot) {
    if (!slot?.order_id) return { state:'manual_review' }
    if (slot.recipient_id !== scope.recipient) return { state:'manual_review' }
    return readPrivateParkingCardProof({apiKey:scope.apiKey,orderId:slot.order_id,expectedCode:slot.code,
      expectedRecipient:slot.recipient_id,authorizedAfter:slot.claimed_at},request)
  }
  return function handle(action) {
    return async (req,res) => {
      res.set('Cache-Control','private, no-store')
      const runtime = env()
      const scope = privateCardScope(runtime,req.user)
      if (!scope) return send(res,404,'unavailable')
      try {
        const a=await db.rpc('parking_private_card_authorized',{p_buyer:scope.buyer})
        if (a.error || a.data !== true) return send(res,404,'unavailable')
        const s=await config(scope,runtime)
        if (!s) return send(res,503,'unavailable')
        const slot=await readSlot(s)
        if (slot) return send(res,200,'claimed',{ proof:await proof(s,slot) })
        if (action==='charge' && !s.issue) return send(res,404,'unavailable')
        const parsed=action==='charge' ? bodySchema.safeParse(req.body) : null
        if (parsed && !parsed.success) return send(res,400,'invalid_input')
        const official=await privateCardGateway(s.apiKey,'/recipients/'+s.recipient,null,request)
        if (official?.id!==s.recipient || official?.status!=='active') return send(res,503,'unavailable')
        const { data:profile,error } = await db.from('users').select('full_name,email,document_number,phone')
          .eq('id',s.buyer).maybeSingle()
        const document=String(profile?.document_number||'').replace(/\D/g,'')
        if (error || !profile?.email || !profile.full_name || ![11,14].includes(document.length))
          return send(res,409,'profile_incomplete')
        if (action==='preview') return send(res,200,s.issue?'ready':'disabled',{
          amount_cents:100,currency:'BRL',installments:1,recipient_verified:true,
          ...(s.issue?{ public_key:s.publicKey }:{})
        })
        const c=await db.rpc('parking_claim_private_card',{
          p_buyer:s.buyer,p_recipient:s.recipient,p_until:new Date(s.until).toISOString(),
        })
        if (c.error || c.data?.state!=='claimed') return send(res,409,'manual_review')
        const address=parsed.data.billing_address
        let phone=String(profile.phone||'').replace(/\D/g,'')
        if (phone.length>11 && phone.startsWith('55')) phone=phone.slice(2)
        const phones=[10,11].includes(phone.length) ? {mobile_phone:{
          country_code:'55',area_code:phone.slice(0,2),number:phone.slice(2),
        }} : null
        const result=await privateCardGateway(s.apiKey,'/orders',{method:'POST',claimKey:c.data.key,body:{
          code:c.data.code,
          items:[{amount:100,description:'Teste privado de estacionamento Turiva',quantity:1,code:c.data.code}],
          customer:{name:profile.full_name,email:profile.email,document,
            document_type:document.length===11?'CPF':'CNPJ',type:document.length===11?'individual':'company',
            address,...(phones?{phones}:{})},
          payments:[{payment_method:'credit_card',
            split:[{recipient_id:s.recipient,amount:100,type:'flat',
              options:{liable:true,charge_processing_fee:true,charge_remainder_fee:true}}],
            credit_card:{operation_type:'auth_and_capture',installments:1,statement_descriptor:'TURIVA',
              card_token:parsed.data.card_token,card:{billing_address:address}},
          }],
        }},request)
        if (!ORDER.test(result?.id||'') || result?.code!==c.data.code) return send(res,409,'manual_review')
        const receipt=await db.rpc('parking_record_private_card_order',{p_key:c.data.key,p_order:result.id})
        if (receipt.error || receipt.data!==true) return send(res,409,'manual_review')
        return send(res,200,'claimed')
      } catch {
        // Do not propagate provider bodies, card data, credentials or payer information.
        return send(res,503,'manual_review')
      }
    }
  }
}

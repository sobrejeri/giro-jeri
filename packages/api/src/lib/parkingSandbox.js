// Optional isolated mode: never infer test mode from a DB setting.
export const isParkingSandbox = (env=process.env) => env.TURIVA_PARKING_SANDBOX === 'true'
export const isParkingSandboxReadOnly = (env=process.env) =>
  isParkingSandbox(env) && env.TURIVA_PARKING_SANDBOX_READ_ONLY === 'true'

const productionRefs = new Set(['poqiioyadddbuxcohwjy','qadkqjfmmnxvovyyhqxw'])
const productionHosts = new Set(['turivabrasil.com','sobrejeri.github.io','giro-jeri-api.onrender.com','vento-kitesurf.onrender.com'])
const publicUrls = ['TURISTA_URL','COOP_URL','ADMIN_URL','TURISTA_APP_URL','COOP_APP_URL','API_BASE_URL','RENDER_EXTERNAL_URL']
const safeTail = '[A-Za-z0-9_-]+'
const matches = (value,prefix) => new RegExp('^'+prefix+safeTail+'$').test(value || '')
const set = (value) => Boolean(value?.trim())

function httpsOrigin(value, allowPath=false) {
  try {
    const u=new URL(value)
    const prod=[...productionHosts].some(h=>u.hostname===h||u.hostname.endsWith('.'+h))
    if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||prod||(!allowPath&&u.pathname!=='/')) return null
    return u.origin
  } catch { return null }
}

export function parkingSandboxProblems(env=process.env) {
  const errors=[]
  const fail=(name,message)=>errors.push(name+': '+message)
  if (!isParkingSandbox(env)) fail('TURIVA_PARKING_SANDBOX','use true somente no ambiente isolado.')
  if (env.RENDER_SERVICE_ID==='srv-d7jnvqiqqhas738iu8ig' || env.RENDER_SERVICE_NAME==='giro-jeri-api') {
    fail('RENDER_SERVICE','serviço de produção proibido.')
  }
  if ((set(env.TURIVA_PARKING_PRIVATE_PIX) && env.TURIVA_PARKING_PRIVATE_PIX !== 'false') ||
      (set(env.TURIVA_PARKING_PRIVATE_PIX_ISSUE) && env.TURIVA_PARKING_PRIVATE_PIX_ISSUE !== 'false')) {
    fail('TURIVA_PARKING_PRIVATE_PIX','a emissão de Pix real não pode ser usada na homologação isolada.')
  }
  if (set(env.TURIVA_PARKING_PRIVATE_PILOT) && env.TURIVA_PARKING_PRIVATE_PILOT !== 'false') {
    fail('TURIVA_PARKING_PRIVATE_PILOT','o piloto com pagamento real não pode ser usado na homologação isolada.')
  }
  const ref=env.TURIVA_SANDBOX_SUPABASE_REF
  if (!/^[a-z]{20}$/.test(ref||'') || productionRefs.has(ref)) {
    fail('TURIVA_SANDBOX_SUPABASE_REF','informe a referência de um projeto exclusivo de teste.')
  }
  if (!ref || httpsOrigin(env.SUPABASE_URL)!=='https://'+ref+'.supabase.co') {
    fail('SUPABASE_URL','use exatamente o domínio HTTPS do projeto de testes indicado.')
  }
  if (!set(env.SUPABASE_ANON_KEY)) fail('SUPABASE_ANON_KEY','faltando no ambiente de teste.')
  if (!set(env.SUPABASE_SERVICE_ROLE_KEY)) fail('SUPABASE_SERVICE_ROLE_KEY','faltando no ambiente de teste.')
  else {
    const key=env.SUPABASE_SERVICE_ROLE_KEY
    try {
      if (!key.startsWith('sb_secret_')) {
        const token=JSON.parse(Buffer.from(key.split('.')[1],'base64url'))
        if (token.role!=='service_role'||token.ref!==ref) throw new Error('mismatch')
      }
    } catch { fail('SUPABASE_SERVICE_ROLE_KEY','use uma chave de servidor do projeto de teste indicado.') }
  }
  if (set(env.TURIVA_PARKING_SANDBOX_READ_ONLY) &&
      !['true','false'].includes(env.TURIVA_PARKING_SANDBOX_READ_ONLY)) {
    fail('TURIVA_PARKING_SANDBOX_READ_ONLY','use true ou false.')
  }
  if (isParkingSandboxReadOnly(env)) {
    for (const key of ['PAGARME_API_KEY','PAGARME_PUBLIC_KEY','MERCADO_PAGO_ACCESS_TOKEN',
      'MP_ACCESS_TOKEN','MERCADO_PAGO_WEBHOOK_SECRET']) {
      if (set(env[key])) fail(key,'remova a credencial de pagamento no modo somente leitura.')
    }
  } else {
    if (!matches(env.PAGARME_API_KEY,'sk_test_')) fail('PAGARME_API_KEY','exigida chave secreta de sandbox.')
    if (!matches(env.PAGARME_PUBLIC_KEY,'pk_test_')) fail('PAGARME_PUBLIC_KEY','exigida chave pública de sandbox.')
    const mp=env.MERCADO_PAGO_ACCESS_TOKEN||env.MP_ACCESS_TOKEN
    if (!matches(mp,'TEST-') ||
        (set(env.MP_ACCESS_TOKEN)&&set(env.MERCADO_PAGO_ACCESS_TOKEN)&&env.MP_ACCESS_TOKEN!==env.MERCADO_PAGO_ACCESS_TOKEN)) {
      fail('MERCADO_PAGO_ACCESS_TOKEN','use um único Access Token de teste reconhecido (TEST-).')
    }
    if(!set(env.MERCADO_PAGO_WEBHOOK_SECRET)) fail('MERCADO_PAGO_WEBHOOK_SECRET','faltando assinatura exclusiva de teste.')
  }
  const app=httpsOrigin(env.TURIVA_SANDBOX_APP_ORIGIN)
  const api=httpsOrigin(env.TURIVA_SANDBOX_API_ORIGIN)
  if(!app) fail('TURIVA_SANDBOX_APP_ORIGIN','informe a origem HTTPS de uma interface de teste.')
  if(!api) fail('TURIVA_SANDBOX_API_ORIGIN','informe a origem HTTPS de uma API de teste.')
  if(httpsOrigin(env.RENDER_EXTERNAL_URL||env.API_BASE_URL)!==api||!api) {
    fail('API_BASE_URL','configure a URL exclusiva para o webhook de teste.')
  }
  for(const name of publicUrls) {
    if (!set(env[name])) continue
    const value=httpsOrigin(env[name],true)
    if(!value||![app,api].includes(value)) fail(name,'fora das origens de homologação.')
  }
  for(const origin of (env.CORS_ORIGINS||'').split(',').filter(s=>s.trim())) {
    const value=httpsOrigin(origin.trim())
    if(!value||![app,api].includes(value)) {
      fail('CORS_ORIGINS','contém origem fora da homologação.')
      break
    }
  }
  const excluded=['BREVO_API_KEY','RESEND_API_KEY','VAPID_PRIVATE_KEY','VAPID_PUBLIC_KEY',
    'METRICOOL_API_KEY','MP_CLIENT_ID','MP_CLIENT_SECRET','MP_MARKETPLACE_CLIENT_ID','MP_MARKETPLACE_CLIENT_SECRET',
    ...Object.keys(env).filter(k=>k.startsWith('ZAPI_'))]
  for(const name of new Set(excluded)) if(set(env[name])) fail(name,'deixe esta integração desligada na homologação.')
  return errors
}

export function assertParkingSandbox(env=process.env) {
  if (!set(env.TURIVA_PARKING_SANDBOX) || env.TURIVA_PARKING_SANDBOX==='false') return false
  const errors=parkingSandboxProblems(env)
  if(errors.length) throw new Error('Homologação de estacionamento bloqueada:\n'+errors.join('\n'))
  return true
}

const reservation = '/api/parking/reservations/[^/]+'
const reads=[
  /^\/health$/, /^\/api\/regions(?:\/[^/]+)?$/, /^\/api\/settings\/public$/, /^\/api\/auth\/me$/,
  /^\/api\/parking\/(?:lots(?:\/[^/]+)?|reservations|partner\/(?:lots|overview|patio|my-lots|reservations))$/,
  new RegExp('^'+reservation+'(?:/pix-status|/refund-preview)?$'),
]
const writes=[
  /^\/api\/auth\/(?:login|refresh|logout)$/, /^\/api\/payments\/webhook$/,
  /^\/api\/parking\/(?:quote|reservations|partner\/(?:entry|withdrawal))$/,
  new RegExp('^'+reservation+'/(?:accept|reject|pay|pay-pix|withdrawal)$'),
  /^\/api\/parking\/partner\/reservations\/[^/]+\/entry$/,
]

// Match only the exact surface necessary to test parking. No publisher,
// account creation, payout, refund, OAuth, admin mutation or commercial routes.
export function parkingSandboxGate(req,res,next) {
  const path=(req.path||'').replace(/\/+$/,'')
  const readOnly=isParkingSandboxReadOnly()
  const allowedWrites=readOnly?[/^\/api\/auth\/(?:login|refresh|logout)$/]:writes
  if(readOnly && /^\/api\/parking\/reservations\/[^/]+\/pix-status$/.test(path)) {
    return res.status(404).json({error:'Rota indisponível neste ambiente de teste.'})
  }
  const list=req.method==='POST'?allowedWrites:(['GET','HEAD','OPTIONS'].includes(req.method)?reads:[])
  if(list.some(rule=>rule.test(path))) return next()
  return res.status(404).json({error:'Rota indisponível neste ambiente de teste.'})
}

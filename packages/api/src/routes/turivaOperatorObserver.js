import {createHash,timingSafeEqual} from 'node:crypto'
import {Router} from 'express'
import rateLimit from 'express-rate-limit'

const identity='turiva-operator-ia-observer'
const tokenPattern=/^Bearer (turiva_obs_[A-Za-z0-9_-]{43})$/
const modalities={
  tour:['awaiting_acceptance','awaiting_payment','awaiting_dispatch_review'],
  transfer:['awaiting_acceptance','awaiting_payment','awaiting_dispatch_review'],
  parking:['awaiting_acceptance','awaiting_payment','awaiting_arrival_review'],
}
function readGate(env,now) {
  const ttl=Date.parse(env.TURIVA_OPERATOR_OBSERVER_EXPIRES_AT??'')-now
  if(env.TURIVA_OPERATOR_OBSERVER_ENABLED!=='true'
    || !/^[0-9a-f]{64}$/.test(env.TURIVA_OPERATOR_OBSERVER_SHA256??'')
    || !Number.isFinite(ttl) || ttl<=0 || ttl>86400000) return null
  return Buffer.from(env.TURIVA_OPERATOR_OBSERVER_SHA256,'hex')
}
function authorized(header,digest) {
  const match=tokenPattern.exec(header??'')
  return Boolean(match && timingSafeEqual(createHash('sha256').update(match[1]).digest(),digest))
}
function projection(row,now) {
  const time=typeof row?.snapshot_at==='string'?Date.parse(row.snapshot_at):NaN
  if(!Number.isFinite(time)||time>now+5_000||now-time>60000) return null
  const result={state:'shadow_only',snapshotAt:new Date(time).toISOString(),windowDays:14,
    timezone:'America/Fortaleza',dispatchAuthority:false,queues:{}}
  for(const [modality,keys] of Object.entries(modalities)) {
    const counts={}
    for(const k of keys) {
      const value=row[modality]?.[k]
      if(!Number.isSafeInteger(value)||value<0) return null
      counts[k]=value
    }
    result.queues[modality]=counts
  }
  return result
}

export function createTurivaOperatorObserverRouter({db,env=()=>process.env,clock=Date.now,audit=console.info}={}) {
  const router=Router()
  const path='/v1/queue-summary'
  const status=(res,code,error)=>res.status(code).json({error})
  router.use((_req,res,next)=>{
    res.set('Cache-Control','private, no-store')
    next()
  })
  router.all(path,(req,res,next)=>{
    if(req.method!=='GET') return res.set('Allow','GET').status(405).json({error:'method_not_allowed'})
    next()
  })
  // Per-instance limiter; no new datastore, identifiers or keys logged.
  const pollLimit=rateLimit({windowMs:60_000,limit:12,standardHeaders:'draft-7',legacyHeaders:false,
    message:{error:'too_many_observations'}})
  router.get(path,pollLimit,async(req,res)=>{
    const first=readGate(env(),clock())
    if(!first) return status(res,404,'observer_unavailable')
    if(!authorized(req.get('authorization'),first)) return status(res,401,'observer_unauthorized')
    if(Object.keys(req.query).length) return status(res,400,'filters_not_supported')
    let snapshot
    try {
      const {data,error}=await db.rpc('turiva_operator_observer_queue_v1')
      if(error) return status(res,503,'observation_unavailable')
      // Expiry/rotation during the query invalidates the response as well.
      const last=readGate(env(),clock())
      if(!last || !timingSafeEqual(first,last) || data===null) return status(res,404,'observer_unavailable')
      snapshot=projection(data,clock())
    } catch {
      return status(res,503,'observation_unavailable')
    }
    if(!snapshot) return status(res,503,'observation_unavailable')
    audit('[turiva-operator-observer]',JSON.stringify({identity,action:'queue_summary_read',mode:'shadow_only',at:snapshot.snapshotAt}))
    return res.json(snapshot)
  })
  return router
}

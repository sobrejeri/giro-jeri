// Isolated Render HTTP smoke only: uses the known output from the tested
// disposable PostgreSQL fixture. No DB, gateway, writes or external messages.
import {createTurivaOperatorObserverRouter} from '../routes/turivaOperatorObserver.js'

export async function mountOperatorObserverRenderFixture({app,env=process.env,clock=Date.now}={}){
  const deadline=Date.parse(env.TURIVA_OPERATOR_OBSERVER_EXPIRES_AT ?? '')
  const start=clock()
  if (env.TURIVA_OPERATOR_OBSERVER_RENDER_FIXTURE!=='true' || env.TURIVA_OPERATOR_OBSERVER_ENABLED!=='true'
    || env.TURIVA_PARKING_SANDBOX!=='true' || env.TURIVA_PARKING_SANDBOX_READ_ONLY!=='true'
    || env.TURIVA_SANDBOX_API_ORIGIN!=='https://turiva-estacionamento-homologacao.onrender.com'
    || !(deadline>start && deadline-start<=20*60_000)) return false
  const db={async rpc(functionName){
    if(functionName!=='turiva_operator_observer_queue_v1' || clock()>=deadline) return {data:null,error:null}
    return {error:null,data:{
      snapshot_at:new Date(clock()).toISOString(),
      tour:{awaiting_acceptance:1,awaiting_payment:0,awaiting_dispatch_review:1},
      transfer:{awaiting_acceptance:0,awaiting_payment:1,awaiting_dispatch_review:0},
      parking:{awaiting_acceptance:1,awaiting_payment:0,awaiting_arrival_review:1},
    }}
  }}
  app.use('/api/operator-observer',(_req,res,next)=>{
    res.set('X-Robots-Tag','noindex, nofollow')
    res.set('X-Turiva-Data','synthetic')
    next()
  },createTurivaOperatorObserverRouter({db,env:()=>env,clock}))
  return true
}

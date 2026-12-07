// Isolated Render smoke only: fixtures in WASM PostgreSQL memory, no project
// DB, card/PIX API, user session, write routes or delivery integrations.
import {readFileSync} from 'node:fs'
import {createTurivaOperatorObserverRouter} from '../routes/turivaOperatorObserver.js'

export async function mountOperatorObserverRenderFixture({app,env=process.env,clock=Date.now}={}){
  const deadline=Date.parse(env.TURIVA_OPERATOR_OBSERVER_EXPIRES_AT ?? '')
  const start=clock()
  if (env.TURIVA_OPERATOR_OBSERVER_RENDER_FIXTURE!=='true' || env.TURIVA_OPERATOR_OBSERVER_ENABLED!=='true'
    || env.TURIVA_PARKING_SANDBOX!=='true' || env.TURIVA_PARKING_SANDBOX_READ_ONLY!=='true'
    || env.TURIVA_SANDBOX_API_ORIGIN!=='https://turiva-estacionamento-homologacao.onrender.com'
    || !(deadline>start && deadline-start<=20*60_000)) return false
  let opening
  const sql=async()=>{
    const {PGlite}=await import('@electric-sql/pglite')
    const pg=await PGlite.create()
    await pg.exec(readFileSync(new URL('../../../../scripts/operator-observer-render-fixture.sql',import.meta.url),'utf8'))
    await pg.exec(readFileSync(new URL('../../../../supabase/migrations/170_turiva_operator_observer_queue.sql',import.meta.url),'utf8'))
    await pg.exec("INSERT INTO public.system_settings VALUES ('turiva_operator_observer_enabled','true'); SET ROLE service_role")
    return pg
  }
  const db={async rpc(functionName){
    if(functionName!=='turiva_operator_observer_queue_v1' || clock()>=deadline) return {data:null,error:null}
    try{
      const pg=await (opening??=sql())
      const result=await pg.query('SELECT public.turiva_operator_observer_queue_v1() AS snapshot')
      return {data:result.rows[0].snapshot,error:null}
    }catch{return {data:null,error:true}}
  }}
  app.use('/api/operator-observer',(_req,res,next)=>{
    res.set('X-Robots-Tag','noindex, nofollow')
    res.set('X-Turiva-Data','synthetic')
    next()
  },createTurivaOperatorObserverRouter({db,env:()=>env,clock}))
  return true
}

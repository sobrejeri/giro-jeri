import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import express from 'express'

const api = (relative) => readFileSync(new URL('../../packages/api/src/' + relative, import.meta.url), 'utf8')
const fixtureBooking = '49000000-0000-4000-8000-000000000001'
const acceptedOperator = '49000000-0000-4000-8000-000000000002'
const approvedPayment = '49000000-0000-4000-8000-000000000003'
const buyer = '49000000-0000-4000-8000-000000000004'

const section = (text, from, before) => {
  const start = text.indexOf(from)
  const end = text.indexOf(before, start + 1)
  assert.ok(start >= 0 && end > start, 'production route boundaries not found: ' + from)
  return text.slice(start, end)
}

// Only route handlers are evaluated. The harness binds fixture authentication,
// storage/provider transport, and an event recorder rather than real calls.
async function fixture() {
  const { ensureSharedTourCommercialDispatch, ensureSharedTourCommercialProgress, COMMERCIAL_DISPATCH_HOLD } = await import('../../packages/api/src/services/sharedTourCommercialDispatch.js')
  const rows = {
    bookings: [{
      id: fixtureBooking, booking_code: 'OFFLINE-COMMERCIAL-TEST', user_id: buyer,
      service_type: 'tour', booking_mode: 'shared', status_commercial: 'awaiting_payment',
      payment_status: 'pending', status_operational: 'assigned',
      shared_tour_commercial_ready: true, shared_tour_agenda_only: false,
      operator_id: acceptedOperator, total_amount: 80, order_group_id: null,
    }],
    payments: [{ id: approvedPayment, booking_id: fixtureBooking, status: 'pending',
      gateway_name: 'pagarme', gateway_transaction_id: 'or_fixtureonly', amount: 80 }],
    operational_assignments: [],
    users: [{id:buyer,full_name:"Cliente sintético",phone:null}],
    booking_vehicles: [],
  }
  const flags = { enabled: true, provider: 'match', database: true, proofPersisted: false }
  const writes = [], notifications = [], rpcCalls = []
  let providerCalls = 0
  const found = () => ({eligible:true,state:'verified'})
  const notReady = () => ({eligible:false,state:'payment_required'})
  const actors = {
    owner: { id: acceptedOperator, user_type: 'operator', is_active: true },
    outsider: { id: '49000000-0000-4000-8000-000000000005', user_type: 'operator', is_active: true },
    tourist: { id: buyer, user_type: 'tourist', is_active: true },
  }
  const isLocalPaid = () => rows.bookings[0].status_commercial === 'paid'
    && rows.bookings[0].payment_status === 'approved' && rows.payments[0].status === 'approved'
  const proof = {
    paymentId: approvedPayment, provider: 'pagarme', transactionId: 'or_fixtureonly',
    bookingReference: fixtureBooking, merchantId: 're_fixture', capturedAmountCents: 8000,
    currency: 'BRL', approvedAt: Date.parse('2026-12-07T18:00:00.000Z'),
  }
  const supabase = {
    from(table) {
      assert.ok(Object.hasOwn(rows, table), 'fixture attempted unexpected DB table ' + table)
      const where = []
      let operation, payload, max, columns
      const selected = () => rows[table].filter(r => where.every(pred => pred(r))).slice(0,max)
      const project = r => (!columns || columns==='*') ? {...r}
        : Object.fromEntries(columns.split(',').map(k => [k.trim(),r[k.trim()]]))
      const execute = () => {
        const selectedRows = selected()
        if (operation === 'insert') {
          const newRows = (Array.isArray(payload) ? payload : [payload]).map(p => ({id:'assignment-fixture',...p}))
          rows[table].push(...newRows)
          writes.push({table,operation,payload})
          return {data:newRows.map(project),error:null}
        }
        if (operation === 'update') {
          for (const r of selectedRows) Object.assign(r,payload)
          writes.push({table,operation,payload})
        }
        return {data:selectedRows.map(project),error:null}
      }
      const single = async () => {const r = execute();return {...r,data:r.data?.[0]??null}}
      const q = {
        select(c){ columns=c; return q }, eq(k,v){ where.push(r=>r[k]===v); return q },
        in(k,v){ where.push(r=>v.includes(r[k])); return q },
        order(){ return q }, limit(v){ max=v; return q }, maybeSingle:single, single,
        update(p){ operation='update';payload=p;return q }, insert(p){operation='insert';payload=p;return q},
        then(resolve,reject){ return Promise.resolve().then(execute).then(resolve,reject) },
      }
      return q
    },
    async rpc(name,args) {
      rpcCalls.push({name,args})
      assert.equal(args.p_booking_id ?? args.p_booking, fixtureBooking)
      if(!flags.database) return {data:null,error:{code:'57014',message:'offline fixture unavailable'}}
      if(name === 'check_shared_tour_commercial_dispatch') {
        if(!flags.enabled) return {data:{eligible:false,state:'paused'},error:null}
        return {data:flags.proofPersisted && isLocalPaid() ? found() : notReady(),error:null}
      }
      assert.equal(name,'record_shared_tour_provider_attestation')
      if(!flags.enabled || !isLocalPaid() || flags.provider!=='match') return {data:notReady(),error:null}
      flags.proofPersisted = true
      return {data:{...found(),ok:true,recorded:true,state:'verified',outcome:'recorded'},error:null}
    },
  }
  const prepareProof = async () => {
    providerCalls++
    if (!flags.enabled || !isLocalPaid() || flags.provider!=='match') return null
    return { ...proof, verified: true }
  }
  const routeGate = (args) => ensureSharedTourCommercialDispatch({ ...args, env:{SHARED_TOUR_COMMERCIAL_DISPATCH_ENABLED:String(flags.enabled)}, prepareProof })
  const app=express()
  const router=express.Router()
  const osRouter=express.Router()
  const centralSends=[]
  app.use('/api/os',osRouter)
  app.use(express.json())
  app.use('/api/admin',(req,res,next)=>{
    const role=req.get('authorization')?.replace(/^Bearer fixture-/,'')
    if(!role || !actors[role]) return res.status(401).json({error:'fixture only'})
    req.user=actors[role]; next()
  }, router)
  app.use((err,_req,res,_next)=>res.status(err?.status??err?.statusCode??500).json({error:err.message}))
  const source=api('routes/admin.js')
  const handlers=[
    section(source,"router.post('/operational/:id/os-link'",'// ── GET /api/admin/operational'),
    section(source,"router.post('/operational/:id/assign'",'// ── GET /api/admin/bookings/:id/routing'),
  ].join('\n')
  const scope = async (_db, ids) => new Map(rows.bookings.filter(b=>b.shared_tour_agenda_only&&ids.includes(b.id)).map(b=>[b.id,b]))
  const requireOperator = (req,res,next) => req.user.user_type==='operator' ? next() : res.status(403).json({error:'fixture only'})
  const notify = async (_db, message) => {notifications.push(message); return {sent:true}}
  Function('router','supabase','requireOperator','isPrivateOperatorFixture','scopedAgendaRows','papelValido',
    'colunaFaltante','notifyDispatchOS','ensureSharedTourCommercialDispatch','COMMERCIAL_DISPATCH_HOLD',handlers)(
    router,supabase,requireOperator,()=>false,scope,()=>false,()=>null,notify,routeGate,COMMERCIAL_DISPATCH_HOLD)
  const routeProgress=(args, options)=>ensureSharedTourCommercialProgress({
    ...args, env:{SHARED_TOUR_COMMERCIAL_DISPATCH_ENABLED:String(flags.enabled)},prepareProof,
  },options)
  const progressSource=api('routes/operator.js')
  const progressHandlers=[
    section(progressSource,"router.post('/bookings/:id/start'",'// ── POST /api/operator/bookings/:id/confirm'),
    section(progressSource,"router.post('/bookings/:id/confirm'",'// ── Executor da corrida'),
    section(progressSource,"router.post('/bookings/:id/complete'",'// ============================================================================='),
    section(source,"router.post('/bookings/:id/force-complete'",'// ── GET /api/admin/audit-logs'),
  ].join('\n')
  const forbiddenSideEffect=()=>{assert.fail('unexpected notification or execution in blocked path')}
  Function('router','supabase','requireAdmin','isPrivateOperatorFixture','ensureSharedTourCommercialProgress',
    'COMMERCIAL_DISPATCH_HOLD','notifyUser','registrarExecutor',progressHandlers)(
    router,supabase,(_req,_res,next)=>next(),()=>false,routeProgress,COMMERCIAL_DISPATCH_HOLD,
    forbiddenSideEffect,forbiddenSideEffect)
  const osHandler=section(api('routes/os.js'),"router.get('/:token'","export default router")
    .replace("await import('../services/serviceDetails.js')", 'serviceDetailsAdapter')
  const verifyOsToken=token=>{
    if(token!=='fixture-signed-token') throw Object.assign(Error('fixture signature rejected'),{status:400})
    return {booking_id:fixtureBooking}
  }
  Function('router','supabase','verifyOsToken','ensureSharedTourCommercialDispatch','serviceDetailsAdapter',osHandler)(
    osRouter,supabase,verifyOsToken,routeGate,{attachServiceDetails:async(_db,items)=>items})
  const notification=section(api('services/whatsapp.js'),'export async function notifyDispatchOS',
    '// Ao INICIAR a corrida').replace('export async function','async function')
      .replace("await import('../lib/osToken.js')",'osTokenAdapter')
  const notifyCentral=Function(
    'isPrivateOperatorFixture','isWhatsappEnabled','ensureSharedTourCommercialDispatch','osTokenAdapter','linkOs',
    'bookingSummary','papelDe','userPhone','sendToMany','sendLocationPin',notification+'\nreturn notifyDispatchOS'
  )(()=>false,()=>true,routeGate,{signOsToken:()=> 'fixture-signed-token'},token=>'/api/os/'+token,
    ()=>({tipo:'Passeio',data:'Data sintética'}),()=>({nome:'Motorista'}),async()=> 'fixture-phone',
    async targets=>{centralSends.push(targets)},async()=>{throw Error('Location must not be generated in fixture')})
  const server = await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))})
  return {
    rows, flags, writes, notifications, rpcCalls, get providerCalls(){return providerCalls},
    approve(){Object.assign(rows.bookings[0],{status_commercial:'paid',payment_status:'approved',status_operational:'awaiting_dispatch'}); rows.payments[0].status='approved'},
    async call(actor, action, body={}) {
      const result=await fetch('http://127.0.0.1:'+server.address().port+'/api/admin/operational/'+fixtureBooking+'/'+action, {
        method:'POST',headers:{'content-type':'application/json',...(actor ? {authorization:'Bearer fixture-'+actor}: {})},
        body:JSON.stringify(body),redirect:'error',
      })
      return {status:result.status,data:await result.json()}
    },
    async progress(action,body={}){
      const result=await fetch('http://127.0.0.1:'+server.address().port+'/api/admin/bookings/'+fixtureBooking+'/'+action,{
        method:'POST',headers:{authorization:'Bearer fixture-owner','content-type':'application/json'},body:JSON.stringify(body),
      })
      return {status:result.status,data:await result.json()}
    },
    async publicOs(token='fixture-signed-token'){
      const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/os/'+token)
      return {status:response.status,data:await response.json()}
    },
    centralSends,
    notifyCentral:(assignment)=>notifyCentral(supabase,{booking:rows.bookings[0],assignment}),
    async close(){await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})},
  }
}

test('actual assign and OS resend reject tourists, outsiders, unpaid and status-only records before effects', async t => {
  const f=await fixture(); t.after(()=>f.close())
  await Promise.all(['assign','os-link'].map(async action=>{
    for (const [actor,status] of [[null,401],['tourist',403],['outsider',403],['owner',409]]) {
      const result=await f.call(actor,action)
      assert.equal(result.status,status,JSON.stringify(result))
    }
  }))
  Object.assign(f.rows.bookings[0],{status_commercial:'paid',payment_status:'approved'})
  const result=await f.call('owner','assign')
  assert.equal(result.status,409,JSON.stringify(result))
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.notifications,[])
})

test('paid booking with paused gate or missing gateway proof cannot assign or resend an OS',async t=>{
  const f=await fixture(); t.after(()=>f.close())
  f.approve()
  f.flags.enabled=false
  for(const action of ['assign','os-link']) {
    const result=await f.call('owner',action)
    assert.equal(result.status,409,JSON.stringify(result))
  }
  f.flags.enabled=true
  f.flags.provider='wrong amount / identity'
  for(const action of ['assign','os-link']) {
    const result=await f.call('owner',action)
    assert.ok([409,503].includes(result.status),JSON.stringify(result))
  }
  f.flags.database=false
  for (const action of ['assign','os-link']) {
    const result=await f.call('owner',action)
    assert.equal(result.status,503,JSON.stringify(result))
  }
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.notifications,[])
})

test('paid, verified commercial reservation can assign and only then can manually resend an OS',async t=>{
  const f=await fixture(); t.after(()=>f.close())
  f.approve()
  const before=await f.call('owner','os-link')
  assert.equal(before.status,409,JSON.stringify(before))
  const dispatched=await f.call('owner','assign',{real_vehicle_text:'Veículo sintético'})
  assert.equal(dispatched.status,200,JSON.stringify({dispatched, before, rpc:f.rpcCalls, provider:f.providerCalls}))
  assert.equal(f.rows.operational_assignments.length,1)
  assert.equal(f.rows.bookings[0].status_operational,'assigned')
  assert.equal(f.notifications.length,1,'only in-memory outbound interceptor called by assign')
  assert.equal(f.notifications[0].assignment.booking_id,fixtureBooking)
  const sent=await f.call('owner','os-link')
  assert.equal(sent.status,200,JSON.stringify(sent))
  assert.equal(f.rows.operational_assignments.length,1)
  assert.equal(f.notifications.length,2)
  assert.equal(f.flags.proofPersisted,true)
})

test('private rehearsal stays barred even with a paid fixture or a verified provider',async t=>{
  const f=await fixture(); t.after(()=>f.close())
  f.approve()
  f.rows.bookings[0].shared_tour_agenda_only=true
  for(const action of ['assign','os-link']) {
    const result=await f.call('owner',action)
    assert.equal(result.status,409,JSON.stringify(result))
  }
  assert.equal(f.providerCalls,0)
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.notifications,[])
})



test('public OS and centralized outbound never refetch or send without cached proof and assignment', async t=>{
  const f=await fixture(); t.after(()=>f.close())
  assert.equal((await f.publicOs('invalid-token')).status,400)
  assert.equal((await f.publicOs()).status,404)
  assert.equal((await f.notifyCentral(null)).skipped,true)
  f.approve()
  assert.equal((await f.publicOs()).status,404)
  assert.equal((await f.notifyCentral(null)).skipped,true)
  assert.equal(f.providerCalls,0,'public and centralized read paths must not contact the provider')
  assert.deepEqual(f.centralSends,[])
  const before=await f.call('owner','os-link')
  assert.equal(before.status,409)
  assert.equal(f.flags.proofPersisted,true,'verified receipt by itself is not dispatch')
  assert.equal((await f.publicOs()).status,404)
  assert.equal((await f.notifyCentral(null)).skipped,true)
  const result=await f.call('owner','assign',{real_vehicle_text:'Veículo sintético'})
  assert.equal(result.status,200,JSON.stringify(result))
  const { providerCalls }=f
  const ready=await f.publicOs()
  assert.equal(ready.status,200,JSON.stringify(ready))
  assert.equal(ready.data.assignment.real_vehicle_text,'Veículo sintético')
  assert.deepEqual(await f.notifyCentral(f.rows.operational_assignments[0]),{sent:true})
  assert.equal(f.centralSends.length,1)
  f.flags.enabled=false
  assert.equal((await f.publicOs()).status,404)
  assert.equal((await f.notifyCentral(f.rows.operational_assignments[0])).skipped,true)
  assert.equal(f.centralSends.length,1)
  assert.equal(f.providerCalls,providerCalls)
})


test('start, manual confirmation, completion and forced completion do not trust the paid label',async t=>{
  const f=await fixture();t.after(()=>f.close())
  f.approve()
  f.flags.provider='mismatch'
  for (const action of ['start','confirm','complete','force-complete']) assert.equal((await f.progress(action)).status,409)
  assert.equal(f.writes.length,0)
  assert.equal(f.rows.bookings[0].completion_pin,undefined)
})

test('verified receipt without assignment blocks physical transitions; assignment without PIN does not finish',async t=>{
  const f=await fixture();t.after(()=>f.close())
  f.approve()
  for (const action of ['start','complete','force-complete']) assert.equal((await f.progress(action)).status,409)
  assert.equal(f.writes.length,0)
  assert.equal((await f.call('owner','assign')).status,200)
  assert.equal((await f.progress('complete',{pin:'1234'})).status,409)
  f.rows.bookings[0].completion_pin='1234'
  assert.equal((await f.progress('complete',{pin:'0123'})).status,422)
  assert.equal(f.rows.bookings[0].status_operational,'assigned')
})

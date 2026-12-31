import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'

process.env.SUPABASE_URL='http://127.0.0.1:1'
process.env.SUPABASE_SERVICE_ROLE_KEY='local-fixture-only'
delete process.env.ZAPI_INSTANCE_ID
const {supabase}=await import('../src/supabase.js')
const {default:router}=await import('../src/routes/transfers.js')

const owner='10000000-0000-4000-8000-000000000001'
const payload={
  route_id:'10000000-0000-4000-8000-000000000002',region_id:'10000000-0000-4000-8000-000000000003',
  chave_grupo:'10000000-0000-4000-8000-000000000004',service_date:'2090-01-06',service_time:'11:00',
  volta_data:'2090-01-07',volta_hora:'12:30',origin_place_name:'Jeri',destination_place_name:'Cruz',people_count:3,
}

test('POST grouped quote: auth, active regional quote-only catalog, independent IDs, scoped RPC and idempotent replay',async t=>{
  let allow=true; const fetches=[]; const calls=[]
  supabase.auth.getUser=async()=>({data:{user:{id:'test-auth'}}})
  supabase.from=(table)=>{
    const filters = {}
    let fields
    const builder={
      select(s){fields=s;return this},
      eq(key,value){filters[key]=value;return this},
      in(){return this},
      then(resolve){return Promise.resolve({data:table==='transfer_routes'?[{id:payload.route_id,transfer_id:'pai',display_region_ids:[payload.region_id]}]:table==='transfers'?[{id:'pai',region_id:payload.region_id}]:[],error:null}).then(resolve)},
      async single(){ assert.equal(table,'users'); return { data:{id:owner,is_active:true} } },
      async maybeSingle(){
        assert.equal(table,'transfer_routes')
        if (!fields.includes('!inner')) return { data:{transfers:{min_advance_hours:1}} }
        fetches.push(filters)
        return {data:allow ? {id:payload.route_id,origin_name:'Jeri',destination_name:'Cruz',transfers:{region_id:payload.region_id}} : null}
      },
    }
    return builder
  }
  supabase.rpc=async(name,args)=>{
    calls.push({name,args})
    return {data:{estado:'agrupado',grupo_id:'10000000-0000-4000-8000-000000000099',trechos:[
      {direcao:'ida',cotacao_id:'10000000-0000-4000-8000-000000000098',estado:'pending_quote'},
      {direcao:'volta',cotacao_id:'10000000-0000-4000-8000-000000000097',estado:'pending_quote'}
    ],novo:calls.length===1}}
  }
  const app=express()
  app.use(express.json())
  app.use('/api/transfers',router)
  app.use((err,_req,res,_next)=>res.status(500).json({error:err.message}))
  const server=app.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}))
  const post=(body,auth=true,path='/quotes/round-trip')=>fetch('http://127.0.0.1:'+server.address().port+'/api/transfers'+path,{
    method:'POST',headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer fixture'}:{})},body:JSON.stringify(body)})
  assert.equal((await post(payload,false)).status,401)
  assert.equal((await post(payload,true,'/quotes')).status,400)
  assert.equal((await post({...payload,volta_hora:undefined,volta_data:undefined,chave_grupo:undefined})).status,400)
  assert.equal((await post({...payload,volta_hora:null})).status,400)
  allow=false; assert.equal((await post(payload)).status,400); assert.equal(calls.length,0)
  allow=true
  const inserted=await post({...payload,user_id:'untrusted',group_id:'untrusted',quoted_price:123,payment_status:'approved'})
  assert.equal(inserted.status,201)
  const group=await inserted.json()
  assert.notEqual(group.ida_id,group.volta_id)
  assert.equal(group.ida_status,'pending_quote')
  assert.equal(group.volta_status,'pending_quote')
  assert.deepEqual(group.ida,{id:group.ida_id,status:'pending_quote',estado:'pending_quote'})
  assert.equal((await post(payload)).status,200)
  assert.deepEqual(fetches.at(-1),{id:payload.route_id,is_active:true,quote_only:true,'transfers.is_active':true})
  assert.equal(calls[0].name,'turiva_criar_cotacoes_ida_volta')
  assert.equal(calls[0].args.p_ator,owner)
  assert.equal(calls[0].args.p_chave,payload.chave_grupo)
  assert.equal(calls[0].args.p_volta_data,payload.volta_data)
  assert.equal(calls[0].args.p_volta_hora,payload.volta_hora)
  for (const field of ['user_id','group_id','quoted_price','payment_status','volta_data','volta_hora','chave_grupo']) assert.ok(!(field in calls[0].args.p_ida))
})

import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createPrivateTransferPixPilotAccess} from '../src/services/privateTransferPixPilotAccess.js'
const id='81000000-0000-4000-8000-000000000188',buyerId='81000000-0000-4000-8000-000000000189'
const t=Date.UTC(2099,0,5,10)
const request={params:{id},user:{id:buyerId,user_type:'tourist',is_active:true},body:{},query:{}}
function fixture({issueEnabled=true,checkEnabled=true,master=true,claimed=false}={}){
  const calls=[]
  const env=()=>({TURIVA_TRANSFER_PIX_PRIVATE_PILOT:String(master),TURIVA_TRANSFER_PIX_PILOT_ISSUE:String(issueEnabled),
    TURIVA_TRANSFER_PIX_PILOT_CHECK:String(checkEnabled),TURIVA_TRANSFER_PIX_PILOT_BOOKING_ID:id,
    TURIVA_TRANSFER_PIX_PILOT_BUYER_ID:buyerId,TURIVA_TRANSFER_PIX_PILOT_COLLECTOR_ID:'500000',
    TURIVA_TRANSFER_PIX_PILOT_ENDS_AT:new Date(t+45*60_000).toISOString(),MERCADO_PAGO_ACCESS_TOKEN:'APP_USR-fixture'})
  const db={rpc:async(name,args)=>{calls.push([name,args]);return {data:{claimed,can_issue:!claimed}}},
    from:table=>({select:columns=>({eq:(col,value)=>({maybeSingle:async()=>{
      calls.push(['profile',table,columns,col,value])
      return {data:{id:buyerId,email:'buyer@example.test',document_number:'01010101010'}}
    }})})})}
  const issue=async input=>{calls.push(['issue',input]);return {state:'awaiting_payment',pixCode:'000201fixture-only',expiresAt:'2099-01-05T10:31:00Z'}}
  const check=async input=>{calls.push(['check',input]);return {state:'verified_paid'}}
  const run=async (action,req=request)=>{
    const res={code:200,headers:{},set(k,v){this.headers[k]=v;return this},status(c){this.code=c;return this},json(b){this.body=b;return this}}
    await createPrivateTransferPixPilotAccess({db,env,issue,check,encodeQr:async()=> 'png-example',clock:()=>t},action)(req,res)
    return res
  }
  return {calls,run}
}
test('another account, an admin, a wrong booking, and the master off are indistinguishable',async()=>{
  for(const req of [
    {...request,user:{...request.user,id:'other'}},
    {...request,user:{...request.user,user_type:'admin'}},
    {...request,params:{id:'other'}},
  ]){
    const f=fixture()
    assert.equal((await f.run('issue',req)).code,404)
    assert.equal(f.calls.length,0)
  }
  const f=fixture({master:false})
  assert.equal((await f.run('preview')).code,404)
  assert.equal(f.calls.length,0)
})
test('opening the page does not charge or read the private payer profile',async()=>{
  const f=fixture()
  const out=await f.run('preview')
  assert.deepEqual(out.body,{amount:1,currency:'BRL',can_issue:true,can_check:false,claimed:false})
  assert.equal(out.headers['Cache-Control'],'private, no-store')
  assert.equal(out.headers['X-Robots-Tag'],'noindex, nofollow')
  assert.equal(f.calls.length,1)
})
test('valid issue rejects client fields and returns only verified QR data',async()=>{
  const f=fixture()
  assert.equal((await f.run('issue',{...request,body:{amount:2}})).code,400)
  assert.equal((await f.run('issue',{...request,query:{token:'fake'}})).code,400)
  assert.equal(f.calls.length,0)
  const out=await f.run('issue')
  assert.equal(out.body.pix_code,'000201fixture-only')
  assert.equal(out.body.qr_base64,'png-example')
  assert.doesNotMatch(JSON.stringify(out.body),/buyer@|APP_USR|01010101010/)
  assert.equal(f.calls.find(c=>c[0]==='issue')[1].payer.userId,buyerId)
})
test('a claimed pilot stays verifiable with new issuance disabled',async()=>{
  const f=fixture({issueEnabled:false,claimed:true})
  assert.equal((await f.run('issue')).code,404)
  assert.deepEqual((await f.run('check')).body,{state:'verified_paid'})
  assert.ok(f.calls.every(c=>c[0]!=='issue'&&c[0]!=='profile'))
})

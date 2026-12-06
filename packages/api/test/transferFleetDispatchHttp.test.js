import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTransferFleetDispatch, createTransferFleetDispatchOption } from '../src/services/transferFleetDispatch.js';

const id = n => '81000000-0000-4000-8000-' + String(n).padStart(12,'0');
const request = { params:{id:id(1)},user:{id:id(2),user_type:'operator'},
  body:{driver_resource_id:id(3),vehicle_resource_id:id(4)} };
function h(result, enabled = true, factory = createTransferFleetDispatch) {
  const calls=[];
  const action=factory({
    db:{rpc:async(...args)=>{calls.push(args);return result;}},
    env:()=>({TURIVA_TRANSFER_FLEET_DISPATCH_ENABLED:enabled?'true':'false'})
  });
  return {calls,run:async req=>{
    const res={statusCode:200, headers:{},set(k,v){this.headers[k]=v;},status(n){this.statusCode=n;return this;},json(v){this.body=v;}};
    await action(req,res);
    return {status:res.statusCode,body:res.body,cache:res.headers['Cache-Control']};
  }};
}
test('feature is closed by default, even with valid input',async()=>{
  const x=h({data:'dispatched'},false);
  const r=await x.run(request);
  assert.equal(r.status,404);
  assert.equal(r.cache,'private, no-store');
  assert.equal(x.calls.length,0);
});
test('operator identity comes from the session and no service order is sent',async()=>{
  for (const state of ['dispatched','already_dispatched']){
    const x=h({data:state});
    const r=await x.run(request);
    assert.deepEqual(r.body,{state,service_order_sent:false});
    assert.deepEqual(x.calls,[['dispatch_private_transfer_operation',{p_booking_id:id(1),p_operator_id:id(2),p_driver_id:id(3),p_vehicle_id:id(4)}]]);
  }
});
test('blocks unauthorised users and malformed requests without reserving a resource',async()=>{
  const x=h({data:'dispatched'});
  assert.equal((await x.run({...request,user:{...request.user,user_type:'tourist'}})).status,403);
  assert.equal((await x.run({...request,body:{...request.body,status:'paid'}})).status,400);
  assert.equal(x.calls.length,0);
});
test('returns clear scheduling outcomes without leaking raw database errors',async()=>{
  assert.equal((await h({data:'schedule_conflict'}).run(request)).status,409);
  assert.equal((await h({data:'not_eligible'}).run(request)).status,404);
  assert.equal((await h({data:'payment_not_approved'}).run(request)).status,409);
  assert.equal((await h({error:{message:'internal data'}}).run(request)).status,503);
});

test('read-only calendar option uses booking and actor from the request and strips unrelated data',async()=>{
  const selected={state:'ready',...request.body,driver_name:'Motorista de teste',vehicle_plate:'ABC1D23',seats:5};
  const x=h({data:{...selected,private_user_document:'not shared'}},true,createTransferFleetDispatchOption);
  assert.deepEqual(await x.run(request),{status:200,body:selected,cache:'private, no-store'});
  assert.deepEqual(x.calls,[['read_private_transfer_operation_option',{p_booking:id(1),p_actor:id(2)}]]);
  assert.deepEqual((await h({data:selected},false,createTransferFleetDispatchOption).run(request)).body,{state:'disabled'});
});
test('calendar reads fail closed; only an explicitly unmanaged transfer uses the manual form',async()=>{
  for (const [input,status] of [[{data:{state:'not_eligible'}},404],[{error:{message:'private'}},503],[{data:{state:'ready'}},503]]) {
    const r=await h(input,true,createTransferFleetDispatchOption).run(request);
    assert.equal(r.status,status);
    assert.ok(!JSON.stringify(r.body).includes('private'));
  }
  for (const state of ['legacy','manual_review','payment_not_approved','already_dispatched']){
    const r=await h({data:{state,...request.body}},true,createTransferFleetDispatchOption).run(request);
    assert.deepEqual(r.body,{state});
  }
});

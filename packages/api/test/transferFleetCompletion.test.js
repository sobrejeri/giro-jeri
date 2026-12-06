import test from 'node:test';
import assert from 'node:assert/strict';
import { managedTransferComplete, managedTransferOwnerPin } from '../src/services/transferFleetCompletion.js';
const rpc = expected => ({rpc: async () => expected});
test('completion preserves state, fails closed on errors, and permits legacy only when not managed', async () => {
  for(const state of ['pin_required','pin_mismatch','pin_locked','not_started','completed','already_completed','not_managed']){
    assert.equal(await managedTransferComplete(rpc({data:state}),'booking','owner','1234'),state);
  }
  assert.equal(await managedTransferComplete(rpc({error:{code:'PGRST202'}}),'a','b',''),'not_managed');
  await assert.rejects(managedTransferComplete(rpc({error:{code:'57014'}}),'a','b','1234'),/could not be verified/);
});
test('only the explicit active result supplies a four-digit PIN', async () => {
  const who={rpc:async(name,args)=>{
    assert.equal(name,'read_managed_transfer_completion_pin');
    assert.deepEqual(args,{p_booking_id:'booking',p_buyer_id:'buyer'});
    return {data:{state:'active',pin:'1234',extra:'ignored'}};
  }};
  assert.deepEqual(await managedTransferOwnerPin(who,'booking','buyer'),{pin:'1234'});
  for(const data of [{state:'unavailable',pin:'1234'},{state:'active',pin:'oops'}]){
    assert.deepEqual(await managedTransferOwnerPin(rpc({data}),'booking','buyer'),{});
  }
  assert.deepEqual(await managedTransferOwnerPin(rpc({data:{state:'not_managed'}}),'booking','buyer'),{legacy:true});
});

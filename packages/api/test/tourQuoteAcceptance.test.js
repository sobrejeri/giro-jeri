import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTourQuoteAcceptance } from '../src/services/tourQuoteAcceptance.js';

const quote='82000000-0000-4000-8000-000000000031';
const buyer='70000000-0000-4000-8000-000000000001';
const booking='82000000-0000-4000-8000-000000000091';
const run=async (reply,params={id:quote})=>{
  const calls=[];
  const handler=createTourQuoteAcceptance({async rpc(...args){calls.push(args);return reply}});
  let error;
  const response={statusCode:200,set(key,value){this[key]=value},status(status){this.statusCode=status;return this},json(body){this.body=body}};
  await handler({params,user:{id:buyer},body:{buyer_id:'different',quoted_price:1}},response,e=>{error=e});
  return {response,calls,error};
};

test('tour acceptance uses session buyer and database price; repeat points to the same booking',async()=>{
  for(const state of ['accepted','already_accepted']){
    const r=await run({data:{state,booking_id:booking,booking_code:'TOURQA',quoted_price:198.5}});
    assert.deepEqual(r.calls,[['accept_tour_quote',{p_quote_id:quote,p_buyer_id:buyer}]]);
    assert.equal(r.response.statusCode,200);
    assert.equal(r.response.body.booking_id,booking);
    assert.equal(r.response.body.quoted_price,198.5);
    assert.equal(r.response['Cache-Control'],'private, no-store');
    assert.equal(r.error,undefined);
  }
});
test('expired or unusable quote does not expose a payment action',async()=>{
  for(const [state,status] of [['not_found',404],['expired',400],['too_late',409],['outside_window',409],['manual_review',409]]){
    const r=await run({data:{state,booking_id:booking}});
    assert.equal(r.response.statusCode,status);
    assert.equal(r.response.body.booking_id,undefined);
  }
  const malformed=await run({},{id:'invalid'});
  assert.equal(malformed.response.statusCode,404);
  assert.deepEqual(malformed.calls,[]);
});
test('failed database write or inconsistent return cannot report acceptance',async()=>{
  assert.equal((await run({error:{message:'write failed'}})).error.message,'write failed');
  const malformed=await run({data:{state:'accepted'}});
  assert.equal(malformed.response.statusCode,503);
  assert.equal(malformed.response.body.booking_id,undefined);
});

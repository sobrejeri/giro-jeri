import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeDriverPhoneRehearsal} from '../src/services/driverPhoneRehearsal.js';
import {listDriverPendingPickup} from '../src/services/driverPendingCompletionPreview.js';
import {makePickupQrRehearsal} from '../src/services/pickupQrRehearsal.js';
const now=1800000000000,min=60000;
const phone='+5585999999999',unknown='+5585999999998';
const match={phone,operatorId:'operator1',driverId:'driver1',version:'v1',active:true};
const deny={status:'not_verified'};
function make(){
 const out=[], directory=[{...match}];
 const s=makeDriverPhoneRehearsal({findBindings:()=>directory,sendFixtureMessage:d=>out.push(d)});
 return {s,out,directory};
}
test('requests reveal no existence or code, and only verified bindings are sent a fixture message',async()=>{
 const {s,out}=make();const a=await s.request(unknown,now);const b=await s.request(phone,now);
 assert.deepEqual(Object.keys(a),Object.keys(b));assert.equal(a.status,b.status);
 assert.equal(out.length,1);
 assert.deepEqual(s.verify(a.challenge,out[0].code,now+5),deny);
 assert.equal(s.verify(b.challenge,out[0].code,now+5).status,'verified');
 assert.deepEqual(s.verify(b.challenge,out[0].code,now+6),deny);
});
test('five errors, expired challenge and reissue cannot verify old codes',async()=>{
 const {s,out}=make();
 const a=await s.request(phone,now);
 const bad=out[0].code==='000000'?'000001':'000000';
 for(let i=0;i<5;i++) assert.deepEqual(s.verify(a.challenge,bad,now+10),deny);
 assert.deepEqual(s.verify(a.challenge,out[0].code,now+11),deny);
 const b=await s.request(phone,now+min);
 const c=await s.request(phone,now+2*min);
 assert.deepEqual(s.verify(b.challenge,out[1].code,now+2*min+1),deny);
 assert.deepEqual(s.verify(c.challenge,out[2].code,now+5*min),deny);
});
test('resend limits apply and an ambiguous driver binding stays unavailable',async()=>{
 const {s,out,directory}=make();
 await s.request(phone,now); await s.request(phone,now+5);
 await s.request(phone,now+min);await s.request(phone,now+2*min);await s.request(phone,now+3*min);
 assert.equal(out.length,3);
 directory.push({...match,driverId:'another'});
 const d=await s.request(phone,now+16*min);assert.equal(d.status,'received');assert.equal(out.length,3);
});
test('a delivered code creates an opaque short session, invalidated by a new binding',async()=>{
 const {s,out,directory}=make();const a=await s.request(phone,now);
 const v=s.verify(a.challenge,out[0].code,now+5);
 assert.ok(s.getSession(v.sessionToken,now+6));
 assert.equal(s.getSession(v.sessionToken,now+10*min+5),null);
 const c=await s.request(phone,now+12*min);
 const w=s.verify(c.challenge,out[1].code,now+12*min+5);
 directory[0].version='v2';
 assert.equal(s.getSession(w.sessionToken,now+12*min+6),null);
});
test('verified fixture driver sees their ride and confirms pickup; a guessed session sees no rides',async()=>{
 const {s,out,directory}=make();const a=await s.request(phone,now);
 const current={current:true,operatorId:match.operatorId,driverId:match.driverId,bindingVersion:'v1',status:'dispatched',
    pickupConfirmed:false,paymentConfirmed:true,serviceType:'private_transfer',publicRef:'DEMO',pickupMs:now+min};
 const list=(token)=>listDriverPendingPickup({verifiedSession:s.getSession(token,now+10),
   currentBindings:directory,assignments:[current,{...current,publicRef:'OTHER',driverId:'driver2'}],nowMs:now+10});
 assert.deepEqual(list('invented').rides,[]);
 const w=s.verify(a.challenge,out[0].code,now+5);
 assert.deepEqual(list(w.sessionToken).rides.map(x=>x.reference),['DEMO']);
 const qr=makePickupQrRehearsal();
 const b={...current,id:'DEMO',customerId:'cust',assignmentVersion:'assignment1'};
 const q=qr.issue({booking:b,authenticatedCustomerId:'cust',nowMs:now+min});
 assert.equal(qr.confirm({booking:b,verifiedDriverId:s.getSession(w.sessionToken,now+min)?.driverId,input:q.qrPayload,nowMs:now+min}).status,'pickup_confirmed');
});

test('sender failure returns the generic response and never creates a usable challenge',async()=>{
 let lastCode;
 const s=makeDriverPhoneRehearsal({findBindings:()=>[match],sendFixtureMessage:(d)=>{lastCode=d.code;throw Error('fixture delivery failure');}});
 const a=await s.request(phone,now);
 assert.equal(a.status,'received');
 assert.deepEqual(s.verify(a.challenge,lastCode,now+10),deny);
});

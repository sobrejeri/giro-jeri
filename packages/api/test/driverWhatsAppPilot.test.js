import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeDriverWhatsAppPilot as create} from '../src/services/driverWhatsAppPilot.js';
const phone='+5585999999999', code='012345', fixture={phone,code};
const config={instanceId:'testInstance',instanceToken:'testToken',clientToken:'testClientToken'};
const options={config,approvedRecipient:phone,approvalRef:'approval-fixture',pilotEnabled:true};
const response=(data)=>({ok:true,json:async()=>data});
test('read-only check isolates the connected signal and never attempts a send',async()=>{
 const calls=[];const p=create({config,transport:async(url,options)=>{calls.push([url,options.method]);return response({connected:true,private:'do not expose'});}});
 assert.deepEqual(await p.checkConnection(),{status:'connected'});
 assert.deepEqual(calls.map(([url,m])=>[new URL(url).host,url.endsWith('/status'),m]),[['api.z-api.io',true,'GET']]);
 assert.equal((await p.sendCode(fixture)).status,'not_authorized');
 assert.equal(calls.length,1);
});
test('missing approval, off pilot, other recipient and malformed code never contact provider',async()=>{
 let calls=0;
 for(const [more,data] of [[{approvalRef:null},fixture],[{pilotEnabled:false},fixture],[{}, {...fixture,phone:'+5585999999998'}],[{}, {...fixture,code:'1234'}]]){
   const p=create({...options,...more,transport:async()=>{calls++;}});
   assert.equal((await p.sendCode(data)).status,'not_authorized');
 }
 assert.equal(calls,0);
});
test('provider acceptance is not proof of delivery, and one pilot instance sends once',async()=>{
 const calls=[];const p=create({...options,transport:async(url,r)=>{calls.push([url,r]);return response({messageId:'fake-id',token:'private'});}});
 const replies=await Promise.all([p.sendCode(fixture),p.sendCode(fixture)]);
 assert.deepEqual(replies.map(x=>x.status).sort(),['already_attempted','provider_accepted_delivery_unverified']);
 assert.equal(calls.length,1);
 assert.equal(calls[0][1].method,'POST');assert.equal(calls[0][1].redirect,'error');
 assert.deepEqual(JSON.parse(calls[0][1].body),{phone:'5585999999999',
   message:'Turiva: código de teste de acesso do motorista: 012345. Válido por 3 minutos. Não compartilhe.'});
});
test('timeout or ambiguous provider response does not retry; no credentials are returned',async()=>{
 let calls=0;const p=create({...options,transport:async()=>{calls++;throw Error('fixture secret');}});
 assert.deepEqual(await p.sendCode(fixture),{status:'delivery_unverified'});
 assert.deepEqual(await p.sendCode(fixture),{status:'already_attempted'});
 assert.equal(calls,1);
 const q=create({...options,transport:async()=>response({error:'provider refused',data:'not a receipt'})});
 assert.deepEqual(await q.sendCode(fixture),{status:'delivery_unverified'});
});

test('an uncertain provider response invalidates the in-memory verification challenge',async()=>{
 const {makeDriverPhoneRehearsal}=await import('../src/services/driverPhoneRehearsal.js');
 let generated;
 const sender=create({...options,transport:async(_url,r)=>{
   generated=JSON.parse(r.body).message.match(/: (\d{6})\./)?.[1];
   throw Error('fixture timeout');
 }});
 const svc=makeDriverPhoneRehearsal({findBindings:()=>[{phone,driverId:'driver',operatorId:'operator',version:'v1',active:true}],
  sendFixtureMessage:sender.deliverForChallenge});
 const r=await svc.request(phone,1800000000000);
 assert.match(generated,/^\d{6}$/);
 assert.deepEqual(svc.verify(r.challenge,generated,1800000000001),{status:'not_verified'});
});

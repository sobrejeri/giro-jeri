import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';

test('private invitation gates both screens, one code can be claimed, and only verified driver completes fixture', {timeout:30000},async()=>{
 const gate=randomBytes(32).toString('base64url'), control=randomBytes(32).toString('base64url');
 const srv=spawn(process.execPath,[fileURLToPath(new URL('./turiva-private-pickup-pilot.mjs',import.meta.url))],
  {env:{...process.env,PORT:'0',TURIVA_PRIVATE_PILOT_REMOTE:'0',TURIVA_PILOT_GATE:gate,TURIVA_PILOT_CONTROL:control,
   TURIVA_PILOT_PHONE:'+5585999999998',TURIVA_PILOT_DEADLINE_MS:String(Date.now()+60000)}});
 const closed=once(srv,'close');
 try{
  const line=await Promise.race([once(srv.stdout,'data').then(([c])=>String(c)),closed.then(()=>{throw Error('pilot stopped');})]);
  const port=Number(line.match(/READY (\d+)/)?.[1]);assert(port);
  const base='http://127.0.0.1:'+port;
  let cookies='';
  const get=(path)=>fetch(base+path,{headers:{Cookie:cookies}});
  const post=(path,payload={},more={})=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:base,Cookie:cookies,...more},body:JSON.stringify(payload)});
  assert.equal((await get('/health')).status,200);
  assert.equal((await get('/motorista')).status,404);
  assert.equal((await post('/entrar',{invite:gate},{Origin:'https://other.invalid'})).status,403);
  const entry=await post('/entrar',{invite:gate});assert.equal(entry.status,200);
  cookies=entry.headers.get('set-cookie').split(';')[0];
  assert.equal((await get('/motorista')).status,200);
  assert.equal((await get('/demo/driver/rides')).status,401);
  assert.equal((await post('/controle/codigo')).status,404);
  assert.equal((await post('/demo/driver/request',{phone:'+5585999999997'})).status,409);
  const req=await (await post('/demo/driver/request',{phone:'+5585999999998'})).json();
  assert.equal(req.status,'received');
  assert.equal((await post('/demo/driver/request',{phone:'+5585999999998'})).status,409);
  let delivery;
  for(let i=0;i<12;i++){delivery=await post('/controle/codigo',{},{Authorization:'Bearer '+control});if(delivery.ok)break;await wait(20);}
  assert.equal(delivery.status,200);const {code}=await delivery.json();
  assert.equal((await post('/controle/codigo',{},{Authorization:'Bearer '+control})).status,409);
  const log=await post('/demo/driver/verify',{challenge:req.challenge,code});assert.equal(log.status,200);
  cookies+='; '+log.headers.get('set-cookie').split(';')[0];
  assert.deepEqual((await (await get('/demo/driver/rides')).json()).rides.map(x=>x.reference),['DEMO-JERI']);
  const qr=await (await post('/demo/issue')).json();
  assert.equal((await (await post('/demo/pickup',{code:qr.qrPayload,reference:'DEMO-JERI'})).json()).status,'pickup_confirmed');
  assert.equal((await (await post('/demo/finish',{reference:'DEMO-JERI'})).json()).status,'completed');
 }finally{srv.kill();await closed;}
});


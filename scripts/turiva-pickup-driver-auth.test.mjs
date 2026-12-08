import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';

test('verified driver session is required to list and update the assigned ride', {timeout:30000},async()=>{
  const srv=fork(fileURLToPath(new URL('./turiva-pickup-ui-rehearsal.mjs',import.meta.url)),[],
    {env:{...process.env,PORT:'0',TURIVA_REHEARSAL_DRIVER_AUTH:'1',TURIVA_REHEARSAL_DB:'1'},silent:true});
  const closed=once(srv,'close');
  try{
    const ready=await Promise.race([once(srv.stdout,'data').then(([c])=>String(c)),closed.then(()=>{throw Error('server stopped');})]);
    const port=Number(ready.match(/READY (\d+)/)?.[1]);assert(port);
    const base='http://127.0.0.1:'+port;
    const get=(path,cookie)=>fetch(base+path,{headers:cookie?{Cookie:cookie}:{}});
    const post=(path,data,cookie,origin)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',
      ...(cookie?{Cookie:cookie}:{}),...(origin?{Origin:origin}:{})},body:JSON.stringify(data||{})});
    const page=await (await get('/motorista')).text();
    assert.match(page,/Confirmar telefone/);assert.doesNotMatch(page,/DEMO-JERI/);
    assert.equal((await get('/demo/driver/rides')).status,401);
    assert.equal((await get('/demo/driver/rides','driver_demo=forged')).status,401);
    assert.equal((await post('/demo/pickup',{code:'any'})).status,401);
    assert.equal((await post('/demo/finish')).status,401);
    const smtp=once(srv,'message');
    const request=await (await post('/demo/driver/request',{phone:'(85) 99999-9999'})).json();
    assert.deepEqual(Object.keys(request).sort(),['challenge','status']);
    const [{kind,code}]=await smtp; assert.equal(kind,'fixture-driver-otp');
    assert.equal((await post('/demo/driver/verify',{challenge:request.challenge,code:code==='000000'?'000001':'000000'})).status,401);
    const login=await post('/demo/driver/verify',{challenge:request.challenge,code});
    assert.deepEqual(await login.json(),{status:'verified'});
    const rawCookie=login.headers.get('set-cookie');
    assert.match(rawCookie,/HttpOnly; SameSite=Strict; Max-Age=600/);
    const cookie=rawCookie.split(';')[0];
    assert.equal((await post('/demo/driver/verify',{challenge:request.challenge,code})).status,401);
    assert.deepEqual((await (await get('/demo/driver/rides',cookie)).json()).rides.map(x=>x.reference),['DEMO-JERI']);
    assert.equal((await post('/demo/finish',{reference:'DEMO-JERI'},cookie)).status,409);
    const q=await (await post('/demo/issue')).json();assert.equal(q.status,'issued');
    assert.equal((await post('/demo/pickup',{code:q.qrPayload,reference:'DEMO-JERI'},cookie,'https://other.invalid')).status,403);
    assert.equal((await post('/demo/pickup',{code:q.qrPayload,reference:'OTHER'},cookie)).status,404);
    assert.equal((await (await post('/demo/pickup',{code:q.qrPayload,reference:'DEMO-JERI'},cookie)).json()).status,'pickup_confirmed');
    assert.deepEqual(await (await get('/demo/driver/rides',cookie)).json(),{rides:[]});
    assert.equal((await (await post('/demo/finish',{reference:'DEMO-JERI'},cookie)).json()).status,'completed');
  }finally{srv.kill();await closed;}
});


import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

test('the two screens share the persisted pickup, with a single success for simultaneous requests', {timeout:30000}, async()=>{
  const server=spawn(process.execPath,[fileURLToPath(new URL('./turiva-pickup-ui-rehearsal.mjs',import.meta.url))],
    {env:{...process.env,PORT:'0',TURIVA_REHEARSAL_DB:'1'}});
  const closed=once(server,'close');
  try {
    const stdout=await Promise.race([once(server.stdout,'data').then(([c])=>String(c)),closed.then(()=>{throw Error('demo stopped');})]);
    const port=Number(stdout.match(/READY (\d+)/)?.[1]);assert(port);
    const fetchFixture=(path,opts)=>fetch('http://127.0.0.1:'+port+path,opts);
    const post=(path,body)=>fetchFixture(path,{method:'POST',headers:{'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
    assert.match(await (await fetchFixture('/cliente')).text(),/Seu embarque/);
    assert.match(await (await fetchFixture('/motorista')).text(),/Embarque do motorista/);
    assert.equal((await post('/demo/finish')).status,409);
    const first=await (await post('/demo/issue')).json();
    const second=await (await post('/demo/issue')).json();
    assert.match(second.image,/^data:image\/png;base64,iVBOR/);
    assert.equal((await (await post('/demo/pickup',{code:first.qrPayload})).json()).status,'invalid_code');
    const replies=await Promise.all([1,2].map(async()=> (await (await post('/demo/pickup',{code:second.qrPayload})).json()).status));
    assert.deepEqual(replies.sort(),['pickup_confirmed','unavailable']);
    assert.equal((await (await post('/demo/issue')).json()).status,'unavailable');
    assert.equal((await (await post('/demo/finish')).json()).status,'completed');
    assert.equal((await post('/demo/finish')).status,409);
  } finally { server.kill();await closed; }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';

process.env.SUPABASE_URL = 'http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture-only';
process.env.SUPABASE_ANON_KEY = 'fixture-only';
const { supabase } = await import('../src/supabase.js');
const { default: admin } = await import('../src/routes/admin.js');

test('admin e operador não podem despachar ou enviar ordem desta reserva sem aprovação do pagamento', async t => {
  const id = '80000000-0000-4000-8000-000000000001';
  let row = { id, operator_id:'owner', status_commercial:'awaiting_payment', payment_status:'pending' };
  let assignmentReads = 0;
  t.mock.method(supabase.auth,'getUser',async token=>({data:{user:{id:token}}}));
  t.mock.method(supabase,'from',table=>{
    let key;
    const q = {select:()=>q,eq:(_,v)=>{key=v;return q},
      single:async()=>({data:{id:key,is_active:true,user_type:key==='admin'?'admin':'operator'}}),
      maybeSingle:async()=>({data:table==='bookings'?row:null}),
    };
    if (table==='operational_assignments') assignmentReads++;
    assert.ok(['users','bookings','operational_assignments'].includes(table),table);
    return q;
  });

  const app=express(); app.use(express.json()); app.use('/admin',admin);
  const server=app.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const send=(actor,path)=>fetch(`http://127.0.0.1:${server.address().port}/admin/operational/${id}/${path}`,
    {method:'POST',headers:{Authorization:'Bearer '+actor,'Content-Type':'application/json'},body:'{}'});

  for (const method of ['assign','os-link']) {
    for (const actor of ['owner','admin']) assert.equal((await send(actor,method)).status,409);
    assert.equal((await send('other',method)).status,403);
  }
  assert.equal(assignmentReads,0);
  row = {...row,status_commercial:'paid',payment_status:'pending'};
  assert.equal((await send('owner','assign')).status,409);
  assert.equal(assignmentReads,0);
  row = {...row,payment_status:'approved',operator_id:null};
  assert.equal((await send('owner','os-link')).status,403);
  assert.equal((await send('admin','os-link')).status,409);
  assert.equal(assignmentReads,1);
});

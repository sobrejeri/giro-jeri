import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { transferDepartureMs } from '../src/services/transferAdvance.js';

process.env.SUPABASE_URL = 'http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture-only';
process.env.SUPABASE_ANON_KEY = 'fixture-only';
const { supabase } = await import('../src/supabase.js');
const { default: router } = await import('../src/routes/transfers.js');
const { validateTransferAdvance } = await import('../src/services/priceEngine.js');

const buyer = '80000000-0000-4000-8000-000000000001';
const other = '80000000-0000-4000-8000-000000000002';
const operator = '80000000-0000-4000-8000-000000000003';
const quote = '80000000-0000-4000-8000-000000000004';
const booking = '80000000-0000-4000-8000-000000000005';

test('hora de Fortaleza e calendário inválido não passam por normalização silenciosa', () => {
  assert.equal(transferDepartureMs('2028-02-29','22:30:00'), Date.parse('2028-03-01T01:30:00Z'));
  for (const [day,hour] of [['2027-02-29','09:00'],['2027-04-31','09:00'],['2027-12-10','24:00'],
    ['2027-12-10','09:60'],['2027-12-10','9:00'],['2027-12-10','09:00garbage']]) {
    assert.equal(transferDepartureMs(day,hour),null);
  }
});

test('a antecedência da rota prevalece e zero não permite um horário passado', async (t) => {
  t.mock.method(supabase,'from',table => {
    const out={
      select:()=>out,eq:()=>out,
      maybeSingle:async()=>({data:{transfers:{min_advance_hours:48}}}),
      single:async()=>({data:{setting_value:'0'}}),
    };
    assert.ok(['system_settings','transfer_routes'].includes(table));
    return out;
  });
  const tomorrow = new Date(Date.now()+36*3600_000).toISOString().slice(0,10);
  await assert.rejects(validateTransferAdvance(tomorrow,'00:00',{serviceId:'test-route'}), e=>e.status===400&&/48 horas/.test(e.message));
  await assert.rejects(validateTransferAdvance('2026-02-30','10:00'), e=>e.status===400&&/válidos/.test(e.message));
  await assert.rejects(validateTransferAdvance('2000-01-01','10:00'), e=>e.status===400&&/futuro/.test(e.message));
  await validateTransferAdvance(tomorrow,'12:00');
});

test('HTTP de aceite reaproveita a reserva e não usa preço ou comprador do corpo; fila não revela contato', async (t) => {
  const accounts={buyer,other,operator};
  const calls=[];
  let quoted=true;
  t.mock.method(supabase.auth,'getUser',async token=>({data:{user:accounts[token]?{id:accounts[token]}:null}}));
  t.mock.method(supabase,'rpc',async (name,args)=>{
    assert.equal(name,'accept_transfer_quote');
    calls.push(args);
    if(args.p_buyer_id!==buyer) return {data:{state:'not_found'}};
    const state=quoted?'accepted':'already_accepted';
    quoted=false;
    return {data:{state,booking_id:booking,booking_code:'QA-TRANSFER',quoted_price:183.25}};
  });
  t.mock.method(supabase,'from',table=>{
    let key;
    const fixture={id:quote,status:'accepted',booking_id:booking,client_phone:'never-share',client_name:'never-share',client_email:'never-share'};
    const q={ select:()=>q,eq:(_,val)=>{key=val;return q},in:()=>q,order:()=>q,limit:()=>q,
      single:async()=>({data:{id:key,is_active:true,user_type:key===operator?'operator':'tourist'}}),
      then(resolve,reject) { return Promise.resolve({data:table==='transfer_quotes'?[{...fixture,route_id:null}]:[fixture]}).then(resolve,reject); },
    };
    assert.ok(['users','transfer_quotes','v_quotes_dashboard'].includes(table),table);
    return q;
  });
  const app=express(); app.use(express.json()); app.use('/transfers',router);
  app.use((err,_req,res,_next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const root='http://127.0.0.1:'+server.address().port+'/transfers/quotes';
  const send=(who,path,body)=>fetch(root+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+who,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  const payload={p_buyer_id:other,quoted_price:0.01};
  assert.equal((await send('other','/'+quote+'/accept',payload)).status,404);
  const first=await (await send('buyer','/'+quote+'/accept',payload)).json();
  const retry=await (await send('buyer','/'+quote+'/accept',payload)).json();
  assert.equal(first.booking_id,booking);
  assert.equal(first.quoted_price,183.25);
  assert.deepEqual(retry,first);
  assert.deepEqual(calls.map(c=>c.p_buyer_id),[other,buyer,buyer]);
  for (const path of ['/pending','/history']) {
    const resp=await send('operator',path);
    assert.equal(resp.status,200);
    const [row]=await resp.json();
    assert.equal(row.customer_locked,true);
    assert.equal('client_phone' in row,false);
    assert.equal('client_name' in row,false);
    assert.equal('client_email' in row,false);
  }
});

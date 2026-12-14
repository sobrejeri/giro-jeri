import {test} from 'node:test';import assert from 'node:assert/strict';import {conferirEvidenciasMpSinal} from '../conferir-evidencias-mp-sinal.mjs';
const p={live_mode:false,collector_id:15,currency_id:'BRL',transaction_amount:67.5,
 external_reference:'sinal:10000000-0000-4000-8000-000000000003'};
const card={...p,id:60,payment_type_id:'credit_card',installments:1,status:'approved',date_approved:'2026-12-14T20:00:00Z'};
const pix={...p,id:61,payment_type_id:'bank_transfer',payment_method_id:'pix',status:'pending'};
const args={credencial:'controle-hml-ficticio',recebedorId:'15',controleCartaoId:'60',controlePixId:'61'};
test('somente dois GETs e nenhuma prova para Pix pendente',async()=>{
 const requests=[];const r=await conferirEvidenciasMpSinal({...args,fetchImpl:async(url,opt)=>{requests.push(opt.method+' '+new URL(url).pathname);return Response.json(url.endsWith('60')?card:pix);}});
 assert.deepEqual(requests,['GET /v1/payments/60','GET /v1/payments/61']);
 assert.equal(r.ok,true);assert.equal(r.credit_card.provas,1);assert.equal(r.pix.provas,0);
});
test('não usa registros de produção como prova de teste',async()=>{
 let calls=0;
 const r=await conferirEvidenciasMpSinal({...args,fetchImpl:async()=>{calls++;return Response.json({...card,live_mode:true});}});
 assert.equal(calls,1);assert.equal(r.ok,false);
});

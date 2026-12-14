import {test} from 'node:test';
import assert from 'node:assert/strict';
import {criarControleCartao} from '../criar-controle-mp-sinal.mjs';
const tentativaId='10000000-0000-4000-8000-000000000001';
const inputs={credencial:'credencial-ficticia',recebedorId:'30',emailTeste:'controle@example.invalid',tentativaId};
const p={id:60,live_mode:false,collector_id:30,external_reference:'sinal:'+tentativaId,transaction_amount:67.5,
  currency_id:'BRL',payment_method_id:'master',payment_type_id:'credit_card',installments:1,status:'approved'};
test('prova consulta o pagamento teste de R$67,50 em 1x e só mostra o ID controle',async()=>{
 const calls=[];const r=await criarControleCartao({...inputs,fetchImpl:async(url,options)=>{
   calls.push(options.method+new URL(url).pathname);
   if(url.endsWith('card_tokens')){assert.equal(JSON.parse(options.body).cardholder.name,'APRO');return Response.json({id:'ficticio',status:'active',live_mode:false});}
   if(url.endsWith('/payments')){const b=JSON.parse(options.body);assert.equal(options.headers['X-Idempotency-Key'],tentativaId);
     assert.equal(b.transaction_amount,67.5);assert.equal(b.installments,1);assert.equal(b.token,'ficticio');return Response.json(p);}
   return Response.json(p);
 }});
 assert.deepEqual(calls,['POST/v1/card_tokens','POST/v1/payments','GET/v1/payments/60']);
 assert.deepEqual(r,{ok:true,modo:'teste',pagamentoId:'60',valorCentavos:6750,alteraReserva:false});
});
test('modo de teste é obrigatório antes de criar pagamento',async()=>{
 for(const token of [{id:'x',status:'active',live_mode:true},{id:'x',status:'active'}]){
   let n=0;
   const r=await criarControleCartao({...inputs,fetchImpl:async()=>{n++;return Response.json(token);}});
   assert.equal(n,1);assert.equal(r.ok,false);
 }
});
test('resultado inconclusivo não é reenviado nem vira pagamento confirmado',async()=>{
 let n=0;
 const r=await criarControleCartao({...inputs,fetchImpl:async(url)=>{
   n++;if(url.endsWith('card_tokens'))return Response.json({id:'x',status:'active',live_mode:false});
   return Response.json({}, {status:502});
 }});
 assert.equal(n,2);assert.equal(r.ok,false);assert.match(r.motivo,/nao_repetir/);
});

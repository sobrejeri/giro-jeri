import {test} from 'node:test';import assert from 'node:assert/strict';
import {criarControlePix} from '../criar-controle-pix-mp-sinal.mjs';
import {configuracaoControleRender} from '../servir-controle-mp-sinal.mjs';
const now=Date.parse('2026-12-14T20:00:00Z');const tentativaId='10000000-0000-4000-8000-000000000001';
const input={recebedorId:'15',emailTeste:'fixture@example.com',tentativaId,credencial:'credencial-teste-ficticia',controleCartaoId:'60',agora:()=>now};
const card={id:60,live_mode:false,collector_id:15,currency_id:'BRL',transaction_amount:67.5,payment_type_id:'credit_card',status:'approved'};
const pix={...card,id:61,external_reference:'sinal:'+tentativaId,payment_type_id:'bank_transfer',payment_method_id:'pix',status:'pending'};
test('consulta primeiro a prova, solicita uma vez e confere Pix pendente sem exibir QR',async()=>{
 let calls=[];
 const r=await criarControlePix({...input,fetchImpl:async(url,opts)=>{
   calls.push(opts.method+' '+new URL(url).pathname);
   if(url.endsWith('/60'))return Response.json(card);
   if(url.endsWith('/61'))return Response.json(pix);
   assert.equal(opts.headers['X-Idempotency-Key'],tentativaId);
   const b=JSON.parse(opts.body);assert.equal(b.transaction_amount,67.5);
   assert.equal(b.date_of_expiration,'2026-12-14T20:31:00.000Z');
   return Response.json({...pix,point_of_interaction:{transaction_data:{qr_code:'ocultar',qr_code_base64:'ocultar'}}});
 }});
 assert.deepEqual(calls,['GET /v1/payments/60','POST /v1/payments','GET /v1/payments/61']);
 assert.deepEqual(r,{ok:true,modo:'teste',pagamentoId:'61',valorCentavos:6750,alteraReserva:false,qr:true,copiaCola:true,estado:'pendente'});
});
test('origem real ou conta diferente nunca faz POST',async()=>{
 for(const patch of [{live_mode:true},{collector_id:999}]){
  let n=0;const r=await criarControlePix({...input,fetchImpl:async()=>{n++;return Response.json({...card,...patch});}});
  assert.equal(n,1);assert.equal(r.ok,false);
 }
});
test('quando a consulta não conclui, preserva ID teste sem segunda emissão',async()=>{
 let n=0;const r=await criarControlePix({...input,fetchImpl:async(url)=>{n++;return !url.endsWith('/61')?Response.json(url.endsWith('/60')?card:pix):new Response(null,{status:500});}});
 assert.equal(n,3);assert.equal(r.ok,false);assert.equal(r.pagamentoId,'61');assert.match(r.motivo,/nao_repetir/);
});
test('modo Pix no Render só arma com referência anterior',()=>{
 const e={TURIVA_SINAL_CONTROLE_ARMADO:'somente_pix_ficticio_6750',TURIVA_SINAL_CONTROLE_ATE:new Date(now+600000).toISOString(),TURIVA_SINAL_CONTROLE_TENTATIVA:tentativaId,TURIVA_SINAL_MP_RECEBEDOR_HML:'15',TURIVA_SINAL_CONTROLE_EMAIL:'fixture@example.com',TURIVA_SINAL_MP_ACCESS_TOKEN_HML:'credencial-teste-ficticia'};
 assert.equal(configuracaoControleRender(e,now),null);
 assert.equal(configuracaoControleRender({...e,TURIVA_SINAL_PIX_CONTROLE_CARTAO:'60'},now).modo,'pix');
});

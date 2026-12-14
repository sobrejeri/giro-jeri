import test from 'node:test';
import assert from 'node:assert/strict';
import {criarEmissorPilotoReal,criarConciliadorPilotoReal} from '../src/services/emitirPilotoSinalReal.js';
const reservaId='10000000-0000-4000-8000-000000000001',adminId='10000000-0000-4000-8000-000000000002';
const tentativaId='10000000-0000-4000-8000-000000000003',compradorId='10000000-0000-4000-8000-000000000004';
const input={reservaId,adminId,tentativaId};
const now=1_790_000_000_000, venceEm=new Date(now+31*60_000).toISOString();
function montar({controle={},retorno={},falha=false,vinculado=true}={}){
 let claims=0,envios=0;
 const emitir=criarEmissorPilotoReal({
  config:()=>({modo:'um_pix_privado_100',reservaId,adminId,compradorId,recebedorId:'12',controleRealId:'11'}),
  lerControleReal:async()=>({id:11,live_mode:true,collector_id:12,currency_id:'BRL',...controle}),
  reivindicar:async()=>++claims===1?{estado:'reivindicada',reserva_id:reservaId,tentativa_id:tentativaId,
    comprador_id:compradorId,valor_centavos:100,vence_em:venceEm}:{estado:'ja_reservada'},
  emitirPix:async p=>{envios++;assert.equal(p.amount,1);assert.equal(p.chaveIdempotencia,tentativaId);if(falha)throw Error('timeout');
   return {id:10,live_mode:true,status:'pending',transaction_amount:1,currency_id:'BRL',external_reference:p.referencia,
    payment_method_id:'pix',payment_type_id:'bank_transfer',collector_id:12,date_of_expiration:p.venceEm,qr_code:'ficticio',...retorno};},
  vincular:async v=>{assert.equal(v.gatewayId,'10');return vinculado;},now:()=>now,
 });return {emitir,contar:()=>envios};
}
test('Pix de um real só pelo Admin do piloto e só uma vez',async()=>{
 const {emitir,contar}=montar();
 assert.equal((await emitir({...input,adminId:compradorId})).estado,'indisponivel');
 const r=await Promise.all([emitir(input),emitir(input)]);
 assert.deepEqual(r.map(x=>x.estado).sort(),['ja_reservada','pix_privado_gerado']);
 assert.equal(contar(),1);
});
test('controle de teste não pode abrir o piloto real',async()=>{
 const {emitir,contar}=montar({controle:{live_mode:false}});
 assert.equal((await emitir(input)).estado,'controle_inconclusivo');
 assert.equal(contar(),0);
});
test('valor divergente, timeout ou vínculo ausente não expõem QR nem repetem POST',async()=>{
 for(const opts of [{retorno:{transaction_amount:2}},{falha:true},{vinculado:false}]){
  const {emitir,contar}=montar(opts);
  assert.deepEqual(await emitir(input),{estado:'em_revisao'});
  assert.deepEqual(await emitir(input),{estado:'ja_reservada'});
  assert.equal(contar(),1);
 }
});

test('só confirmação autenticada e consultada grava sinal, não o aviso nem débito do saldo',async()=>{
 let status='pending',valor=1,gravou=0;
 const conciliar=criarConciliadorPilotoReal({recebedorId:'12',now:()=>now,
   lerTentativaVinculada:async()=>({gatewayId:'10',reservaId,tentativaId,valorCentavos:100,venceMs:now+60000}),
   buscarPagamento:async()=>({id:10,live_mode:true,status,currency_id:'BRL',collector_id:12,payment_method_id:'pix',
     payment_type_id:'bank_transfer',transaction_amount:valor,external_reference:'sinal-piloto-real:'+tentativaId,
     date_approved:new Date(now).toISOString()}),
   gravarProva:async x=>{assert.equal(x.valorCentavos,100);gravou++;return true;},
 });
 assert.equal((await conciliar({id:'10'})).estado,'indisponivel');
 const aviso={id:'10',notificacaoAutenticada:true};
 assert.equal((await conciliar(aviso)).estado,'pendente');
 status='approved';valor=2;
 assert.equal((await conciliar(aviso)).estado,'em_revisao');assert.equal(gravou,0);
 valor=1;assert.equal((await conciliar(aviso)).estado,'sinal_real_confirmado');assert.equal(gravou,1);
});

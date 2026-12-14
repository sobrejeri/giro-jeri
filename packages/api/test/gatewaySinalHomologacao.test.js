import test from 'node:test';
import assert from 'node:assert/strict';
import { criarGatewaySinalHomologacao as criar, prepararGatewaySinal as preparar } from '../src/services/gatewaySinalHomologacao.js';
import { criarEmissorSinalHomologacao } from '../src/services/emissorSinalHomologacao.js';
const id='10000000-0000-4000-8000-000000000001',attempt='10000000-0000-4000-8000-000000000002';
const agoraMs=Date.parse('2026-12-20T12:00:00Z');
const base={pedido:{metodo:'pix',valorCentavos:6750,chaveIdempotencia:attempt,referencia:'sinal:'+attempt},
  agoraMs,agendaAteMs:agoraMs+36*60_000,pagador:{email:'comprador@example.invalid',documento:{type:'CPF',number:'00000000000'}}};
test('Pix só usa sinal, referência isolada, chave estável e vence antes de liberar agenda',()=>{
  const r=preparar(base);assert.equal(r.body.transaction_amount,67.5);assert.equal(r.requestOptions.idempotencyKey,attempt);
  assert.equal(r.body.date_of_expiration,'2026-12-20T12:31:00.000Z');assert.equal(r.body.application_fee,undefined);
  assert.throws(()=>preparar({...base,agendaAteMs:base.agendaAteMs-1}));
});
test('Cartão usa somente o sinal e respeita o limite de parcelas',()=>{
  const input={...base,pedido:{...base.pedido,metodo:'credit_card'},cartao:{token:'token-ficticio',parcelas:1,metodoId:'visa'}};
  const r=preparar(input);
  assert.equal(r.body.transaction_amount,67.5);assert.equal(r.body.installments,1);assert.equal(r.body.payment_method_id,'visa');
  assert.throws(()=>preparar({...input,cartao:{...input.cartao,parcelas:2}}));
});
test('Resposta de produção ou de outro recebedor nunca é aceita',async()=>{
  const resposta={id:123,live_mode:false,payment_type_id:'bank_transfer',payment_method_id:'pix',collector_id:20,
    currency_id:'BRL',transaction_amount:67.5,external_reference:'sinal:'+attempt};
  assert.throws(()=>criar({isolado:false,recebedorId:20,client:{create:async()=>resposta}}));
  for(const delta of [{live_mode:true},{collector_id:21},{transaction_amount:450},{external_reference:'outro'}]){
    await assert.rejects(criar({isolado:true,recebedorId:20,client:{create:async()=>({...resposta,...delta})}})(base));
  }
});
test('Ensaio do emissor Pix/cartão conecta o registro, o pedido ao SDK e a espera de conciliação',async()=>{
  for(const metodo of ['pix','credit_card']){
    const espera=metodo==='pix'?'pix':'visa';let chamadas=0;
    const enviar=criar({isolado:true,recebedorId:20,client:{create:async({body,requestOptions})=>{
      chamadas++;assert.equal(body.transaction_amount,67.5);assert.equal(body.payment_method_id,espera);
      assert.equal(requestOptions.idempotencyKey,attempt);
      return {id:123,live_mode:false,collector_id:20,currency_id:'BRL',payment_method_id:espera,installments:body.installments,
        payment_type_id:metodo==='pix'?'bank_transfer':'credit_card',transaction_amount:67.5,external_reference:body.external_reference,status:'approved'};
    }}});
    const emitir=criarEmissorSinalHomologacao({registrarJanela:async()=>{},vincularReferencia:async()=>{},reservarTentativa:async()=> 'nova',now:()=>agoraMs,
      lerAgenda:async()=>({estado:'protegida',booking_id:id,protegida_ate:new Date(base.agendaAteMs).toISOString()}),
      enviarParaSandbox:pedido=>enviar({...base,agoraMs:pedido.agoraMs,agendaAteMs:pedido.agendaAteMs,pedido,cartao:{token:'ficticio',parcelas:1,metodoId:'visa'}})});
    const r=await emitir({reserva:{id,user_id:'titular',status_commercial:'awaiting_payment'},titularId:'titular',
      tentativaId:attempt,metodo,ambiente:'homologacao',plano:{bookingId:id,modelo:'sinal_online_saldo_presencial',
        totalCentavos:45000,sinalOnlineCentavos:6750,saldoPresencialCentavos:38250}});
    assert.deepEqual(r,{estado:'aguardar_conciliacao',idExterno:'123'});assert.equal(chamadas,1);
  }
});

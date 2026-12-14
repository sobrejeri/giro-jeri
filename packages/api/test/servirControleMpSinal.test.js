import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {configuracaoControleRender,criarServidorControle} from '../servir-controle-mp-sinal.mjs';
const hora=Date.now();
const armado={TURIVA_SINAL_CONTROLE_ARMADO:'somente_cartao_ficticio_6750',
 TURIVA_SINAL_CONTROLE_ATE:new Date(hora+60000).toISOString(),
 TURIVA_SINAL_CONTROLE_TENTATIVA:'10000000-0000-4000-8000-000000000001',
 TURIVA_SINAL_MP_RECEBEDOR_HML:'20',TURIVA_SINAL_CONTROLE_EMAIL:'fixture@example.invalid',
 TURIVA_SINAL_MP_ACCESS_TOKEN_HML:'credencial-ficticia'};
test('bloqueado por padrão, com dados de produção ou janela inválida',()=>{
 assert.equal(configuracaoControleRender({},hora),null);
 assert.equal(configuracaoControleRender({...armado,MP_ACCESS_TOKEN:'ficticio-prod'},hora),null);
 assert.equal(configuracaoControleRender({...armado,DATABASE_URL:'banco'},hora),null);
 assert.equal(configuracaoControleRender(armado,hora+100000),null);
 assert.equal(configuracaoControleRender(armado,hora-3600000),null);
 assert.equal(configuracaoControleRender(armado,hora).recebedorId,'20');
});
test('sem exposição de segredo ou rota de cobrança; teste só começa se armado',async()=>{
 for(const envi of [{},armado]){
  let chamadas=0;
  const logs=[];
  const s=criarServidorControle({env:envi,log:x=>logs.push(JSON.parse(x)),executar:async()=>{
    chamadas++;return {ok:true,pagamentoId:'1234',valorCentavos:6750};
  }});
  s.listen(0,'127.0.0.1');await once(s,'listening');
  try{
    const url='http://127.0.0.1:'+s.address().port;
    const health=await (await fetch(url+'/healthz')).json();
    assert.equal(health.checkout,false);assert.equal(health.operacaoReal,false);
    assert.equal((await fetch(url+'/pagamento',{method:'POST'})).status,404);
    assert.equal(chamadas,envi===armado?1:0);
    assert.doesNotMatch(JSON.stringify(health),/1234|credencial/);
    assert.equal(logs[0].controle,envi===armado?'confirmado':'desligado');
  }finally{await new Promise(ok=>s.close(ok));}
 }
});

test('webhook do piloto começa fechado e só consulta o Pix existente em modo teste',async()=>{
 const {createHmac}=await import('node:crypto');
 const segredo='segredo-de-webhook-ficticio-de-teste';
 const env={...armado,TURIVA_SINAL_CONTROLE_ARMADO:'desligado',
   TURIVA_SINAL_MP_WEBHOOK_SECRET_HML:segredo,TURIVA_SINAL_LEITURA_CONTROLE_PIX:'1000',
   TURIVA_SINAL_WEBHOOK_ATE:new Date(Date.now()+60000).toISOString()};
 let chamadas=0;const logs=[];
 const s=criarServidorControle({env,log:x=>logs.push(JSON.parse(x)),executar:()=>assert.fail('sem emissão'),
   fetchImpl:async (url,init)=>{
     chamadas++;assert.equal(init.method,'GET');assert.equal(url,'https://api.mercadopago.com/v1/payments/1000');
     return {ok:true,json:async()=>({id:1000,live_mode:false,collector_id:20,currency_id:'BRL',
       transaction_amount:67.5,payment_type_id:'bank_transfer',payment_method_id:'pix',status:'pending',
       external_reference:'sinal:10000000-0000-4000-8000-000000000001'})};
   }});
 s.listen(0,'127.0.0.1');await once(s,'listening');
 const enviar=async (id='1000',assina=id)=>{
   const ts=String(Math.floor(Date.now()/1000));
   const v1=createHmac('sha256',segredo).update(`id:${assina};request-id:teste;ts:${ts};`).digest('hex');
   return (await fetch(`http://127.0.0.1:${s.address().port}/webhooks/mercado-pago/teste-sinal?data.id=${id}`,
     {method:'POST',headers:{'x-request-id':'teste','x-signature':`ts=${ts},v1=${v1}`},body:'{"type":"payment"}'})).status;
 };
 try{
   assert.equal(await enviar('1000','9999'),401);
   assert.equal(await enviar('9999'),200);
   assert.equal(chamadas,0);
   assert.equal(await enviar(),200);
   assert.equal(chamadas,1);
   assert.deepEqual(logs.at(-1),{webhookTeste:'pix_pendente',modo:'somente_leitura'});
   env.TURIVA_SINAL_WEBHOOK_ATE='expirado';
   assert.equal(await enviar(),404);
   assert.equal(chamadas,1);
 }finally{await new Promise(ok=>s.close(ok));}
});

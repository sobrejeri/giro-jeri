import assert from 'node:assert/strict';
import {test} from 'node:test';
import {conferirControleMp} from '../conferir-controle-mp-sinal.mjs';
const req={recebedorId:'30',pagamentoId:'60',token:'access-token-ficticio'};
const controle={id:60,live_mode:false,collector_id:30,currency_id:'BRL'};
test('consulta exatamente um pagamento, sem enviar operação de escrita',async()=>{
 let n=0;
 const r=await conferirControleMp({...req,fetchImpl:async(url,opts)=>{
   n++;assert.equal(url,'https://api.mercadopago.com/v1/payments/60');
   assert.equal(opts.method,'GET');assert.equal(opts.body,undefined);
   return Response.json({...controle,payer:{email:'omitido@example.invalid'}});
 }});
 assert.equal(n,1);
 assert.deepEqual(r,{pronto:true,escopo:'consulta_de_teste_confirmada',alteraReserva:false,emissaoHabilitada:false});
});
test('falha com credencial ausente ou ID inválido sem consultar o provedor',async()=>{
 for(const detalhe of [{token:''},{pagamentoId:''},{recebedorId:'invalido'}]) {
   let chamado=false;
   const r=await conferirControleMp({...req,...detalhe,fetchImpl:async()=>{chamado=true;}});
   assert.equal(chamado,false);assert.equal(r.pronto,false);
 }
});
test('não aceita produção, outro recebedor ou moeda, nem imprime resposta bruta',async()=>{
 for(const patch of [{live_mode:true},{collector_id:31},{currency_id:'USD'},{id:61}]){
   const r=await conferirControleMp({...req,fetchImpl:async()=>Response.json({...controle,...patch})});
   assert.equal(r.pronto,false);assert.equal(r.motivo,'pagamento_nao_e_de_teste_da_conta_esperada');
   assert.equal(r.emissaoHabilitada,false);
 }
 const r=await conferirControleMp({...req,fetchImpl:async()=>Response.json({token:'nao-exibir'},{status:403})});
 assert.doesNotMatch(JSON.stringify(r),/nao-exibir/);
});

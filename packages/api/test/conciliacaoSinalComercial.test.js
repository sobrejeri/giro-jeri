import test from 'node:test';
import assert from 'node:assert/strict';
import { conciliarSinalComercial, criarConsultaPagamentoMp } from '../src/services/conciliacaoSinalComercial.js';

const referencia='turiva-sinal:00000000-0000-4000-8000-000000000001';
const agora=Date.parse('2026-12-15T12:10:00Z');
const pix={id:712,collector_id:71,external_reference:referencia,live_mode:true,currency_id:'BRL',
 transaction_amount:1,transaction_amount_refunded:0,refunds:[],payment_method_id:'pix',
 payment_type_id:'bank_transfer',status:'approved',date_approved:'2026-12-15T12:05:00Z'};
function ctx(p=pix, t={}) {
 const calls=[];
 return {calls, deps:{liveMode:true,agora,obterTentativa:async () => ({
 pagamento_mp:'712',recebedor_mp:'71',referencia,live_mode:true,metodo:'pix',valor_centavos:100,
 criado_em:'2026-12-15T12:00:00Z',limite_pgto_em:'2026-12-15T12:10:00Z', ...t
 }), consultarPagamento:async id => {calls.push(['GET',id]);return p;},
 registrarProva:async r => {calls.push(['gravar',r]);return {estado:'confirmado'};} }};
}
test('Pix aprovado confirma somente o valor do sinal',async()=>{
 const {deps,calls}=ctx();
 assert.deepEqual(await conciliarSinalComercial('712',deps),{estado:'confirmado'});
 assert.deepEqual(calls,[['GET','712'],['gravar',{p_pagamento:'712',p_recebedor:'71',p_referencia:referencia,
  p_live_mode:true,p_metodo:'pix',p_valor:100,p_aprovado:'2026-12-15T12:05:00.000Z'}]]);
});
test('cartão somente crédito à vista',async()=>{
 const p={...pix,payment_type_id:'credit_card',payment_method_id:'visa',installments:1};
 const {deps}=ctx(p,{metodo:'credito_1x'});
 assert.equal((await conciliarSinalComercial('712',deps)).estado,'confirmado');
});
for (const [label,patch] of Object.entries({
 id:{id:713},recebedor:{collector_id:72},referencia:{external_reference:'outro'},
 ambiente:{live_mode:false},moeda:{currency_id:'USD'},total:{transaction_amount:6.67},
 fracao:{transaction_amount:1.001},debito:{payment_type_id:'debit_card'},estorno:{transaction_amount_refunded:0.01},
 reembolso:{refunds:[{id:123}]},chargeback:{status:'charged_back'},atraso:{date_approved:'2026-12-15T12:10:00Z'},
 anterior:{date_approved:'2026-12-15T11:59:59Z'},sem_fuso:{date_approved:'2026-12-15T12:05:00'}
})) test('sem prova com '+label,async()=>{
 const {deps,calls}=ctx({...pix,...patch});
 assert.equal((await conciliarSinalComercial('712',deps)).estado,'revisao');
 assert.deepEqual(calls,[['GET','712']]);
});
test('sem segunda chamada quando não há tentativa ou o provedor está indisponível; pendência não grava',async()=>{
 let {deps,calls}=ctx();
 deps.obterTentativa=async()=>null;
 assert.equal((await conciliarSinalComercial('712',deps)).estado,'fora_de_escopo');
 assert.deepEqual(calls,[]);
 ({deps,calls}=ctx({...pix,status:'pending'}));
 assert.equal((await conciliarSinalComercial('712',deps)).estado,'pendente');
 assert.deepEqual(calls,[['GET','712']]);
 deps.consultarPagamento=async()=>{throw Error('timeout');};
 assert.equal((await conciliarSinalComercial('712',deps)).estado,'consulta_indisponivel');
});
test('consulta usa apenas GET, destino fixo, sem redirecionamento',async()=>{
 const fetchImpl=async (url,o)=>{
   assert.equal(url,'https://api.mercadopago.com/v1/payments/712');
   assert.equal(o.method,'GET');
   assert.equal(o.redirect,'error');
   return {ok:true,json:async()=>pix};
 };
 assert.deepEqual(await criarConsultaPagamentoMp({accessToken:'fake',fetchImpl})('712'),pix);
});

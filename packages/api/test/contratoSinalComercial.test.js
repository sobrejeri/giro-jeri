import test from 'node:test';
import assert from 'node:assert/strict';
import { prepararSinalComercial as preparar, referenciaSinalComercial } from '../src/services/contratoSinalComercial.js';
import { conciliarSinalComercial } from '../src/services/conciliacaoSinalComercial.js';
const reserva='00000000-0000-4000-8000-000000000001', id='00000000-0000-4000-8000-000000000008';
const plano={reserva,totalCentavos:45000,sinalCentavos:6750,saldoCentavos:38250,taxaBps:1500,maxParcelas:1,gateway:'mercado_pago',moeda:'BRL'};
const tentativa={reserva,id,valorCentavos:6750,moeda:'BRL',recebedorMp:'712',liveMode:false,metodo:'pix',parcelas:0,
 criadoEm:'2026-12-15T12:00:00Z',limitePgtoEm:'2026-12-15T12:10:00Z'};
for(const [metodo, parcelas, campos, dto] of [
 ['pix',0,{payment_method_id:'pix'},{payment_method_id:'pix',payment_type_id:'bank_transfer'}],
 ['credito_1x',1,{installments:1},{installments:1,payment_type_id:'credit_card',payment_method_id:'visa'}]
]) test(metodo+' usa somente o sinal e a mesma referência na conciliação',async()=>{
 const p=preparar({plano,tentativa:{...tentativa,metodo,parcelas}});
 assert.equal(p.chaveIdempotencia,id);
 assert.deepEqual(p.dadosGateway,{transaction_amount:67.5,external_reference:'turiva-sinal:'+id,...campos});
 assert.ok(referenciaSinalComercial.test(p.dadosGateway.external_reference));
 const r=await conciliarSinalComercial(111,{
  obterTentativa:async()=>({...p.vinculo,pagamento_mp:'111'}),
  consultarPagamento:async()=>({id:111,collector_id:712,external_reference:p.dadosGateway.external_reference,live_mode:false,
   currency_id:'BRL',transaction_amount:67.5,transaction_amount_refunded:0,status:'approved',
   date_approved:'2026-12-15T12:05:00Z',...dto}),
  registrarProva:async args=>{assert.equal(args.p_valor,6750);return {estado:'confirmado'};},
  agora:Date.parse('2026-12-15T12:06:00Z'),liveMode:false
 });
 assert.deepEqual(r,{estado:'confirmado',reserva});
});
for(const [name,p,t] of [
 ['débito',{}, {metodo:'debit_card'}],['outro gateway',{gateway:'pagar_me'},{}],
 ['2x',{}, {metodo:'credito_1x',parcelas:2}],['saldo junto',{}, {valorCentavos:45000}],
 ['15% incorreto',{sinalCentavos:6749,saldoCentavos:38251},{valorCentavos:6749}],
 ['reserva diferente',{}, {reserva:id}],['janela expirada na criação',{}, {limitePgtoEm:tentativa.criadoEm}]
])test('não prepara: '+name,()=>assert.throws(()=>preparar({plano:{...plano,...p},tentativa:{...tentativa,...t}})));
test('referências de piloto e do checkout antigo não são comerciais',()=>{
 assert.equal(referenciaSinalComercial.test('sinal:'+id),false);
 assert.equal(referenciaSinalComercial.test('HML-SINAL-102'),false);
});

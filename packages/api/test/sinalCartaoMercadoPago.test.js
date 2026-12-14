import test from 'node:test';
import assert from 'node:assert/strict';
import { prepararCartaoSinalMP as preparar, conferirCartaoSinalMP as conferir } from '../src/services/sinalCartaoMercadoPago.js';
const bookingId='10000000-0000-4000-8000-000000000001',id='10000000-0000-4000-8000-000000000002';
const plano={bookingId,modelo:'sinal_online_saldo_presencial',totalCentavos:45000,sinalOnlineCentavos:6750,saldoPresencialCentavos:38250,maxParcelas:1};
const tentativa={id,bookingId,gateway:'mercado_pago',metodo:'credit_card',moeda:'BRL',valorCentavos:6750,recebedorId:'123',parcelas:1};
const pagamento={id:9,external_reference:'sinal:'+id,currency_id:'BRL',payment_type_id:'credit_card',installments:1,collector_id:123,transaction_amount:'67.50',status:'approved'};
test('só envia 67,50; repetição usa mesma referência e chave; sem split',()=>{
  const r=preparar({plano,tentativa});assert.equal(r.amount,67.5);assert.equal(r.installments,1);
  assert.equal(r.idempotencyKey,id);assert.equal(r.externalRef,'sinal:'+id);
  assert.deepEqual(r,preparar({plano,tentativa}));assert.equal(Object.keys(r).length,5);
});
test('não permite total da reserva, outro gateway ou parcelamento acima da configuração',()=>{
  for(const t of [{valorCentavos:45000},{gateway:'pagarme'},{parcelas:2},{bookingId:id}]) {
    assert.throws(()=>preparar({plano,tentativa:{...tentativa,...t}}));
  }
});
test('conciliação reconhece somente sinal aprovado para a conta esperada',()=>{
  assert.equal(conferir({plano,tentativa,pagamento}),'sinal_aprovado');
  for(const p of [{transaction_amount:450},{collector_id:456},{external_reference:'outro'},{currency_id:'USD'},{payment_type_id:'debit_card'},{installments:2}]) {
    assert.equal(conferir({plano,tentativa,pagamento:{...pagamento,...p}}),'incompativel');
  }
});
test('pagamento pendente, recusado ou com estorno não libera reserva',()=>{
  for(const [p,estado] of [[{status:'pending'},'pendente'],[{status:'rejected'},'revisao'],[{transaction_amount_refunded:'1.00'},'revisao']]) {
    assert.equal(conferir({plano,tentativa,pagamento:{...pagamento,...p}}),estado);
  }
});

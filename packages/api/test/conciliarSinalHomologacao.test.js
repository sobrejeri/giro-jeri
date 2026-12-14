import test from 'node:test';
import assert from 'node:assert/strict';
import { criarConciliadorSinal } from '../src/services/conciliarSinalHomologacao.js';
import { descreverSinalEmTeste } from '../src/services/descreverSinalEmTeste.js';
const id='10000000-0000-4000-8000-000000000001';
const plano={bookingId:'b',modelo:'sinal_online_saldo_presencial',totalCentavos:45000,sinalOnlineCentavos:6750,saldoPresencialCentavos:38250,momento:'embarque'};
const tentativa={id,bookingId:'b',gateway:'mercado_pago',moeda:'BRL',metodo:'pix',ambiente:'homologacao',valorCentavos:6750};
const base={tentativa,plano,idExterno:'999',agendaProtegida:true,aprovadoAteMs:Date.parse('2026-12-20T12:31:00Z')};
const response={id:999,live_mode:false,collector_id:20,external_reference:'sinal:'+id,payment_type_id:'bank_transfer',payment_method_id:'pix',
  currency_id:'BRL',transaction_amount:'67.50',date_approved:'2026-12-20T12:30:59Z',status:'approved'};
function verificar(delta={},a={}) {
  return criarConciliadorSinal({recebedorId:'20',buscarPagamentoDoTeste:async externa=>{assert.equal(externa,'999');return {...response,...delta}}})({...base,...a});
}
test('Pix e cartão aprovados se vinculam à tentativa e aprovam só o sinal',async()=>{
  assert.equal((await verificar()).estado,'sinal_pago_em_teste');
  const r=await verificar({payment_type_id:'credit_card',payment_method_id:'visa',installments:1},{tentativa:{...tentativa,metodo:'credit_card',parcelas:1}});
  assert.equal(r.estado,'sinal_pago_em_teste');assert.equal(r.valorCentavos,6750);
});
test('valor total, moeda, recebedor, referência, ID e modo real divergentes bloqueiam',async()=>{
  for(const d of [{transaction_amount:450},{currency_id:'USD'},{collector_id:21},{external_reference:'outra'},{id:1000},{live_mode:true}]){
    assert.equal((await verificar(d)).estado,'revisao');
  }
});
test('pendente não libera reserva; estorno, atraso e agenda indisponível entram em revisão',async()=>{
  assert.equal((await verificar({status:'pending'})).estado,'pendente');
  for(const d of [{transaction_amount_refunded:10},{status:'rejected'},{date_approved:'2026-12-20T12:31:01Z'}]) assert.equal((await verificar(d)).estado,'revisao');
  assert.equal((await verificar({}, {agendaProtegida:false})).estado,'revisao');
});
test('descrição distingue o sinal conferido do saldo presencial',async()=>{
  const conc=await verificar();
  const r=descreverSinalEmTeste({plano,conciliacao:conc,tentativaId:id,nomePrestador:'Prestador A'});
  assert.equal(r.situacaoSinal,'Sinal confirmado em teste');
  assert.equal(r.situacaoSaldo,'A pagar diretamente ao prestador');assert.equal(r.quando,'no embarque');
  assert.match(r.sinalAoTuriva,/67,50/);assert.match(r.saldoPresencial,/382,50/);
  assert.equal(descreverSinalEmTeste({plano,conciliacao:conc,tentativaId:'outra'}).situacaoSinal,'Sinal ainda não confirmado');
});

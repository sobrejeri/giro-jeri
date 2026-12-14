import test from 'node:test';
import assert from 'node:assert/strict';
import { planoPersistidoParaCheckout } from '../src/services/planoSinalPersistido.js';
import { prepararCartaoSinalMP } from '../src/services/sinalCartaoMercadoPago.js';
const booking_id='10000000-0000-4000-8000-000000000001';
const base={booking_id,total_centavos:'45000',sinal_centavos:'6750',saldo_centavos:'38250',gateway:'mercado_pago',currency:'BRL',max_parcelas:1,taxa_bps:1500,antecedencia_min:1440,presencial_momento:'embarque'};
test('reserva legada sem snapshot preserva o fluxo atual',()=>assert.equal(planoPersistidoParaCheckout(null),null));
test('snapshot do servidor chega ao cartão sem cobrar o saldo',()=>{
  const plano=planoPersistidoParaCheckout(base);
  const tentativa={id:'10000000-0000-4000-8000-000000000002',bookingId:booking_id,gateway:'mercado_pago',metodo:'credit_card',moeda:'BRL',valorCentavos:6750,recebedorId:'123',parcelas:1};
  assert.equal(prepararCartaoSinalMP({plano,tentativa}).amount,67.5);
  assert.equal(plano.saldoPresencialCentavos,38250);
});
test('snapshot corrompido falha em vez de usar o valor inteiro',()=>{
  for(const r of [{sinal_centavos:'45000'},{saldo_centavos:0},{sinal_centavos:'6750.5'},{currency:'USD'},{gateway:'pagarme'}])
    assert.throws(()=>planoPersistidoParaCheckout({...base,...r}));
});

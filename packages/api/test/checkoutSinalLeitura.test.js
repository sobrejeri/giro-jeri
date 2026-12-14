import test from 'node:test';
import assert from 'node:assert/strict';
import { criarCheckoutSinalLeitura } from '../src/services/checkoutSinalLeitura.js';
const id='10000000-0000-4000-8000-000000000001';
const row={booking_id:id,total_centavos:45000,sinal_centavos:6750,saldo_centavos:38250,max_parcelas:1,currency:'BRL',gateway:'mercado_pago',presencial_momento:'embarque'};
async function requisitar({user='titular',plano=row,on=true,checkedId=id}={}) {
  let status=200,data,error,leituras=0;
  const h=criarCheckoutSinalLeitura({ligado:()=>on,lerReservaDoTitular:async(reserva,ator)=>({id:reserva,user_id:'titular'}),lerPlano:async()=>{leituras++;return plano}});
  const res={set(k,v){assert.equal(v,'no-store')},status(n){status=n;return this},json(x){data=x}};
  await h({params:{id:checkedId},user:{id:user}},res,e=>error=e);return {status,data,error,leituras};
}
test('titular vê total, sinal e saldo calculados pelo servidor sem liberar cobrança',async()=>{
  const r=await requisitar();assert.equal(r.status,200);assert.deepEqual(r.data,{modo:'sinal_preview',cobrancaHabilitada:false,moeda:'BRL',totalCentavos:45000,sinalCentavos:6750,saldoCentavos:38250,momento:'embarque',metodosPlanejados:['pix','credit_card'],gateway:'mercado_pago'});
});
test('outra conta e flag desligada não leem o plano',async()=>{
  for(const v of [{user:'outro'},{on:false}]){const r=await requisitar(v);assert.equal(r.status,404);assert.equal(r.leituras,0)}
});
test('reserva antiga sem plano continua legada',async()=>assert.deepEqual((await requisitar({plano:null})).data,{modo:'legado'}));
test('plano inconsistente não redireciona para pagamento integral',async()=>{
  const r=await requisitar({plano:{...row,booking_id:'outro'}});assert.equal(r.data,undefined);assert.equal(r.error.message,'Plano inconsistente');
});

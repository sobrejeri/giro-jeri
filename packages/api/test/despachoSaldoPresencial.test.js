import test from 'node:test';
import assert from 'node:assert/strict';
import {reservasComSaldoPresencial,semDadosDeRepasse} from '../src/services/despachoSaldoPresencial.js';
test('só usa sinal aprovado, sem revisão e fora de piloto, em lotes de 100',async()=>{
 const calls=[];
 const db={from:table=>{
  assert.equal(table,'turiva_pix_sinal');
  return {select(col){assert.equal(col,'booking_id');return this},
   in(col,ids){assert.equal(col,'booking_id');calls.push(ids);return this},
   eq(col,v){assert.ok(['teste','revisao'].includes(col));assert.equal(v,false);return this},
   not(...a){assert.deepEqual(a,['aprovado','is',null]);return {data:calls.length===1?[{booking_id:'r0'}]:[]}}};
 }};
 const ids=Array.from({length:101},(_,i)=>'r'+i);
 assert.deepEqual([...await reservasComSaldoPresencial(db,[...ids,'r0'])],['r0']);
 assert.deepEqual(calls.map(x=>x.length),[100,1]);
});
test('remove apenas os dados de repasse quando o saldo é presencial',()=>{
 const payload={driver_name:'Teste',driver_phone:'ramal fictício',driver_document:'não gravar',driver_pix_key:'não gravar',driver_pix_key_type:'email',driver_payout_amount:123};
 assert.deepEqual(semDadosDeRepasse(payload),{driver_name:'Teste',driver_phone:'ramal fictício'});
 assert.equal(payload.driver_payout_amount,123);
});

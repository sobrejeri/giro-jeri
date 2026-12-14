import test from 'node:test';
import assert from 'node:assert/strict';
import { bloquearCheckoutIntegral } from '../src/services/guardCheckoutIntegral.js';
async function fixture(rows,error=null,reservas=[{id:'reserva'}]) {
  let status,msg,lookup;
  const db={from(table){assert.equal(table,'booking_sinal_plans');return {select(){return this},in(field,ids){assert.equal(field,'booking_id');lookup=ids;return this},limit(){return {data:rows,error}}}}};
  const res={status(n){status=n;return this},json(v){msg=v}};
  return {bloqueado:await bloquearCheckoutIntegral({db,res,reservas}),status,msg,lookup};
}
test('reserva antiga sem plano segue sem mudar o checkout',async()=>assert.equal((await fixture([])).bloqueado,false));
test('plano em qualquer parte de um grupo impede checkout integral',async()=>{
  const r=await fixture([{booking_id:'segunda'}],null,[{id:'primeira'},{id:'segunda'}]);
  assert.deepEqual(r.lookup,['primeira','segunda']);assert.equal(r.status,409);assert.equal(r.bloqueado,true);
});
test('consulta inconclusiva não deixa cobrar',async()=>{
  for(const args of [[null,new Error('db sem acesso')],[null,null],[[],null,[]]]) {
    const r=await fixture(...args); assert.equal(r.status,503);assert.equal(r.bloqueado,true);
  }
});

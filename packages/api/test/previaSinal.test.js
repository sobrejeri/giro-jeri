import test from 'node:test';
import assert from 'node:assert/strict';
import { criarPreviaSinal } from '../src/services/previaSinal.js';
const id='10000000-0000-4000-8000-000000000001';
async function fixture({ role='admin', on=true, ref=id, changes={}, fail=false } = {}) {
  let status=200, data, calls=0, error;
  const handler=criarPreviaSinal({ligado:()=>on,lerReserva:async (requestedId)=>{
    calls++; assert.equal(requestedId,id); if(fail) throw new Error('read failed');
    return {id,total_amount:'450.00',status_commercial:'awaiting_acceptance',service_type:'transfer',order_group_id:null,...changes};
  }});
  const res={set(k,v){assert.equal(k,'Cache-Control');assert.equal(v,'no-store')},status(v){status=v;return this},json(v){data=v}};
  await handler({user:{user_type:role},params:{id:ref},body:{amount:1}},res,e=>error=e);
  return {status,data,calls,error};
}
test('Admin vê 15/85 calculado no servidor, ignorando valor da requisição',async()=>{
  const r=await fixture();
  assert.deepEqual(r.data,{simulacao:true,totalCentavos:45000,sinalOnlineCentavos:6750,saldoPresencialCentavos:38250,taxaBps:1500});
});
test('flag desligada e conta Operador não consultam dados',async()=>{
  for(const x of [{on:false},{role:'operator'},{role:'tourist'}]) {
    const r=await fixture(x);assert.equal(r.calls,0);assert.equal(r.status,404);
  }
});
test('recusa identificador inválido, pago, combo e não precificado',async()=>{
  for(const [x,s] of [[{ref:'err'},400],[{changes:{status_commercial:'paid'}},404],
    [{changes:{order_group_id:id}},404],[{changes:{total_amount:null}},422]]) {
    assert.equal((await fixture(x)).status,s);
  }
});
test('falha de leitura não gera prévia nem efeitos',async()=>{
  const r=await fixture({fail:true});assert.equal(r.error.message,'read failed');assert.equal(r.data,undefined);
});

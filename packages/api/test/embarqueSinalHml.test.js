import test from 'node:test';import assert from 'node:assert/strict';
import {criarEmbarqueSinalHml} from '../src/services/embarqueSinalHml.js';
const b='10000000-0000-4000-8000-000000000001', a='10000000-0000-4000-8000-000000000002';
async function simular({role='admin',id=b,conferido=true,on=true,erro=false}={}) {
  let status=200,payload,gravacao;
  await criarEmbarqueSinalHml({getConfig:()=>on?{bookingId:b}:null,registrar:async args=>{
    gravacao=args;if(erro)throw {code:'22023'};return [{booking_id:b,registrado_em:'2026-12-20T12:00:00Z'}];
  }})({params:{id},user:{id:a,user_type:role},body:{embarqueConferido:conferido,p_admin_id:'forjado',saldo_pago:true}},
  {set(){},status(n){status=n;return this},json(x){payload=x}},e=>{throw e});
  return {status,payload,gravacao};
}
test('Admin registra embarque sem código e não registra saldo',async()=>{
  const r=await simular();assert.deepEqual(r.gravacao,{p_booking_id:b,p_admin_id:a,p_conferido:true});
  assert.deepEqual(r.payload,{simulacao:true,embarqueRegistrado:true,registradoEm:'2026-12-20T12:00:00Z'});
});
test('fora do escopo, sem confirmação ou desligado não escreve',async()=>{
  for(const [x,s] of [[{role:'operator'},404],[{id:a},404],[{on:false},404],[{conferido:false},422]]){
    const r=await simular(x);assert.equal(r.status,s);assert.equal(r.gravacao,undefined);
  }
});
test('ausência de prova do sinal não confirma embarque',async()=>assert.equal((await simular({erro:true})).status,409));

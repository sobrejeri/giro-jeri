import test from 'node:test';
import assert from 'node:assert/strict';
import { criarPreviaOrdemSinal } from '../src/services/previaOrdemSinal.js';
const id='10000000-0000-4000-8000-000000000001';
const row={booking_id:id,total_centavos:'45000',sinal_centavos:'6750',saldo_centavos:'38250',currency:'BRL',gateway:'mercado_pago',presencial_momento:'embarque'};
async function consult({role='admin',flag=true,plano=row,lerProva}={}){
  let status=200,d,reads=0;
  const res={set(){},status(s){status=s;return this},json(v){d=v}};
  await criarPreviaOrdemSinal({ligado:()=>flag,lerProva,lerPlano:async()=>{reads++;return plano}})({params:{id},user:{user_type:role}},res,e=>{throw e});
  return {status,d,reads};
}
test('ordem de teste separa as duas partes sem afirmar que o sinal foi pago',async()=>{
  const {d}=await consult();assert.equal(d.tipo,'previa_ordem_servico');assert.equal(d.simulacao,true);
  assert.match(d.sinalAoTuriva,/67,50/);assert.match(d.saldoPresencial,/382,50/);
  assert.equal(d.situacaoSinal,'Sinal ainda não confirmado');assert.equal(d.quando,'no embarque');
});
test('flag desligada e usuário Operador não consultam dados',async()=>{
  for (const x of [{role:'operator'},{flag:false}]){const r=await consult(x);assert.equal(r.status,404);assert.equal(r.reads,0)}
});
test('sem plano confirmado não monta a ordem',async()=>assert.equal((await consult({plano:null})).status,404));

test('prova de teste confirmada aparece sem declarar pago o saldo presencial',async()=>{
 const {d}=await consult({lerProva:async()=>({estado:'sinal_pago_em_teste',tentativaId:'fixture',valorCentavos:6750,moeda:'BRL'})});
 assert.equal(d.situacaoSinal,'Sinal confirmado em teste');
 assert.equal(d.situacaoSaldo,'A pagar diretamente ao prestador');
 assert.doesNotMatch(JSON.stringify(d),/fixture/);
});

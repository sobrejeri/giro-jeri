import {test} from 'node:test';import assert from 'node:assert/strict';import {criarLeitorProvaSinalHml} from '../src/services/lerProvaSinalHml.js';
const id='10000000-0000-4000-8000-000000000001', plano={bookingId:id,sinalOnlineCentavos:6750};
const env={TURIVA_SINAL_PROVA_PREVIEW_HML:'true',TURIVA_SINAL_CONFIRMACAO_HML:'true',TURIVA_SINAL_SUPABASE_REF_HML:'aabbccddeeffgghhiijj',SUPABASE_URL:'https://aabbccddeeffgghhiijj.supabase.co',TURIVA_SINAL_RESERVA_FIXTURE:id,TURIVA_SINAL_PRESTADOR_FIXTURE:'fixture'};
const tentativa={id:'fixture',booking_id:id,valor_centavos:'6750',moeda:'BRL',gateway:'mercado_pago',ambiente:'homologacao'};
const prova={tentativa_id:'fixture',aprovado_em:'2026-12-14T00:00:00Z',modo_real:false};
function setup(variaveis=env,p=prova){
 const hits=[];const db={from(t){hits.push(t);return {select(){return this},eq(){return this},async maybeSingle(){return {data:t==='booking_sinal_attempts'?tentativa:p}}}}};
 return {ler:criarLeitorProvaSinalHml({db,env:variaveis,now:()=>Date.parse('2026-12-14T01:00:00Z')}),hits};
}
test('só a reserva de teste configurada consulta provas',async()=>{
 for(const conf of [{...env,TURIVA_SINAL_PROVA_PREVIEW_HML:'false'},{...env,SUPABASE_URL:'https://poqiioyadddbuxcohwjy.supabase.co'}]){
   const {ler,hits}=setup(conf);assert.equal(await ler(id,plano),null);assert.deepEqual(hits,[]);
 }
 const {ler,hits}=setup();assert.equal(await ler('outra',plano),null);assert.deepEqual(hits,[]);
});
test('prova ausente, de outro ambiente ou inconsistente não confirma o sinal',async()=>{
 for(const p of [null,{...prova,modo_real:true},{...prova,tentativa_id:'outro'}, {...prova,aprovado_em:'2026-12-15T00:00:00Z'}]){
   assert.equal(await setup(env,p).ler(id,plano),null);
 }
 assert.equal((await setup().ler(id,plano)).estado,'sinal_pago_em_teste');
});

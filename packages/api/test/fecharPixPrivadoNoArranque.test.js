import test from 'node:test';
import assert from 'node:assert/strict';
import {fecharPixPrivadoNoArranque} from '../src/services/fecharPixPrivadoNoArranque.js';
const uuid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const now=1_790_200_000_000, d=n=>new Date(now+n*60000).toISOString();
const env={TURIVA_SINAL_REAL_MODO:'desligado',SUPABASE_URL:'https://poqiioyadddbuxcohwjy.supabase.co',
 TURIVA_SINAL_REAL_ENCERRAR_RESERVA:uuid(1),TURIVA_SINAL_REAL_RESERVA:uuid(1),TURIVA_SINAL_REAL_HOMOLOGATION_BOOKING_ID:uuid(1),
 TURIVA_SINAL_REAL_BUSCAR_TENTATIVA:uuid(2),TURIVA_SINAL_REAL_BUSCAR_VENCE:d(-10),
 TURIVA_SINAL_REAL_CONTROLE_MP:'10',TURIVA_SINAL_REAL_RECEBEDOR_MP:'20',TURIVA_SINAL_REAL_ENCERRAR_ATE:d(7),MP_ACCESS_TOKEN:'ficticio'};
test('encerramento só roda com emissão desligada e escopo dedicado',async()=>{
 for(const e of [{...env,TURIVA_SINAL_REAL_MODO:'um_pix_privado_100'}, {...env,TURIVA_SINAL_REAL_ENCERRAR_RESERVA:uuid(7)}]){
  assert.deepEqual(await fecharPixPrivadoNoArranque({env:e,now:()=>now,fetchImpl:()=>assert.fail()}),{estado:'desligado'});
 }
});
test('duas buscas após vencimento e nenhuma solicitação POST ao provedor',async()=>{
 let n=0,gravou=0;
 const r=await fecharPixPrivadoNoArranque({env,now:()=>now,aguardar:async()=>{},fetchImpl:async(u,o)=>{
   n++;assert.equal(o.method,'GET');
   if(n>1)assert.equal(new URL(u).searchParams.get('external_reference'),'sinal-piloto-real:'+uuid(2));
   return {ok:true,json:async()=>n===1?{id:10,collector_id:20,live_mode:true,currency_id:'BRL'}:{results:[],paging:{total:0}}};
 },db:{rpc:async(n,p)=>{
  gravou++;assert.equal(n,'encerrar_sinal_real_privado_sem_cobranca');assert.equal(p.p_tentativa,uuid(2));return {data:true};
 }}});
 assert.deepEqual(r,{estado:'encerrada_sem_cobranca'});assert.equal(n,3);assert.equal(gravou,1);
});

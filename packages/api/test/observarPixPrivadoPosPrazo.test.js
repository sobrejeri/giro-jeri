import test from 'node:test';
import assert from 'node:assert/strict';
import {horarioObservacaoPix,observarPixPosPrazo} from '../src/services/observarPixPrivadoPosPrazo.js';
const id=x=>'10000000-0000-4000-8000-'+String(x).padStart(12,'0');
const now=1_790_200_000_000, d=m=>new Date(now+m*60000).toISOString();
const env={SUPABASE_URL:'https://poqiioyadddbuxcohwjy.supabase.co',TURIVA_SINAL_REAL_MODO:'um_pix_privado_100',
 TURIVA_SINAL_REAL_HOMOLOGATION_BOOKING_ID:id(1),TURIVA_SINAL_REAL_RESERVA:id(1),TURIVA_SINAL_REAL_COMPRADOR:id(2),
 TURIVA_SINAL_REAL_ADMIN:id(3),TURIVA_SINAL_REAL_CONTROLE_MP:'123',TURIVA_SINAL_REAL_RECEBEDOR_MP:'124',
 TURIVA_SINAL_REAL_ATE:d(20),TURIVA_SINAL_REAL_BUSCAR_TENTATIVA:id(9),TURIVA_SINAL_REAL_BUSCAR_VENCE:d(-5),
 TURIVA_SINAL_REAL_OBSERVAR_POS_PRAZO:'true',MP_ACCESS_TOKEN:'ficticio',MERCADO_PAGO_WEBHOOK_SECRET:'segredo-ficticio-com-mais-de-32-caracteres'};
test('não consulta antes da janela e não agenda sem flag ou fora do prazo',async()=>{
 assert.equal(horarioObservacaoPix({...env,TURIVA_SINAL_REAL_OBSERVAR_POS_PRAZO:'false'},now),null);
 assert.equal(horarioObservacaoPix(env,now+11*60000),null);
 const r=await observarPixPosPrazo({env,now:()=>now-1000,fetchImpl:()=>assert.fail()});
 assert.equal(r.estado,'fora_da_janela');
});
test('checa a mesma conta e a mesma referência, apenas GET, sem alterar o banco',async()=>{
 let requests=0;
 const r=await observarPixPosPrazo({env,now:()=>now,delay:async()=>{},fetchImpl:async (u,c)=>{
  requests++;assert.equal(c.method,'GET');
  if(requests===1){
   assert.equal(new URL(u).pathname,'/v1/payments/123');
   return {ok:true,json:async()=>({id:123,collector_id:124,live_mode:true,currency_id:'BRL'})};
  }
  assert.equal(new URL(u).searchParams.get('external_reference'),'sinal-piloto-real:'+id(9));
  return {ok:true,json:async()=>({results:[],paging:{total:0}})};
 }});
 assert.deepEqual(r,{estado:'nao_localizado_apos_vencimento'});assert.equal(requests,3);
});
test('resultado de busca presente só sinaliza revisão',async()=>{
 let n=0;
 const r=await observarPixPosPrazo({env,now:()=>now,fetchImpl:async()=>({ok:true,json:async()=>++n===1?
  {id:123,collector_id:124,live_mode:true,currency_id:'BRL'}:{results:[{id:40}],paging:{total:1}}})});
 assert.deepEqual(r,{estado:'referencia_encontrada_revisar'});
});

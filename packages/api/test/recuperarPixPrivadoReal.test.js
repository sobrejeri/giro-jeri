import test from 'node:test';
import assert from 'node:assert/strict';
import {recuperarPixPrivadoReal} from '../src/services/recuperarPixPrivadoReal.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [reserva,admin,comprador,tentativa]=[1,2,3,4].map(id);
const clock=1_790_100_000_000, data=m=>new Date(clock+m*60000).toISOString(), ref='sinal-piloto-real:'+tentativa;
const env={SUPABASE_URL:'https://poqiioyadddbuxcohwjy.supabase.co',TURIVA_SINAL_REAL_MODO:'um_pix_privado_100',
 TURIVA_SINAL_REAL_HOMOLOGATION_BOOKING_ID:reserva,TURIVA_SINAL_REAL_RESERVA:reserva,TURIVA_SINAL_REAL_ADMIN:admin,
 TURIVA_SINAL_REAL_COMPRADOR:comprador,TURIVA_SINAL_REAL_RECEBEDOR_MP:'12',TURIVA_SINAL_REAL_CONTROLE_MP:'23',
 TURIVA_SINAL_REAL_ATE:data(40),TURIVA_SINAL_REAL_BUSCAR_TENTATIVA:tentativa,
 TURIVA_SINAL_REAL_BUSCAR_VENCE:data(15),TURIVA_SINAL_REAL_BUSCAR_ATE:data(5),
 MP_ACCESS_TOKEN:'chave-ficticia',MERCADO_PAGO_WEBHOOK_SECRET:'segredo-ficticio-local-longo-o-suficiente'};
test('procura só por GET, recupera o vínculo anterior sem expor o código',async()=>{
 let chamadas=0,vinculos=0;
 const r=await recuperarPixPrivadoReal({env,now:()=>clock,db:{rpc:async(nome,args)=>{vinculos++;assert.equal(nome,'vincular_sinal_real_privado');assert.equal(args.p_tentativa,tentativa);return {data:true};}},
 fetchImpl:async (arg,opts)=>{
   chamadas++;assert.equal(opts.method,'GET');const url=new URL(arg);
   if(chamadas===1){assert.equal(url.searchParams.get('external_reference'),ref);return {ok:true,json:async()=>({paging:{total:1},results:[{id:24,external_reference:ref}]})};}
   assert.equal(url.pathname,'/v1/payments/24');
   return {ok:true,json:async()=>({id:24,live_mode:true,status:'pending',external_reference:ref,collector_id:12,
    currency_id:'BRL',transaction_amount:1,payment_method_id:'pix',payment_type_id:'bank_transfer',date_of_expiration:data(15),
    point_of_interaction:{transaction_data:{qr_code:'nao_expor'}}})};
 }});
 assert.deepEqual(r,{estado:'codigo_recuperavel'});assert.equal(chamadas,2);assert.equal(vinculos,1);
});
test('sem resultado não vincula nem tenta uma nova cobrança',async()=>{
 let chamadas=0;
 const r=await recuperarPixPrivadoReal({env,now:()=>clock,db:{rpc:()=>assert.fail()},fetchImpl:async (u,opts)=>{
   chamadas++;assert.equal(opts.method,'GET');return {ok:true,json:async()=>({results:[],paging:{total:0}})};
 }});
 assert.deepEqual(r,{estado:'nao_encontrado'});assert.equal(chamadas,1);
});

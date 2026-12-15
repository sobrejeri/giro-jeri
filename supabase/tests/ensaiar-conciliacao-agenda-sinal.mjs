import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { criarConciliadorSinalComercial, criarPreviaOperacionalSinal } from '../../packages/api/src/services/conciliacaoSinalComercial.js';
if (process.env.TURIVA_AGENDA_ENSAIO !== '1') throw Error('Somente ensaio descartável');
const sql = async query => (await promisify(execFile)('psql',['-X','-qAt','-v','ON_ERROR_STOP=1',
 '-h','127.0.0.1','-p','55431','-U','ensaio','-d','ensaio_previa_comercial_descartavel','-c',query],
 {env:{...process.env,PGPASSWORD:'ensaio-sem-valor'}})).stdout.trim();
assert.equal(await sql('select current_database()'),'ensaio_previa_comercial_descartavel');
const lit = arg => "'" + String(arg).replaceAll("'","''") + "'";
const allow = {
 ler_tentativa_sinal_comercial:['p_pagamento'],
 registrar_prova_sinal_comercial:['p_pagamento','p_recebedor','p_referencia','p_live_mode','p_metodo','p_valor','p_aprovado'],
 previa_comercial_despacho_sinal:['p_reserva','p_admin']
};
const rpc = async(name,args) => {
 assert.ok(Object.hasOwn(allow,name));
 const raw=await sql('set role service_role; select public.'+name+'('+allow[name].map(k=>lit(args[k])).join(',')+')');
 return {data:raw?JSON.parse(raw):null};
};
const reserva='00000000-0000-4000-8000-000000000001';
const admin='00000000-0000-4000-8000-000000000002';
const pagamento='123457';
await sql('delete from turiva_sinal_comercial.prova_confirmada where reserva='+lit(reserva));
const tentativa=(await rpc('ler_tentativa_sinal_comercial',{p_pagamento:pagamento})).data;
const dto={id:Number(pagamento),collector_id:Number(tentativa.recebedor_mp),external_reference:tentativa.referencia,
 live_mode:tentativa.live_mode,currency_id:'BRL',transaction_amount:1,transaction_amount_refunded:0,refunds:[],
 payment_type_id:'bank_transfer',payment_method_id:'pix',status:'approved',
 date_approved:new Date(Date.parse(tentativa.criado_em)+60000).toISOString()};
let mp=dto;
const conciliar=criarConciliadorSinalComercial({supabase:{rpc},accessToken:'ensaio-ficticio',liveMode:tentativa.live_mode,
 fetchImpl:async(url,opts)=>{
   assert.equal(url,'https://api.mercadopago.com/v1/payments/'+pagamento);
   assert.equal(opts.method,'GET');
   return {ok:true,json:async()=>mp};
 }});
const lerPrevia=async args=>(await rpc('previa_comercial_despacho_sinal',args)).data;
const preflight=criarPreviaOperacionalSinal({conciliar,lerPrevia});
const req={reserva,admin,pagamento};
assert.equal((await lerPrevia({p_reserva:reserva,p_admin:admin})).estado,'sinal_comercial_nao_confirmado');
mp={...dto,status:'pending'};
assert.equal((await preflight(req)).estado,'sinal_requer_conferencia');
mp=dto;
assert.deepEqual((await Promise.all([conciliar(pagamento),conciliar(pagamento)])).map(x=>x.estado).sort(),['confirmado','ja_confirmado']);
assert.deepEqual(await preflight(req),{estado:'apto_para_revisao',sinalCentavos:100,saldoCentavos:567,
 saldoPresencialCobrado:false,despachoAutorizado:false});
assert.equal((await preflight({...req,reserva:admin})).estado,'sinal_requer_conferencia');
mp={...dto,status:'refunded',transaction_amount_refunded:1};
assert.equal((await preflight(req)).estado,'sinal_requer_conferencia');
mp=dto;
await sql("update public.transfer_fleet_allocations set hold_expires_at=now()-interval '1 minute' where booking_id="+lit(reserva));
assert.equal((await preflight(req)).estado,'agenda_sem_garantia');
assert.equal(await sql('select count(*) from public.operational_assignments'),'0');
assert.equal(await sql('select count(*) from public.payments'),'0');
assert.equal(await sql('select count(*) from turiva_sinal_comercial.prova_confirmada'),'1');
console.log('Conciliação e agenda: pendência, duplicidade simultânea, vínculo, estorno e expiração verificados.');

const emitir=async ({id=reserva,autor=admin,mpId=pagamento}={})=>{
  const recheck=await conciliar(mpId);
  if (!['confirmado','ja_confirmado'].includes(recheck.estado)||recheck.reserva!==id)
    return {estado:'sinal_requer_conferencia'};
  return JSON.parse(await sql('set role service_role; select public.emitir_ordem_sinal_agenda_hml('+
    [id,autor,mpId].map(lit).join(',')+')'));
};
assert.equal(await sql("select has_function_privilege('authenticated','public.emitir_ordem_sinal_agenda_hml(uuid,uuid,text)','execute')"),'f');
assert.equal((await emitir()).estado,'agenda_sem_garantia');
await sql("update public.transfer_fleet_allocations set hold_expires_at=now()+interval '10 minutes' where booking_id="+lit(reserva));
const motorista='00000000-0000-4000-8000-000000000005';
assert.equal((await emitir({autor:motorista})).estado,'indisponivel');
mp={...dto,status:'refunded',transaction_amount_refunded:1};
assert.equal((await emitir()).estado,'sinal_requer_conferencia');
mp=dto;
await sql('insert into turiva_sinal_comercial.cancelamento_ensaio values('+lit(reserva)+')');
assert.equal((await emitir()).estado,'cancelamento_em_revisao');
await sql('delete from turiva_sinal_comercial.cancelamento_ensaio where reserva='+lit(reserva));
const ordens=await Promise.all([emitir(),emitir()]);
assert.deepEqual(ordens.map(o=>o.estado).sort(),['ordem_emitida','ordem_ja_emitida']);
assert.equal(ordens[0].ordemId,ordens[1].ordemId);
const criada=ordens.find(o=>o.estado==='ordem_emitida');
assert.equal(criada.sinalCentavos,100);
assert.equal(criada.saldoCentavos,567);
assert.equal(criada.saldoPresencialCobrado,false);
assert.equal(await sql('select count(*) from public.transfer_fleet_allocations where booking_id='+lit(reserva)+' and released_at is null and hold_expires_at is null'),'1');
assert.equal(await sql('select count(*) from public.operational_assignments'),'0');
assert.equal(await sql('select count(*) from turiva_sinal_comercial.ordem_ensaio'),'1');
console.log('Ordem de teste: uma emissão, agenda preservada e nenhum despacho de produção.');

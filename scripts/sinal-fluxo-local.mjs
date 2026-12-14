// Ensaio 100% local: SQL real em PGlite, clientes fictícios e Mercado Pago simulado.
import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {criarConfirmacaoSinalHml} from '../packages/api/src/services/confirmacaoSinalHml.js';
import {planoPersistidoParaCheckout} from '../packages/api/src/services/planoSinalPersistido.js';
import {criarLeitorAgendaSinal} from '../packages/api/src/services/agendaSinalHml.js';
import {criarEmissorSinalHomologacao,criarReservaDeTentativaSinal} from '../packages/api/src/services/emissorSinalHomologacao.js';
import {criarGatewaySinalHomologacao} from '../packages/api/src/services/gatewaySinalHomologacao.js';
import {criarRegistroProvaSinalHml,criarGravadorProvaSinalHml} from '../packages/api/src/services/registrarProvaSinalHml.js';
import {criarEmbarqueSinalHml} from '../packages/api/src/services/embarqueSinalHml.js';
import {descreverSinalEmTeste} from '../packages/api/src/services/descreverSinalEmTeste.js';

import {criarRepositorioVinculoSinalHml} from '../packages/api/src/services/vinculoSinalHml.js';
const db=new PGlite();
const uuid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const admin=uuid(1), titular=uuid(2), driver=uuid(3), car=uuid(4);
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
create table users(id uuid primary key,user_type text,is_active bool);
create table bookings(id uuid primary key,user_id uuid,service_type text,booking_mode text,status_commercial text,payment_status text,order_group_id uuid,total_amount numeric,booking_code text);
create table payments(booking_id uuid);
create table transfer_fleet_resources(id uuid primary key,kind text,active bool,operator_id uuid);
create table transfer_fleet_allocations(booking_id uuid,operator_id uuid,driver_id uuid,vehicle_id uuid,booked_during tstzrange,released_at timestamptz,hold_expires_at timestamptz);`);
for(const nome of ['175_booking_sinal_plans','176_confirmar_booking_sinal_plan','177_guard_booking_sinal_legacy_payment','178_booking_sinal_attempts','179_ler_agenda_sinal_hml','181_embarque_sinal_sem_codigo_hml','182_registrar_prova_sinal_hml','183_vinculo_emissao_sinal_hml'])
  await db.exec(fs.readFileSync('supabase/migrations/'+nome+'.sql','utf8'));
await db.query("insert into users values($1,'admin',true),($2,'tourist',true)",[admin,titular]);
await db.query("insert into transfer_fleet_resources values($1,'driver',true,$3),($2,'vehicle',true,$3)",[driver,car,admin]);

for(const [i,metodo] of ['pix','credit_card'].entries()){
  const id=uuid(10+i), attempt=uuid(20+i);
  await db.query("insert into bookings values($1,$2,'transfer','private','awaiting_acceptance','pending',null,450,$3)",[id,titular,'HML-SINAL-DEMO00'+i]);
  let status=200, planoResposta;
  await criarConfirmacaoSinalHml({getConfig:()=>({bookingId:id,prestador:driver,momento:'embarque',taxaBps:1500,antecedenciaMin:1440,maxParcelas:1}),
    gravar:async a=>(await db.query('select * from confirmar_booking_sinal_plan($1,$2,$3,$4,$5,$6,$7,$8)',[
      a.p_booking_id,a.p_admin_id,a.p_prestador_ref,a.p_momento,a.p_total_visto_centavos,a.p_taxa_bps,a.p_antecedencia_min,a.p_max_parcelas])).rows[0],
  })({params:{id},user:{id:admin,user_type:'admin'},body:{totalVistoCentavos:45000,disponibilidadeConferida:true}},
      {set(){},status(n){status=n;return this},json(o){planoResposta=o}},e=>{throw e});
  assert.equal(status,200);assert.equal(planoResposta.checkoutLiberado,false);assert.equal(planoResposta.sinalCentavos,6750);
  await assert.rejects(db.query('insert into payments values($1)',[id]),e=>e.code==='23514');
  const plano=planoPersistidoParaCheckout((await db.query('select * from booking_sinal_plans where booking_id=$1',[id])).rows[0]);
  // Fixture representa agenda já confirmada. Não testa o aceite de frota real.
  await db.query("insert into transfer_fleet_allocations values($1,$2,$3,$4,tstzrange(now()+interval '1 hour',now()+interval '2 hours'),null,now()+interval '45 minutes')",[id,admin,driver,car]);
  await db.query("update bookings set status_commercial='awaiting_payment' where id=$1",[id]);
  const reserva=(await db.query('select * from bookings where id=$1',[id])).rows[0];
  const fakeRepo={
    rpc:async (_,a)=>({data:(await db.query('select ler_agenda_sinal_hml($1,$2) as x',[a.p_booking_id,a.p_buyer_id])).rows[0].x}),
    from(tab){
      if(tab==='booking_sinal_janelas_hml'||tab==='booking_sinal_referencias_hml')return {
        async insert(row){
          try{
            if(tab==='booking_sinal_janelas_hml')await db.query('insert into booking_sinal_janelas_hml values($1,$2,$3)',[row.tentativa_id,row.iniciado_em,row.aprovar_ate]);
            else await db.query('insert into booking_sinal_referencias_hml values($1,$2)',[row.tentativa_id,row.referencia_mp]);
            return {};
          }catch(error){return {error};}
        },
        select(){return this;},eq(_,value){this.id=value;return this;},
        async maybeSingle(){return {data:(await db.query('select * from '+tab+' where tentativa_id=$1',[this.id])).rows[0]};},
      };
      assert.equal(tab,'booking_sinal_attempts');return {
      async insert(row){try{await db.query('insert into booking_sinal_attempts(id,booking_id,metodo,valor_centavos,moeda,gateway,ambiente) values($1,$2,$3,$4,$5,$6,$7)',
        [row.id,row.booking_id,row.metodo,row.valor_centavos,row.moeda,row.gateway,row.ambiente]);return {};}catch(error){return {error};}},
      select(){return this;},eq(_,value){this.id=value;return this;},async maybeSingle(){return {data:(await db.query('select id from booking_sinal_attempts where booking_id=$1',[this.id])).rows[0]};},
    };},
  };
  let calls=0, movimento;
  const gateway=criarGatewaySinalHomologacao({isolado:true,recebedorId:'12',client:{create:async({body,requestOptions})=>{
    calls++;assert.equal(body.transaction_amount,67.5);assert.equal(requestOptions.idempotencyKey,attempt);
    movimento={id:30+i,live_mode:false,collector_id:12,external_reference:body.external_reference,
      payment_type_id:metodo==='pix'?'bank_transfer':'credit_card',payment_method_id:body.payment_method_id,
      installments:body.installments,date_approved:new Date().toISOString(),transaction_amount:body.transaction_amount,currency_id:'BRL',status:'pending'};
    return movimento;
  }}});
  const vinculoRepo=criarRepositorioVinculoSinalHml({db:fakeRepo});
  const emitir=criarEmissorSinalHomologacao({...vinculoRepo,reservarTentativa:criarReservaDeTentativaSinal({db:fakeRepo}),
    lerAgenda:criarLeitorAgendaSinal({db:fakeRepo}),enviarParaSandbox:p=>gateway({pedido:p,agoraMs:p.agoraMs,agendaAteMs:p.agendaAteMs,
      cartao:{token:'teste-ficticio',metodoId:'visa',parcelas:1},pagador:{email:'fixture@example.invalid',documento:{type:'CPF',number:'00000000000'}}})});
  const inputs={reserva,plano,titularId:titular,tentativaId:attempt,metodo,ambiente:'homologacao'};
  const r=await emitir(inputs);assert.equal(r.estado,'aguardar_conciliacao');
  assert.equal((await emitir({...inputs,tentativaId:uuid(40+i)})).estado,'consultar_tentativa');assert.equal(calls,1);
  const stored=(await db.query('select * from booking_sinal_attempts where booking_id=$1',[id])).rows[0];
  const lerAgendaReal=criarLeitorAgendaSinal({db:fakeRepo});
  let agDisponivel=true;
  const conciliador=criarRegistroProvaSinalHml({...vinculoRepo,buscarPagamentoDoTeste:async()=>movimento,recebedorId:12,
    lerAgenda:async (b,u)=>agDisponivel?lerAgendaReal(b,u):null,
    gravarProva:criarGravadorProvaSinalHml({db:{rpc:async (nome,a)=>{
      assert.equal(nome,'registrar_prova_sinal_hml');
      try{return {data:(await db.query('select * from registrar_prova_sinal_hml($1,$2,$3,$4,$5,$6)',
        [a.p_booking_id,a.p_buyer_id,a.p_tentativa_id,a.p_referencia_mp,a.p_aprovado_em,a.p_limite_aprovacao])).rows[0]};}
      catch(error){return {error};}
    }}})});
  const {aprovadoAteMs}=await vinculoRepo.lerVinculo(attempt);
  const concInputs={reserva,plano,idExterno:'999',aprovadoAteMs:0,
    tentativa:{id:stored.id,bookingId:stored.booking_id,metodo:stored.metodo,valorCentavos:Number(stored.valor_centavos),
      gateway:stored.gateway,moeda:stored.moeda,ambiente:stored.ambiente,parcelas:1}};
  assert.equal((await conciliador(concInputs)).estado,'pendente');
  await assert.rejects(db.query('insert into booking_sinal_referencias_hml values($1,$2)',[attempt,'999']),e=>e.code==='23505');
  // Usa o handler do Operador e a função SQL reais, com comprador e prestador fictícios.
  const registrarEmbarque=criarEmbarqueSinalHml({getConfig:()=>({bookingId:id}),registrar:async a=>
    (await db.query('select * from registrar_embarque_sinal_hml($1,$2,$3)',
      [a.p_booking_id,a.p_admin_id,a.p_conferido])).rows[0]});
  async function embarcar() {
    const out={status:200};
    await registrarEmbarque({params:{id},user:{id:admin,user_type:'admin'},body:{embarqueConferido:true}},
      {set(){},status(n){out.status=n;return this},json(o){out.body=o}},e=>{throw e});
    return out;
  }
  assert.equal((await embarcar()).status,409);
  movimento.status='approved';
  agDisponivel=false;
  assert.equal((await conciliador(concInputs)).estado,'revisao');
  assert.equal((await embarcar()).status,409);
  agDisponivel=true;
  const conciliacao=await conciliador(concInputs);assert.equal(conciliacao.estado,'sinal_pago_em_teste',JSON.stringify(conciliacao));
  assert.deepEqual(await conciliador(concInputs),conciliacao);
  const direto=(ref,cliente=titular,limite=aprovadoAteMs)=>db.query(
    'select * from registrar_prova_sinal_hml($1,$2,$3,$4,$5,$6)',
    [id,cliente,attempt,ref,movimento.date_approved,new Date(limite).toISOString()]);
  await assert.rejects(direto(String(90+i)),e=>e.code==='22023');
  await assert.rejects(direto(r.idExterno,uuid(98)),e=>e.code==='22023');
  await assert.rejects(direto(r.idExterno,titular,aprovadoAteMs+1),e=>e.code==='22023');
  await assert.rejects(direto(r.idExterno,titular,Date.now()+90*60000),e=>e.code==='22023');
  assert.equal((await db.query('select count(*) as n from booking_sinal_provas_hml where tentativa_id=$1',[attempt])).rows[0].n,1);
  const primeiro=await embarcar(), repetido=await embarcar();
  assert.equal(primeiro.status,200);
  assert.equal(primeiro.body.embarqueRegistrado,true);
  assert.deepEqual(repetido,primeiro);
  const {rows:[embarque]}=await db.query('select registrado_por from booking_sinal_embarques_hml where booking_id=$1',[id]);
  assert.equal(embarque.registrado_por,admin);
  const doc=descreverSinalEmTeste({plano,conciliacao,tentativaId:attempt,nomePrestador:'Prestador Demo'});
  assert.equal(doc.situacaoSinal,'Sinal confirmado em teste');
  assert.match(doc.sinalAoTuriva,/67,50/);assert.match(doc.saldoPresencial,/382,50/);
  assert.equal((await db.query('select status_commercial from bookings where id=$1',[id])).rows[0].status_commercial,'awaiting_payment');
  assert.equal((await db.query('select payment_status from bookings where id=$1',[id])).rows[0].payment_status,'pending');
  console.log(metodo+': sinal simulado, embarque único sem PIN, documento e saldo presencial separado passaram');
}
assert.equal(Number((await db.query('select count(*) as n from payments')).rows[0].n),0);
assert.equal(Number((await db.query('select count(*) as n from booking_sinal_embarques_hml')).rows[0].n),2);
const grants=(await db.query("select has_table_privilege('service_role','public.booking_sinal_provas_hml','insert') as inserir_direto, has_function_privilege('authenticated','public.registrar_prova_sinal_hml(uuid,uuid,uuid,text,timestamptz,timestamptz)','execute') as autenticado")).rows[0];
assert.deepEqual(grants,{inserir_direto:false,autenticado:false});
await db.close();


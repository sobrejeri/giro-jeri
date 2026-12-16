import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import express from 'express';

if(process.env.TURIVA_AUTH_DESCARTAVEL!=='1')throw Error('Use apenas a CI isolada.');
const root=new URL('../../../',import.meta.url);
const loopback='http://127.0.0.1:54321';
process.env.SUPABASE_URL=loopback;
process.env.SUPABASE_SERVICE_ROLE_KEY=process.env.SERVICE_ROLE_KEY||process.env.SECRET_KEY;
if(!process.env.SUPABASE_SERVICE_ROLE_KEY)throw Error('Chave local de teste indisponível.');

const nativeFetch=globalThis.fetch;
globalThis.fetch=(input,opts)=>{
 const u=new URL(typeof input==='string'||input instanceof URL?input:input.url);
 if(u.hostname!=='127.0.0.1')throw Error('O ensaio não faz chamadas externas.');
 return nativeFetch(input,opts);
};

const source=readFileSync(new URL('supabase/tests/operador-saldo-painel-isolado.sql',root),'utf8');
const migration=readFileSync(new URL('supabase/migrations/20261215211500_operador_saldo_presencial.sql',root),'utf8');
if(!source.includes('ensaio_operador_saldo_descartavel')||!source.includes('\\ir ../migrations/20261215211500_operador_saldo_presencial.sql'))throw Error('Fixture mudou.');
const schema=source.replace('ensaio_operador_saldo_descartavel','postgres').replace('\\ir ../migrations/20261215211500_operador_saldo_presencial.sql',()=>migration);
const sql=(input)=>execFileSync('psql',['-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','54322','-U','postgres','-d','postgres'],{input,encoding:'utf8',env:{...process.env,PGPASSWORD:'postgres'}}).trim();
sql(schema+`
alter table public.users add column auth_id uuid unique,add column full_name text,add column email text,
 add column phone text,add column profile_photo_url text,add column document_number text,add column document_type text,
 add column preferred_region_id uuid,add column email_verified boolean,add column phone_verified boolean,
 add column region_ids uuid[] not null default '{}';
alter table public.bookings add column region_id uuid,add column service_id uuid,add column service_type text,
 add column booking_mode text,add column order_group_id uuid,add column shared_tour_agenda_only boolean default false,
 add column shared_tour_agenda_operator_id uuid,add column acceptance_expires_at timestamptz,
 add column preferred_operator_id uuid,add column priority_until timestamptz,add column service_time time,
 add column people_count int,add column origin_text text,add column destination_text text,add column pickup_place_name text,
 add column destination_place_name text,add column pickup_latitude numeric,add column pickup_longitude numeric,
 add column completion_pin text,add column completion_confirmed_via text,add column completion_confirmed_by uuid;
alter table public.operational_assignments add column id uuid primary key default gen_random_uuid(),
 add column assigned_operator_user_id uuid,add column assigned_driver_user_id uuid,add column assigned_guide_user_id uuid,
 add column dispatch_notes text,add column assignment_status text,add column updated_at timestamptz,
 add column driver_document text,add column driver_pix_key text,add column driver_pix_key_type text,
 add column driver_payout_amount numeric,add column executor_role text;
create table public.system_settings(setting_key text primary key,setting_value text);
create table public.notifications(user_id uuid,booking_id uuid,channel text,template_key text,title text,message_body text,send_status text,sent_at timestamptz);
update public.users set region_ids=array['10000000-0000-4000-8000-000000000010']::uuid[] where user_type='operator';
update public.bookings set service_type='transfer',booking_mode='private',
 region_id='10000000-0000-4000-8000-000000000010',operator_id=null,status_commercial='awaiting_acceptance',
 status_operational='new',payment_status='pending',acceptance_expires_at=now()+interval '20 minutes';
delete from public.turiva_pix_sinal;

grant select on public.users to authenticated;
grant all on all tables in schema public to service_role;
alter table public.users enable row level security;
create policy proprio_perfil on public.users for select to authenticated using(auth_id=auth.uid());
notify pgrst,'reload schema';
`);

const {supabase}=await import('../src/supabase.js');
const {default:auth}=await import('../src/routes/auth.js');
const {default:bookings}=await import('../src/routes/bookings.js');
const {default:operator}=await import('../src/routes/operator.js');
const {default:admin}=await import('../src/routes/admin.js');
const ids=['10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003'];
const docs=['00000000001','00000000002'];
const senha='Ficticia-Operador-CI-901!';
for(let i=0;i<2;i++){
 const email=docs[i]+'@op.girojeri.app';
 const {data,error}=await supabase.auth.admin.createUser({email,password:senha,email_confirm:true});
 if(error||!data.user)throw Error('Não foi possível criar o operador no Supabase isolado: '+error?.message);
 sql("update public.users set auth_id='"+data.user.id+"',email='"+email+"', full_name='Operador de ensaio',document_number='"+docs[i]+"' where id='"+ids[i]+"';");
}
const app=express();
app.use(express.json());
app.use('/api/auth',auth);
app.use('/api/bookings',bookings);
app.use('/api/operator',operator);
app.use('/api/admin',admin);
app.use((err,_req,res,_next)=>{console.error(err?.code,err?.message);res.sendStatus(500)});
const server=app.listen(0,'127.0.0.1');
await once(server,'listening');
const base='http://127.0.0.1:'+server.address().port;
const call=(path,token,body)=>fetch(base+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});
try{
 const entrar=async(i)=>{
  const resp=await call('/api/auth/login',null,{cnpj:docs[i],password:senha});
  assert.equal(resp.status,200,await resp.clone().text());
  const sessao=await resp.json();
  assert.equal(sessao.user.id,ids[i]);
  assert.equal(sessao.user.user_type,'operator');
  return sessao.token;
 };
 const lista='/api/bookings/controle/sinais';
 const reserva='10000000-0000-4000-8000-000000000001';
 const baixa='/api/bookings/'+reserva+'/controle-sinal';
 const saldo={acao:'receber',centavos:567,conferido:true};
 assert.equal((await call(lista)).status,401);
 const t1=await entrar(0), t2=await entrar(1);
 const aceitar='/api/operator/bookings/'+reserva+'/accept';
 const iniciar='/api/operator/bookings/'+reserva+'/start';
 const concluir='/api/operator/bookings/'+reserva+'/complete';
 const despachar='/api/admin/operational/'+reserva+'/assign';
 const corpo={executor_role:'driver',driver_name:'Motorista fictício',driver_phone:'ramal fictício',real_vehicle_text:'Veículo de ensaio'};
 const aceite=await call(aceitar,t1,{});
 assert.equal(aceite.status,200,await aceite.clone().text());
 assert.equal(sql("select operator_id::text||':'||status_commercial from public.bookings where id='"+reserva+"';"),ids[0]+':awaiting_payment');
 assert.equal((await call(aceitar,t2,{})).status,409);
 assert.equal((await call(despachar,t1,corpo)).status,409);
 assert.equal((await call(iniciar,t1,{})).status,409);
 assert.equal(sql('select count(*) from public.operational_assignments;'),'0');

 // Estado de sinal aprovado inserido somente no banco descartável; nenhum gateway é chamado.
 sql("update public.bookings set status_commercial='paid', payment_status='approved',status_operational='awaiting_dispatch' where id='"+reserva+"'; insert into public.turiva_pix_sinal(booking_id,teste,aprovado,revisao,mp) values ('"+reserva+"',false,now(),false,'referencia-ficticia');");
 const semDespacho=await call(iniciar,t1,{});
 assert.equal(semDespacho.status,409,await semDespacho.clone().text());
 assert.match((await semDespacho.json()).error,/Despache/);
 assert.equal((await call(despachar,t2,corpo)).status,403);
 const despacho=await call(despachar,t1,corpo);
 assert.equal(despacho.status,200,await despacho.clone().text());
 const ficha=await despacho.json();
 assert.equal(ficha.assigned_operator_user_id,ids[0]);
 assert.equal(ficha.assigned_driver_user_id,null);
 assert.equal(ficha.driver_pix_key,null);
 assert.equal(ficha.driver_document,null);
 assert.equal(sql("select status_operational from public.bookings where id='"+reserva+"';"),'assigned');
 assert.equal((await (await call(lista,t1)).json()).lista[0].codigo,'OP-TESTE');
 assert.deepEqual((await (await call(lista,t2)).json()).lista,[]);
 assert.equal((await call(baixa,t2,saldo)).status,409);
 assert.equal((await call(baixa,t1,saldo)).status,409);
 assert.equal((await call(iniciar,t2,{})).status,409);
 const inicio=await call(iniciar,t1,{});
 assert.equal(inicio.status,200,await inicio.clone().text());
 assert.equal(sql("select status_operational from public.bookings where id='"+reserva+"';"),'in_progress');
 const pin=sql("select completion_pin from public.bookings where id='"+reserva+"';");
 assert.match(pin,/^[0-9]{4}$/);
 const antesDaBaixa=await call(concluir,t1,{pin});
 assert.equal(antesDaBaixa.status,409,await antesDaBaixa.clone().text());
 assert.match((await antesDaBaixa.json()).error,/registre o recebimento/);
 const confirmada=await call(baixa,t1,saldo);
 assert.equal(confirmada.status,200,await confirmada.clone().text());
 assert.deepEqual(await confirmada.json(),{estado:'registrado'});
 assert.equal((await call(baixa,t1,saldo)).status,409);
 assert.equal((await call(baixa,t1,{acao:'aprovar',conferido:true})).status,403);
 assert.ok((await (await call(lista,t1)).json()).lista[0].recebido);
 const incorreto=pin==='0000'?'1111':'0000';
 assert.equal((await call(concluir,t2,{pin})).status,409);
 assert.equal((await call(concluir,t1,{pin:incorreto})).status,422);
 const final=await call(concluir,t1,{pin});
 assert.equal(final.status,200,await final.clone().text());
 assert.equal(sql("select status_operational||':'||completion_confirmed_via||':'||completion_confirmed_by::text from public.bookings where id='"+reserva+"' and completed_at is not null;"),'completed:pin:'+ids[0]);
 assert.equal((await (await call(lista,t1)).json()).lista[0].concluido,true);
 assert.equal(sql('select count(*) from public.payments;'),'0');
 console.log('Login, aceite, despacho, início, baixa e conclusão passaram nas rotas autenticadas; sinal simulado, sem cobrança nem WhatsApp.');
}finally{
 server.closeAllConnections();
 await new Promise(resolve=>server.close(resolve));
}

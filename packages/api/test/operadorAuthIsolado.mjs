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
 add column preferred_region_id uuid,add column email_verified boolean,add column phone_verified boolean;
grant select on public.users to authenticated;
grant all on all tables in schema public to service_role;
alter table public.users enable row level security;
create policy proprio_perfil on public.users for select to authenticated using(auth_id=auth.uid());
notify pgrst,'reload schema';
`);

const {supabase}=await import('../src/supabase.js');
const {default:auth}=await import('../src/routes/auth.js');
const {default:bookings}=await import('../src/routes/bookings.js');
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
 assert.equal((await (await call(lista,t1)).json()).lista[0].codigo,'OP-TESTE');
 assert.deepEqual((await (await call(lista,t2)).json()).lista,[]);
 assert.equal((await call(baixa,t2,saldo)).status,409);
 assert.equal((await call(baixa,t1,saldo)).status,409);
 sql("insert into public.operational_assignments (booking_id,driver_name,driver_phone,real_vehicle_text) values ('"+reserva+"','Motorista fictício','ramal fictício','Veículo de ensaio'); update public.bookings set status_operational='in_progress' where id='"+reserva+"';");
 const confirmada=await call(baixa,t1,saldo);
 assert.equal(confirmada.status,200,await confirmada.clone().text());
 assert.deepEqual(await confirmada.json(),{estado:'registrado'});
 assert.equal((await call(baixa,t1,saldo)).status,409);
 assert.equal((await call(baixa,t1,{acao:'aprovar',conferido:true})).status,403);
 assert.ok((await (await call(lista,t1)).json()).lista[0].recebido);
 assert.equal(sql('select count(*) from public.payments;'),'0');
 console.log('Login real no Supabase local, rotas autenticadas e baixa única confirmados.');
}finally{
 server.closeAllConnections();
 await new Promise(resolve=>server.close(resolve));
}

\set ON_ERROR_STOP on
do $$begin
 if current_database()<>'ensaio_previa_comercial_descartavel' then raise exception 'Banco deve ser descartável';end if;
end $$;
create table public.users(id uuid primary key,user_type text,is_active boolean);
create table public.bookings(id uuid primary key, booking_code text,service_type text,booking_mode text,order_group_id uuid,
 status_operational text,status_commercial text,payment_status text,operator_id uuid,service_date date,service_time time,people_count integer);
create table public.booking_sinal_plans(booking_id uuid primary key references public.bookings(id),provider_ref text,
 total_centavos bigint,sinal_centavos bigint,saldo_centavos bigint,taxa_bps integer,max_parcelas integer,gateway text,currency text,created_at timestamptz);
create table public.operational_assignments(booking_id uuid);
create table public.payments(booking_id uuid);
create schema turiva_sinal_piloto;
create table turiva_sinal_piloto.escopo(booking_id uuid);
create table turiva_sinal_piloto.tentativa_real(reserva_id uuid);
create table turiva_sinal_piloto.referencia_real(pagamento_id text);
create table public.transfer_fleet_resources(id uuid primary key,operator_id uuid,kind text,driver_user_id uuid,
 seats integer,active boolean);
create table public.transfer_fleet_allocations(booking_id uuid,operator_id uuid,driver_id uuid,vehicle_id uuid,
 booked_during tstzrange,assignment_id uuid,released_at timestamptz,hold_expires_at timestamptz);
create table public.transfer_fleet_availability(resource_id uuid,available_during tstzrange);
\ir ../proposals/previa_despacho_sinal_comercial.sql
do $test$
declare b uuid:='00000000-0000-4000-8000-000000000001'; a uuid:='00000000-0000-4000-8000-000000000002'; 
 d uuid:='00000000-0000-4000-8000-000000000003'; v uuid:='00000000-0000-4000-8000-000000000004';
 u uuid:='00000000-0000-4000-8000-000000000005';
 inicio timestamptz:=((current_date+1+time '10:00') at time zone 'America/Fortaleza');
 r jsonb;
begin
 insert into public.users values(a,'admin',true),(u,'driver',true);
 insert into public.bookings values(b,'SIM-SINAL-1','transfer','private',null,'new','awaiting_payment','pending',a,current_date+1,'10:00',4);
 insert into public.booking_sinal_plans values(b,d::text,667,100,567,1500,1,'mercado_pago','BRL',now()-interval '1 day');
 if public.previa_comercial_despacho_sinal(b,u)->>'estado' is distinct from 'indisponivel'
 or public.previa_comercial_despacho_sinal(b,a)->>'estado' is distinct from 'sinal_comercial_nao_confirmado'
 or has_function_privilege('authenticated','public.previa_comercial_despacho_sinal(uuid,uuid)','execute')
 or has_table_privilege('service_role','turiva_sinal_comercial.prova_confirmada','insert')
 then raise exception 'Permissão ou ausência de prova não respeitada';end if;
 insert into turiva_sinal_comercial.prova_confirmada values(b,'123456',100,'BRL',now()-interval '1 hour',now());
 insert into turiva_sinal_piloto.referencia_real values('123456');
 if public.previa_comercial_despacho_sinal(b,a)->>'estado' is distinct from 'sinal_comercial_nao_confirmado'
 then raise exception 'Reutilizou pagamento do piloto';end if;
 delete from turiva_sinal_piloto.referencia_real;
 insert into turiva_sinal_piloto.tentativa_real values(b);
 if public.previa_comercial_despacho_sinal(b,a)->>'estado' is distinct from 'indisponivel'
 then raise exception 'Aceitou reserva do piloto';end if;
 delete from turiva_sinal_piloto.tentativa_real;
 if public.previa_comercial_despacho_sinal(b,a)->>'estado' is distinct from 'agenda_sem_garantia'
 then raise exception 'Aceitou sem agenda';end if;
 insert into public.transfer_fleet_resources values(d,a,'driver',u,null,true),(v,a,'vehicle',null,3,true);
 insert into public.transfer_fleet_allocations values(b,a,d,v,tstzrange(inicio,inicio+interval '1 hour','[)'),null,null,now()+interval '15 minutes');
 insert into public.transfer_fleet_availability select d,booked_during from public.transfer_fleet_allocations
 union all select v,booked_during from public.transfer_fleet_allocations;
 if public.previa_comercial_despacho_sinal(b,a)->>'estado' is distinct from 'agenda_sem_garantia'
 then raise exception 'Ignorou capacidade';end if;
 update public.transfer_fleet_resources set seats=4 where id=v;
 r:=public.previa_comercial_despacho_sinal(b,a);
 if r->>'estado' is distinct from 'apto_para_revisao' or r->>'despachoAutorizado' is distinct from 'false'
 or r->>'saldoPresencialCobrado' is distinct from 'false' or r->>'saldoCentavos' is distinct from '567'
 or exists(select 1 from public.operational_assignments) then raise exception 'Prévia produziu resultado incorreto';end if;
end $test$;

\ir ../proposals/conciliar_sinal_comercial.sql
do $test$
declare b uuid:='00000000-0000-4000-8000-000000000001';
 a uuid:='00000000-0000-4000-8000-000000000002';
 ref text:='turiva-sinal:00000000-0000-4000-8000-000000000001';
 data_pg timestamptz:=now()-interval '2 minutes';
begin
 delete from turiva_sinal_comercial.prova_confirmada where reserva=b;
 insert into turiva_sinal_comercial.tentativa values(b,'123457','712',ref,true,'pix',100,
   now()-interval '5 minutes',now()+interval '5 minutes');
 if public.ler_tentativa_sinal_comercial('123457')->>'referencia' is distinct from ref
 or has_function_privilege('authenticated','public.ler_tentativa_sinal_comercial(text)','execute')
 or has_function_privilege('authenticated','public.registrar_prova_sinal_comercial(text,text,text,boolean,text,bigint,timestamptz)','execute')
 then raise exception 'Escopo da leitura ou escrita incorreto';end if;
 if public.registrar_prova_sinal_comercial('123457','713',ref,true,'pix',100,data_pg)->>'estado' is distinct from 'revisao'
 or public.registrar_prova_sinal_comercial('123457','712',ref,true,'pix',100,now()+interval '5 minutes')->>'estado' is distinct from 'revisao'
 then raise exception 'Recebedor ou limite ignorado';end if;
 insert into turiva_sinal_piloto.referencia_real values('123457');
 if public.registrar_prova_sinal_comercial('123457','712',ref,true,'pix',100,data_pg)->>'estado' is distinct from 'revisao'
 then raise exception 'Reusou pagamento piloto';end if;
 delete from turiva_sinal_piloto.referencia_real;
 if public.registrar_prova_sinal_comercial('123457','712',ref,true,'pix',100,data_pg)->>'estado' is distinct from 'confirmado'
 or public.registrar_prova_sinal_comercial('123457','712',ref,true,'pix',100,data_pg)->>'estado' is distinct from 'ja_confirmado'
 then raise exception 'Gravação original ou duplicada incorreta';end if;
end $test$;
-- A tela consulta em outra requisição, após o commit do comprovante.
do $test$
declare b uuid:='00000000-0000-4000-8000-000000000001';
 a uuid:='00000000-0000-4000-8000-000000000002';
begin
 if (select count(*) from turiva_sinal_comercial.prova_confirmada)<>1
 or public.previa_comercial_despacho_sinal(b,a)->>'estado' is distinct from 'apto_para_revisao'
 or exists(select 1 from public.operational_assignments)
 or exists(select 1 from public.bookings where id=b and payment_status<>'pending')
 then raise exception 'A prova não alimentou somente a prévia';end if;
end $test$;

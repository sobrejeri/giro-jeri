-- Fixture mínima para testar a migration real. Executada apenas em PostgreSQL descartável no CI.
\set ON_ERROR_STOP on
do $$ begin
 if current_database() <> 'ensaio_operador_saldo_descartavel' then
   raise exception 'Use somente o banco descartável do workflow';
 end if;
 if not exists(select from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
create schema turiva_sinal_piloto;
create table public.users(id uuid primary key,user_type text,is_active boolean);
create table public.bookings(id uuid primary key,user_id uuid,operator_id uuid,booking_code text,service_date date default (now() at time zone 'America/Fortaleza')::date,status_commercial text,status_operational text,total_amount numeric,payment_status text,created_at timestamptz default now(),completed_at timestamptz,cancelled_at timestamptz,cancel_reason text);
create table public.booking_sinal_plans(booking_id uuid primary key,total_centavos bigint,sinal_centavos bigint,saldo_centavos bigint,provider_ref text,gateway text);
create table public.turiva_revisao_sinal(booking_id uuid primary key,solicitante uuid,solicitado_em timestamptz,decisao text,revisor uuid,decidido_em timestamptz,recebido_por uuid,recebido_em timestamptz,valor bigint);
create table public.turiva_pix_sinal(booking_id uuid primary key,teste boolean,aprovado timestamptz,revisao boolean,mp text,embarque_por uuid,embarque_em timestamptz,fim_por uuid,fim_em timestamptz);
create table public.transfer_fleet_allocations(booking_id uuid);
create table public.operational_assignments(booking_id uuid,driver_name text,driver_phone text,real_vehicle_text text,boarded_at timestamptz,started_at timestamptz,completed_at timestamptz);
create table public.payments(booking_id uuid,status text,amount_gross numeric,currency text,gateway_transaction_id text,gateway_name text);
create table turiva_sinal_piloto.tentativa_real(tentativa_id uuid,reserva_id uuid,comprador_id uuid,valor_centavos bigint);
create table turiva_sinal_piloto.prova_real(tentativa_id uuid);
\ir ../migrations/20261215211500_operador_saldo_presencial.sql
insert into public.users values
 ('10000000-0000-4000-8000-000000000002','operator',true),
 ('10000000-0000-4000-8000-000000000003','operator',true),
 ('10000000-0000-4000-8000-000000000004','tourist',true);
insert into public.bookings (id,user_id,operator_id,booking_code,status_commercial,status_operational,total_amount,payment_status) values
 ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000002','OP-TESTE','paid','assigned',6.67,'approved');
insert into public.booking_sinal_plans values ('10000000-0000-4000-8000-000000000001',667,100,567,'referencia-ficticia','mercado_pago');
insert into public.turiva_pix_sinal(booking_id,teste,aprovado,revisao,mp) values ('10000000-0000-4000-8000-000000000001',false,now(),false,'referencia-ficticia');

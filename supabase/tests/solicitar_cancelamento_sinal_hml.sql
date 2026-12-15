\set ON_ERROR_STOP on
create role anon noinherit;
create role authenticated noinherit;
create role service_role noinherit;
create table public.users(id uuid primary key,user_type text not null,is_active boolean not null);
create table public.bookings(id uuid primary key,user_id uuid not null references public.users(id),
 status_operational text not null, status_commercial text not null);
create table public.booking_sinal_plans(booking_id uuid primary key references public.bookings(id));
insert into public.users values
 ('10000000-0000-4000-8000-000000000001','tourist',true),
 ('10000000-0000-4000-8000-000000000002','tourist',true),
 ('10000000-0000-4000-8000-000000000003','admin',true),
 ('10000000-0000-4000-8000-000000000004','admin',false);
insert into public.bookings values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','new','paid'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','new','paid'),
 ('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','completed','paid');
insert into public.booking_sinal_plans values ('20000000-0000-4000-8000-000000000001'),('20000000-0000-4000-8000-000000000003');
\ir ../proposals/solicitar_cancelamento_sinal_hml.sql
do $$
declare
 b uuid:='20000000-0000-4000-8000-000000000001';
 u uuid:='10000000-0000-4000-8000-000000000001';
 admin uuid:='10000000-0000-4000-8000-000000000003';
 a jsonb; r jsonb;
begin
 if has_function_privilege('authenticated','public.solicitar_cancelamento_sinal_hml(uuid,uuid)','execute')
 or has_table_privilege('service_role','public.solicitacoes_cancelamento_sinal','update')
 or not has_function_privilege('service_role','public.solicitar_cancelamento_sinal_hml(uuid,uuid)','execute')
 then raise exception 'permissões incorretas'; end if;
 if public.solicitar_cancelamento_sinal_hml(b,'10000000-0000-4000-8000-000000000002')->>'estado' <> 'indisponivel'
 or public.solicitar_cancelamento_sinal_hml(b,'10000000-0000-4000-8000-000000000004')->>'estado' <> 'indisponivel'
 or public.solicitar_cancelamento_sinal_hml('20000000-0000-4000-8000-000000000002',u)->>'estado' <> 'indisponivel'
 or public.solicitar_cancelamento_sinal_hml('20000000-0000-4000-8000-000000000003',u)->>'estado' <> 'indisponivel'
 then raise exception 'regra de acesso incorreta'; end if;
 a:=public.solicitar_cancelamento_sinal_hml(b,u);
 r:=public.solicitar_cancelamento_sinal_hml(b,admin);
 if a->>'estado'<>'em_revisao' or a is distinct from r then raise exception 'pedido não é idempotente'; end if;
 if (select count(*) from public.solicitacoes_cancelamento_sinal where solicitado_por=u)<>1
 or not exists(select 1 from public.bookings where id=b and status_operational='new' and status_commercial='paid')
 then raise exception 'registro não preservou pedido e estado original'; end if;
end $$;

do $$
declare
 b uuid:='20000000-0000-4000-8000-000000000001';
 admin uuid:='10000000-0000-4000-8000-000000000003';
 titular uuid:='10000000-0000-4000-8000-000000000001';
 o jsonb;
begin
 if has_function_privilege('authenticated','public.ler_pedido_cancelamento_sinal_hml(uuid,uuid)','execute')
 or not has_function_privilege('service_role','public.ler_pedido_cancelamento_sinal_hml(uuid,uuid)','execute')
 then raise exception 'permissões de leitura incorretas'; end if;
 o:=public.ler_pedido_cancelamento_sinal_hml(b,admin);
 if o->>'estado' is distinct from 'em_revisao' or not (o ? 'solicitadoEm') or o ? 'solicitadoPor'
  then raise exception 'leitura não minimizou os dados'; end if;
 if public.ler_pedido_cancelamento_sinal_hml(b,titular)->>'estado' is distinct from 'indisponivel'
 or public.ler_pedido_cancelamento_sinal_hml(b,'10000000-0000-4000-8000-000000000004')->>'estado' is distinct from 'indisponivel'
 or public.ler_pedido_cancelamento_sinal_hml('20000000-0000-4000-8000-000000000003',admin)->>'estado' is distinct from 'sem_pedido'
 then raise exception 'leitura de pedido incorreta'; end if;
end $$;

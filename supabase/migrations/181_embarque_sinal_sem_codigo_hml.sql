-- Homologação do novo modelo presencial. Não muda PIN, QR ou estado comercial
-- de nenhuma reserva e não reconhece saldo presencial como pagamento online.
begin;
create table public.booking_sinal_provas_hml (
  tentativa_id uuid primary key references public.booking_sinal_attempts(id) on delete restrict,
  referencia_mp text not null unique,
  aprovado_em timestamptz not null,
  modo_real boolean not null default false check (modo_real is false),
  check (referencia_mp ~ '^[0-9]+$')
);
create table public.booking_sinal_embarques_hml (
  booking_id uuid primary key references public.booking_sinal_plans(booking_id) on delete restrict,
  tentativa_id uuid not null unique references public.booking_sinal_provas_hml(tentativa_id) on delete restrict,
  registrado_por uuid not null references public.users(id) on delete restrict,
  registrado_em timestamptz not null default now()
);
alter table public.booking_sinal_provas_hml enable row level security;
alter table public.booking_sinal_embarques_hml enable row level security;
revoke all on table public.booking_sinal_provas_hml,public.booking_sinal_embarques_hml from public,anon,authenticated,service_role;
grant select,insert on public.booking_sinal_provas_hml to service_role;
grant select on public.booking_sinal_embarques_hml to service_role;
comment on table public.booking_sinal_provas_hml is 'Somente prova após conciliação autenticada do provedor em homologação; nunca a partir de confirmação manual do cliente ou aviso isolado.';

create function public.registrar_embarque_sinal_hml(
  p_booking_id uuid, p_admin_id uuid, p_conferido boolean
) returns public.booking_sinal_embarques_hml
language plpgsql security definer set search_path=''
as $$
declare
  r public.bookings%rowtype;
  saida public.booking_sinal_embarques_hml%rowtype;
  prova uuid;
begin
  if p_conferido is distinct from true or not exists (
    select 1 from public.users where id=p_admin_id and user_type='admin' and is_active
  ) then raise exception 'O Admin precisa confirmar o embarque' using errcode='42501'; end if;
  select * into r from public.bookings where id=p_booking_id for update;
  if not found or r.booking_code is null or r.booking_code !~ '^HML-SINAL-[A-Z0-9]{6,24}$'
     or r.service_type is distinct from 'transfer' or r.booking_mode is distinct from 'private'
     or r.status_commercial is distinct from 'awaiting_payment' or r.order_group_id is not null then
    raise exception 'Fora do fluxo fictício presencial' using errcode='22023';
  end if;
  select p.tentativa_id into prova from public.booking_sinal_provas_hml p
    join public.booking_sinal_attempts a on a.id=p.tentativa_id and a.booking_id=p_booking_id
    where a.ambiente='homologacao' and p.aprovado_em<=statement_timestamp();
  if not found then raise exception 'Sinal de teste ainda não confirmado' using errcode='22023'; end if;
  insert into public.booking_sinal_embarques_hml(booking_id,tentativa_id,registrado_por)
    values(p_booking_id,prova,p_admin_id) on conflict(booking_id) do nothing returning * into saida;
  if not found then select * into saida from public.booking_sinal_embarques_hml where booking_id=p_booking_id; end if;
  return saida;
end $$;
revoke all on function public.registrar_embarque_sinal_hml(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.registrar_embarque_sinal_hml(uuid,uuid,boolean) to service_role;
commit;

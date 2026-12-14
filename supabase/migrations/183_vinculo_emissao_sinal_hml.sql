-- Vínculo imutável da emissão fictícia. Guarda o prazo antes de chamar o gateway.
begin;
create table public.booking_sinal_janelas_hml (
  tentativa_id uuid primary key references public.booking_sinal_attempts(id),
  iniciado_em timestamptz not null,
  aprovar_ate timestamptz not null,
  check (aprovar_ate > iniciado_em and aprovar_ate <= iniciado_em + interval '31 minutes')
);
create table public.booking_sinal_referencias_hml (
  tentativa_id uuid primary key references public.booking_sinal_janelas_hml(tentativa_id),
  referencia_mp text not null unique check(referencia_mp ~ '^[0-9]{1,32}$')
);
alter table public.booking_sinal_janelas_hml enable row level security;
alter table public.booking_sinal_referencias_hml enable row level security;
revoke all on public.booking_sinal_janelas_hml,public.booking_sinal_referencias_hml from public,anon,authenticated,service_role;
grant insert,select on public.booking_sinal_janelas_hml,public.booking_sinal_referencias_hml to service_role;
create or replace function public.registrar_prova_sinal_hml(
  p_booking_id uuid, p_buyer_id uuid, p_tentativa_id uuid, p_referencia_mp text,
  p_aprovado_em timestamptz, p_limite_aprovacao timestamptz
) returns public.booking_sinal_provas_hml
language plpgsql security definer set search_path=''
as $$
declare
  r public.bookings%rowtype;
  tentativa public.booking_sinal_attempts%rowtype;
  prova public.booking_sinal_provas_hml%rowtype;
  agenda jsonb;
  protegida_ate timestamptz;
begin
  if p_referencia_mp is null or p_referencia_mp !~ '^[0-9]{1,32}$'
     or p_aprovado_em is null or p_limite_aprovacao is null
     or p_aprovado_em>p_limite_aprovacao or p_aprovado_em>clock_timestamp() then
    raise exception 'Prova fora do prazo' using errcode='22023';
  end if;
  select * into r from public.bookings where id=p_booking_id for update;
  if not found or r.user_id is distinct from p_buyer_id or r.booking_code is null
     or r.booking_code !~ '^HML-SINAL-[A-Z0-9]{6,24}$'
     or r.service_type is distinct from 'transfer' or r.booking_mode is distinct from 'private'
     or r.status_commercial is distinct from 'awaiting_payment'
     or r.payment_status is distinct from 'pending' or r.order_group_id is not null then
    raise exception 'Reserva fictícia indisponível' using errcode='22023';
  end if;
  select * into tentativa from public.booking_sinal_attempts
    where id=p_tentativa_id and booking_id=p_booking_id and ambiente='homologacao';
  if not found or p_aprovado_em<date_trunc('milliseconds',tentativa.created_at) then
    raise exception 'Tentativa de teste incompatível' using errcode='22023';
  end if;
  if not exists (
    select 1 from public.booking_sinal_janelas_hml j
    join public.booking_sinal_referencias_hml x using(tentativa_id)
    where j.tentativa_id=p_tentativa_id and x.referencia_mp=p_referencia_mp
      and j.aprovar_ate=p_limite_aprovacao and p_aprovado_em>=j.iniciado_em
  ) then
    raise exception 'Referência ou janela da emissão fictícia não confere' using errcode='22023';
  end if;
  -- Serializa eventual liberação da mesma alocação com a gravação da prova.
  perform a.booking_id from public.transfer_fleet_allocations a
    where a.booking_id=p_booking_id and a.released_at is null
    order by a.driver_id,a.vehicle_id for update;
  agenda:=public.ler_agenda_sinal_hml(p_booking_id,p_buyer_id);
  protegida_ate:=(agenda->>'protegida_ate')::timestamptz;
  if agenda->>'estado' is distinct from 'protegida' or protegida_ate is null
     or protegida_ate<=clock_timestamp() or p_limite_aprovacao>protegida_ate then
    raise exception 'Agenda não está protegida' using errcode='22023';
  end if;
  insert into public.booking_sinal_provas_hml(tentativa_id,referencia_mp,aprovado_em)
    values(p_tentativa_id,p_referencia_mp,p_aprovado_em)
    on conflict(tentativa_id) do nothing returning * into prova;
  if not found then
    select * into strict prova from public.booking_sinal_provas_hml where tentativa_id=p_tentativa_id;
    if prova.referencia_mp is distinct from p_referencia_mp or prova.aprovado_em is distinct from p_aprovado_em
       or prova.modo_real is distinct from false then
      raise exception 'A prova anterior não pode ser alterada' using errcode='23505';
    end if;
  end if;
  return prova;
end $$;
revoke all on function public.registrar_prova_sinal_hml(uuid,uuid,uuid,text,timestamptz,timestamptz)
  from public,anon,authenticated;
grant execute on function public.registrar_prova_sinal_hml(uuid,uuid,uuid,text,timestamptz,timestamptz) to service_role;
revoke insert on table public.booking_sinal_provas_hml from service_role;
commit;

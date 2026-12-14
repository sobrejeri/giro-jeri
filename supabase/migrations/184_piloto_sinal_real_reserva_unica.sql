-- Piloto excepcional: autorização pontual, não habilita checkout ou cria cobrança.
-- Depende das migrações 175, 177 e 180 juntas. Não aplicar isoladamente no ambiente real.
begin;
create table turiva_sinal_piloto.tentativa_real (
  unico boolean primary key default true check (unico),
  reserva_id uuid not null unique references public.bookings(id) on delete restrict,
  comprador_id uuid not null references public.users(id) on delete restrict,
  admin_id uuid not null references public.users(id) on delete restrict,
  tentativa_id uuid not null unique,
  valor_centavos integer not null default 100 check (valor_centavos=100),
  criado_em timestamptz not null,
  vence_em timestamptz not null,
  check (vence_em > criado_em and vence_em <= criado_em + interval '31 minutes')
);
alter table turiva_sinal_piloto.tentativa_real enable row level security;
revoke all on table turiva_sinal_piloto.tentativa_real from public,anon,authenticated,service_role;
create function public.reivindicar_sinal_real_privado(p_reserva uuid,p_admin uuid,p_tentativa uuid)
returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
  escopo turiva_sinal_piloto.escopo%rowtype;
  agora timestamptz := date_trunc('milliseconds',clock_timestamp());
  vence timestamptz := agora+interval '31 minutes';
  estado jsonb := pg_catalog.jsonb_build_object('estado','indisponivel');
  inserido uuid;
begin
  if p_tentativa is null then return estado; end if;
  select e.* into escopo from turiva_sinal_piloto.escopo e
    where e.unico and e.booking_id=p_reserva and e.admin_id=p_admin and e.ativo
      and e.criado_em<=agora and e.expira_em>=vence+interval '5 minutes'
    for update;
  if not found then return estado; end if;
  if public.ler_escopo_sinal_piloto(p_reserva,p_admin)->>'estado' is distinct from 'previa_privada' then
    return estado;
  end if;
  perform b.id from public.bookings b where b.id=p_reserva and b.user_id=escopo.comprador_id
    and b.status_commercial='awaiting_payment' and b.payment_status='pending' for update;
  if not found then return estado; end if;
  perform a.booking_id from public.transfer_fleet_allocations a
    join public.booking_sinal_plans p on p.booking_id=a.booking_id and p.provider_ref=a.driver_id::text
    join public.transfer_fleet_resources d on d.id=a.driver_id and d.kind='driver' and d.active and d.operator_id=a.operator_id
    join public.transfer_fleet_resources v on v.id=a.vehicle_id and v.kind='vehicle' and v.active and v.operator_id=a.operator_id
    where a.booking_id=p_reserva and a.released_at is null and a.hold_expires_at is not null
      and least(a.hold_expires_at,lower(a.booked_during))>=vence+interval '5 minutes'
      and p.sinal_centavos=100 and p.total_centavos=667 and p.saldo_centavos=567
      and p.gateway='mercado_pago' and p.currency='BRL' and p.max_parcelas=1 and p.taxa_bps=1500
    for update of a;
  if not found then return estado; end if;
  if exists(select 1 from public.payments p where p.booking_id=p_reserva) then return estado; end if;
  insert into turiva_sinal_piloto.tentativa_real(reserva_id,comprador_id,admin_id,tentativa_id,criado_em,vence_em)
    values(p_reserva,escopo.comprador_id,p_admin,p_tentativa,agora,vence)
    on conflict do nothing returning tentativa_id into inserido;
  if inserido is null then return pg_catalog.jsonb_build_object('estado','ja_reservada'); end if;
  return pg_catalog.jsonb_build_object('estado','reivindicada','reserva_id',p_reserva,'comprador_id',escopo.comprador_id,
    'tentativa_id',inserido,'valor_centavos',100,'vence_em',vence);
end;
$$;
revoke all on function public.reivindicar_sinal_real_privado(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.reivindicar_sinal_real_privado(uuid,uuid,uuid) to service_role;
create table turiva_sinal_piloto.referencia_real (
  tentativa_id uuid primary key references turiva_sinal_piloto.tentativa_real(tentativa_id) on delete restrict,
  pagamento_id text unique not null check (pagamento_id ~ '^[0-9]{1,32}$')
);
alter table turiva_sinal_piloto.referencia_real enable row level security;
revoke all on table turiva_sinal_piloto.referencia_real from public,anon,authenticated,service_role;
create function public.vincular_sinal_real_privado(p_reserva uuid,p_tentativa uuid,p_pagamento text,p_vence timestamptz)
returns boolean language plpgsql security definer set search_path=''
as $$
begin
  if p_pagamento is null or p_pagamento !~ '^[0-9]{1,32}$' then return false; end if;
  insert into turiva_sinal_piloto.referencia_real(tentativa_id,pagamento_id)
    select t.tentativa_id,p_pagamento from turiva_sinal_piloto.tentativa_real t
    where t.tentativa_id=p_tentativa and t.reserva_id=p_reserva and t.vence_em=p_vence
      and t.vence_em>clock_timestamp()
    on conflict do nothing;
  return exists(select 1 from turiva_sinal_piloto.referencia_real r
    join turiva_sinal_piloto.tentativa_real t using(tentativa_id)
    where r.tentativa_id=p_tentativa and r.pagamento_id=p_pagamento and t.reserva_id=p_reserva and t.vence_em=p_vence
      and t.vence_em>clock_timestamp());
end $$;
revoke all on function public.vincular_sinal_real_privado(uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.vincular_sinal_real_privado(uuid,uuid,text,timestamptz) to service_role;
-- Prova exclusiva do piloto. Não promove bookings/payment_status, saldo ou despacho.
create table turiva_sinal_piloto.prova_real (
  tentativa_id uuid primary key references turiva_sinal_piloto.referencia_real(tentativa_id) on delete restrict,
  aprovado_em timestamptz not null
);
alter table turiva_sinal_piloto.prova_real enable row level security;
revoke all on table turiva_sinal_piloto.prova_real from public,anon,authenticated,service_role;
create function public.registrar_prova_sinal_real_privado(p_reserva uuid,p_tentativa uuid,p_pagamento text,p_aprovado_em timestamptz)
returns boolean language plpgsql security definer set search_path=''
as $$
declare fim timestamptz;
begin
  if p_aprovado_em is null or p_aprovado_em>clock_timestamp() then return false; end if;
  select t.vence_em into fim from turiva_sinal_piloto.tentativa_real t
    join turiva_sinal_piloto.referencia_real r using(tentativa_id)
    where t.reserva_id=p_reserva and t.tentativa_id=p_tentativa and r.pagamento_id=p_pagamento
      and p_aprovado_em between t.criado_em and t.vence_em;
  if not found then return false; end if;
  perform b.id from public.bookings b where b.id=p_reserva and b.status_commercial='awaiting_payment'
    and b.payment_status='pending' for update;
  if not found then return false; end if;
  perform a.booking_id from public.transfer_fleet_allocations a
    join public.booking_sinal_plans p on p.booking_id=a.booking_id and p.provider_ref=a.driver_id::text
    where a.booking_id=p_reserva and a.released_at is null and a.hold_expires_at is not null
      and least(a.hold_expires_at,lower(a.booked_during))>clock_timestamp()
      and least(a.hold_expires_at,lower(a.booked_during))>=fim
    for update of a;
  if not found then return false; end if;
  insert into turiva_sinal_piloto.prova_real values(p_tentativa,p_aprovado_em) on conflict do nothing;
  return exists(select 1 from turiva_sinal_piloto.prova_real where tentativa_id=p_tentativa and aprovado_em=p_aprovado_em);
end $$;
revoke all on function public.registrar_prova_sinal_real_privado(uuid,uuid,text,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.registrar_prova_sinal_real_privado(uuid,uuid,text,timestamptz) to service_role;
commit;

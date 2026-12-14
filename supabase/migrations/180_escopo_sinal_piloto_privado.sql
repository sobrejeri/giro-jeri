-- Observação restrita de um piloto no projeto real. Não habilita emissão,
-- confirmação, estorno, despacho ou configuração pública de pagamento.
begin;
create schema turiva_sinal_piloto;
revoke all on schema turiva_sinal_piloto from public,anon,authenticated,service_role;
create table turiva_sinal_piloto.escopo (
  unico boolean primary key default true check (unico),
  booking_id uuid not null references public.bookings(id) on delete restrict,
  comprador_id uuid not null references public.users(id) on delete restrict,
  admin_id uuid not null references public.users(id) on delete restrict,
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null,
  ativo boolean not null default false,
  check (comprador_id <> admin_id),
  check (expira_em > criado_em and expira_em <= criado_em + interval '90 minutes')
);
alter table turiva_sinal_piloto.escopo enable row level security;
revoke all on table turiva_sinal_piloto.escopo from public,anon,authenticated,service_role;
create function public.ler_escopo_sinal_piloto(p_booking_id uuid,p_ator_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce((
    select pg_catalog.jsonb_build_object('estado','previa_privada', 'emissao_habilitada',false)
    from turiva_sinal_piloto.escopo e
    join public.bookings b on b.id=e.booking_id and b.user_id=e.comprador_id
    join public.users a on a.id=e.admin_id and a.user_type='admin' and a.is_active
    join public.users c on c.id=e.comprador_id and c.user_type='tourist' and c.is_active
    where e.ativo and e.criado_em<=statement_timestamp() and e.expira_em>statement_timestamp()
      and e.booking_id=p_booking_id and p_ator_id in (e.comprador_id,e.admin_id)
      and b.booking_code ~ '^HML-SINAL-[A-Z0-9]{6,24}$'
      and b.service_type='transfer' and b.booking_mode='private' and b.order_group_id is null
      and b.status_commercial in ('awaiting_acceptance','awaiting_payment')
      and not exists(select 1 from public.payments p where p.booking_id=b.id)
  ),pg_catalog.jsonb_build_object('estado','indisponivel','emissao_habilitada',false));
$$;
revoke all on function public.ler_escopo_sinal_piloto(uuid,uuid) from public,anon,authenticated;
grant execute on function public.ler_escopo_sinal_piloto(uuid,uuid) to service_role;
commit;

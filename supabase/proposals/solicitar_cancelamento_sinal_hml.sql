-- Proposta para homologação. Não é uma migração aplicada ao Turiva.
begin;
create table public.solicitacoes_cancelamento_sinal (
 booking_id uuid primary key references public.booking_sinal_plans(booking_id) on delete restrict,
 solicitado_por uuid not null references public.users(id) on delete restrict,
 solicitado_em timestamptz not null default clock_timestamp()
);
alter table public.solicitacoes_cancelamento_sinal enable row level security;
revoke all on table public.solicitacoes_cancelamento_sinal from public, anon, authenticated, service_role;
create function public.solicitar_cancelamento_sinal_hml(p_reserva uuid,p_ator uuid)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare v_em timestamptz;
begin
  -- A identidade vem da sessão validada pela API. Revalida perfil ativo e
  -- titularidade no banco. Não aceita autorização ou política do corpo HTTP.
  perform 1 from public.bookings b
    join public.booking_sinal_plans p on p.booking_id=b.id
    join public.users u on u.id=p_ator and u.is_active
    where b.id=p_reserva and (u.user_type='admin' or (u.user_type='tourist' and b.user_id=u.id))
      and b.status_operational not in ('cancelled','completed')
      and b.status_commercial not in ('cancelled','completed')
    for update of b;
  if not found then return jsonb_build_object('estado','indisponivel'); end if;
  insert into public.solicitacoes_cancelamento_sinal(booking_id,solicitado_por)
    values(p_reserva,p_ator) on conflict(booking_id) do nothing;
  select solicitado_em into strict v_em from public.solicitacoes_cancelamento_sinal where booking_id=p_reserva;
  return jsonb_build_object('estado','em_revisao','solicitadoEm',v_em);
end $$;
revoke all on function public.solicitar_cancelamento_sinal_hml(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.solicitar_cancelamento_sinal_hml(uuid,uuid) to service_role;
create function public.ler_pedido_cancelamento_sinal_hml(p_reserva uuid,p_admin uuid)
returns jsonb language sql stable security definer set search_path='' as $leitura$
  select coalesce((
    select case when s.booking_id is null then jsonb_build_object('estado','sem_pedido')
      else jsonb_build_object('estado','em_revisao','solicitadoEm',s.solicitado_em) end
    from public.booking_sinal_plans p
    join public.users u on u.id=p_admin and u.is_active and u.user_type='admin'
    left join public.solicitacoes_cancelamento_sinal s on s.booking_id=p.booking_id
    where p.booking_id=p_reserva
  ),jsonb_build_object('estado','indisponivel'));
$leitura$;
revoke all on function public.ler_pedido_cancelamento_sinal_hml(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.ler_pedido_cancelamento_sinal_hml(uuid,uuid) to service_role;
commit;

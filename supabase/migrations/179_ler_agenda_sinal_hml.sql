-- Consulta sem efeito colateral: não cria, estende, nem libera bloqueio de frota.
-- Só reconhece agenda de transfer privativo existente, com o mesmo motorista
-- selecionado no plano de sinal (referência do recurso de frota).
begin;
create function public.ler_agenda_sinal_hml(p_booking_id uuid,p_buyer_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select pg_catalog.jsonb_build_object(
      'estado','protegida',
      'protegida_ate',least(a.hold_expires_at,lower(a.booked_during)),
      'booking_id',b.id
    )
    from public.bookings b
    join public.booking_sinal_plans p on p.booking_id=b.id
    join public.transfer_fleet_allocations a on a.booking_id=b.id
    join public.transfer_fleet_resources d on d.id=a.driver_id and d.kind='driver' and d.active
    join public.transfer_fleet_resources v on v.id=a.vehicle_id and v.kind='vehicle' and v.active
    where b.id=p_booking_id and b.user_id=p_buyer_id and b.order_group_id is null
      and b.service_type='transfer' and b.booking_mode='private'
      and b.status_commercial='awaiting_payment' and b.payment_status='pending'
      and a.released_at is null and a.hold_expires_at > statement_timestamp()
      and lower(a.booked_during) > statement_timestamp()
      and p.provider_ref=a.driver_id::text and d.operator_id=a.operator_id and v.operator_id=a.operator_id
  ),pg_catalog.jsonb_build_object('estado','indisponivel'));
$$;
revoke all on function public.ler_agenda_sinal_hml(uuid,uuid) from public,anon,authenticated;
grant execute on function public.ler_agenda_sinal_hml(uuid,uuid) to service_role;
commit;

-- Prévia somente de leitura: não altera reservas, não paga saldo nem despacha.
begin;
create function public.ler_previa_despacho_sinal_privado(p_reserva uuid,p_admin uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  e turiva_sinal_piloto.escopo%rowtype;
  b public.bookings%rowtype;
  plano public.booking_sinal_plans%rowtype;
  agora timestamptz := statement_timestamp();
begin
  select * into e from turiva_sinal_piloto.escopo
   where unico and booking_id=p_reserva and admin_id=p_admin and ativo
     and criado_em<=agora and expira_em>agora;
  if not found or not exists(select 1 from public.users u where u.id=p_admin and u.user_type='admin' and u.is_active)
    then return jsonb_build_object('estado','indisponivel'); end if;
  select * into b from public.bookings where id=p_reserva and user_id=e.comprador_id
    and booking_code ~ '^HML-SINAL-[A-Z0-9]{6,24}$' and service_type='transfer' and booking_mode='private' and order_group_id is null
    and status_commercial='awaiting_payment' and payment_status='pending' and status_operational='new';
  if not found then return jsonb_build_object('estado','indisponivel'); end if;
  select * into plano from public.booking_sinal_plans where booking_id=p_reserva
    and confirmed_by=p_admin and gateway='mercado_pago' and currency='BRL' and max_parcelas=1;
  if not found or exists(select 1 from public.payments where booking_id=p_reserva)
    then return jsonb_build_object('estado','indisponivel'); end if;
  if not exists(
    select 1 from turiva_sinal_piloto.tentativa_real t
    join turiva_sinal_piloto.referencia_real r using(tentativa_id)
    join turiva_sinal_piloto.prova_real p using(tentativa_id)
    where t.reserva_id=p_reserva and t.admin_id=p_admin and t.comprador_id=e.comprador_id
      and t.valor_centavos=plano.sinal_centavos and t.encerrada_sem_cobranca_em is null
      and p.aprovado_em between t.criado_em and least(t.vence_em,agora)
  ) then return jsonb_build_object('estado','sinal_nao_confirmado'); end if;
  if not exists(
    select 1 from public.transfer_fleet_allocations a
    join public.transfer_fleet_resources d on d.id=a.driver_id and d.kind='driver' and d.active and d.operator_id=a.operator_id
    join public.transfer_fleet_resources v on v.id=a.vehicle_id and v.kind='vehicle' and v.active and v.operator_id=a.operator_id
    where a.booking_id=p_reserva and plano.provider_ref=a.driver_id::text
      and a.assignment_id is null and a.released_at is null and a.hold_expires_at is not null
      and least(a.hold_expires_at,lower(a.booked_during))>agora
  ) then return jsonb_build_object('estado','agenda_sem_garantia'); end if;
  return jsonb_build_object('estado','apto_para_simular','simulacao',true,'despachoAutorizado',false,
    'saldoPresencialCobrado',false,'saldoCentavos',plano.saldo_centavos);
end $$;
revoke all on function public.ler_previa_despacho_sinal_privado(uuid,uuid) from public,anon,authenticated;
grant execute on function public.ler_previa_despacho_sinal_privado(uuid,uuid) to service_role;
commit;

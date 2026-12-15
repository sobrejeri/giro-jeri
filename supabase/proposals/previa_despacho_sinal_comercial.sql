-- Rascunho comercial; não é migração aplicada e não instala emissor ou despachador.
begin;
create schema turiva_sinal_comercial;
revoke all on schema turiva_sinal_comercial from public,anon,authenticated,service_role;
create table turiva_sinal_comercial.prova_confirmada (
 reserva uuid primary key references public.booking_sinal_plans(booking_id),
 pagamento_mp text not null unique check(pagamento_mp ~ '^[0-9]+$'),
 valor_centavos bigint not null check(valor_centavos>0),
 moeda text not null check(moeda='BRL'),
 aprovado_em timestamptz not null,
 conciliado_em timestamptz not null check(conciliado_em>=aprovado_em)
);
alter table turiva_sinal_comercial.prova_confirmada enable row level security;
revoke all on table turiva_sinal_comercial.prova_confirmada from public,anon,authenticated,service_role;
-- Nenhuma rotina da proposta pode inserir prova. Ela terá de vir da conciliação
-- comercial após verificar identidade da cobrança, recebedor, valor e referência.
create function public.previa_comercial_despacho_sinal(p_reserva uuid,p_admin uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $preflight$
declare b public.bookings%rowtype; p public.booking_sinal_plans%rowtype;
  agora timestamptz:=statement_timestamp();
begin
 if not exists(select 1 from public.users u where u.id=p_admin and u.user_type='admin' and u.is_active)
 then return jsonb_build_object('estado','indisponivel');end if;
 select * into b from public.bookings where id=p_reserva and service_type='transfer' and booking_mode='private' and order_group_id is null
   and status_operational='new' and status_commercial='awaiting_payment' and payment_status='pending';
 if not found or b.booking_code is null or b.booking_code like 'HML-%'
   or exists(select 1 from turiva_sinal_piloto.escopo e where e.booking_id=p_reserva)
   or exists(select 1 from turiva_sinal_piloto.tentativa_real t where t.reserva_id=p_reserva)
   or exists(select 1 from public.operational_assignments a where a.booking_id=p_reserva)
   or exists(select 1 from public.payments l where l.booking_id=p_reserva)
 then return jsonb_build_object('estado','indisponivel'); end if;
 select * into p from public.booking_sinal_plans where booking_id=p_reserva and currency='BRL' and gateway='mercado_pago'
  and taxa_bps=1500 and max_parcelas=1 and sinal_centavos>0 and saldo_centavos>0 and total_centavos=sinal_centavos+saldo_centavos;
 if not found then return jsonb_build_object('estado','indisponivel'); end if;
 if not exists(select 1 from turiva_sinal_comercial.prova_confirmada c where c.reserva=p_reserva and c.moeda=p.currency
   and c.valor_centavos=p.sinal_centavos and c.aprovado_em>=p.created_at and c.conciliado_em<=agora
   and not exists(select 1 from turiva_sinal_piloto.referencia_real h where h.pagamento_id=c.pagamento_mp))
 then return jsonb_build_object('estado','sinal_comercial_nao_confirmado'); end if;
 if not exists(select 1 from public.transfer_fleet_allocations a
   join public.transfer_fleet_resources d on d.id=a.driver_id and d.kind='driver' and d.active and d.operator_id=a.operator_id
   join public.users du on du.id=d.driver_user_id and du.is_active
   join public.transfer_fleet_resources v on v.id=a.vehicle_id and v.kind='vehicle' and v.active and v.operator_id=a.operator_id
   where a.booking_id=p_reserva and a.assignment_id is null and a.released_at is null and a.hold_expires_at>agora
     and a.operator_id=b.operator_id and p.provider_ref=d.id::text and lower(a.booked_during)>agora
     and lower(a.booked_during)=((b.service_date+b.service_time) at time zone 'America/Fortaleza')
     and b.people_count>=1 and v.seats>=b.people_count
     and exists(select 1 from public.transfer_fleet_availability f where f.resource_id=d.id and f.available_during @> a.booked_during)
     and exists(select 1 from public.transfer_fleet_availability f where f.resource_id=v.id and f.available_during @> a.booked_during))
 then return jsonb_build_object('estado','agenda_sem_garantia'); end if;
 return jsonb_build_object('estado','apto_para_revisao','sinalCentavos',p.sinal_centavos,'saldoCentavos',p.saldo_centavos,
   'despachoAutorizado',false,'saldoPresencialCobrado',false);
end $preflight$;
revoke all on function public.previa_comercial_despacho_sinal(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.previa_comercial_despacho_sinal(uuid,uuid) to service_role;
commit;

\set ON_ERROR_STOP on
-- Exclusivo da homologação. Não instalar em ambiente compartilhado ou produção.
do $$begin
 if current_database()<>'ensaio_previa_comercial_descartavel' then raise exception 'Banco deve ser descartável';end if;
end $$;
create extension if not exists btree_gist;
-- Mesmas exclusões da agenda existente: a reserva segue ocupando motorista e veículo.
alter table public.transfer_fleet_allocations add constraint ensaio_um_slot_por_reserva unique(booking_id);
alter table public.transfer_fleet_allocations add constraint ensaio_motorista_ocupado
 exclude using gist(driver_id with =,booked_during with &&) where (released_at is null);
alter table public.transfer_fleet_allocations add constraint ensaio_veiculo_ocupado
 exclude using gist(vehicle_id with =,booked_during with &&) where (released_at is null);
create table turiva_sinal_comercial.cancelamento_ensaio(reserva uuid primary key references public.bookings(id));
create table turiva_sinal_comercial.ordem_ensaio(
 id bigint generated always as identity primary key,
 reserva uuid not null unique references public.transfer_fleet_allocations(booking_id),
 pagamento_mp text not null unique references turiva_sinal_comercial.prova_confirmada(pagamento_mp),
 motorista uuid not null, veiculo uuid not null, periodo tstzrange not null,
 sinal_centavos bigint not null, saldo_centavos bigint not null,
 admin uuid not null references public.users(id), criado_em timestamptz not null
);
alter table turiva_sinal_comercial.ordem_ensaio enable row level security;
revoke all on turiva_sinal_comercial.ordem_ensaio from public,anon,authenticated,service_role;

create function public.emitir_ordem_sinal_agenda_hml(p_reserva uuid,p_admin uuid,p_pagamento text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.transfer_fleet_allocations%rowtype; b public.bookings%rowtype;
 o turiva_sinal_comercial.ordem_ensaio%rowtype; p public.booking_sinal_plans%rowtype;
begin
 if current_database()<>'ensaio_previa_comercial_descartavel'
 then return jsonb_build_object('estado','indisponivel');end if;
 perform 1 from public.users where id=p_admin and user_type='admin' and is_active for share;
 if not found then return jsonb_build_object('estado','indisponivel');end if;
 select * into b from public.bookings where id=p_reserva and booking_code like 'SIM-%' for update;
 if not found then return jsonb_build_object('estado','indisponivel');end if;
 -- O chamador interno faz nova consulta ao gateway fictício antes de cada emissão.
 -- Cancelamento de homologação e despacho precisam usar a mesma trava da reserva.
 if exists(select 1 from turiva_sinal_comercial.cancelamento_ensaio where reserva=p_reserva)
 then return jsonb_build_object('estado','cancelamento_em_revisao');end if;
 select * into o from turiva_sinal_comercial.ordem_ensaio where reserva=p_reserva;
 if found then
   if o.pagamento_mp is distinct from p_pagamento then return jsonb_build_object('estado','indisponivel');end if;
   return jsonb_build_object('estado','ordem_ja_emitida','ordemId',o.id);
 end if;
 select * into a from public.transfer_fleet_allocations where booking_id=p_reserva for update;
 if not found then return jsonb_build_object('estado','agenda_sem_garantia');end if;
 select * into p from public.booking_sinal_plans where booking_id=p_reserva for share;
 perform 1 from public.transfer_fleet_resources where id in (a.driver_id,a.vehicle_id) order by id for share;
 perform 1 from public.users d join public.transfer_fleet_resources f on f.driver_user_id=d.id
   where f.id=a.driver_id for share of d;
 perform 1 from public.transfer_fleet_availability f where f.resource_id in (a.driver_id,a.vehicle_id)
   and f.available_during @> a.booked_during order by f.resource_id,f.available_during for share;
 if not exists(select 1 from turiva_sinal_comercial.prova_confirmada c where c.reserva=p_reserva and c.pagamento_mp=p_pagamento)
 then return jsonb_build_object('estado','sinal_comercial_nao_confirmado');end if;
 if public.previa_comercial_despacho_sinal(p_reserva,p_admin)->>'estado' is distinct from 'apto_para_revisao'
 then return jsonb_build_object('estado','agenda_sem_garantia');end if;
 -- Recalcular o relógio após esperar as travas. A restrição da agenda protege a
 -- ocupação da dupla; remover somente a expiração não libera nenhuma vaga.
 update public.transfer_fleet_allocations set hold_expires_at=null
  where booking_id=p_reserva and released_at is null and assignment_id is null
    and hold_expires_at>clock_timestamp() and lower(booked_during)>clock_timestamp();
 if not found then return jsonb_build_object('estado','agenda_sem_garantia');end if;
 insert into turiva_sinal_comercial.ordem_ensaio(reserva,pagamento_mp,motorista,veiculo,periodo,
   sinal_centavos,saldo_centavos,admin,criado_em)
 values(p_reserva,p_pagamento,a.driver_id,a.vehicle_id,a.booked_during,p.sinal_centavos,p.saldo_centavos,p_admin,clock_timestamp())
 returning * into o;
 return jsonb_build_object('estado','ordem_emitida','ordemId',o.id,
   'sinalCentavos',o.sinal_centavos,'saldoCentavos',o.saldo_centavos,'saldoPresencialCobrado',false);
end $$;
revoke all on function public.emitir_ordem_sinal_agenda_hml(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.emitir_ordem_sinal_agenda_hml(uuid,uuid,text) to service_role;

create function public.ler_ordem_sinal_agenda_hml(p_reserva uuid,p_admin uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare o turiva_sinal_comercial.ordem_ensaio%rowtype;
begin
 if current_database()<>'ensaio_previa_comercial_descartavel'
   or not exists(select 1 from public.users where id=p_admin and user_type='admin' and is_active)
 then return jsonb_build_object('estado','indisponivel');end if;
 select * into o from turiva_sinal_comercial.ordem_ensaio where reserva=p_reserva;
 if not found then return jsonb_build_object('estado','sem_ordem');end if;
 return jsonb_build_object('estado','ordem_emitida','ordemId',o.id,'sinalCentavos',o.sinal_centavos,'saldoCentavos',o.saldo_centavos);
end $$;
revoke all on function public.ler_ordem_sinal_agenda_hml(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.ler_ordem_sinal_agenda_hml(uuid,uuid) to service_role;

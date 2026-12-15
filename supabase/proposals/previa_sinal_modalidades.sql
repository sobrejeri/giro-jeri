-- Prévia do plano, sem criar cobrança, segurar vaga ou alterar o estado da reserva.
begin;
create function public.previa_sinal_modalidade_avulsa(p_reserva uuid,p_admin uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare b public.bookings%rowtype; total bigint; sinal bigint; modalidade text;
begin
 if not exists(select 1 from public.users where id=p_admin and user_type='admin' and is_active)
 then return jsonb_build_object('estado','indisponivel');end if;
 select * into b from public.bookings where id=p_reserva;
 if not found then
   if exists(select 1 from public.parking_reservations where id=p_reserva)
   then return jsonb_build_object('estado','estacionamento_fluxo_proprio','cobrancaHabilitada',false);end if;
   return jsonb_build_object('estado','indisponivel');
 end if;
 if b.order_group_id is not null then return jsonb_build_object('estado','combo_exige_rateio','cobrancaHabilitada',false);end if;
 if b.service_type is distinct from 'tour' then return jsonb_build_object('estado','modalidade_fora_desta_previa');end if;
 if b.booking_code is null or b.booking_code like 'HML-%'
   or exists(select 1 from turiva_sinal_piloto.escopo where booking_id=p_reserva)
   or exists(select 1 from turiva_sinal_piloto.tentativa_real where reserva_id=p_reserva)
   or exists(select 1 from public.payments where booking_id=p_reserva)
   or exists(select 1 from public.booking_sinal_plans where booking_id=p_reserva)
   or b.status_operational is distinct from 'new'
   or b.status_commercial is distinct from 'awaiting_acceptance'
 then return jsonb_build_object('estado','indisponivel');end if;
 if (select count(*) from public.tour_quotes where booking_id=p_reserva)>1
   or exists(select 1 from public.tour_quotes q where q.booking_id=p_reserva
              and (q.status is distinct from 'accepted' or q.quoted_price is distinct from b.total_amount))
 then return jsonb_build_object('estado','cotacao_exige_aceite_e_preco','cobrancaHabilitada',false);end if;
 if b.booking_mode='private' then modalidade:='passeio_privativo';
 elsif b.booking_mode='shared' then modalidade:='passeio_compartilhado';
 else return jsonb_build_object('estado','modalidade_fora_desta_previa');end if;
 if b.people_count is null or b.people_count<1 or b.service_date is null or b.service_time is null
   or ((b.service_date+b.service_time) at time zone 'America/Fortaleza')<=statement_timestamp()
 then return jsonb_build_object('estado','agenda_requer_conferencia');end if;
 -- O operador organiza os veículos no compartilhado. O número de passageiros
 -- não é comparado à lotação de um veículo e a prévia não confirma vaga.
 if (b.booking_mode='shared' and b.shared_tour_agenda_operator_id is null)
   or (b.booking_mode='private' and b.operator_id is null)
 then return jsonb_build_object('estado','agenda_requer_conferencia');end if;
 if b.total_amount is null or b.total_amount*100 not between 4 and 9007199254740991
   or b.total_amount*100<>trunc(b.total_amount*100) then return jsonb_build_object('estado','preco_final_necessario');end if;
 total:=(b.total_amount*100)::bigint;
 sinal:=round(total::numeric*0.15)::bigint;
 return jsonb_build_object('estado','previa','modalidade',modalidade,'passageiros',b.people_count,
   'totalCentavos',total,'sinalCentavos',sinal,'saldoCentavos',total-sinal,
   'agendaConfirmada',false,'cobrancaHabilitada',false);
end $$;
revoke all on function public.previa_sinal_modalidade_avulsa(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.previa_sinal_modalidade_avulsa(uuid,uuid) to service_role;
commit;

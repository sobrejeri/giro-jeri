\set ON_ERROR_STOP on
do $$begin
 if current_database()<>'ensaio_previa_comercial_descartavel' then raise exception 'Banco deve ser descartável';end if;
end $$;
alter table public.bookings add column total_amount numeric, add column shared_tour_agenda_operator_id uuid;
create table public.tour_quotes(booking_id uuid,status text,quoted_price numeric);
create table public.parking_reservations(id uuid primary key);
\ir ../proposals/previa_sinal_modalidades.sql
do $$
declare admin uuid:='00000000-0000-4000-8000-000000000002';
 turista uuid:='00000000-0000-4000-8000-000000000005';
 privado uuid:='00000000-0000-4000-8000-000000000010';
 compartilhado uuid:='00000000-0000-4000-8000-000000000011';
 combo uuid:='00000000-0000-4000-8000-000000000012';
 cotacao uuid:='00000000-0000-4000-8000-000000000013';
 estacionamento uuid:='00000000-0000-4000-8000-000000000014';
 p jsonb; n integer;
begin
 insert into public.bookings(id,booking_code,service_type,booking_mode,status_operational,status_commercial,operator_id,
   service_date,service_time,people_count,total_amount,shared_tour_agenda_operator_id,order_group_id)
 values(privado,'SIM-PASSEIO-1','tour','private','new','awaiting_acceptance',admin,current_date+1,'09:00',4,450,null,null),
   (compartilhado,'SIM-PASSEIO-2','tour','shared','new','awaiting_acceptance',null,current_date+1,'09:00',100,450,admin,null),
   (combo,'SIM-COMBO','tour','private','new','awaiting_acceptance',admin,current_date+1,'09:00',4,450,null,combo),
   (cotacao,'SIM-COTACAO','tour','private','new','awaiting_acceptance',admin,current_date+1,'09:00',4,450,null,null);
 insert into public.tour_quotes values(cotacao,'quoted',450);
 insert into public.parking_reservations values(estacionamento);
 if has_function_privilege('authenticated','public.previa_sinal_modalidade_avulsa(uuid,uuid)','execute')
 or public.previa_sinal_modalidade_avulsa(privado,turista)->>'estado' is distinct from 'indisponivel'
 then raise exception 'Prévia fora do acesso Admin';end if;
 p:=public.previa_sinal_modalidade_avulsa(privado,admin);
 if p->>'modalidade' is distinct from 'passeio_privativo' or p->>'sinalCentavos' is distinct from '6750'
 or p->>'saldoCentavos' is distinct from '38250' or p->>'cobrancaHabilitada' is distinct from 'false'
 then raise exception 'Sinal do passeio privativo incorreto';end if;
 foreach n in array array[1,100] loop
   update public.bookings set people_count=n where id=compartilhado;
   p:=public.previa_sinal_modalidade_avulsa(compartilhado,admin);
   if p->>'modalidade' is distinct from 'passeio_compartilhado' or p->>'passageiros' is distinct from n::text
   or p->>'agendaConfirmada' is distinct from 'false'
   then raise exception 'Compartilhado mudou lotação ou confirmou reserva';end if;
 end loop;
 update public.bookings set shared_tour_agenda_operator_id=null where id=compartilhado;
 if public.previa_sinal_modalidade_avulsa(compartilhado,admin)->>'estado' is distinct from 'agenda_requer_conferencia'
 or public.previa_sinal_modalidade_avulsa(combo,admin)->>'estado' is distinct from 'combo_exige_rateio'
 or public.previa_sinal_modalidade_avulsa(cotacao,admin)->>'estado' is distinct from 'cotacao_exige_aceite_e_preco'
 or public.previa_sinal_modalidade_avulsa(estacionamento,admin)->>'estado' is distinct from 'estacionamento_fluxo_proprio'
 then raise exception 'Modalidade sem condição avançou';end if;
 update public.tour_quotes set status='accepted',quoted_price=449 where booking_id=cotacao;
 if public.previa_sinal_modalidade_avulsa(cotacao,admin)->>'estado' is distinct from 'cotacao_exige_aceite_e_preco'
 then raise exception 'Cotação aceita com preço divergente';end if;
 update public.tour_quotes set quoted_price=450 where booking_id=cotacao;
 if public.previa_sinal_modalidade_avulsa(cotacao,admin)->>'estado' is distinct from 'previa'
 or exists(select 1 from public.booking_sinal_plans where booking_id in (privado,compartilhado,cotacao,combo))
 or exists(select 1 from public.payments) then raise exception 'Prévia alterou reserva ou cobrança';end if;
end $$;

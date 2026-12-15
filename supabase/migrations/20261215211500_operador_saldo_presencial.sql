create or replace function public.turiva_controle_sinal(ator uuid,acao text,reserva uuid default null,centavos bigint default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare b public.bookings%rowtype; r public.turiva_revisao_sinal%rowtype; adm boolean; op boolean; item jsonb; lista jsonb='[]'; 
begin
 select user_type='admin',user_type='operator' into adm,op from public.users where id=ator and is_active;
 if acao is null or adm is null or (not adm and acao not in ('pedir','consulta') and not (op and acao in ('listar','receber'))) then return '"negado"'; end if;
 if acao<>'listar' then
 select * into b from public.bookings where id=reserva for update;
 if not found or (not adm and case when op and acao='receber' then b.operator_id is distinct from ator or not exists(select from public.turiva_pix_sinal where booking_id=reserva and not teste and aprovado is not null and not revisao) else b.user_id is distinct from ator end) then return '"negado"'; end if;
 perform 1 from public.booking_sinal_plans where booking_id=reserva for update;
 if not found then return '"comum"'; end if;
 select * into r from public.turiva_revisao_sinal where booking_id=reserva for update;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'codigo',x.booking_code,'data',x.service_date,
 'sinal',s.sinal_centavos,'saldo',coalesce(t.valor,s.saldo_centavos),'recebido',t.recebido_em,'pedido',t.solicitado_em,'decisao',t.decisao,
 'cancelada',x.status_commercial in ('cancelled','expired','refunded') or x.status_operational='cancelled',
 'teste',coalesce(z.teste,false),'concluido',x.status_operational='completed','pendencia',coalesce(z.revisao,false),
 'manual',z.aprovado is not null and not exists(select from public.transfer_fleet_allocations fl where fl.booking_id=x.id) and (z.teste or (x.service_date=(now() at time zone 'America/Fortaleza')::date and x.status_operational in ('assigned','confirmed','en_route','in_progress') and exists(select from public.operational_assignments a where a.booking_id=x.id and nullif(btrim(a.driver_name),'') is not null and nullif(btrim(a.driver_phone),'') is not null and nullif(btrim(a.real_vehicle_text),'') is not null))),
 'iniciado',x.status_operational in ('completed','in_progress') or exists(select from public.operational_assignments a where a.booking_id=x.id and coalesce(a.boarded_at,a.started_at,a.completed_at) is not null),
 'pago',x.total_amount*100=s.total_centavos and (
 exists(select from turiva_sinal_piloto.tentativa_real h join turiva_sinal_piloto.prova_real pr using(tentativa_id) where h.reserva_id=x.id and h.comprador_id=x.user_id and h.valor_centavos=s.sinal_centavos)
 or (z.aprovado is not null and z.mp=s.provider_ref and not z.revisao and x.payment_status='approved')
 or exists(select from public.payments p where p.booking_id=x.id and p.status='approved' and p.amount_gross*100=s.sinal_centavos and p.currency='BRL' and p.gateway_transaction_id=s.provider_ref and p.gateway_name=s.gateway))
 ) order by t.solicitado_em desc nulls last,x.created_at desc),'[]'::jsonb) into lista
 from public.booking_sinal_plans s join public.bookings x on x.id=s.booking_id left join public.turiva_revisao_sinal t on t.booking_id=x.id
 left join public.turiva_pix_sinal z on z.booking_id=x.id
 where case when acao='listar' then adm or (op and x.operator_id=ator and z.teste=false and z.aprovado is not null) else x.id=reserva end;
 if acao='listar' and (adm or op) then return lista; end if;
 item:=lista->0;
 if acao='consulta' then return item; end if;
 if item is null or (item->>'cancelada')::boolean then return '"bloqueado"'; end if;
 if acao='pedir' then
 if r.decisao is not null then return '"decidido"'; end if;
 if b.status_operational='completed' or b.status_commercial in ('expired','refunded') then return '"bloqueado"'; end if;
 insert into public.turiva_revisao_sinal(booking_id,solicitante,solicitado_em) values(reserva,ator,now())
 on conflict(booking_id) do update set solicitante=ator,solicitado_em=now() where turiva_revisao_sinal.solicitado_em is null;
 return '"em_revisao"';
 elsif adm and acao in ('aprovar','recusar') and r.solicitado_em is not null and r.decisao is null then
 if acao='aprovar' then
 if coalesce((item->>'iniciado')::boolean,true) or r.recebido_em is not null or b.status_commercial in ('expired','refunded') or b.completed_at is not null or b.status_operational is null then return '"bloqueado"'; end if;
 update public.bookings set status_commercial='cancelled',status_operational='cancelled',cancelled_at=now(),cancel_reason='Cancelamento aprovado manualmente pelo Admin' where id=reserva;
 end if;
 update public.turiva_revisao_sinal set decisao=acao,revisor=ator,decidido_em=now() where booking_id=reserva;
 return '"registrado"';
 elsif adm and acao in ('embarcar','concluir') and (item->>'manual')::boolean and (item->>'pago')::boolean and b.status_commercial='paid' and (r.solicitado_em is null or r.decisao='recusar') then
 if acao='embarcar' and not (item->>'iniciado')::boolean then
 update public.bookings set status_operational='in_progress' where id=reserva;
 update public.turiva_pix_sinal set embarque_por=ator,embarque_em=now() where booking_id=reserva;
 elsif acao='concluir' and b.status_operational='in_progress' and r.recebido_em is not null and (item->>'teste')::boolean then
 update public.bookings set status_operational='completed',completed_at=now() where id=reserva;
 update public.turiva_pix_sinal set fim_por=ator,fim_em=now() where booking_id=reserva;
 else return '"bloqueado"';end if;
 return '"registrado"';
 elsif (adm or (op and b.operator_id=ator and b.status_operational='in_progress' and b.status_commercial='paid')) and acao='receber' and (item->>'iniciado')::boolean and (item->>'pago')::boolean and centavos=(item->>'saldo')::bigint and (r.solicitado_em is null or r.decisao='recusar') and r.recebido_em is null then
 insert into public.turiva_revisao_sinal(booking_id,recebido_por,recebido_em,valor) values(reserva,ator,now(),centavos)
 on conflict(booking_id) do update set recebido_por=ator,recebido_em=now(),valor=centavos;
 return '"registrado"';
 end if;
 return '"bloqueado"';
end $$;
revoke all on function public.turiva_controle_sinal(uuid,text,uuid,bigint) from public,anon,authenticated;
grant execute on function public.turiva_controle_sinal(uuid,text,uuid,bigint) to service_role;

create function public.turiva_etapas_sinal_operador() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status_operational is not distinct from old.status_operational or new.status_operational not in ('in_progress','completed') then return new; end if;
 if not exists(select from public.turiva_pix_sinal where booking_id=new.id and not teste) then return new;end if;
 if new.status_commercial is distinct from 'paid' or new.payment_status is distinct from 'approved'
 or not exists(select from public.turiva_pix_sinal where booking_id=new.id and aprovado is not null and not revisao)
 or exists(select from public.turiva_revisao_sinal where booking_id=new.id and solicitado_em is not null and decisao is null)
 then raise exception 'sinal_em_revisao';end if;
 if new.status_operational='in_progress' and (old.status_operational not in ('assigned','confirmed','en_route') or not exists(
 select from public.operational_assignments a where a.booking_id=new.id and nullif(btrim(a.driver_name),'') is not null and nullif(btrim(a.driver_phone),'') is not null and nullif(btrim(a.real_vehicle_text),'') is not null))
 then raise exception 'sinal_sem_despacho';end if;
 if new.status_operational='completed' and (old.status_operational is distinct from 'in_progress' or not exists(select from public.turiva_revisao_sinal r join public.booking_sinal_plans s using(booking_id) where r.booking_id=new.id and r.recebido_em is not null and r.valor=s.saldo_centavos))
 then raise exception 'sinal_sem_saldo';end if;
 return new;
end $$;
revoke all on function public.turiva_etapas_sinal_operador() from public,anon,authenticated;
create trigger turiva_etapas_sinal_operador before update of status_operational on public.bookings for each row execute function public.turiva_etapas_sinal_operador();
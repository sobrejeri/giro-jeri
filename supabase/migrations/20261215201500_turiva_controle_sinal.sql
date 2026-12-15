create table public.turiva_revisao_sinal (
 booking_id uuid primary key references public.booking_sinal_plans(booking_id),
 solicitante uuid references public.users(id), solicitado_em timestamptz,
 decisao text check(decisao in ('aprovar','recusar')), revisor uuid references public.users(id), decidido_em timestamptz,
 recebido_por uuid references public.users(id), recebido_em timestamptz, valor bigint check(valor>0)
);
alter table public.turiva_revisao_sinal enable row level security;
revoke all on public.turiva_revisao_sinal from public,anon,authenticated,service_role;
create function public.turiva_controle_sinal(ator uuid,acao text,reserva uuid default null,centavos bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.bookings%rowtype; r public.turiva_revisao_sinal%rowtype; adm boolean; item jsonb; lista jsonb='[]'; 
begin
 select user_type='admin' into adm from public.users where id=ator and is_active;
 if acao is null or adm is null or (not adm and acao not in ('pedir','consulta')) then return '"negado"'; end if;
 if acao<>'listar' then
 select * into b from public.bookings where id=reserva for update;
 if not found or (not adm and b.user_id is distinct from ator) then return '"negado"'; end if;
 perform 1 from public.booking_sinal_plans where booking_id=reserva for update;
 if not found then return '"comum"'; end if;
 select * into r from public.turiva_revisao_sinal where booking_id=reserva for update;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'codigo',x.booking_code,'data',x.service_date,
 'sinal',s.sinal_centavos,'saldo',coalesce(t.valor,s.saldo_centavos),'recebido',t.recebido_em,'pedido',t.solicitado_em,'decisao',t.decisao,
 'cancelada',x.status_commercial in ('cancelled','expired','refunded') or x.status_operational='cancelled',
 'iniciado',x.status_operational in ('completed','in_progress') or exists(select from public.operational_assignments a where a.booking_id=x.id and coalesce(a.boarded_at,a.started_at,a.completed_at) is not null),
 'pago',x.total_amount*100=s.total_centavos and (
 exists(select from turiva_sinal_piloto.tentativa_real h join turiva_sinal_piloto.prova_real pr using(tentativa_id) where h.reserva_id=x.id and h.comprador_id=x.user_id and h.valor_centavos=s.sinal_centavos)
 or exists(select from public.payments p where p.booking_id=x.id and p.status='approved' and p.amount_gross*100=s.sinal_centavos and p.currency='BRL' and p.gateway_transaction_id=s.provider_ref and p.gateway_name=s.gateway))
 ) order by t.solicitado_em desc nulls last,x.created_at desc),'[]'::jsonb) into lista
 from public.booking_sinal_plans s join public.bookings x on x.id=s.booking_id left join public.turiva_revisao_sinal t on t.booking_id=x.id
 where (acao='listar' and adm) or x.id=reserva;
 if acao='listar' and adm then return lista; end if;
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
 elsif adm and acao='receber' and (item->>'iniciado')::boolean and (item->>'pago')::boolean and centavos=(item->>'saldo')::bigint and (r.solicitado_em is null or r.decisao='recusar') and r.recebido_em is null then
 insert into public.turiva_revisao_sinal(booking_id,recebido_por,recebido_em,valor) values(reserva,ator,now(),centavos)
 on conflict(booking_id) do update set recebido_por=ator,recebido_em=now(),valor=centavos;
 return '"registrado"';
 end if;
 return '"bloqueado"';
end $$;
revoke all on function public.turiva_controle_sinal(uuid,text,uuid,bigint) from public,anon,authenticated;
grant execute on function public.turiva_controle_sinal(uuid,text,uuid,bigint) to service_role;
create table public.turiva_pix_sinal(
 booking_id uuid primary key references public.bookings(id), tentativa uuid unique not null default gen_random_uuid(),
 criado timestamptz not null default now(), vence timestamptz not null, mp text unique, codigo text, aprovado timestamptz,
 revisao boolean not null default false, teste boolean not null default false,
 embarque_por uuid references public.users(id), embarque_em timestamptz, fim_por uuid references public.users(id), fim_em timestamptz
);
alter table public.turiva_pix_sinal enable row level security;
revoke all on public.turiva_pix_sinal from public,anon,authenticated,service_role;
grant select on public.turiva_pix_sinal to service_role;
create table public.turiva_escolha_pagamento(booking_id uuid primary key references public.bookings(id) on delete cascade, modo text check(modo in ('integral','sinal')) not null);
alter table public.turiva_escolha_pagamento enable row level security;
revoke all on public.turiva_escolha_pagamento from public,anon,authenticated,service_role;
create function public.turiva_pix_preparar(bid uuid, comprador uuid, modo text, esperado bigint default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare b public.bookings%rowtype; v public.turiva_pix_sinal%rowtype; total bigint; entrada bigint; limite timestamptz;
 piloto boolean:=bid='11b69274-ccc8-484a-ab0a-ae2cb636585e'; escolha text;
begin
 select * into b from public.bookings where id=bid and user_id=comprador for update;
 if not found or modo not in ('consulta','integral','sinal') then return null;end if;
 select e.modo into escolha from public.turiva_escolha_pagamento e where booking_id=bid;
 if modo='integral' then
  if piloto or escolha='sinal' or exists(select from public.booking_sinal_plans where booking_id=bid) then return null;end if;
  insert into public.turiva_escolha_pagamento values(bid,'integral') on conflict do nothing;
  return '{"integral":true}';
 end if;
 total:=round(b.total_amount*100);entrada:=(total*15+50)/100;
 select * into v from public.turiva_pix_sinal where booking_id=bid for update;
 if found then
  if esperado is not null and esperado<>total then return null; end if;
  if not exists(select from public.booking_sinal_plans where booking_id=bid and total_centavos=total and sinal_centavos=entrada) then return null;end if;
  return jsonb_build_object('total',total,'sinal',entrada,'saldo',total-entrada,'selecionado',true,'teste',piloto,
  'estado',case when b.status_commercial in ('cancelled','expired','refunded') then 'encerrada'
   when b.status_commercial not in ('awaiting_payment','paid') then 'revisao' when v.revisao then 'revisao' when v.aprovado is not null then 'aprovado'
   when v.vence<=now() then 'expirado' when exists(select from public.turiva_revisao_sinal where booking_id=bid and solicitado_em is not null and decisao is null) then 'revisao'
   when v.mp is not null then 'pendente' else 'gerando' end,
   'codigo',v.codigo,'vence',v.vence,'mp',v.mp,'tentativa',v.tentativa);
 end if;
 limite:=least(now()+interval '30 minutes',b.payment_deadline_at,b.service_datetime at time zone 'America/Fortaleza');
 if escolha is not null or b.status_commercial is distinct from 'awaiting_payment' or b.payment_status is distinct from 'pending'
  or b.status_operational not in ('new','confirmed','assigned','awaiting_dispatch') or b.order_group_id is not null
  or b.service_type not in ('tour','transfer') or b.shared_tour_agenda_only is true or b.cancelled_at is not null
  or total is null or entrada<100 or limite<now()+interval '2 minutes'
  or (piloto and (total<>667 or b.booking_code<>'HML-SINAL-PUB0004' or b.operator_id is not null))
  or (not piloto and (b.booking_code like 'HML-%' or (b.operator_id is null and not exists(select from public.booking_legs where booking_id=bid and operator_id is not null))))
  or (exists(select from public.booking_legs where booking_id=bid) and not public.booking_all_legs_accepted(bid))
  or exists(select from public.transfer_fleet_allocations where booking_id=bid and (released_at is not null or hold_expires_at<=now()))
  or exists(select from public.payments where booking_id=bid)
  or exists(select from public.booking_sinal_plans where booking_id=bid) then return null;end if;
 if modo='sinal' then
  if esperado is distinct from total then return null;end if;
  insert into public.turiva_escolha_pagamento values(bid,'sinal');
  insert into public.turiva_pix_sinal(booking_id,vence,teste) values(bid,limite,piloto) returning * into v;
  insert into public.booking_sinal_plans(booking_id,confirmed_by,provider_ref,presencial_momento,total_centavos,sinal_centavos,saldo_centavos,taxa_bps,antecedencia_min)
  values(bid,comprador,'turiva-sinal:'||v.tentativa,'embarque',total,entrada,total-entrada,1500,0);
  update public.bookings set payment_model='deposit' where id=bid;
 end if;
 return jsonb_build_object('total',total,'sinal',entrada,'saldo',total-entrada,'teste',piloto,'selecionado',modo='sinal','estado',case when modo='sinal' then 'emitir' else 'oferta' end,'vence',limite,'tentativa',v.tentativa);
end $$;
create function public.turiva_pix_gravar(tid uuid, pagamento text, pix text default null, aprovado_em timestamptz default null, valor bigint default null)
returns text language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare v public.turiva_pix_sinal%rowtype; b public.bookings%rowtype; s public.booking_sinal_plans%rowtype;
begin
 if pagamento is null or pagamento!~'^[1-9][0-9]{0,19}$' then return 'invalido';end if;
 select * into b from public.bookings where id=(select booking_id from public.turiva_pix_sinal where tentativa=tid) for update;
 if not found then return 'invalido';end if;
 select * into v from public.turiva_pix_sinal where tentativa=tid for update;
 select * into strict s from public.booking_sinal_plans where booking_id=b.id;
 if v.mp is not null and v.mp<>pagamento then return 'invalido';end if;
 if v.aprovado is not null then return 'aprovado';end if;
 if v.revisao then return 'revisao';end if;
 update public.turiva_pix_sinal set mp=pagamento,codigo=coalesce(pix,codigo) where tentativa=tid;
 if aprovado_em is null then return 'pendente';end if;
 if aprovado_em<v.criado-interval '5 seconds' or aprovado_em>=v.vence or valor is distinct from s.sinal_centavos
 or b.payment_model is distinct from 'deposit' or b.total_amount*100 is distinct from s.total_centavos
 or b.status_commercial is distinct from 'awaiting_payment' or b.status_operational='cancelled' or b.cancelled_at is not null
 or exists(select from public.payments where booking_id=b.id)
 or exists(select from public.transfer_fleet_allocations where booking_id=b.id and (released_at is not null or hold_expires_at<=now()))
 or (exists(select from public.booking_legs where booking_id=b.id) and not public.booking_all_legs_accepted(b.id))
 then update public.turiva_pix_sinal set revisao=true where tentativa=tid;return 'revisao';end if;

 update public.booking_sinal_plans set provider_ref=pagamento where booking_id=b.id;
 update public.turiva_pix_sinal set aprovado=aprovado_em,codigo=null where tentativa=tid;
 update public.bookings set status_commercial='paid',payment_status='approved',
 status_operational=case when not v.teste and status_operational='new' then 'awaiting_dispatch'::public.status_operational else status_operational end where id=b.id;
 return 'aprovado';
end $$;
revoke all on function public.turiva_pix_preparar(uuid,uuid,text,bigint),public.turiva_pix_gravar(uuid,text,text,timestamptz,bigint) from public,anon,authenticated;
grant execute on function public.turiva_pix_preparar(uuid,uuid,text,bigint),public.turiva_pix_gravar(uuid,text,text,timestamptz,bigint) to service_role;
create or replace function public.turiva_controle_sinal(ator uuid,acao text,reserva uuid default null,centavos bigint default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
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
 'teste',coalesce(z.teste,false),'concluido',x.status_operational='completed','pendencia',coalesce(z.revisao,false),
 'manual',z.aprovado is not null and not exists(select from public.transfer_fleet_allocations fl where fl.booking_id=x.id) and (z.teste or (x.service_date=(now() at time zone 'America/Fortaleza')::date and x.status_operational in ('assigned','confirmed','en_route','in_progress') and exists(select from public.operational_assignments a where a.booking_id=x.id and a.assigned_driver_user_id is not null))),
 'iniciado',x.status_operational in ('completed','in_progress') or exists(select from public.operational_assignments a where a.booking_id=x.id and coalesce(a.boarded_at,a.started_at,a.completed_at) is not null),
 'pago',x.total_amount*100=s.total_centavos and (
 exists(select from turiva_sinal_piloto.tentativa_real h join turiva_sinal_piloto.prova_real pr using(tentativa_id) where h.reserva_id=x.id and h.comprador_id=x.user_id and h.valor_centavos=s.sinal_centavos)
 or (z.aprovado is not null and z.mp=s.provider_ref and not z.revisao and x.payment_status='approved')
 or exists(select from public.payments p where p.booking_id=x.id and p.status='approved' and p.amount_gross*100=s.sinal_centavos and p.currency='BRL' and p.gateway_transaction_id=s.provider_ref and p.gateway_name=s.gateway))
 ) order by t.solicitado_em desc nulls last,x.created_at desc),'[]'::jsonb) into lista
 from public.booking_sinal_plans s join public.bookings x on x.id=s.booking_id left join public.turiva_revisao_sinal t on t.booking_id=x.id
 left join public.turiva_pix_sinal z on z.booking_id=x.id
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
 elsif adm and acao in ('embarcar','concluir') and (item->>'manual')::boolean and (item->>'pago')::boolean and b.status_commercial='paid' and (r.solicitado_em is null or r.decisao='recusar') then
 if acao='embarcar' and not (item->>'iniciado')::boolean then
 update public.bookings set status_operational='in_progress' where id=reserva;
 update public.turiva_pix_sinal set embarque_por=ator,embarque_em=now() where booking_id=reserva;
 elsif acao='concluir' and b.status_operational='in_progress' and r.recebido_em is not null and (item->>'teste')::boolean then
 update public.bookings set status_operational='completed',completed_at=now() where id=reserva;
 update public.turiva_pix_sinal set fim_por=ator,fim_em=now() where booking_id=reserva;
 else return '"bloqueado"';end if;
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
create function public.turiva_pix_alerta(tid uuid,pagamento text) returns void language sql security definer set search_path='' as $$
 update public.turiva_pix_sinal set revisao=true where tentativa=tid and mp=pagamento
$$;
revoke all on function public.turiva_pix_alerta(uuid,text) from public,anon,authenticated;
grant execute on function public.turiva_pix_alerta(uuid,text) to service_role;
create function public.turiva_isolar_pix_teste() returns trigger language plpgsql set search_path='' as $$
begin
 if new.booking_id='11b69274-ccc8-484a-ab0a-ae2cb636585e' then raise exception 'Reserva isolada sem motorista';end if;
 return new;
end $$;
create trigger turiva_isolar_pix_teste before insert or update of booking_id on public.operational_assignments for each row execute function public.turiva_isolar_pix_teste();
create trigger turiva_isolar_pix_teste before insert or update of booking_id on public.transfer_fleet_allocations for each row execute function public.turiva_isolar_pix_teste();

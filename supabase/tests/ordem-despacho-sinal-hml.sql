\set ON_ERROR_STOP on
-- Roda somente no mesmo banco fictício do ensaio de cancelamento.
do $guard$
begin
 if current_database()<>'ensaio_cancelamento_descartavel' then raise exception 'Fora do ensaio descartável'; end if;
end $guard$;
create extension if not exists btree_gist;
create schema ensaio_despacho;
create table ensaio_despacho.frota(
 motorista integer primary key,
 ativo boolean not null
);
create table ensaio_despacho.veiculos(
 veiculo integer primary key,
 ativo boolean not null,
 capacidade integer not null check(capacidade>0)
);
create table ensaio_despacho.plano(
 reserva uuid primary key references public.booking_sinal_plans(booking_id),
 tipo text not null check (tipo='transfer_privativo'),
 total integer not null check(total>0),
 sinal integer not null check(sinal>0 and sinal<total),
 pago integer,
 confirmado boolean not null,
 passageiros integer not null check(passageiros>0),
 agenda_snapshot_ate timestamptz not null,
 -- Intervalo já calculado na agenda da fixture, incluindo deslocamento e tolêrancia.
 periodo tstzrange not null check(not isempty(periodo) and not lower_inf(periodo) and not upper_inf(periodo) and lower_inc(periodo) and not upper_inc(periodo))
);
create table ensaio_despacho.ordens(
 id bigint generated always as identity primary key,
 reserva uuid not null unique references ensaio_despacho.plano(reserva),
 motorista integer not null references ensaio_despacho.frota(motorista),
 veiculo integer not null references ensaio_despacho.veiculos(veiculo),
 periodo tstzrange not null,
 sinal_pago integer not null,
 saldo_presencial integer not null,
 criado_por uuid not null references public.users(id),
 criado_em timestamptz not null,
 exclude using gist (motorista with =, periodo with &&),
 exclude using gist (veiculo with =, periodo with &&)
);
create function ensaio_despacho.gerar_ordem(p_reserva uuid,p_admin uuid,p_motorista integer,p_veiculo integer,p_agora timestamptz)
returns jsonb language plpgsql set search_path='' as $ordem$
declare plano ensaio_despacho.plano%rowtype; ordem ensaio_despacho.ordens%rowtype;
begin
  -- O relógio passa por parâmetro SÓ para controlar tempo no ensaio.
  -- A trava da reserva é a mesma usada pelo registro do pedido de cancelamento.
  perform 1 from public.bookings b join public.users u on u.id=p_admin
    and u.user_type='admin' and u.is_active
    where b.id=p_reserva and b.status_operational not in ('cancelled','completed')
    and b.status_commercial='paid'
    for update of b;
  if not found then return jsonb_build_object('estado','indisponivel'); end if;
  if exists(select 1 from public.solicitacoes_cancelamento_sinal s where s.booking_id=p_reserva)
    then return jsonb_build_object('estado','cancelamento_em_revisao'); end if;
  select * into ordem from ensaio_despacho.ordens o where o.reserva=p_reserva;
  if found and (ordem.motorista<>p_motorista or ordem.veiculo<>p_veiculo or p_motorista is null or p_veiculo is null)
    then return jsonb_build_object('estado','ordem_ja_emitida'); end if;
  if not found then
    select * into plano from ensaio_despacho.plano p where p.reserva=p_reserva for update;
    if not found or not plano.confirmado or plano.pago is distinct from plano.sinal or p_agora is null
      or p_agora>=plano.agenda_snapshot_ate or p_agora>=lower(plano.periodo)
      then return jsonb_build_object('estado','indisponivel'); end if;
    perform 1 from ensaio_despacho.frota m where m.motorista=p_motorista and m.ativo for share;
    if not found then return jsonb_build_object('estado','motorista_indisponivel'); end if;
    perform 1 from ensaio_despacho.veiculos v where v.veiculo=p_veiculo and v.ativo and v.capacidade>=plano.passageiros for share;
    if not found then return jsonb_build_object('estado','veiculo_indisponivel'); end if;
    begin
      insert into ensaio_despacho.ordens(reserva,motorista,veiculo,periodo,sinal_pago,saldo_presencial,criado_por,criado_em)
      values(p_reserva,p_motorista,p_veiculo,plano.periodo,plano.sinal,plano.total-plano.sinal,p_admin,p_agora)
      returning * into ordem;
    exception when exclusion_violation or deadlock_detected then
      return jsonb_build_object('estado','agenda_conflitante');
    end;
  end if;
  return jsonb_build_object('estado','ordem_simulada','id',ordem.id,
    'sinalPagoCentavos',ordem.sinal_pago,'saldoPresencialCentavos',ordem.saldo_presencial,'mensagemEnviada',false);
end $ordem$;

insert into ensaio_despacho.frota values (1,true),(2,true),(3,false);
insert into ensaio_despacho.veiculos values (1,true,4),(2,true,4),(3,true,1),(4,false,6);
insert into public.bookings(id,user_id,status_operational,status_commercial)
 select ('30000000-0000-4000-8000-00000000000'||i)::uuid,'10000000-0000-4000-8000-000000000001','new','paid' from generate_series(1,7) i;
update public.bookings set status_operational='completed' where id='30000000-0000-4000-8000-000000000007';
insert into public.booking_sinal_plans select id from public.bookings where id::text like '30000000-%';
insert into ensaio_despacho.plano
 select b.id,'transfer_privativo',667,100,
        case when b.id::text like '%6' then 99 else 100 end, true,3,
        case when b.id::text like '%5' then '2020-01-01 10:00Z'::timestamptz else '2020-01-01 11:00Z'::timestamptz end,
        case when b.id::text like '%3' then '[2020-01-01 12:30Z,2020-01-01 13:30Z)'::tstzrange
             else '[2020-01-01 11:30Z,2020-01-01 12:30Z)'::tstzrange end
 from public.bookings b where b.id::text like '30000000-%';
select public.solicitar_cancelamento_sinal_hml('30000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001');
do $tests$
declare a uuid:='10000000-0000-4000-8000-000000000003';
  um uuid:='30000000-0000-4000-8000-000000000001';
  dois uuid:='30000000-0000-4000-8000-000000000002';
  tres uuid:='30000000-0000-4000-8000-000000000003';
  agora timestamptz:='2020-01-01 10:00Z';
  primeira jsonb;
begin
 if ensaio_despacho.gerar_ordem(um,'10000000-0000-4000-8000-000000000001',1,1,agora)->>'estado' is distinct from 'indisponivel'
 or ensaio_despacho.gerar_ordem(um,a,3,1,agora)->>'estado' is distinct from 'motorista_indisponivel'
 or ensaio_despacho.gerar_ordem(um,a,1,3,agora)->>'estado' is distinct from 'veiculo_indisponivel'
 or ensaio_despacho.gerar_ordem(um,a,1,4,agora)->>'estado' is distinct from 'veiculo_indisponivel'
 or ensaio_despacho.gerar_ordem('30000000-0000-4000-8000-000000000004',a,1,1,agora)->>'estado' is distinct from 'cancelamento_em_revisao'
 or ensaio_despacho.gerar_ordem('30000000-0000-4000-8000-000000000005',a,1,1,agora)->>'estado' is distinct from 'indisponivel'
 or ensaio_despacho.gerar_ordem('30000000-0000-4000-8000-000000000006',a,1,1,agora)->>'estado' is distinct from 'indisponivel'
 or ensaio_despacho.gerar_ordem('30000000-0000-4000-8000-000000000007',a,1,1,agora)->>'estado' is distinct from 'indisponivel'
 then raise exception 'Falhou a proteção pré-despacho'; end if;
 primeira:=ensaio_despacho.gerar_ordem(um,a,1,1,agora);
 if primeira->>'estado' is distinct from 'ordem_simulada'
 or primeira->>'sinalPagoCentavos' is distinct from '100' or primeira->>'saldoPresencialCentavos' is distinct from '567'
 or primeira->>'mensagemEnviada' is distinct from 'false'
 or primeira is distinct from ensaio_despacho.gerar_ordem(um,a,1,1,agora)
 or ensaio_despacho.gerar_ordem(um,a,2,2,agora)->>'estado' is distinct from 'ordem_ja_emitida'
 or ensaio_despacho.gerar_ordem(dois,a,1,2,agora)->>'estado' is distinct from 'agenda_conflitante'
 or ensaio_despacho.gerar_ordem(dois,a,2,1,agora)->>'estado' is distinct from 'agenda_conflitante'
 or ensaio_despacho.gerar_ordem(tres,a,1,1,agora)->>'estado' is distinct from 'ordem_simulada'
 then raise exception 'Falhou regra da ordem ou conflito de agenda'; end if;
 if (select count(*) from ensaio_despacho.ordens where criado_por=a and criado_em=agora)<>2
 or not exists(select 1 from public.bookings where id=um and status_operational='new' and status_commercial='paid')
 then raise exception 'Mudou reserva original ou não auditou ordem'; end if;
end $tests$;

-- Reservas separadas para a interação pelo navegador, no mesmo banco descartável.
insert into public.bookings(id,user_id,status_operational,status_commercial)
 select ('30000000-0000-4000-8000-00000000000'||i)::uuid,'10000000-0000-4000-8000-000000000001','new','paid' from generate_series(8,9) i;
insert into public.booking_sinal_plans select id from public.bookings where id::text in
 ('30000000-0000-4000-8000-000000000008','30000000-0000-4000-8000-000000000009');
insert into ensaio_despacho.plano
 select b.booking_id,'transfer_privativo',667,100,100,true,3,'2020-01-01 12:00Z',
 '[2020-01-01 14:00Z,2020-01-01 15:00Z)'::tstzrange
 from public.booking_sinal_plans b where b.booking_id::text in ('30000000-0000-4000-8000-000000000008','30000000-0000-4000-8000-000000000009');

-- Eventos manuais no ensaio: não confirmam o saldo presencial nem alteram a reserva.
create table ensaio_despacho.execucao(
 ordem bigint not null references ensaio_despacho.ordens(id),
 etapa text not null check(etapa in ('embarque','conclusao')),
 confirmado_por uuid not null references public.users(id),
 confirmado_em timestamptz not null,
 primary key(ordem,etapa)
);
create function ensaio_despacho.registrar_execucao(p_reserva uuid,p_ator uuid,p_etapa text,p_observado boolean,p_agora timestamptz)
returns jsonb language plpgsql set search_path='' as $execucao$
declare v_id bigint; v_embarque timestamptz; v_conclusao timestamptz; v_periodo tstzrange;
begin
 if p_observado is distinct from true or p_agora is null or p_etapa is null or p_etapa not in ('embarque','conclusao')
 then return jsonb_build_object('estado','indisponivel'); end if;
 -- Trava a mesma reserva usada pelo pedido de cancelamento.
 perform 1 from public.bookings b join public.users u on u.id=p_ator and u.is_active and u.user_type='admin'
 where b.id=p_reserva and b.status_operational not in ('cancelled','completed') and b.status_commercial='paid' for update of b;
 if not found then return jsonb_build_object('estado','indisponivel'); end if;
 if exists(select 1 from public.solicitacoes_cancelamento_sinal where booking_id=p_reserva)
 then return jsonb_build_object('estado','cancelamento_em_revisao'); end if;
 select id,periodo into v_id,v_periodo from ensaio_despacho.ordens where reserva=p_reserva for update;
 if not found then return jsonb_build_object('estado','indisponivel'); end if;
 select max(confirmado_em) filter(where etapa='embarque'), max(confirmado_em) filter(where etapa='conclusao')
 into v_embarque,v_conclusao from ensaio_despacho.execucao where ordem=v_id;
 if p_etapa='conclusao' and (v_embarque is null or p_agora<v_embarque)
 then return jsonb_build_object('estado','embarque_necessario'); end if;
 if p_etapa='embarque' and v_embarque is null and not (p_agora <@ v_periodo)
 then return jsonb_build_object('estado','fora_da_janela'); end if;
 insert into ensaio_despacho.execucao values (v_id,p_etapa,p_ator,p_agora) on conflict(ordem,etapa) do nothing;
 return jsonb_build_object('estado','registrado','etapa',p_etapa,'saldoConfirmado',false,'mensagemEnviada',false);
end $execucao$;
do $tests$
declare a uuid:='10000000-0000-4000-8000-000000000003'; b uuid:='30000000-0000-4000-8000-000000000003';
begin
 if ensaio_despacho.registrar_execucao(b,a,'conclusao',true,'2020-01-01 12:31Z')->>'estado' is distinct from 'embarque_necessario'
 or ensaio_despacho.registrar_execucao(b,a,'embarque',true,'2020-01-01 12:10Z')->>'estado' is distinct from 'fora_da_janela'
 or ensaio_despacho.registrar_execucao(b,a,'embarque',false,'2020-01-01 12:31Z')->>'estado' is distinct from 'indisponivel'
 or ensaio_despacho.registrar_execucao(b,'10000000-0000-4000-8000-000000000001','embarque',true,'2020-01-01 12:31Z')->>'estado' is distinct from 'indisponivel'
 or ensaio_despacho.registrar_execucao('30000000-0000-4000-8000-000000000004',a,'embarque',true,'2020-01-01 12:31Z')->>'estado' is distinct from 'cancelamento_em_revisao'
 then raise exception 'Falhou trava antes da execução'; end if;
 if ensaio_despacho.registrar_execucao(b,a,'embarque',true,'2020-01-01 12:31Z')->>'estado' is distinct from 'registrado'
 or ensaio_despacho.registrar_execucao(b,a,'embarque',true,'2020-01-01 12:33Z')->>'estado' is distinct from 'registrado'
 or ensaio_despacho.registrar_execucao(b,a,'conclusao',true,'2020-01-01 12:50Z')->>'estado' is distinct from 'registrado'
 then raise exception 'Fluxo manual não avançou em ordem'; end if;
 if (select count(*) from ensaio_despacho.execucao where confirmado_por=a)<>2
 or not exists(select 1 from ensaio_despacho.execucao where etapa='embarque' and confirmado_em='2020-01-01 12:31Z')
 or not exists(select 1 from public.bookings where id=b and status_commercial='paid' and status_operational='new')
 then raise exception 'Execução perdeu trilha ou alterou estado comercial'; end if;
end $tests$;

create table ensaio_despacho.recebimentos_presenciais(
 ordem bigint primary key references ensaio_despacho.ordens(id),
 conferido_por uuid not null references public.users(id),
 conferido_em timestamptz not null,
 valor_centavos integer not null check(valor_centavos>0)
);
create function ensaio_despacho.registrar_presencial(p_reserva uuid,p_ator uuid,p_valor integer,p_conferido boolean,p_agora timestamptz)
returns jsonb language plpgsql set search_path='' as $presencial$
declare o ensaio_despacho.ordens%rowtype; v_evento ensaio_despacho.recebimentos_presenciais%rowtype;
begin
 if p_conferido is distinct from true or p_agora is null then return jsonb_build_object('estado','indisponivel'); end if;
 perform 1 from public.bookings b join public.users u on u.id=p_ator and u.is_active and u.user_type='admin'
 where b.id=p_reserva and b.status_operational not in ('cancelled','completed') and b.status_commercial='paid' for update of b;
 if not found then return jsonb_build_object('estado','indisponivel'); end if;
 if exists(select 1 from public.solicitacoes_cancelamento_sinal where booking_id=p_reserva)
 then return jsonb_build_object('estado','cancelamento_em_revisao'); end if;
 select * into o from ensaio_despacho.ordens where reserva=p_reserva for update;
 if not found or p_valor is distinct from o.saldo_presencial
 then return jsonb_build_object('estado','valor_ou_ordem_invalido'); end if;
 if not exists(select 1 from ensaio_despacho.execucao where ordem=o.id and etapa='embarque' and confirmado_em<=p_agora)
 then return jsonb_build_object('estado','embarque_necessario'); end if;
 insert into ensaio_despacho.recebimentos_presenciais values(o.id,p_ator,p_agora,o.saldo_presencial) on conflict(ordem) do nothing;
 select * into strict v_evento from ensaio_despacho.recebimentos_presenciais where ordem=o.id;
 return jsonb_build_object('estado','confirmado_presencial','valorCentavos',v_evento.valor_centavos,
     'conferidoEm',v_evento.conferido_em,'gatewayAlterado',false);
end $presencial$;
do $recebimento$
declare a uuid:='10000000-0000-4000-8000-000000000003'; b uuid:='30000000-0000-4000-8000-000000000003';
 r jsonb; repeticao jsonb;
begin
 if (select count(*) from ensaio_despacho.recebimentos_presenciais)<>0
 or ensaio_despacho.registrar_presencial('30000000-0000-4000-8000-000000000001',a,567,true,'2020-01-01 12:33Z')->>'estado' is distinct from 'embarque_necessario'
 or ensaio_despacho.registrar_presencial(b,a,667,true,'2020-01-01 12:33Z')->>'estado' is distinct from 'valor_ou_ordem_invalido'
 or ensaio_despacho.registrar_presencial(b,a,567,false,'2020-01-01 12:33Z')->>'estado' is distinct from 'indisponivel'
 or ensaio_despacho.registrar_presencial(b,'10000000-0000-4000-8000-000000000002',567,true,'2020-01-01 12:33Z')->>'estado' is distinct from 'indisponivel'
 then raise exception 'registro presencial indevido'; end if;
 r:=ensaio_despacho.registrar_presencial(b,a,567,true,'2020-01-01 12:33Z');
 repeticao:=ensaio_despacho.registrar_presencial(b,a,567,true,'2020-01-01 12:34Z');
 if r is distinct from repeticao or r->>'estado' is distinct from 'confirmado_presencial'
 or r->>'valorCentavos' is distinct from '567' or r->>'gatewayAlterado' is distinct from 'false'
 or not exists(select 1 from ensaio_despacho.recebimentos_presenciais where conferido_por=a and conferido_em='2020-01-01 12:33Z')
 or not exists(select 1 from ensaio_despacho.plano where reserva=b and pago=100)
 then raise exception 'recebimento duplicado ou misturado ao sinal online'; end if;
end $recebimento$;

-- Thin RPC for the authorized API. Loaded only by this disposable SQL test.
create function public.registrar_saldo_presencial_sinal_hml(p_reserva uuid,p_ator uuid,p_valor integer,p_conferido boolean)
returns jsonb language sql volatile security definer set search_path='' as $rpc$
 select ensaio_despacho.registrar_presencial(p_reserva,p_ator,p_valor,p_conferido,clock_timestamp());
$rpc$;
revoke all on function public.registrar_saldo_presencial_sinal_hml(uuid,uuid,integer,boolean) from public,anon,authenticated,service_role;
grant execute on function public.registrar_saldo_presencial_sinal_hml(uuid,uuid,integer,boolean) to service_role;
do $$
begin
 if has_function_privilege('authenticated','public.registrar_saldo_presencial_sinal_hml(uuid,uuid,integer,boolean)','execute')
 or has_table_privilege('service_role','ensaio_despacho.recebimentos_presenciais','insert')
 or not has_function_privilege('service_role','public.registrar_saldo_presencial_sinal_hml(uuid,uuid,integer,boolean)','execute')
 then raise exception 'Escopo incorreto do registro presencial'; end if;
end $$;

-- RPCs do banco descartável: horário fixo para os cenários fictícios, não para publicação.
create function public.gerar_ordem_sinal_hml(p_reserva uuid,p_ator uuid,p_motorista integer,p_veiculo integer)
returns jsonb language sql volatile security definer set search_path='' as $$
 select ensaio_despacho.gerar_ordem(p_reserva,p_ator,p_motorista,p_veiculo,'2020-01-01 10:00Z');
$$;
create function public.registrar_execucao_sinal_hml(p_reserva uuid,p_ator uuid,p_etapa text,p_observado boolean)
returns jsonb language sql volatile security definer set search_path='' as $$
 select ensaio_despacho.registrar_execucao(p_reserva,p_ator,p_etapa,p_observado,
 case p_etapa when 'embarque' then '2020-01-01 14:05Z'::timestamptz when 'conclusao' then '2020-01-01 14:50Z'::timestamptz end);
$$;
create function public.ler_ordem_sinal_hml(p_reserva uuid,p_ator uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select case when not exists(select 1 from public.users u where u.id=p_ator and u.user_type='admin' and u.is_active)
   or not exists(select 1 from ensaio_despacho.plano p where p.reserva=p_reserva)
  then jsonb_build_object('estado','indisponivel')
  else coalesce((select jsonb_build_object('estado','ordem_simulada','id',o.id,'sinalPagoCentavos',o.sinal_pago,
    'saldoPresencialCentavos',o.saldo_presencial,'mensagemEnviada',false,
    'saldoPresencialRegistrado',exists(select 1 from ensaio_despacho.recebimentos_presenciais s where s.ordem=o.id),
    'execucao',case when exists(select 1 from ensaio_despacho.execucao e where e.ordem=o.id and e.etapa='conclusao') then 'concluido'
                    when exists(select 1 from ensaio_despacho.execucao e where e.ordem=o.id and e.etapa='embarque') then 'em_andamento'
                    else 'aguarda_embarque' end)
  from ensaio_despacho.ordens o where o.reserva=p_reserva),jsonb_build_object('estado','sem_ordem')) end;
$$;
revoke all on function public.gerar_ordem_sinal_hml(uuid,uuid,integer,integer),public.registrar_execucao_sinal_hml(uuid,uuid,text,boolean),public.ler_ordem_sinal_hml(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.gerar_ordem_sinal_hml(uuid,uuid,integer,integer),public.registrar_execucao_sinal_hml(uuid,uuid,text,boolean),public.ler_ordem_sinal_hml(uuid,uuid) to service_role;

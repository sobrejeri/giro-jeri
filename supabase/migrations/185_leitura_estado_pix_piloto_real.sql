-- Leituras específicas do piloto. Nenhuma alteração ao pedido legado.
begin;
create function public.ler_vinculo_pix_piloto_real(p_reserva uuid,p_pagamento text)
returns jsonb language sql stable security definer set search_path='' as $$
  select pg_catalog.jsonb_build_object('reserva_id',t.reserva_id,'tentativa_id',t.tentativa_id,
    'pagamento_id',r.pagamento_id,'valor_centavos',t.valor_centavos,'vence_em',t.vence_em)
  from turiva_sinal_piloto.tentativa_real t
  join turiva_sinal_piloto.referencia_real r using(tentativa_id)
  where t.reserva_id=p_reserva and r.pagamento_id=p_pagamento;
$$;
create function public.ler_estado_pix_piloto_real(p_reserva uuid,p_ator uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce((
    select pg_catalog.jsonb_build_object('estado',case
      when p.tentativa_id is not null then 'sinal_real_confirmado'
      when r.tentativa_id is not null then 'pix_privado_gerado'
      when t.tentativa_id is not null then 'em_revisao' else 'aguardando_emissao' end,
      'sinalCentavos',100,'saldoPresencialCentavos',567,'cobrancaPublica',false)
    from turiva_sinal_piloto.escopo e
    join public.users u on u.id=p_ator and u.is_active
      and ((u.id=e.admin_id and u.user_type='admin') or (u.id=e.comprador_id and u.user_type='tourist'))
    join public.bookings b on b.id=e.booking_id and b.user_id=e.comprador_id and b.booking_code ~ '^HML-SINAL-[A-Z0-9]{6,24}$'
    left join turiva_sinal_piloto.tentativa_real t on t.reserva_id=e.booking_id
    left join turiva_sinal_piloto.referencia_real r using(tentativa_id)
    left join turiva_sinal_piloto.prova_real p using(tentativa_id)
    where e.booking_id=p_reserva and e.ativo and e.expira_em>statement_timestamp()
  ),pg_catalog.jsonb_build_object('estado','indisponivel'));
$$;
revoke all on function public.ler_vinculo_pix_piloto_real(uuid,text),public.ler_estado_pix_piloto_real(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.ler_vinculo_pix_piloto_real(uuid,text),public.ler_estado_pix_piloto_real(uuid,uuid) to service_role;
create function public.ler_referencia_pix_piloto_titular(p_reserva uuid,p_titular uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select pg_catalog.jsonb_build_object('reserva_id',t.reserva_id,'tentativa_id',t.tentativa_id,
    'pagamento_id',r.pagamento_id,'vence_em',t.vence_em)
  from turiva_sinal_piloto.tentativa_real t
  join turiva_sinal_piloto.escopo e on e.booking_id=t.reserva_id and e.comprador_id=t.comprador_id and e.ativo
  join public.users u on u.id=e.comprador_id and u.user_type='tourist' and u.is_active
  join turiva_sinal_piloto.referencia_real r using(tentativa_id)
  left join turiva_sinal_piloto.prova_real p using(tentativa_id)
  where t.reserva_id=p_reserva and t.comprador_id=p_titular and t.vence_em>statement_timestamp()
    and e.expira_em>statement_timestamp() and p.tentativa_id is null;
$$;
revoke all on function public.ler_referencia_pix_piloto_titular(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.ler_referencia_pix_piloto_titular(uuid,uuid) to service_role;
commit;

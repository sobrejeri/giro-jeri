-- Leitura pontual de um Pix já conciliado; não reabre o piloto nem escreve.
begin;
create function public.pix_privado_ja_conciliado_para_diagnostico(p_reserva uuid,p_pagamento text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from turiva_sinal_piloto.escopo e
    join turiva_sinal_piloto.tentativa_real t on t.reserva_id=e.booking_id and t.comprador_id=e.comprador_id and t.admin_id=e.admin_id
    join turiva_sinal_piloto.referencia_real r using(tentativa_id)
    join turiva_sinal_piloto.prova_real p using(tentativa_id)
    join public.bookings b on b.id=e.booking_id and b.user_id=e.comprador_id and b.booking_code ~ '^HML-SINAL-[A-Z0-9]{6,24}$'
    where e.unico and e.booking_id=p_reserva and r.pagamento_id=p_pagamento
      and t.valor_centavos=100 and p.aprovado_em between t.criado_em and t.vence_em
      and t.encerrada_sem_cobranca_em is null
  );
$$;
revoke all on function public.pix_privado_ja_conciliado_para_diagnostico(uuid,text) from public,anon,authenticated;
grant execute on function public.pix_privado_ja_conciliado_para_diagnostico(uuid,text) to service_role;
commit;

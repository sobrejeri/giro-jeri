-- Não executa pesquisa ou cobrança. O servidor pode encerrar somente depois
-- de consultar a conta correta e verificar ausência da referência no provedor.
begin;
alter table turiva_sinal_piloto.tentativa_real
  add column encerrada_sem_cobranca_em timestamptz,
  add constraint pix_real_fim_verificado_depois_da_validade
    check (encerrada_sem_cobranca_em is null or encerrada_sem_cobranca_em >= vence_em + interval '5 minutes');
-- A autorização continua sendo uma por vez; o histórico anterior jamais é apagado.
alter table turiva_sinal_piloto.tentativa_real drop constraint tentativa_real_pkey;
create unique index tentativa_real_uma_aberta_idx on turiva_sinal_piloto.tentativa_real(unico)
  where encerrada_sem_cobranca_em is null;

create function public.encerrar_sinal_real_privado_sem_cobranca(
 p_reserva uuid,p_tentativa uuid,p_verificado_em timestamptz
) returns boolean language plpgsql security definer set search_path=''
as $$
declare t turiva_sinal_piloto.tentativa_real%rowtype;
begin
  if p_verificado_em is null or p_verificado_em>clock_timestamp()
    or p_verificado_em<clock_timestamp()-interval '1 minute' then return false; end if;
  select * into t from turiva_sinal_piloto.tentativa_real
    where tentativa_id=p_tentativa and reserva_id=p_reserva for update;
  if not found or t.encerrada_sem_cobranca_em is not null
    or p_verificado_em<t.vence_em+interval '5 minutes'
    or exists(select 1 from turiva_sinal_piloto.referencia_real r where r.tentativa_id=p_tentativa)
    or exists(select 1 from public.payments b where b.booking_id=p_reserva)
    then return false; end if;
  update turiva_sinal_piloto.tentativa_real set encerrada_sem_cobranca_em=p_verificado_em
    where tentativa_id=p_tentativa;
  update turiva_sinal_piloto.escopo set ativo=false
    where booking_id=p_reserva and comprador_id=t.comprador_id and admin_id=t.admin_id;
  return true;
end $$;
revoke all on function public.encerrar_sinal_real_privado_sem_cobranca(uuid,uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.encerrar_sinal_real_privado_sem_cobranca(uuid,uuid,timestamptz) to service_role;

-- Serializa associação tardia com encerramento. Se houver referência antes,
-- não há encerramento. Se já encerrou, qualquer comprovante vai para revisão.
create or replace function public.vincular_sinal_real_privado(p_reserva uuid,p_tentativa uuid,p_pagamento text,p_vence timestamptz)
returns boolean language plpgsql security definer set search_path=''
as $$
begin
  if p_pagamento is null or p_pagamento !~ '^[0-9]{1,32}$' then return false; end if;
  perform t.tentativa_id from turiva_sinal_piloto.tentativa_real t
    where t.tentativa_id=p_tentativa and t.reserva_id=p_reserva and t.vence_em=p_vence
      and t.encerrada_sem_cobranca_em is null and t.vence_em>clock_timestamp()
    for update;
  if not found then return false; end if;
  insert into turiva_sinal_piloto.referencia_real(tentativa_id,pagamento_id)
    values(p_tentativa,p_pagamento) on conflict do nothing;
  return exists(select 1 from turiva_sinal_piloto.referencia_real r
    where r.tentativa_id=p_tentativa and r.pagamento_id=p_pagamento);
end $$;
commit;

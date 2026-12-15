-- Apenas proposta. Não conectar o webhook ou instalar em produção neste ensaio.
begin;
create table turiva_sinal_comercial.tentativa (
 reserva uuid primary key references public.booking_sinal_plans(booking_id),
 pagamento_mp text not null unique check(pagamento_mp~'^[1-9][0-9]{0,19}$'),
 recebedor_mp text not null check(recebedor_mp~'^[1-9][0-9]{0,19}$'),
 referencia text not null unique check(referencia~'^turiva-sinal:[0-9a-f-]{36}$'),
 live_mode boolean not null,
 metodo text not null check(metodo in ('pix','credito_1x')),
 valor_centavos bigint not null check(valor_centavos>0),
 criado_em timestamptz not null,
 limite_pgto_em timestamptz not null check(limite_pgto_em>criado_em)
);
alter table turiva_sinal_comercial.tentativa enable row level security;
revoke all on turiva_sinal_comercial.tentativa from public,anon,authenticated,service_role;

-- Somente o backend confiável lê a tentativa já vinculada pelo emissor.
create function public.ler_tentativa_sinal_comercial(p_pagamento text)
returns jsonb language sql stable security definer set search_path='' as $$
 select to_jsonb(t) from turiva_sinal_comercial.tentativa t where t.pagamento_mp=p_pagamento
$$;
-- O chamador interno precisa ter conferido o GET do Mercado Pago, não os dados
-- do webhook. Esta rotina não atualiza reservas, agenda ou pagamentos legados.
create function public.registrar_prova_sinal_comercial(p_pagamento text,p_recebedor text,p_referencia text,
 p_live_mode boolean,p_metodo text,p_valor bigint,p_aprovado timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t turiva_sinal_comercial.tentativa%rowtype; b public.bookings%rowtype;
 p public.booking_sinal_plans%rowtype; n int;
begin
 select * into t from turiva_sinal_comercial.tentativa where pagamento_mp=p_pagamento for update;
 if not found then return jsonb_build_object('estado','fora_de_escopo');end if;
 if t.recebedor_mp is distinct from p_recebedor or t.referencia is distinct from p_referencia
    or t.live_mode is distinct from p_live_mode or t.metodo is distinct from p_metodo
    or t.valor_centavos is distinct from p_valor or p_aprovado is null
    or p_aprovado<t.criado_em or p_aprovado>=t.limite_pgto_em or p_aprovado>clock_timestamp()
 then return jsonb_build_object('estado','revisao');end if;
 select * into b from public.bookings where id=t.reserva for update;
 if not found or b.booking_code is null or b.booking_code like 'HML-%'
   or b.service_type is distinct from 'transfer' or b.booking_mode is distinct from 'private'
   or b.order_group_id is not null or b.status_operational is distinct from 'new'
   or b.status_commercial is distinct from 'awaiting_payment' or b.payment_status is distinct from 'pending'
   or exists(select 1 from public.payments where booking_id=t.reserva)
   or exists(select 1 from public.operational_assignments where booking_id=t.reserva)
   or exists(select 1 from turiva_sinal_piloto.tentativa_real where reserva_id=t.reserva)
   or exists(select 1 from turiva_sinal_piloto.escopo where booking_id=t.reserva)
   or exists(select 1 from turiva_sinal_piloto.referencia_real where pagamento_id=p_pagamento)
 then return jsonb_build_object('estado','revisao');end if;
 select * into p from public.booking_sinal_plans where booking_id=t.reserva
  and currency='BRL' and gateway='mercado_pago' and taxa_bps=1500 and max_parcelas=1
  and sinal_centavos=p_valor and saldo_centavos>0 and total_centavos=sinal_centavos+saldo_centavos
  and created_at<=t.criado_em for update;
 if not found then return jsonb_build_object('estado','revisao');end if;
 insert into turiva_sinal_comercial.prova_confirmada(reserva,pagamento_mp,valor_centavos,moeda,aprovado_em,conciliado_em)
 values(t.reserva,p_pagamento,p_valor,'BRL',p_aprovado,clock_timestamp()) on conflict do nothing;
 get diagnostics n = row_count;
 if n=1 then return jsonb_build_object('estado','confirmado');end if;
 if exists(select 1 from turiva_sinal_comercial.prova_confirmada c where c.reserva=t.reserva
   and c.pagamento_mp=p_pagamento and c.aprovado_em=p_aprovado and c.valor_centavos=p_valor)
 then return jsonb_build_object('estado','ja_confirmado');end if;
 return jsonb_build_object('estado','revisao');
end $$;
revoke all on function public.ler_tentativa_sinal_comercial(text) from public,anon,authenticated,service_role;
revoke all on function public.registrar_prova_sinal_comercial(text,text,text,boolean,text,bigint,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.ler_tentativa_sinal_comercial(text) to service_role;
grant execute on function public.registrar_prova_sinal_comercial(text,text,text,boolean,text,bigint,timestamptz) to service_role;
commit;

-- Correções da revisão geral. Pode ser colado e rodado mais de uma vez.
--   1. Reserva feita pelo carrinho também paga o sinal (cada serviço, o seu).
--   2. Pix do sinal que venceu sem pagamento: a reserva volta a oferecer um novo.
--   3. Fechar cotação pelo WhatsApp volta a gerar o código da reserva.
--   4. Estacionamento: a retirada pelo PIN do cliente dava erro sempre.

-- 1 ─ Só a trava de grupo sai; o resto da função fica como está no banco.
do $patch$
declare d text;
begin
  select pg_get_functiondef('public.turiva_pix_preparar(uuid,uuid,text,bigint)'::regprocedure) into d;
  if position('or b.order_group_id is not null' in d) > 0 then
    execute replace(d, 'or b.order_group_id is not null', '');
  end if;
end $patch$;

-- 2 ─ Guarda a tentativa vencida e libera a reserva para gerar outro Pix. Quem
-- chama (a API) já conferiu no Mercado Pago que a cobrança foi encerrada sem
-- nenhum valor recebido.
create table if not exists public.turiva_pix_sinal_vencidos(
  tentativa uuid primary key, booking_id uuid not null references public.bookings(id) on delete cascade,
  mp text, criado timestamptz not null, vence timestamptz not null, encerrado timestamptz not null default now()
);
alter table public.turiva_pix_sinal_vencidos enable row level security;
revoke all on public.turiva_pix_sinal_vencidos from public, anon, authenticated, service_role;
grant select on public.turiva_pix_sinal_vencidos to service_role;

create or replace function public.turiva_pix_renovar(tid uuid, pagamento text)
returns boolean language plpgsql security definer
-- Mexer na reserva dispara regras antigas que procuram as tabelas em "public".
set search_path = pg_catalog, public, pg_temp as $$
declare b public.bookings%rowtype; v public.turiva_pix_sinal%rowtype;
begin
  select * into b from public.bookings
   where id = (select booking_id from public.turiva_pix_sinal where tentativa = tid) for update;
  if not found then return false; end if;
  select * into v from public.turiva_pix_sinal where tentativa = tid for update;
  if v.aprovado is not null or v.teste or v.mp is distinct from pagamento or v.embarque_em is not null
    or b.status_commercial is distinct from 'awaiting_payment' or b.payment_status is distinct from 'pending' or b.cancelled_at is not null
    or exists(select from public.turiva_revisao_sinal where booking_id = b.id)
    or exists(select from public.turiva_sinais_externos where booking_id = b.id)
  then return false; end if;
  insert into public.turiva_pix_sinal_vencidos(tentativa, booking_id, mp, criado, vence)
  values (v.tentativa, b.id, v.mp, v.criado, v.vence) on conflict do nothing;
  delete from public.turiva_pix_sinal where tentativa = tid;
  delete from public.booking_sinal_plans where booking_id = b.id;
  delete from public.turiva_escolha_pagamento where booking_id = b.id and modo = 'sinal';
  update public.bookings set payment_model = 'full' where id = b.id;
  return true;
end $$;
revoke all on function public.turiva_pix_renovar(uuid, text) from public, anon, authenticated;
grant execute on function public.turiva_pix_renovar(uuid, text) to service_role;

-- 3 ─ A última versão da função voltou a rodar sem enxergar bookings_seq.
alter function public.turiva_fechar_cotacao_whatsapp(uuid, text, uuid, uuid, bigint, bigint, text, jsonb, jsonb)
  set search_path to pg_catalog, public, pg_temp;

-- 4 ─ "w" era ao mesmo tempo a variável e o apelido da tabela, e o banco recusava.
do $patch$
declare d text;
begin
  if to_regprocedure('public.parking_consume_withdrawal(uuid,text[],uuid)') is null then return; end if;
  d := pg_get_functiondef('public.parking_consume_withdrawal(uuid,text[],uuid)'::regprocedure);
  if position('#variable_conflict' in d) = 0 then
    execute replace(d, E'AS $function$\n', E'AS $function$\n#variable_conflict use_column\n');
  end if;
end $patch$;

notify pgrst, 'reload schema';

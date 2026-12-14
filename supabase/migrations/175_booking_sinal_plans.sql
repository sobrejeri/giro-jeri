-- Snapshot interno para futura cobrança de sinal (sem mudar checkout/legado).
begin;
create table public.booking_sinal_plans (
  booking_id uuid primary key references public.bookings(id) on delete restrict,
  confirmed_by uuid not null references public.users(id) on delete restrict,
  provider_ref text not null check (char_length(btrim(provider_ref)) between 1 and 128),
  presencial_momento text not null check (presencial_momento in ('embarque','entrada','saida','inicio')),
  total_centavos bigint not null check (total_centavos between 2 and 9007199254740991),
  sinal_centavos bigint not null check (sinal_centavos > 0),
  saldo_centavos bigint not null check (saldo_centavos > 0),
  taxa_bps integer not null check (taxa_bps between 1 and 9999),
  antecedencia_min integer not null check (antecedencia_min between 0 and 129600),
  max_parcelas integer not null default 1 check (max_parcelas between 1 and 12),
  gateway text not null default 'mercado_pago' check (gateway = 'mercado_pago'),
  currency text not null default 'BRL' check (currency = 'BRL'),
  created_at timestamptz not null default now(),
  check (sinal_centavos < total_centavos and saldo_centavos = total_centavos - sinal_centavos),
  -- Este lote só congela reservas avulsas. Rateio de combos vai em etapa própria.
  check (sinal_centavos = round((total_centavos::numeric * taxa_bps) / 10000))
);
alter table public.booking_sinal_plans enable row level security;
revoke all on table public.booking_sinal_plans from public, anon, authenticated, service_role;
grant select, insert on table public.booking_sinal_plans to service_role;
comment on table public.booking_sinal_plans is 'Plano de sinal congelado para reservas avulsas; sem efeito no checkout enquanto a integração estiver desligada. Aplicação não pode editar ou apagar.';
commit;

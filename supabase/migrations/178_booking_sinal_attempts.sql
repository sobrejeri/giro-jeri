-- Registro de emissão em homologação, separado dos pagamentos legados.
-- Não usar em produção: enquanto não houver conciliação, um resultado incerto
-- não libera a criação de outra tentativa para a mesma reserva.
begin;
alter table public.booking_sinal_plans add constraint booking_sinal_plans_booking_valor_unique unique (booking_id,sinal_centavos);
create table public.booking_sinal_attempts (
  id uuid primary key,
  booking_id uuid not null unique references public.booking_sinal_plans(booking_id) on delete restrict,
  metodo text not null check (metodo in ('pix','credit_card')),
  valor_centavos bigint not null check (valor_centavos between 1 and 9007199254740991),
  moeda text not null default 'BRL' check (moeda='BRL'),
  gateway text not null default 'mercado_pago' check (gateway='mercado_pago'),
  ambiente text not null default 'homologacao' check (ambiente='homologacao'),
  created_at timestamptz not null default now(),
  foreign key (booking_id,valor_centavos) references public.booking_sinal_plans(booking_id,sinal_centavos) on delete restrict
);
alter table public.booking_sinal_attempts enable row level security;
revoke all on table public.booking_sinal_attempts from public,anon,authenticated,service_role;
grant insert,select on table public.booking_sinal_attempts to service_role;
commit;

-- Guarda transitória: enquanto o checkout novo não estiver pronto, nenhuma
-- inserção na tabela legada pode apontar para uma reserva com plano de sinal.
begin;
create function public.guard_booking_sinal_legacy_payment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Mesmo cadeado de linha usado na confirmação do plano: serializa confirmação
  -- com a criação do pagamento legado para esta reserva.
  perform 1 from public.bookings where id = new.booking_id for key share;
  if exists (select 1 from public.booking_sinal_plans where booking_id = new.booking_id) then
    raise exception 'Reserva com sinal não admite pagamento legado' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function public.guard_booking_sinal_legacy_payment() from public, anon, authenticated;
create trigger guard_booking_sinal_legacy_payment
  before insert or update of booking_id on public.payments for each row
  execute function public.guard_booking_sinal_legacy_payment();
commit;

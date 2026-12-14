-- Fundação da confirmação do sinal, ainda NÃO ligada às rotas.
-- Não chamar no ambiente real antes de impedir o checkout legado para um plano criado.
begin;
create function public.confirmar_booking_sinal_plan(
  p_booking_id uuid, p_admin_id uuid, p_prestador_ref text, p_momento text,
  p_total_visto_centavos bigint, p_taxa_bps integer, p_antecedencia_min integer, p_max_parcelas integer
) returns public.booking_sinal_plans
language plpgsql security invoker set search_path = ''
as $$
declare
  r public.bookings%rowtype;
  plano public.booking_sinal_plans%rowtype;
  total bigint;
  sinal bigint;
begin
  if not exists(select 1 from public.users where id = p_admin_id and user_type = 'admin' and is_active is true) then
    raise exception 'Confirmação restrita ao Admin ativo' using errcode='42501';
  end if;
  select * into r from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Reserva não encontrada' using errcode='22023'; end if;
  if coalesce(r.service_type::text, '') not in ('tour','transfer') or r.order_group_id is not null then
    raise exception 'Confirmação disponível somente para passeios e transfers avulsos' using errcode='22023';
  end if;
  select * into plano from public.booking_sinal_plans where booking_id = p_booking_id;
  if found then
    if row(plano.confirmed_by, plano.provider_ref, plano.presencial_momento, plano.total_centavos,
           plano.taxa_bps, plano.antecedencia_min, plano.max_parcelas)
       is not distinct from row(p_admin_id, btrim(p_prestador_ref), p_momento, p_total_visto_centavos,
                                p_taxa_bps, p_antecedencia_min, p_max_parcelas) then return plano; end if;
    raise exception 'Já existe um plano de sinal diferente; não foi sobrescrito' using errcode='23505';
  end if;
  if r.status_commercial is distinct from 'awaiting_acceptance' or exists(
    select 1 from public.payments where booking_id = p_booking_id
  ) then
    raise exception 'Reserva não está disponível para um novo plano de sinal' using errcode='22023';
  end if;
  if r.total_amount is null or r.total_amount * 100 <> trunc(r.total_amount * 100) or
     r.total_amount * 100 not between 2 and 9007199254740991 then
    raise exception 'Preço final inválido' using errcode='22023';
  end if;
  total := (r.total_amount * 100)::bigint;
  if total is distinct from p_total_visto_centavos then
    raise exception 'Preço mudou; reveja a reserva antes de confirmar' using errcode='22023';
  end if;
  sinal := round(total::numeric * p_taxa_bps / 10000)::bigint;
  insert into public.booking_sinal_plans(booking_id,confirmed_by,provider_ref,presencial_momento,total_centavos,
    sinal_centavos,saldo_centavos,taxa_bps,antecedencia_min,max_parcelas)
  values(p_booking_id,p_admin_id,btrim(p_prestador_ref),p_momento,total,sinal,total-sinal,
    p_taxa_bps,p_antecedencia_min,p_max_parcelas)
  returning * into plano;
  return plano;
end $$;
revoke all on function public.confirmar_booking_sinal_plan(uuid,uuid,text,text,bigint,integer,integer,integer)
  from public, anon, authenticated;
grant execute on function public.confirmar_booking_sinal_plan(uuid,uuid,text,text,bigint,integer,integer,integer)
  to service_role;
commit;

-- Executar apenas no ambiente de teste com a reserva 0004 nova e sem cobrança ativa.
begin;
do $$ declare bid uuid:='11b69274-ccc8-484a-ab0a-ae2cb636585e';u uuid;v jsonb;t uuid;begin
select user_id into strict u from public.bookings where id=bid;
v:=public.turiva_pix_preparar(bid,u,'sinal',667);
if v->>'estado' is distinct from 'emitir' then raise exception 'preparar %',v;end if;
t:=(v->>'tentativa')::uuid;
if public.turiva_pix_preparar(bid,u,'integral') is not null then raise exception 'integral';end if;
if public.turiva_pix_gravar(t,'999999999991234','teste')<>'pendente' then raise exception 'pix';end if;
if public.turiva_pix_gravar(t,'999999999991234',null,now(),100)<>'aprovado' then raise exception 'aprovar';end if;
if public.turiva_pix_gravar(t,'999999999991234',null,now(),100)<>'aprovado' then raise exception 'repeticao';end if;
end $$;
do $$ declare a uuid; b uuid:='11b69274-ccc8-484a-ab0a-ae2cb636585e'; k text;begin
select id into strict a from public.users where user_type='admin' and is_active limit 1;
if public.turiva_controle_sinal(a,'receber',b,567)<>'"bloqueado"'::jsonb then raise exception 'antecipado';end if;
foreach k in array array['embarcar','receber','concluir'] loop
if public.turiva_controle_sinal(a,k,b,567) is distinct from '"registrado"'::jsonb then raise exception 'falhou %',k;end if;
end loop;
if exists(select from operational_assignments where booking_id=b) or not exists(select from bookings where id=b and status_operational='completed') then raise exception 'execucao';end if;
end $$;
rollback;
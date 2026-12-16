BEGIN;
ALTER TABLE public.booking_sinal_plans DROP CONSTRAINT booking_sinal_plans_gateway_check,
 ADD CONSTRAINT booking_sinal_plans_gateway_check CHECK (gateway IN ('mercado_pago','externo'));
CREATE TABLE public.turiva_sinais_externos (
 booking_id uuid PRIMARY KEY REFERENCES public.booking_sinal_plans(booking_id),
 meio text NOT NULL CHECK (meio IN ('pix_externo','cartao_externo_1x')),
 preparado_por uuid NOT NULL REFERENCES public.users(id), preparado_em timestamptz NOT NULL DEFAULT now(),
 confirmado_por uuid REFERENCES public.users(id), confirmado_em timestamptz, referencia text,
 UNIQUE (meio,referencia),
 CHECK ((confirmado_por IS NULL) = (confirmado_em IS NULL) AND (confirmado_em IS NULL) = (referencia IS NULL))
);
ALTER TABLE public.turiva_sinais_externos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.turiva_sinais_externos FROM public, anon, authenticated, service_role;

-- O agrupamento de cotação pode ser instalado antes ou depois deste lote.
-- Duas cotações agrupadas não são elegíveis ao sinal avulso, em nenhum trecho.
CREATE FUNCTION public.turiva_cotacao_transfer_agrupada(bid uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path='' AS $group_guard$
DECLARE agrupada boolean;
BEGIN
 IF pg_catalog.to_regclass('public.turiva_transfer_quote_group_legs') IS NULL THEN RETURN false; END IF;
 EXECUTE 'SELECT EXISTS(SELECT FROM public.transfer_quotes q JOIN public.turiva_transfer_quote_group_legs l ON l.quote_id=q.id WHERE q.booking_id=$1)' INTO agrupada USING bid;
 RETURN agrupada;
END $group_guard$;
REVOKE ALL ON FUNCTION public.turiva_cotacao_transfer_agrupada(uuid) FROM public,anon,authenticated,service_role;

CREATE FUNCTION public.turiva_sinal_externo_elegivel(b public.bookings, ator uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(b.booking_mode='private' AND b.service_type IN ('tour','transfer')
  AND b.operator_id=ator AND b.order_group_id IS NULL AND b.shared_tour_agenda_only IS NOT TRUE
  AND b.status_commercial='awaiting_payment' AND b.payment_status='pending'
  AND b.status_operational IN ('new','confirmed','assigned','awaiting_dispatch')
  AND b.cancelled_at IS NULL AND b.booking_code NOT LIKE 'HML-%'
  AND b.service_datetime AT TIME ZONE 'America/Fortaleza'>now()
  AND (b.payment_deadline_at IS NULL OR b.payment_deadline_at>now())
  AND (b.acceptance_expires_at IS NULL OR b.acceptance_expires_at>now())
  AND round(b.total_amount*15)>=100 AND round(b.total_amount*100)<=9007199254740991
  AND NOT EXISTS(SELECT FROM public.booking_legs l WHERE l.booking_id=b.id)
  AND NOT public.turiva_cotacao_transfer_agrupada(b.id)
  AND NOT EXISTS(SELECT FROM public.transfer_fleet_allocations f WHERE f.booking_id=b.id)
  AND ((b.service_type='tour' AND EXISTS(SELECT FROM public.tour_quotes q WHERE q.booking_id=b.id AND q.user_id=b.user_id AND q.quoted_by_user_id=ator AND q.status='accepted' AND q.quoted_price=b.total_amount))
    OR (b.service_type='transfer' AND EXISTS(SELECT FROM public.transfer_quotes q WHERE q.booking_id=b.id AND q.user_id=b.user_id AND q.quoted_by_user_id=ator AND q.status='accepted' AND q.quoted_price=b.total_amount AND position('Ida e volta (mesmos passageiros, veículos e adicionais). Volta:' in coalesce(q.special_notes,''))=0))),false)
$$;
REVOKE ALL ON FUNCTION public.turiva_sinal_externo_elegivel(public.bookings,uuid) FROM public,anon,authenticated,service_role;

CREATE FUNCTION public.turiva_sinal_externo(p_ator uuid,p_acao text,p_reserva uuid DEFAULT null,p_meio text DEFAULT null,p_valor_centavos bigint DEFAULT null,p_referencia text DEFAULT null,p_conferido boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE b public.bookings; a boolean; s public.booking_sinal_plans; e public.turiva_sinais_externos; v_total bigint; v_sinal bigint; v_ref text; lista jsonb; v_novo boolean:=false;
BEGIN
 SELECT user_type='admin' INTO a FROM public.users WHERE id=p_ator AND is_active FOR SHARE;
 IF a IS NULL OR p_acao IS NULL OR (NOT a AND p_acao <> 'consulta') THEN RETURN '{"estado":"indisponivel"}'; END IF;
 IF p_acao='listar' THEN
  SELECT coalesce(jsonb_agg(j ORDER BY data DESC),'[]'::jsonb) INTO lista FROM (
   SELECT x.created_at AS data,jsonb_build_object('id',x.id,'codigo',x.booking_code,'total',round(x.total_amount*100),'sinal',round(x.total_amount*15),'saldo',round(x.total_amount*100)-round(x.total_amount*15),'meio',y.meio,'estado',CASE WHEN x.cancelled_at IS NOT NULL OR x.status_commercial IN ('cancelled','expired','refunded') THEN 'bloqueado' WHEN y.confirmado_em IS NOT NULL THEN 'confirmado' WHEN y.booking_id IS NOT NULL THEN 'pendente' ELSE 'elegivel' END) j
   FROM public.bookings x LEFT JOIN public.turiva_sinais_externos y ON y.booking_id=x.id
   WHERE y.booking_id IS NOT NULL OR (public.turiva_sinal_externo_elegivel(x,p_ator)
    AND NOT EXISTS(SELECT FROM public.turiva_escolha_pagamento m WHERE m.booking_id=x.id)
    AND NOT EXISTS(SELECT FROM public.payments m WHERE m.booking_id=x.id)
    AND NOT EXISTS(SELECT FROM public.turiva_pix_sinal m WHERE m.booking_id=x.id)
    AND NOT EXISTS(SELECT FROM public.booking_sinal_plans m WHERE m.booking_id=x.id))
   ORDER BY x.created_at DESC,x.id LIMIT 100) q;
  RETURN jsonb_build_object('lista',lista);
 END IF;
 SELECT * INTO b FROM public.bookings WHERE id=p_reserva FOR UPDATE;
 IF NOT FOUND OR (NOT a AND b.user_id IS DISTINCT FROM p_ator) THEN RETURN '{"estado":"indisponivel"}'; END IF;
 SELECT * INTO e FROM public.turiva_sinais_externos WHERE booking_id=b.id;
 SELECT * INTO s FROM public.booking_sinal_plans WHERE booking_id=b.id;
 IF p_acao='preparar' AND e.booking_id IS NOT NULL AND p_conferido IS NOT TRUE THEN RETURN '{"estado":"bloqueado"}'; END IF;
 IF p_acao='preparar' AND e.booking_id IS NULL THEN
  IF p_conferido IS NOT TRUE OR p_meio IS NULL OR p_meio NOT IN ('pix_externo','cartao_externo_1x')
   OR NOT public.turiva_sinal_externo_elegivel(b,p_ator)
   OR s.booking_id IS NOT NULL OR EXISTS(SELECT FROM public.turiva_escolha_pagamento WHERE booking_id=b.id)
   OR EXISTS(SELECT FROM public.turiva_pix_sinal WHERE booking_id=b.id)
   OR EXISTS(SELECT FROM public.payments WHERE booking_id=b.id)
  THEN RETURN '{"estado":"bloqueado"}'; END IF;
  IF b.service_type='tour' THEN
   PERFORM 1 FROM public.tour_quotes WHERE booking_id=b.id AND user_id=b.user_id AND quoted_by_user_id=p_ator AND status='accepted' AND quoted_price=b.total_amount FOR SHARE;
  ELSE
   PERFORM 1 FROM public.transfer_quotes WHERE booking_id=b.id AND user_id=b.user_id AND quoted_by_user_id=p_ator AND status='accepted' AND quoted_price=b.total_amount AND position('Ida e volta (mesmos passageiros, veículos e adicionais). Volta:' in coalesce(special_notes,''))=0 FOR SHARE;
  END IF;
  IF NOT FOUND THEN RETURN '{"estado":"bloqueado"}'; END IF;
  v_total:=round(b.total_amount*100); v_sinal:=round(b.total_amount*15);
  INSERT INTO public.turiva_escolha_pagamento VALUES(b.id,'sinal');
  INSERT INTO public.booking_sinal_plans(booking_id,confirmed_by,provider_ref,presencial_momento,total_centavos,sinal_centavos,saldo_centavos,taxa_bps,antecedencia_min,gateway)
   VALUES(b.id,p_ator,'externo:'||b.id,'embarque',v_total,v_sinal,v_total-v_sinal,1500,0,'externo') RETURNING * INTO s;
  INSERT INTO public.turiva_sinais_externos(booking_id,meio,preparado_por) VALUES(b.id,p_meio,p_ator) RETURNING * INTO e;
  UPDATE public.bookings SET payment_model='deposit' WHERE id=b.id;
 ELSIF p_acao='confirmar' THEN
  v_ref:=upper(btrim(p_referencia));
  IF e.booking_id IS NULL OR p_conferido IS NOT TRUE OR p_meio IS DISTINCT FROM e.meio
   OR p_valor_centavos IS DISTINCT FROM s.sinal_centavos OR v_ref IS NULL 
   OR NOT ((e.meio='pix_externo' AND v_ref ~ '^E[A-Z0-9]{31}$') OR (e.meio='cartao_externo_1x' AND v_ref ~ '^NSU:[0-9]{6,12}$'))
  THEN RETURN '{"estado":"bloqueado"}'; END IF;
  IF e.confirmado_em IS NOT NULL THEN
   IF e.referencia IS DISTINCT FROM v_ref THEN RETURN '{"estado":"bloqueado"}'; END IF;
  ELSE
   IF NOT public.turiva_sinal_externo_elegivel(b,e.preparado_por)
    OR NOT EXISTS(SELECT FROM public.users WHERE id=e.preparado_por AND user_type='admin' AND is_active)
    OR b.payment_model IS DISTINCT FROM 'deposit' OR b.total_amount*100 IS DISTINCT FROM s.total_centavos
    OR EXISTS(SELECT FROM public.turiva_revisao_sinal WHERE booking_id=b.id AND solicitado_em IS NOT NULL AND decisao IS NULL)
    OR EXISTS(SELECT FROM public.payments WHERE booking_id=b.id)
   THEN RETURN '{"estado":"bloqueado"}'; END IF;
   BEGIN
    UPDATE public.turiva_sinais_externos SET referencia=v_ref,confirmado_por=p_ator,confirmado_em=now() WHERE booking_id=b.id RETURNING * INTO e;
   EXCEPTION WHEN unique_violation THEN RETURN '{"estado":"bloqueado"}';
   END;
   v_novo:=true;
   UPDATE public.bookings SET status_commercial='paid',payment_status='approved',
    status_operational=CASE WHEN status_operational='new' THEN 'awaiting_dispatch'::public.status_operational ELSE status_operational END WHERE id=b.id;
  END IF;
 ELSIF p_acao='preparar' AND p_meio IS DISTINCT FROM e.meio THEN RETURN '{"estado":"bloqueado"}';
 ELSIF p_acao NOT IN ('consulta','preparar') THEN RETURN '{"estado":"indisponivel"}';
 END IF;
 IF e.booking_id IS NULL THEN RETURN '{"estado":"indisponivel"}'; END IF;
 RETURN jsonb_build_object('estado',CASE WHEN b.cancelled_at IS NOT NULL OR b.status_commercial IN ('cancelled','expired','refunded') THEN 'bloqueado' WHEN e.confirmado_em IS NOT NULL THEN 'confirmado' ELSE 'pendente' END,
  'id',b.id,'codigo',b.booking_code,'total',s.total_centavos,'sinal',s.sinal_centavos,'saldo',s.saldo_centavos,'meio',e.meio,'novo',v_novo);
END $$;
REVOKE ALL ON FUNCTION public.turiva_sinal_externo(uuid,text,uuid,text,bigint,text,boolean) FROM public,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.turiva_sinal_externo(uuid,text,uuid,text,bigint,text,boolean) TO service_role;
create or replace function public.turiva_controle_sinal(ator uuid,acao text,reserva uuid default null,centavos bigint default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare b public.bookings%rowtype; r public.turiva_revisao_sinal%rowtype; adm boolean; op boolean; item jsonb; lista jsonb='[]'; 
begin
 select user_type='admin',user_type='operator' into adm,op from public.users where id=ator and is_active;
 if acao is null or adm is null or (not adm and acao not in ('pedir','consulta') and not (op and acao in ('listar','receber'))) then return '"negado"'; end if;
 if acao<>'listar' then
 select * into b from public.bookings where id=reserva for update;
 if not found or (not adm and case when op and acao='receber' then b.operator_id is distinct from ator or not exists(select from public.turiva_pix_sinal where booking_id=reserva and not teste and aprovado is not null and not revisao) else b.user_id is distinct from ator end) then return '"negado"'; end if;
 perform 1 from public.booking_sinal_plans where booking_id=reserva for update;
 if not found then return '"comum"'; end if;
 select * into r from public.turiva_revisao_sinal where booking_id=reserva for update;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'codigo',x.booking_code,'data',x.service_date,
 'sinal',s.sinal_centavos,'saldo',coalesce(t.valor,s.saldo_centavos),'recebido',t.recebido_em,'pedido',t.solicitado_em,'decisao',t.decisao,
 'cancelada',x.status_commercial in ('cancelled','expired','refunded') or x.status_operational='cancelled',
 'teste',coalesce(z.teste,false),'concluido',x.status_operational='completed','pendencia',coalesce(z.revisao,false),
 'manual',z.aprovado is not null and not exists(select from public.transfer_fleet_allocations fl where fl.booking_id=x.id) and (z.teste or (x.service_date=(now() at time zone 'America/Fortaleza')::date and x.status_operational in ('assigned','confirmed','en_route','in_progress') and exists(select from public.operational_assignments a where a.booking_id=x.id and nullif(btrim(a.driver_name),'') is not null and nullif(btrim(a.driver_phone),'') is not null and nullif(btrim(a.real_vehicle_text),'') is not null))),
 'iniciado',x.status_operational in ('completed','in_progress') or exists(select from public.operational_assignments a where a.booking_id=x.id and coalesce(a.boarded_at,a.started_at,a.completed_at) is not null),
 'pago',x.total_amount*100=s.total_centavos and (
 exists(select from turiva_sinal_piloto.tentativa_real h join turiva_sinal_piloto.prova_real pr using(tentativa_id) where h.reserva_id=x.id and h.comprador_id=x.user_id and h.valor_centavos=s.sinal_centavos)
 or (s.gateway='externo' and x.payment_status='approved' and exists(select from public.turiva_sinais_externos e where e.booking_id=x.id and e.confirmado_em is not null))
 or (z.aprovado is not null and z.mp=s.provider_ref and not z.revisao and x.payment_status='approved')
 or exists(select from public.payments p where p.booking_id=x.id and p.status='approved' and p.amount_gross*100=s.sinal_centavos and p.currency='BRL' and p.gateway_transaction_id=s.provider_ref and p.gateway_name=s.gateway))
 ) order by t.solicitado_em desc nulls last,x.created_at desc),'[]'::jsonb) into lista
 from public.booking_sinal_plans s join public.bookings x on x.id=s.booking_id left join public.turiva_revisao_sinal t on t.booking_id=x.id
 left join public.turiva_pix_sinal z on z.booking_id=x.id
 where case when acao='listar' then adm or (op and x.operator_id=ator and z.teste=false and z.aprovado is not null) else x.id=reserva end;
 if acao='listar' and (adm or op) then return lista; end if;
 item:=lista->0;
 if acao='consulta' then return item; end if;
 if item is null or (item->>'cancelada')::boolean then return '"bloqueado"'; end if;
 if acao='pedir' then
 if r.decisao is not null then return '"decidido"'; end if;
 if b.status_operational='completed' or b.status_commercial in ('expired','refunded') then return '"bloqueado"'; end if;
 insert into public.turiva_revisao_sinal(booking_id,solicitante,solicitado_em) values(reserva,ator,now())
 on conflict(booking_id) do update set solicitante=ator,solicitado_em=now() where turiva_revisao_sinal.solicitado_em is null;
 return '"em_revisao"';
 elsif adm and acao in ('aprovar','recusar') and r.solicitado_em is not null and r.decisao is null then
 if acao='aprovar' then
 if coalesce((item->>'iniciado')::boolean,true) or r.recebido_em is not null or b.status_commercial in ('expired','refunded') or b.completed_at is not null or b.status_operational is null then return '"bloqueado"'; end if;
 update public.bookings set status_commercial='cancelled',status_operational='cancelled',cancelled_at=now(),cancel_reason='Cancelamento aprovado manualmente pelo Admin' where id=reserva;
 end if;
 update public.turiva_revisao_sinal set decisao=acao,revisor=ator,decidido_em=now() where booking_id=reserva;
 return '"registrado"';
 elsif adm and acao in ('embarcar','concluir') and (item->>'manual')::boolean and (item->>'pago')::boolean and b.status_commercial='paid' and (r.solicitado_em is null or r.decisao='recusar') then
 if acao='embarcar' and not (item->>'iniciado')::boolean then
 update public.bookings set status_operational='in_progress' where id=reserva;
 update public.turiva_pix_sinal set embarque_por=ator,embarque_em=now() where booking_id=reserva;
 elsif acao='concluir' and b.status_operational='in_progress' and r.recebido_em is not null and (item->>'teste')::boolean then
 update public.bookings set status_operational='completed',completed_at=now() where id=reserva;
 update public.turiva_pix_sinal set fim_por=ator,fim_em=now() where booking_id=reserva;
 else return '"bloqueado"';end if;
 return '"registrado"';
 elsif (adm or (op and b.operator_id=ator and b.status_operational='in_progress' and b.status_commercial='paid')) and acao='receber' and (item->>'iniciado')::boolean and (item->>'pago')::boolean and centavos=(item->>'saldo')::bigint and (r.solicitado_em is null or r.decisao='recusar') and r.recebido_em is null then
 insert into public.turiva_revisao_sinal(booking_id,recebido_por,recebido_em,valor) values(reserva,ator,now(),centavos)
 on conflict(booking_id) do update set recebido_por=ator,recebido_em=now(),valor=centavos;
 return '"registrado"';
 end if;
 return '"bloqueado"';
end $$;
revoke all on function public.turiva_controle_sinal(uuid,text,uuid,bigint) from public,anon,authenticated;
grant execute on function public.turiva_controle_sinal(uuid,text,uuid,bigint) to service_role;

create or replace function public.turiva_etapas_sinal_operador() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status_operational is not distinct from old.status_operational or new.status_operational not in ('in_progress','completed') then return new; end if;
 if not exists(select from public.turiva_pix_sinal where booking_id=new.id and not teste) and not exists(select from public.turiva_sinais_externos where booking_id=new.id) then return new;end if;
 if new.status_commercial is distinct from 'paid' or new.payment_status is distinct from 'approved'
 or (not exists(select from public.turiva_pix_sinal where booking_id=new.id and aprovado is not null and not revisao) and not exists(select from public.turiva_sinais_externos e join public.booking_sinal_plans s using(booking_id) where e.booking_id=new.id and e.confirmado_em is not null and s.gateway='externo' and s.total_centavos=new.total_amount*100))
 or exists(select from public.turiva_revisao_sinal where booking_id=new.id and solicitado_em is not null and decisao is null)
 then raise exception 'sinal_em_revisao';end if;
 if new.status_operational='in_progress' and (old.status_operational not in ('assigned','confirmed','en_route') or not exists(
 select from public.operational_assignments a where a.booking_id=new.id and nullif(btrim(a.driver_name),'') is not null and nullif(btrim(a.driver_phone),'') is not null and nullif(btrim(a.real_vehicle_text),'') is not null))
 then raise exception 'sinal_sem_despacho';end if;
 if new.status_operational='completed' and (old.status_operational is distinct from 'in_progress' or not exists(select from public.turiva_revisao_sinal r join public.booking_sinal_plans s using(booking_id) where r.booking_id=new.id and r.recebido_em is not null and r.valor=s.saldo_centavos))
 then raise exception 'sinal_sem_saldo';end if;
 return new;
end $$;
revoke all on function public.turiva_etapas_sinal_operador() from public,anon,authenticated;

CREATE FUNCTION public.turiva_externo_proteger_despacho() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.bookings WHERE id=new.booking_id FOR SHARE;
 IF EXISTS(SELECT FROM public.turiva_sinais_externos e JOIN public.bookings b ON b.id=e.booking_id
   WHERE e.booking_id=new.booking_id AND (e.confirmado_em IS NULL OR b.status_commercial IS DISTINCT FROM 'paid' OR b.payment_status IS DISTINCT FROM 'approved'
   OR EXISTS(SELECT FROM public.turiva_revisao_sinal r WHERE r.booking_id=b.id AND r.solicitado_em IS NOT NULL AND r.decisao IS NULL))) THEN
  RAISE EXCEPTION 'sinal_externo_sem_confirmacao' USING ERRCODE='23514';
 END IF;
 RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.turiva_externo_proteger_despacho() FROM public,anon,authenticated,service_role;
CREATE TRIGGER turiva_externo_proteger_despacho BEFORE INSERT OR UPDATE OF booking_id ON public.operational_assignments
 FOR EACH ROW EXECUTE FUNCTION public.turiva_externo_proteger_despacho();
COMMIT;

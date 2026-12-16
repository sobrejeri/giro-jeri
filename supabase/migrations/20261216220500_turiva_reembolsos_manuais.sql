BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.turiva_reembolsos_manuais (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  valor_centavos bigint NOT NULL CHECK (valor_centavos > 0),
  teto_centavos bigint NOT NULL CHECK (teto_centavos > 0 AND valor_centavos <= teto_centavos),
  data_reembolso date NOT NULL,
  meio text NOT NULL CHECK (meio IN ('pix','cartao','gateway','transferencia','outro')),
  referencia text NOT NULL CHECK (referencia ~ '^[A-Z0-9][A-Z0-9._:/-]{5,79}$' AND referencia NOT LIKE '%://%'),
  registrado_por uuid NOT NULL,
  registrado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE(referencia)
);
CREATE INDEX turiva_reembolsos_manuais_reserva_idx ON public.turiva_reembolsos_manuais(booking_id);
ALTER TABLE public.turiva_reembolsos_manuais ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.turiva_reembolsos_manuais FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.turiva_reembolsos_manuais TO service_role;
GRANT USAGE ON SEQUENCE public.turiva_reembolsos_manuais_id_seq TO service_role;
-- Somente campos mínimos para comprovar a baixa externa já confirmada.
GRANT SELECT (booking_id, confirmado_em, referencia) ON public.turiva_sinais_externos TO service_role;

CREATE FUNCTION public.turiva_reembolso_manual(
  p_ator uuid, p_booking_id uuid, p_valor bigint DEFAULT NULL,
  p_data date DEFAULT NULL, p_meio text DEFAULT NULL, p_referencia text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  b public.bookings;
  v_teto bigint; v_wa bigint; v_sinal bigint; v_online bigint;
  v_qtd_online bigint; v_qtd_externo bigint; v_compartilhado boolean;
  v_registrado bigint; v_lista jsonb; v_ref text := upper(btrim(p_referencia));
  v_hoje date := (now() AT TIME ZONE 'America/Fortaleza')::date;
  v_estado text := 'ok';
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_ator AND is_active AND user_type='admin') THEN
    RETURN '{"estado":"negado"}';
  END IF;
  IF p_valor IS NULL THEN SELECT * INTO b FROM public.bookings WHERE id=p_booking_id;
  ELSE SELECT * INTO b FROM public.bookings WHERE id=p_booking_id FOR UPDATE;
  END IF;
  IF NOT FOUND THEN RETURN '{"estado":"nao_encontrada"}'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'cancelled' AND b.status_operational IS DISTINCT FROM 'cancelled' THEN
    RETURN '{"estado":"nao_cancelada"}';
  END IF;

  -- Sem inferir pelo preço da reserva: o saldo presencial não entrou na Turiva.
  SELECT pago_centavos INTO v_wa
    FROM public.turiva_fechamentos_whatsapp
    WHERE booking_id=b.id AND referencia ~ '^(E[A-Z0-9]{31}|NSU:[0-9]{6,12})$';
  SELECT count(*),max(s.sinal_centavos)
    INTO v_qtd_externo,v_sinal
    FROM public.turiva_sinais_externos e JOIN public.booking_sinal_plans s ON s.booking_id=e.booking_id
    WHERE e.booking_id=b.id AND e.confirmado_em IS NOT NULL AND s.currency='BRL'
      AND e.referencia ~ '^(E[A-Z0-9]{31}|NSU:[0-9]{6,12})$';
  SELECT count(*),max(round(amount_gross*100)::bigint),
    coalesce(bool_or(order_group_id IS NOT NULL),false)
    INTO v_qtd_online,v_online,v_compartilhado
    FROM public.payments WHERE booking_id=b.id AND status IN ('approved','refunded','partially_refunded')
      AND paid_at IS NOT NULL AND gateway_transaction_id IS NOT NULL AND amount_gross>0 AND currency='BRL';

  IF b.order_group_id IS NOT NULL OR v_compartilhado OR v_qtd_online + v_qtd_externo + (v_wa IS NOT NULL)::int > 1 THEN
    v_estado := 'pagamento_ambiguo';
  ELSE
    v_teto := coalesce(v_wa,v_sinal,v_online,0);
    IF v_teto <= 0 THEN v_estado := 'sem_pagamento_comprovado'; END IF;
  END IF;

  SELECT coalesce(sum(valor_centavos),0), coalesce(jsonb_agg(
    jsonb_build_object('valor_centavos',valor_centavos,'data',data_reembolso,'meio',meio,
      'referencia',referencia,'registrado_em',registrado_em) ORDER BY id DESC),'[]'::jsonb)
  INTO v_registrado,v_lista FROM public.turiva_reembolsos_manuais WHERE booking_id=b.id;

  IF p_valor IS NULL THEN
    RETURN jsonb_build_object('estado',v_estado,'teto_centavos',v_teto,'registrado_centavos',v_registrado,
      'restante_centavos',greatest(coalesce(v_teto,0)-v_registrado,0),'registros',v_lista);
  END IF;
  IF v_estado <> 'ok' THEN RETURN jsonb_build_object('estado',v_estado); END IF;
  IF p_valor <= 0 OR p_data IS NULL OR p_data > v_hoje
    OR p_meio IS NULL OR p_meio NOT IN ('pix','cartao','gateway','transferencia','outro')
    OR v_ref IS NULL OR v_ref !~ '^[A-Z0-9][A-Z0-9._:/-]{5,79}$' OR v_ref LIKE '%://%' THEN
    RETURN '{"estado":"invalido"}';
  END IF;
  -- Se o mesmo POST for repetido após falha de rede, não cria outro registro.
  IF EXISTS(SELECT 1 FROM public.turiva_reembolsos_manuais WHERE
    booking_id=b.id AND meio=p_meio AND referencia=v_ref AND valor_centavos=p_valor AND data_reembolso=p_data) THEN
    RETURN '{"estado":"registrado"}';
  END IF;
  IF p_valor > v_teto-v_registrado THEN RETURN '{"estado":"acima_do_recebido"}'; END IF;
  INSERT INTO public.turiva_reembolsos_manuais
    (booking_id,valor_centavos,teto_centavos,data_reembolso,meio,referencia,registrado_por)
    VALUES (b.id,p_valor,v_teto,p_data,p_meio,v_ref,p_ator);
  RETURN '{"estado":"registrado"}';
EXCEPTION WHEN unique_violation THEN RETURN '{"estado":"referencia_usada"}';
END;
$$;
REVOKE ALL ON FUNCTION public.turiva_reembolso_manual(uuid,uuid,bigint,date,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_reembolso_manual(uuid,uuid,bigint,date,text,text) TO service_role;
COMMIT;

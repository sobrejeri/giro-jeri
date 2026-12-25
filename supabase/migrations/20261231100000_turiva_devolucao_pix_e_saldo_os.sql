-- =============================================================================
-- Devolução do sinal pago por Pix e saldo já recebido na OS
-- =============================================================================
--   1. "Registrar reembolso" passa a reconhecer o sinal pago por Pix comum no app
--      (antes só cartão, baixa externa e cotação fechada pelo WhatsApp). Vale também
--      para serviço comprado pelo carrinho: cada um tem o próprio Pix.
--      Continua sendo só um registro: nenhum dinheiro é movimentado aqui.
--   2. O servidor passa a ler SE e QUANDO o saldo do embarque foi recebido, e nada
--      além disso (duas colunas). Sem isso a OS mostrava "saldo a pagar" para sempre.
-- Pode rodar mais de uma vez. O servidor antigo continua funcionando depois dele.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.turiva_reembolso_manual(
  p_ator uuid, p_booking_id uuid, p_valor bigint DEFAULT NULL,
  p_data date DEFAULT NULL, p_meio text DEFAULT NULL, p_referencia text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  b public.bookings;
  v_teto bigint; v_wa bigint; v_sinal bigint; v_online bigint; v_pix bigint;
  v_qtd_online bigint; v_qtd_externo bigint; v_qtd_pix bigint; v_qtd bigint;
  v_pix_revisao boolean; v_compartilhado boolean;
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
  -- Pix do app: "aprovado" só é gravado depois da conferência no Mercado Pago, e a
  -- cobrança conferida é a do plano. Devolver por lá marca "revisao", e o que entrou
  -- continua comprovado. Em revisão sem aprovação, o valor não está comprovado aqui.
  SELECT count(*) FILTER (WHERE z.aprovado IS NOT NULL AND s.provider_ref=z.mp),
    max(s.sinal_centavos) FILTER (WHERE z.aprovado IS NOT NULL AND s.provider_ref=z.mp),
    coalesce(bool_or(z.aprovado IS NULL AND z.revisao),false)
    INTO v_qtd_pix,v_pix,v_pix_revisao
    FROM public.turiva_pix_sinal z JOIN public.booking_sinal_plans s ON s.booking_id=z.booking_id
    WHERE z.booking_id=b.id AND NOT z.teste AND z.mp IS NOT NULL AND s.currency='BRL' AND s.gateway='mercado_pago';
  SELECT count(*),max(round(amount_gross*100)::bigint),
    coalesce(bool_or(order_group_id IS NOT NULL),false)
    INTO v_qtd_online,v_online,v_compartilhado
    FROM public.payments WHERE booking_id=b.id AND status IN ('approved','refunded','partially_refunded')
      AND paid_at IS NOT NULL AND gateway_transaction_id IS NOT NULL AND amount_gross>0 AND currency='BRL';

  v_qtd := v_qtd_online + v_qtd_externo + v_qtd_pix + (v_wa IS NOT NULL)::int;
  -- O Pix do sinal é de uma reserva só: vir do carrinho não deixa o valor em dúvida.
  IF v_compartilhado OR v_qtd > 1 OR (b.order_group_id IS NOT NULL AND v_qtd_pix = 0 AND NOT v_pix_revisao) THEN
    v_estado := 'pagamento_ambiguo';
  ELSE
    v_teto := coalesce(v_wa,v_sinal,v_pix,v_online,0);
    IF v_teto <= 0 THEN
      v_estado := CASE WHEN v_pix_revisao THEN 'pix_em_revisao' ELSE 'sem_pagamento_comprovado' END;
    END IF;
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

-- Só estas duas colunas. Quem pediu, quem decidiu e valores seguem fechados, e
-- gravar continua sendo só pela função turiva_controle_sinal.
GRANT SELECT (booking_id, recebido_em) ON public.turiva_revisao_sinal TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;

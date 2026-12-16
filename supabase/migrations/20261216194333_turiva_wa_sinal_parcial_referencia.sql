BEGIN;
SET LOCAL lock_timeout = '5s';
-- Referências validadas de recebimentos externos: o mesmo comprovante não
-- pode baixar dois pedidos, nem em dois fluxos concorrentes. Sem backfill de valores.
CREATE SCHEMA IF NOT EXISTS turiva_private;
REVOKE ALL ON SCHEMA turiva_private FROM PUBLIC, anon, authenticated;
CREATE TABLE turiva_private.referencias_sinal_externo (
  referencia text PRIMARY KEY,
  booking_id uuid NOT NULL,
  origem text NOT NULL CHECK (origem IN ('turiva_fechamentos_whatsapp','turiva_sinais_externos'))
);
REVOKE ALL ON TABLE turiva_private.referencias_sinal_externo FROM PUBLIC, anon, authenticated;
ALTER TABLE turiva_private.referencias_sinal_externo ENABLE ROW LEVEL SECURITY;

-- Mantém históricos de teste. Apenas códigos reconhecíveis ocupam o registro.
-- Em colisão preexistente a migração para; nenhuma referência é reclassificada.
INSERT INTO turiva_private.referencias_sinal_externo (referencia, booking_id, origem)
SELECT upper(btrim(referencia)), booking_id, 'turiva_fechamentos_whatsapp'
FROM public.turiva_fechamentos_whatsapp
WHERE upper(btrim(referencia)) ~ '^(E[A-Z0-9]{31}|NSU:[0-9]{6,12})$'
UNION ALL
SELECT upper(btrim(referencia)), booking_id, 'turiva_sinais_externos'
FROM public.turiva_sinais_externos
WHERE upper(btrim(referencia)) ~ '^(E[A-Z0-9]{31}|NSU:[0-9]{6,12})$';

CREATE FUNCTION turiva_private.registrar_referencia_sinal_externo()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_ref text := upper(btrim(NEW.referencia));
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.referencia IS NOT DISTINCT FROM OLD.referencia
     AND NEW.booking_id IS NOT DISTINCT FROM OLD.booking_id THEN
    RETURN NEW;
  END IF;
  IF v_ref IS NOT NULL AND v_ref ~ '^(E[A-Z0-9]{31}|NSU:[0-9]{6,12})$' THEN
    INSERT INTO turiva_private.referencias_sinal_externo (referencia, booking_id, origem)
    VALUES (v_ref, NEW.booking_id, TG_TABLE_NAME);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION turiva_private.registrar_referencia_sinal_externo() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER turiva_wa_referencia_unica
BEFORE INSERT OR UPDATE OF referencia, booking_id ON public.turiva_fechamentos_whatsapp
FOR EACH ROW EXECUTE FUNCTION turiva_private.registrar_referencia_sinal_externo();
CREATE TRIGGER turiva_externo_referencia_unica
BEFORE INSERT OR UPDATE OF referencia, booking_id ON public.turiva_sinais_externos
FOR EACH ROW EXECUTE FUNCTION turiva_private.registrar_referencia_sinal_externo();

CREATE OR REPLACE FUNCTION public.turiva_fechar_cotacao_whatsapp(
  p_ator uuid, p_tipo text, p_cotacao uuid, p_operador uuid,
  p_total_centavos bigint, p_pago_centavos bigint, p_referencia text,
  p_passageiros jsonb, p_reserva jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  ator public.users; op public.users;
  q_user uuid; q_region uuid; q_date date; q_time time; q_people int; q_status text;
  q_lat numeric; q_lng numeric; q_origem text; q_booking uuid; q_cotou uuid;
  b_id uuid; b_code text; n int; docs int; v_constraint text;
  v_ref text := upper(btrim(p_referencia));
BEGIN
  SELECT * INTO ator FROM public.users WHERE id = p_ator AND is_active;
  IF NOT FOUND OR ator.user_type NOT IN ('admin','operator') THEN RETURN '{"estado":"negado"}'; END IF;
  -- Operador fecha para ele mesmo; Admin escolhe o operador.
  IF ator.user_type = 'operator' AND p_operador IS DISTINCT FROM p_ator THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO op FROM public.users WHERE id = p_operador AND is_active
    AND (user_type = 'operator' OR (user_type = 'admin' AND id = p_ator));
  IF NOT FOUND THEN RETURN '{"estado":"operador_invalido"}'; END IF;

  IF p_total_centavos IS NULL OR p_total_centavos <= 0 OR p_pago_centavos IS NULL
     OR p_pago_centavos <= 0 OR p_pago_centavos > p_total_centavos THEN
    RETURN '{"estado":"valores_invalidos"}';
  END IF;

  IF p_reserva->'conferido' IS DISTINCT FROM 'true'::jsonb OR NOT coalesce(
    (p_reserva->>'meio' = 'pix_externo' AND v_ref ~ '^E[A-Z0-9]{31}$') OR
    (p_reserva->>'meio' = 'cartao_externo_1x' AND v_ref ~ '^NSU:[0-9]{6,12}$'), false
  ) THEN
    RETURN '{"estado":"referencia_invalida"}';
  END IF;

  IF p_tipo = 'passeio' THEN
    SELECT user_id, region_id, service_date, service_time, people_count, status::text,
           origin_latitude, origin_longitude, origin_place_name, booking_id, quoted_by_user_id
      INTO q_user, q_region, q_date, q_time, q_people, q_status, q_lat, q_lng, q_origem, q_booking, q_cotou
      FROM public.tour_quotes WHERE id = p_cotacao FOR UPDATE;
  ELSIF p_tipo = 'translado' THEN
    SELECT user_id, region_id, service_date, service_time, people_count, status::text,
           origin_latitude, origin_longitude, origin_place_name, booking_id, quoted_by_user_id
      INTO q_user, q_region, q_date, q_time, q_people, q_status, q_lat, q_lng, q_origem, q_booking, q_cotou
      FROM public.transfer_quotes WHERE id = p_cotacao FOR UPDATE;
  ELSE
    RETURN '{"estado":"negado"}';
  END IF;
  IF q_user IS NULL THEN RETURN '{"estado":"nao_encontrada"}'; END IF;
  IF q_booking IS NOT NULL OR q_status NOT IN ('pending_quote','quoted') THEN RETURN '{"estado":"ja_respondida"}'; END IF;
  -- Proposta já feita por OUTRO operador: só o Admin pode fechar no lugar dele.
  IF ator.user_type = 'operator' AND q_status = 'quoted' AND q_cotou IS NOT NULL AND q_cotou <> p_ator THEN
    RETURN '{"estado":"de_outro_operador"}';
  END IF;

  -- Passageiros: um por pessoa da cotação, nome e CPF (11 dígitos) sem repetir.
  IF jsonb_typeof(p_passageiros) IS DISTINCT FROM 'array' THEN RETURN '{"estado":"passageiros_invalidos"}'; END IF;
  n := jsonb_array_length(p_passageiros);
  IF n IS DISTINCT FROM q_people OR n < 1 OR n > 100 THEN RETURN '{"estado":"passageiros_invalidos"}'; END IF;
  IF EXISTS (SELECT FROM jsonb_array_elements(p_passageiros) AS t(p)
             WHERE char_length(btrim(coalesce(p->>'nome',''))) NOT BETWEEN 3 AND 160
                OR coalesce(p->>'cpf','') !~ '^[0-9]{11}$') THEN
    RETURN '{"estado":"passageiros_invalidos"}';
  END IF;
  SELECT count(DISTINCT p->>'cpf') INTO docs FROM jsonb_array_elements(p_passageiros) AS t(p);
  IF docs <> n THEN RETURN '{"estado":"passageiros_invalidos"}'; END IF;

  INSERT INTO public.bookings (
    user_id, region_id, service_type, service_id, operator_id, booking_mode,
    service_date, service_time, people_count, origin_text, destination_text,
    pickup_latitude, pickup_longitude, pickup_place_name, special_notes,
    subtotal_amount, total_amount, status_commercial, status_operational,
    payment_status, payment_model, source_channel
  ) VALUES (
    q_user, q_region,
    (CASE WHEN p_tipo = 'passeio' THEN 'tour' ELSE 'transfer' END)::public.service_type,
    p_cotacao, p_operador, 'private'::public.booking_mode,
    q_date, q_time, q_people,
    left(coalesce(p_reserva->>'origem', q_origem), 500), left(p_reserva->>'destino', 1000),
    q_lat, q_lng, q_origem, left(p_reserva->>'observacoes', 2000),
    p_total_centavos / 100.0, p_total_centavos / 100.0,
    'paid'::public.status_commercial, 'assigned'::public.status_operational,
    'approved'::public.payment_status,
    (CASE WHEN p_pago_centavos < p_total_centavos THEN 'deposit' ELSE 'full' END)::public.payment_model,
    'whatsapp'::public.source_channel
  ) RETURNING id, booking_code INTO b_id, b_code;

  INSERT INTO public.turiva_fechamentos_whatsapp
    (booking_id, cotacao_tipo, cotacao_id, total_centavos, pago_centavos, referencia, passageiros, registrado_por)
  VALUES (b_id, p_tipo, p_cotacao, p_total_centavos, p_pago_centavos,
          v_ref,
          (SELECT jsonb_agg(jsonb_build_object('nome', btrim(p->>'nome'), 'cpf', p->>'cpf') ORDER BY pos)
             FROM jsonb_array_elements(p_passageiros) WITH ORDINALITY AS t(p, pos)),
          p_ator);

  IF p_tipo = 'passeio' THEN
    UPDATE public.tour_quotes SET status = 'accepted', quoted_price = p_total_centavos / 100.0,
      quoted_by_user_id = p_operador, quoted_at = coalesce(quoted_at, now()),
      client_responded_at = now(), booking_id = b_id WHERE id = p_cotacao;
  ELSE
    UPDATE public.transfer_quotes SET status = 'accepted', quoted_price = p_total_centavos / 100.0,
      quoted_by_user_id = p_operador, quoted_at = coalesce(quoted_at, now()),
      client_responded_at = now(), booking_id = b_id WHERE id = p_cotacao;
  END IF;

  RETURN jsonb_build_object('estado','fechada','booking_id',b_id,'booking_code',b_code,
    'saldo_centavos', p_total_centavos - p_pago_centavos, 'cliente_id', q_user);
EXCEPTION WHEN unique_violation THEN
  GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
  IF v_constraint = 'referencias_sinal_externo_pkey' THEN
    -- O sub-bloco é revertido, inclusive o INSERT em bookings.
    RETURN '{"estado":"referencia_usada"}';
  END IF;
  RAISE;
END $$;
REVOKE ALL ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) TO service_role;
COMMIT;

CREATE OR REPLACE FUNCTION public.turiva_fechar_cotacao_whatsapp(
  p_ator uuid, p_tipo text, p_cotacao uuid, p_operador uuid,
  p_total_centavos bigint, p_pago_centavos bigint, p_referencia text,
  p_passageiros jsonb, p_reserva jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog, public, pg_temp AS $$
DECLARE
  ator public.users; op public.users;
  q_user uuid; q_region uuid; q_date date; q_time time; q_people int; q_status text;
  q_lat numeric; q_lng numeric; q_origem text; q_booking uuid; q_cotou uuid;
  b_id uuid; b_code text; n int; docs int;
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
    'approved'::public.payment_status, 'full'::public.payment_model, 'whatsapp'::public.source_channel
  ) RETURNING id, booking_code INTO b_id, b_code;

  INSERT INTO public.turiva_fechamentos_whatsapp
    (booking_id, cotacao_tipo, cotacao_id, total_centavos, pago_centavos, referencia, passageiros, registrado_por)
  VALUES (b_id, p_tipo, p_cotacao, p_total_centavos, p_pago_centavos,
          nullif(btrim(left(coalesce(p_referencia,''), 120)), ''),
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
END $$;
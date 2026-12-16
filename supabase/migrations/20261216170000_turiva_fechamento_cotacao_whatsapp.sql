-- Fechamento de cotação pelo WhatsApp (dono, 16/12/2026)
--
-- Fluxo: o cliente pede a cotação no app → a Turiva recebe o aviso no WhatsApp
-- e negocia por lá → volta à plataforma, acha a cotação e registra: valor
-- cobrado, valor já pago pelo cliente, operador responsável e nome + CPF de
-- cada passageiro. A cotação vira RESERVA PAGA na hora (sem o cliente aceitar
-- no app) e segue para o despacho do operador escolhido.
--
-- Diferença entre cobrado e pago = saldo que o MOTORISTA recebe no embarque.
-- A reserva só pode ser concluída depois que o saldo for registrado como recebido.
--
-- Tudo acontece numa transação só (cotação travada FOR UPDATE): não sobra
-- cotação "aceita" sem reserva, nem duas reservas da mesma cotação.
BEGIN;

CREATE TABLE IF NOT EXISTS public.turiva_fechamentos_whatsapp (
  booking_id         uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE CASCADE,
  cotacao_tipo       text NOT NULL CHECK (cotacao_tipo IN ('passeio','translado')),
  cotacao_id         uuid NOT NULL,
  total_centavos     bigint NOT NULL CHECK (total_centavos > 0),
  pago_centavos      bigint NOT NULL CHECK (pago_centavos > 0 AND pago_centavos <= total_centavos),
  saldo_centavos     bigint GENERATED ALWAYS AS (total_centavos - pago_centavos) STORED,
  meio               text NOT NULL CHECK (meio IN ('pix_externo','cartao_externo_1x')),
  referencia         text NOT NULL UNIQUE CHECK (
    (meio = 'pix_externo' AND referencia ~ '^E[A-Z0-9]{31}
  passageiros        jsonb NOT NULL CHECK (jsonb_typeof(passageiros) = 'array'),
  registrado_por     uuid NOT NULL REFERENCES public.users(id),
  registrado_em      timestamptz NOT NULL DEFAULT now(),
  saldo_recebido_por uuid REFERENCES public.users(id),
  saldo_recebido_em  timestamptz,
  UNIQUE (cotacao_tipo, cotacao_id)
);
ALTER TABLE public.turiva_fechamentos_whatsapp ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.turiva_fechamentos_whatsapp FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.turiva_fechamentos_whatsapp TO service_role;

-- ── Fechar a cotação ──────────────────────────────────────────────────────
-- p_reserva: textos já montados pela API (origem, destino/roteiro, observações).
CREATE OR REPLACE FUNCTION public.turiva_fechar_cotacao_whatsapp(
  p_ator uuid, p_tipo text, p_cotacao uuid, p_operador uuid,
  p_total_centavos bigint, p_pago_centavos bigint, p_referencia text,
  p_passageiros jsonb, p_reserva jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  ator public.users; op public.users;
  q_user uuid; q_region uuid; q_date date; q_time time; q_people int; q_status text;
  q_lat numeric; q_lng numeric; q_origem text; q_booking uuid; q_cotou uuid;
  b_id uuid; b_code text; n int; docs int;
  v_ref text := upper(btrim(p_referencia));
  v_meio text := p_reserva->>'meio';
  v_responsavel jsonb := p_reserva->'responsavel';
  v_viaja boolean;
BEGIN
  SELECT * INTO ator FROM public.users WHERE id = p_ator AND is_active;
  IF NOT FOUND OR ator.user_type NOT IN ('admin','operator') THEN RETURN '{"estado":"negado"}'; END IF;
  IF ator.user_type IS DISTINCT FROM 'admin' OR p_operador IS DISTINCT FROM p_ator THEN
    RETURN '{"estado":"negado"}';
  END IF;
  IF p_reserva->'conferido' IS DISTINCT FROM 'true'::jsonb OR NOT coalesce(
     (v_meio = 'pix_externo' AND v_ref ~ '^E[A-Z0-9]{31}$') OR
     (v_meio = 'cartao_externo_1x' AND v_ref ~ '^NSU:[0-9]{6,12}$'), false) THEN
    RETURN '{"estado":"referencia_invalida"}';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('turiva-fechamento:' || v_ref, 0));
  IF EXISTS (SELECT FROM public.turiva_fechamentos_whatsapp WHERE referencia = v_ref)
     OR EXISTS (SELECT FROM public.turiva_sinais_externos WHERE referencia = v_ref) THEN
    RETURN '{"estado":"referencia_usada"}';
  END IF;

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
    IF EXISTS (SELECT FROM public.turiva_transfer_quote_group_legs WHERE quote_id = p_cotacao) THEN
      RETURN '{"estado":"cotacao_agrupada"}';
    END IF;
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
  IF jsonb_typeof(p_reserva->'responsavel_viaja') IS DISTINCT FROM 'boolean'
     OR jsonb_typeof(v_responsavel) IS DISTINCT FROM 'object'
     OR char_length(btrim(coalesce(v_responsavel->>'nome',''))) NOT BETWEEN 3 AND 160
     OR coalesce(v_responsavel->>'cpf','') !~ '^[0-9]{11}
  IF EXISTS (SELECT FROM jsonb_array_elements(p_passageiros) AS t(p)
             WHERE char_length(btrim(coalesce(p->>'nome',''))) NOT BETWEEN 3 AND 160
                OR coalesce(p->>'cpf','') !~ '^[0-9]{11}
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
    'paid'::public.status_commercial, 'awaiting_dispatch'::public.status_operational,
    'approved'::public.payment_status,
    (CASE WHEN p_pago_centavos < p_total_centavos THEN 'deposit' ELSE 'full' END)::public.payment_model, 'whatsapp'::public.source_channel
  ) RETURNING id, booking_code INTO b_id, b_code;

  INSERT INTO public.turiva_fechamentos_whatsapp
    (booking_id, cotacao_tipo, cotacao_id, total_centavos, pago_centavos, meio, referencia, responsavel, responsavel_viaja, passageiros, registrado_por)
  VALUES (b_id, p_tipo, p_cotacao, p_total_centavos, p_pago_centavos,
          v_meio, v_ref, jsonb_build_object('nome', btrim(v_responsavel->>'nome'), 'cpf', v_responsavel->>'cpf'), v_viaja,
          coalesce((SELECT jsonb_agg(jsonb_build_object('nome', btrim(p->>'nome'), 'cpf', p->>'cpf') ORDER BY pos)
             FROM jsonb_array_elements(p_passageiros) WITH ORDINALITY AS t(p, pos)), '[]'::jsonb),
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
REVOKE ALL ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) TO service_role;

-- ── Saldo recebido no embarque ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.turiva_saldo_whatsapp_recebido(p_ator uuid, p_reserva uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ator public.users; b public.bookings; f public.turiva_fechamentos_whatsapp;
BEGIN
  SELECT * INTO ator FROM public.users WHERE id = p_ator AND is_active;
  IF NOT FOUND OR ator.user_type NOT IN ('admin','operator') THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_reserva FOR UPDATE;
  IF NOT FOUND OR (ator.user_type = 'operator' AND b.operator_id IS DISTINCT FROM p_ator) THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO f FROM public.turiva_fechamentos_whatsapp WHERE booking_id = p_reserva FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"estado":"sem_fechamento"}'; END IF;
  IF f.saldo_centavos = 0 OR f.saldo_recebido_em IS NOT NULL THEN RETURN '{"estado":"ja_registrado"}'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.status_operational IS DISTINCT FROM 'in_progress' THEN
    RETURN '{"estado":"bloqueado"}';
  END IF;
  UPDATE public.turiva_fechamentos_whatsapp SET saldo_recebido_por = p_ator, saldo_recebido_em = now()
   WHERE booking_id = p_reserva;
  RETURN '{"estado":"registrado"}';
END $$;
REVOKE ALL ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) TO service_role;

-- ── Trava: não conclui com saldo do embarque em aberto ────────────────────
CREATE OR REPLACE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF new.status_operational = 'completed' AND old.status_operational IS DISTINCT FROM 'completed'
     AND EXISTS (SELECT FROM public.turiva_fechamentos_whatsapp f
                 WHERE f.booking_id = new.id AND (old.status_operational IS DISTINCT FROM 'in_progress'
                    OR (f.saldo_centavos > 0 AND f.saldo_recebido_em IS NULL))) THEN
    RAISE EXCEPTION 'saldo_whatsapp_pendente' USING ERRCODE = '23514';
  END IF;
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS turiva_fechamento_whatsapp_trava_conclusao ON public.bookings;
CREATE TRIGGER turiva_fechamento_whatsapp_trava_conclusao
  BEFORE UPDATE OF status_operational ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao();

CREATE OR REPLACE FUNCTION public.turiva_os_fechamento_whatsapp_resumo(p_reserva uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $
 SELECT jsonb_build_object(
   'responsavel', jsonb_build_object('nome', f.responsavel->>'nome', 'cpf', '***.***.***-' || right(f.responsavel->>'cpf', 2)),
   'responsavel_viaja', f.responsavel_viaja,
   'passageiros', coalesce((SELECT jsonb_agg(jsonb_build_object('nome', p->>'nome', 'cpf', '***.***.***-' || right(p->>'cpf', 2)) ORDER BY pos)
      FROM jsonb_array_elements(f.passageiros) WITH ORDINALITY AS t(p,pos)), '[]'::jsonb),
   'total_centavos', f.total_centavos, 'sinal_centavos', f.pago_centavos, 'saldo_centavos', f.saldo_centavos)
 FROM public.turiva_fechamentos_whatsapp f JOIN public.bookings b ON b.id=f.booking_id
 WHERE f.booking_id=p_reserva AND b.cancelled_at IS NULL
   AND b.status_commercial='paid' AND b.status_operational <> 'cancelled'
   AND EXISTS (SELECT FROM public.operational_assignments a WHERE a.booking_id=b.id);
$;
REVOKE ALL ON FUNCTION public.turiva_os_fechamento_whatsapp_resumo(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_os_fechamento_whatsapp_resumo(uuid) TO service_role;

COMMIT;
) OR
    (meio = 'cartao_externo_1x' AND referencia ~ '^NSU:[0-9]{6,12}
  passageiros        jsonb NOT NULL CHECK (jsonb_typeof(passageiros) = 'array'),
  registrado_por     uuid NOT NULL REFERENCES public.users(id),
  registrado_em      timestamptz NOT NULL DEFAULT now(),
  saldo_recebido_por uuid REFERENCES public.users(id),
  saldo_recebido_em  timestamptz,
  UNIQUE (cotacao_tipo, cotacao_id)
);
ALTER TABLE public.turiva_fechamentos_whatsapp ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.turiva_fechamentos_whatsapp FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.turiva_fechamentos_whatsapp TO service_role;

-- ── Fechar a cotação ──────────────────────────────────────────────────────
-- p_reserva: textos já montados pela API (origem, destino/roteiro, observações).
CREATE OR REPLACE FUNCTION public.turiva_fechar_cotacao_whatsapp(
  p_ator uuid, p_tipo text, p_cotacao uuid, p_operador uuid,
  p_total_centavos bigint, p_pago_centavos bigint, p_referencia text,
  p_passageiros jsonb, p_reserva jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
  SELECT * INTO op FROM public.users WHERE id = p_operador AND is_active AND user_type = 'operator';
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
REVOKE ALL ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) TO service_role;

-- ── Saldo recebido no embarque ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.turiva_saldo_whatsapp_recebido(p_ator uuid, p_reserva uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ator public.users; b public.bookings; f public.turiva_fechamentos_whatsapp;
BEGIN
  SELECT * INTO ator FROM public.users WHERE id = p_ator AND is_active;
  IF NOT FOUND OR ator.user_type NOT IN ('admin','operator') THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_reserva FOR UPDATE;
  IF NOT FOUND OR (ator.user_type = 'operator' AND b.operator_id IS DISTINCT FROM p_ator) THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO f FROM public.turiva_fechamentos_whatsapp WHERE booking_id = p_reserva FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"estado":"sem_fechamento"}'; END IF;
  IF f.saldo_centavos = 0 OR f.saldo_recebido_em IS NOT NULL THEN RETURN '{"estado":"ja_registrado"}'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.status_operational IN ('completed','cancelled') THEN
    RETURN '{"estado":"bloqueado"}';
  END IF;
  UPDATE public.turiva_fechamentos_whatsapp SET saldo_recebido_por = p_ator, saldo_recebido_em = now()
   WHERE booking_id = p_reserva;
  RETURN '{"estado":"registrado"}';
END $$;
REVOKE ALL ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) TO service_role;

-- ── Trava: não conclui com saldo do embarque em aberto ────────────────────
CREATE OR REPLACE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF new.status_operational = 'completed' AND old.status_operational IS DISTINCT FROM 'completed'
     AND EXISTS (SELECT FROM public.turiva_fechamentos_whatsapp f
                 WHERE f.booking_id = new.id AND f.saldo_centavos > 0 AND f.saldo_recebido_em IS NULL) THEN
    RAISE EXCEPTION 'saldo_whatsapp_pendente' USING ERRCODE = '23514';
  END IF;
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS turiva_fechamento_whatsapp_trava_conclusao ON public.bookings;
CREATE TRIGGER turiva_fechamento_whatsapp_trava_conclusao
  BEFORE UPDATE OF status_operational ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao();

COMMIT;
)
  ),
  responsavel        jsonb NOT NULL,
  responsavel_viaja  boolean NOT NULL,
  passageiros        jsonb NOT NULL CHECK (jsonb_typeof(passageiros) = 'array'),
  registrado_por     uuid NOT NULL REFERENCES public.users(id),
  registrado_em      timestamptz NOT NULL DEFAULT now(),
  saldo_recebido_por uuid REFERENCES public.users(id),
  saldo_recebido_em  timestamptz,
  UNIQUE (cotacao_tipo, cotacao_id)
);
ALTER TABLE public.turiva_fechamentos_whatsapp ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.turiva_fechamentos_whatsapp FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.turiva_fechamentos_whatsapp TO service_role;

-- ── Fechar a cotação ──────────────────────────────────────────────────────
-- p_reserva: textos já montados pela API (origem, destino/roteiro, observações).
CREATE OR REPLACE FUNCTION public.turiva_fechar_cotacao_whatsapp(
  p_ator uuid, p_tipo text, p_cotacao uuid, p_operador uuid,
  p_total_centavos bigint, p_pago_centavos bigint, p_referencia text,
  p_passageiros jsonb, p_reserva jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
  SELECT * INTO op FROM public.users WHERE id = p_operador AND is_active AND user_type = 'operator';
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
REVOKE ALL ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) TO service_role;

-- ── Saldo recebido no embarque ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.turiva_saldo_whatsapp_recebido(p_ator uuid, p_reserva uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ator public.users; b public.bookings; f public.turiva_fechamentos_whatsapp;
BEGIN
  SELECT * INTO ator FROM public.users WHERE id = p_ator AND is_active;
  IF NOT FOUND OR ator.user_type NOT IN ('admin','operator') THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_reserva FOR UPDATE;
  IF NOT FOUND OR (ator.user_type = 'operator' AND b.operator_id IS DISTINCT FROM p_ator) THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO f FROM public.turiva_fechamentos_whatsapp WHERE booking_id = p_reserva FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"estado":"sem_fechamento"}'; END IF;
  IF f.saldo_centavos = 0 OR f.saldo_recebido_em IS NOT NULL THEN RETURN '{"estado":"ja_registrado"}'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.status_operational IN ('completed','cancelled') THEN
    RETURN '{"estado":"bloqueado"}';
  END IF;
  UPDATE public.turiva_fechamentos_whatsapp SET saldo_recebido_por = p_ator, saldo_recebido_em = now()
   WHERE booking_id = p_reserva;
  RETURN '{"estado":"registrado"}';
END $$;
REVOKE ALL ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) TO service_role;

-- ── Trava: não conclui com saldo do embarque em aberto ────────────────────
CREATE OR REPLACE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF new.status_operational = 'completed' AND old.status_operational IS DISTINCT FROM 'completed'
     AND EXISTS (SELECT FROM public.turiva_fechamentos_whatsapp f
                 WHERE f.booking_id = new.id AND f.saldo_centavos > 0 AND f.saldo_recebido_em IS NULL) THEN
    RAISE EXCEPTION 'saldo_whatsapp_pendente' USING ERRCODE = '23514';
  END IF;
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS turiva_fechamento_whatsapp_trava_conclusao ON public.bookings;
CREATE TRIGGER turiva_fechamento_whatsapp_trava_conclusao
  BEFORE UPDATE OF status_operational ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao();

COMMIT;
 THEN
    RETURN '{"estado":"passageiros_invalidos"}';
  END IF;
  v_viaja := (p_reserva->>'responsavel_viaja')::boolean;
  n := jsonb_array_length(p_passageiros);
  IF n + v_viaja::int IS DISTINCT FROM q_people OR q_people < 1 OR q_people > 100 THEN
    RETURN '{"estado":"passageiros_invalidos"}';
  END IF;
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
REVOKE ALL ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) TO service_role;

-- ── Saldo recebido no embarque ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.turiva_saldo_whatsapp_recebido(p_ator uuid, p_reserva uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ator public.users; b public.bookings; f public.turiva_fechamentos_whatsapp;
BEGIN
  SELECT * INTO ator FROM public.users WHERE id = p_ator AND is_active;
  IF NOT FOUND OR ator.user_type NOT IN ('admin','operator') THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_reserva FOR UPDATE;
  IF NOT FOUND OR (ator.user_type = 'operator' AND b.operator_id IS DISTINCT FROM p_ator) THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO f FROM public.turiva_fechamentos_whatsapp WHERE booking_id = p_reserva FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"estado":"sem_fechamento"}'; END IF;
  IF f.saldo_centavos = 0 OR f.saldo_recebido_em IS NOT NULL THEN RETURN '{"estado":"ja_registrado"}'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.status_operational IN ('completed','cancelled') THEN
    RETURN '{"estado":"bloqueado"}';
  END IF;
  UPDATE public.turiva_fechamentos_whatsapp SET saldo_recebido_por = p_ator, saldo_recebido_em = now()
   WHERE booking_id = p_reserva;
  RETURN '{"estado":"registrado"}';
END $$;
REVOKE ALL ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) TO service_role;

-- ── Trava: não conclui com saldo do embarque em aberto ────────────────────
CREATE OR REPLACE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF new.status_operational = 'completed' AND old.status_operational IS DISTINCT FROM 'completed'
     AND EXISTS (SELECT FROM public.turiva_fechamentos_whatsapp f
                 WHERE f.booking_id = new.id AND f.saldo_centavos > 0 AND f.saldo_recebido_em IS NULL) THEN
    RAISE EXCEPTION 'saldo_whatsapp_pendente' USING ERRCODE = '23514';
  END IF;
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS turiva_fechamento_whatsapp_trava_conclusao ON public.bookings;
CREATE TRIGGER turiva_fechamento_whatsapp_trava_conclusao
  BEFORE UPDATE OF status_operational ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao();

COMMIT;
) OR
    (meio = 'cartao_externo_1x' AND referencia ~ '^NSU:[0-9]{6,12}
  passageiros        jsonb NOT NULL CHECK (jsonb_typeof(passageiros) = 'array'),
  registrado_por     uuid NOT NULL REFERENCES public.users(id),
  registrado_em      timestamptz NOT NULL DEFAULT now(),
  saldo_recebido_por uuid REFERENCES public.users(id),
  saldo_recebido_em  timestamptz,
  UNIQUE (cotacao_tipo, cotacao_id)
);
ALTER TABLE public.turiva_fechamentos_whatsapp ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.turiva_fechamentos_whatsapp FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.turiva_fechamentos_whatsapp TO service_role;

-- ── Fechar a cotação ──────────────────────────────────────────────────────
-- p_reserva: textos já montados pela API (origem, destino/roteiro, observações).
CREATE OR REPLACE FUNCTION public.turiva_fechar_cotacao_whatsapp(
  p_ator uuid, p_tipo text, p_cotacao uuid, p_operador uuid,
  p_total_centavos bigint, p_pago_centavos bigint, p_referencia text,
  p_passageiros jsonb, p_reserva jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
  SELECT * INTO op FROM public.users WHERE id = p_operador AND is_active AND user_type = 'operator';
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
REVOKE ALL ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) TO service_role;

-- ── Saldo recebido no embarque ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.turiva_saldo_whatsapp_recebido(p_ator uuid, p_reserva uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ator public.users; b public.bookings; f public.turiva_fechamentos_whatsapp;
BEGIN
  SELECT * INTO ator FROM public.users WHERE id = p_ator AND is_active;
  IF NOT FOUND OR ator.user_type NOT IN ('admin','operator') THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_reserva FOR UPDATE;
  IF NOT FOUND OR (ator.user_type = 'operator' AND b.operator_id IS DISTINCT FROM p_ator) THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO f FROM public.turiva_fechamentos_whatsapp WHERE booking_id = p_reserva FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"estado":"sem_fechamento"}'; END IF;
  IF f.saldo_centavos = 0 OR f.saldo_recebido_em IS NOT NULL THEN RETURN '{"estado":"ja_registrado"}'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.status_operational IN ('completed','cancelled') THEN
    RETURN '{"estado":"bloqueado"}';
  END IF;
  UPDATE public.turiva_fechamentos_whatsapp SET saldo_recebido_por = p_ator, saldo_recebido_em = now()
   WHERE booking_id = p_reserva;
  RETURN '{"estado":"registrado"}';
END $$;
REVOKE ALL ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) TO service_role;

-- ── Trava: não conclui com saldo do embarque em aberto ────────────────────
CREATE OR REPLACE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF new.status_operational = 'completed' AND old.status_operational IS DISTINCT FROM 'completed'
     AND EXISTS (SELECT FROM public.turiva_fechamentos_whatsapp f
                 WHERE f.booking_id = new.id AND f.saldo_centavos > 0 AND f.saldo_recebido_em IS NULL) THEN
    RAISE EXCEPTION 'saldo_whatsapp_pendente' USING ERRCODE = '23514';
  END IF;
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS turiva_fechamento_whatsapp_trava_conclusao ON public.bookings;
CREATE TRIGGER turiva_fechamento_whatsapp_trava_conclusao
  BEFORE UPDATE OF status_operational ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao();

COMMIT;
)
  ),
  responsavel        jsonb NOT NULL,
  responsavel_viaja  boolean NOT NULL,
  passageiros        jsonb NOT NULL CHECK (jsonb_typeof(passageiros) = 'array'),
  registrado_por     uuid NOT NULL REFERENCES public.users(id),
  registrado_em      timestamptz NOT NULL DEFAULT now(),
  saldo_recebido_por uuid REFERENCES public.users(id),
  saldo_recebido_em  timestamptz,
  UNIQUE (cotacao_tipo, cotacao_id)
);
ALTER TABLE public.turiva_fechamentos_whatsapp ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.turiva_fechamentos_whatsapp FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.turiva_fechamentos_whatsapp TO service_role;

-- ── Fechar a cotação ──────────────────────────────────────────────────────
-- p_reserva: textos já montados pela API (origem, destino/roteiro, observações).
CREATE OR REPLACE FUNCTION public.turiva_fechar_cotacao_whatsapp(
  p_ator uuid, p_tipo text, p_cotacao uuid, p_operador uuid,
  p_total_centavos bigint, p_pago_centavos bigint, p_referencia text,
  p_passageiros jsonb, p_reserva jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
  SELECT * INTO op FROM public.users WHERE id = p_operador AND is_active AND user_type = 'operator';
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
REVOKE ALL ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) TO service_role;

-- ── Saldo recebido no embarque ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.turiva_saldo_whatsapp_recebido(p_ator uuid, p_reserva uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ator public.users; b public.bookings; f public.turiva_fechamentos_whatsapp;
BEGIN
  SELECT * INTO ator FROM public.users WHERE id = p_ator AND is_active;
  IF NOT FOUND OR ator.user_type NOT IN ('admin','operator') THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_reserva FOR UPDATE;
  IF NOT FOUND OR (ator.user_type = 'operator' AND b.operator_id IS DISTINCT FROM p_ator) THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO f FROM public.turiva_fechamentos_whatsapp WHERE booking_id = p_reserva FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"estado":"sem_fechamento"}'; END IF;
  IF f.saldo_centavos = 0 OR f.saldo_recebido_em IS NOT NULL THEN RETURN '{"estado":"ja_registrado"}'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.status_operational IN ('completed','cancelled') THEN
    RETURN '{"estado":"bloqueado"}';
  END IF;
  UPDATE public.turiva_fechamentos_whatsapp SET saldo_recebido_por = p_ator, saldo_recebido_em = now()
   WHERE booking_id = p_reserva;
  RETURN '{"estado":"registrado"}';
END $$;
REVOKE ALL ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) TO service_role;

-- ── Trava: não conclui com saldo do embarque em aberto ────────────────────
CREATE OR REPLACE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF new.status_operational = 'completed' AND old.status_operational IS DISTINCT FROM 'completed'
     AND EXISTS (SELECT FROM public.turiva_fechamentos_whatsapp f
                 WHERE f.booking_id = new.id AND f.saldo_centavos > 0 AND f.saldo_recebido_em IS NULL) THEN
    RAISE EXCEPTION 'saldo_whatsapp_pendente' USING ERRCODE = '23514';
  END IF;
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS turiva_fechamento_whatsapp_trava_conclusao ON public.bookings;
CREATE TRIGGER turiva_fechamento_whatsapp_trava_conclusao
  BEFORE UPDATE OF status_operational ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao();

COMMIT;
 OR p->>'cpf' = v_responsavel->>'cpf') THEN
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
REVOKE ALL ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) TO service_role;

-- ── Saldo recebido no embarque ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.turiva_saldo_whatsapp_recebido(p_ator uuid, p_reserva uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ator public.users; b public.bookings; f public.turiva_fechamentos_whatsapp;
BEGIN
  SELECT * INTO ator FROM public.users WHERE id = p_ator AND is_active;
  IF NOT FOUND OR ator.user_type NOT IN ('admin','operator') THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_reserva FOR UPDATE;
  IF NOT FOUND OR (ator.user_type = 'operator' AND b.operator_id IS DISTINCT FROM p_ator) THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO f FROM public.turiva_fechamentos_whatsapp WHERE booking_id = p_reserva FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"estado":"sem_fechamento"}'; END IF;
  IF f.saldo_centavos = 0 OR f.saldo_recebido_em IS NOT NULL THEN RETURN '{"estado":"ja_registrado"}'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.status_operational IN ('completed','cancelled') THEN
    RETURN '{"estado":"bloqueado"}';
  END IF;
  UPDATE public.turiva_fechamentos_whatsapp SET saldo_recebido_por = p_ator, saldo_recebido_em = now()
   WHERE booking_id = p_reserva;
  RETURN '{"estado":"registrado"}';
END $$;
REVOKE ALL ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) TO service_role;

-- ── Trava: não conclui com saldo do embarque em aberto ────────────────────
CREATE OR REPLACE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF new.status_operational = 'completed' AND old.status_operational IS DISTINCT FROM 'completed'
     AND EXISTS (SELECT FROM public.turiva_fechamentos_whatsapp f
                 WHERE f.booking_id = new.id AND f.saldo_centavos > 0 AND f.saldo_recebido_em IS NULL) THEN
    RAISE EXCEPTION 'saldo_whatsapp_pendente' USING ERRCODE = '23514';
  END IF;
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS turiva_fechamento_whatsapp_trava_conclusao ON public.bookings;
CREATE TRIGGER turiva_fechamento_whatsapp_trava_conclusao
  BEFORE UPDATE OF status_operational ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao();

COMMIT;
) OR
    (meio = 'cartao_externo_1x' AND referencia ~ '^NSU:[0-9]{6,12}
  passageiros        jsonb NOT NULL CHECK (jsonb_typeof(passageiros) = 'array'),
  registrado_por     uuid NOT NULL REFERENCES public.users(id),
  registrado_em      timestamptz NOT NULL DEFAULT now(),
  saldo_recebido_por uuid REFERENCES public.users(id),
  saldo_recebido_em  timestamptz,
  UNIQUE (cotacao_tipo, cotacao_id)
);
ALTER TABLE public.turiva_fechamentos_whatsapp ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.turiva_fechamentos_whatsapp FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.turiva_fechamentos_whatsapp TO service_role;

-- ── Fechar a cotação ──────────────────────────────────────────────────────
-- p_reserva: textos já montados pela API (origem, destino/roteiro, observações).
CREATE OR REPLACE FUNCTION public.turiva_fechar_cotacao_whatsapp(
  p_ator uuid, p_tipo text, p_cotacao uuid, p_operador uuid,
  p_total_centavos bigint, p_pago_centavos bigint, p_referencia text,
  p_passageiros jsonb, p_reserva jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
  SELECT * INTO op FROM public.users WHERE id = p_operador AND is_active AND user_type = 'operator';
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
REVOKE ALL ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) TO service_role;

-- ── Saldo recebido no embarque ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.turiva_saldo_whatsapp_recebido(p_ator uuid, p_reserva uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ator public.users; b public.bookings; f public.turiva_fechamentos_whatsapp;
BEGIN
  SELECT * INTO ator FROM public.users WHERE id = p_ator AND is_active;
  IF NOT FOUND OR ator.user_type NOT IN ('admin','operator') THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_reserva FOR UPDATE;
  IF NOT FOUND OR (ator.user_type = 'operator' AND b.operator_id IS DISTINCT FROM p_ator) THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO f FROM public.turiva_fechamentos_whatsapp WHERE booking_id = p_reserva FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"estado":"sem_fechamento"}'; END IF;
  IF f.saldo_centavos = 0 OR f.saldo_recebido_em IS NOT NULL THEN RETURN '{"estado":"ja_registrado"}'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.status_operational IN ('completed','cancelled') THEN
    RETURN '{"estado":"bloqueado"}';
  END IF;
  UPDATE public.turiva_fechamentos_whatsapp SET saldo_recebido_por = p_ator, saldo_recebido_em = now()
   WHERE booking_id = p_reserva;
  RETURN '{"estado":"registrado"}';
END $$;
REVOKE ALL ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) TO service_role;

-- ── Trava: não conclui com saldo do embarque em aberto ────────────────────
CREATE OR REPLACE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF new.status_operational = 'completed' AND old.status_operational IS DISTINCT FROM 'completed'
     AND EXISTS (SELECT FROM public.turiva_fechamentos_whatsapp f
                 WHERE f.booking_id = new.id AND f.saldo_centavos > 0 AND f.saldo_recebido_em IS NULL) THEN
    RAISE EXCEPTION 'saldo_whatsapp_pendente' USING ERRCODE = '23514';
  END IF;
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS turiva_fechamento_whatsapp_trava_conclusao ON public.bookings;
CREATE TRIGGER turiva_fechamento_whatsapp_trava_conclusao
  BEFORE UPDATE OF status_operational ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao();

COMMIT;
)
  ),
  responsavel        jsonb NOT NULL,
  responsavel_viaja  boolean NOT NULL,
  passageiros        jsonb NOT NULL CHECK (jsonb_typeof(passageiros) = 'array'),
  registrado_por     uuid NOT NULL REFERENCES public.users(id),
  registrado_em      timestamptz NOT NULL DEFAULT now(),
  saldo_recebido_por uuid REFERENCES public.users(id),
  saldo_recebido_em  timestamptz,
  UNIQUE (cotacao_tipo, cotacao_id)
);
ALTER TABLE public.turiva_fechamentos_whatsapp ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.turiva_fechamentos_whatsapp FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.turiva_fechamentos_whatsapp TO service_role;

-- ── Fechar a cotação ──────────────────────────────────────────────────────
-- p_reserva: textos já montados pela API (origem, destino/roteiro, observações).
CREATE OR REPLACE FUNCTION public.turiva_fechar_cotacao_whatsapp(
  p_ator uuid, p_tipo text, p_cotacao uuid, p_operador uuid,
  p_total_centavos bigint, p_pago_centavos bigint, p_referencia text,
  p_passageiros jsonb, p_reserva jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
  SELECT * INTO op FROM public.users WHERE id = p_operador AND is_active AND user_type = 'operator';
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
REVOKE ALL ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) TO service_role;

-- ── Saldo recebido no embarque ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.turiva_saldo_whatsapp_recebido(p_ator uuid, p_reserva uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ator public.users; b public.bookings; f public.turiva_fechamentos_whatsapp;
BEGIN
  SELECT * INTO ator FROM public.users WHERE id = p_ator AND is_active;
  IF NOT FOUND OR ator.user_type NOT IN ('admin','operator') THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_reserva FOR UPDATE;
  IF NOT FOUND OR (ator.user_type = 'operator' AND b.operator_id IS DISTINCT FROM p_ator) THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO f FROM public.turiva_fechamentos_whatsapp WHERE booking_id = p_reserva FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"estado":"sem_fechamento"}'; END IF;
  IF f.saldo_centavos = 0 OR f.saldo_recebido_em IS NOT NULL THEN RETURN '{"estado":"ja_registrado"}'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.status_operational IN ('completed','cancelled') THEN
    RETURN '{"estado":"bloqueado"}';
  END IF;
  UPDATE public.turiva_fechamentos_whatsapp SET saldo_recebido_por = p_ator, saldo_recebido_em = now()
   WHERE booking_id = p_reserva;
  RETURN '{"estado":"registrado"}';
END $$;
REVOKE ALL ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) TO service_role;

-- ── Trava: não conclui com saldo do embarque em aberto ────────────────────
CREATE OR REPLACE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF new.status_operational = 'completed' AND old.status_operational IS DISTINCT FROM 'completed'
     AND EXISTS (SELECT FROM public.turiva_fechamentos_whatsapp f
                 WHERE f.booking_id = new.id AND f.saldo_centavos > 0 AND f.saldo_recebido_em IS NULL) THEN
    RAISE EXCEPTION 'saldo_whatsapp_pendente' USING ERRCODE = '23514';
  END IF;
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS turiva_fechamento_whatsapp_trava_conclusao ON public.bookings;
CREATE TRIGGER turiva_fechamento_whatsapp_trava_conclusao
  BEFORE UPDATE OF status_operational ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao();

COMMIT;
 THEN
    RETURN '{"estado":"passageiros_invalidos"}';
  END IF;
  v_viaja := (p_reserva->>'responsavel_viaja')::boolean;
  n := jsonb_array_length(p_passageiros);
  IF n + v_viaja::int IS DISTINCT FROM q_people OR q_people < 1 OR q_people > 100 THEN
    RETURN '{"estado":"passageiros_invalidos"}';
  END IF;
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
REVOKE ALL ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) TO service_role;

-- ── Saldo recebido no embarque ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.turiva_saldo_whatsapp_recebido(p_ator uuid, p_reserva uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ator public.users; b public.bookings; f public.turiva_fechamentos_whatsapp;
BEGIN
  SELECT * INTO ator FROM public.users WHERE id = p_ator AND is_active;
  IF NOT FOUND OR ator.user_type NOT IN ('admin','operator') THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_reserva FOR UPDATE;
  IF NOT FOUND OR (ator.user_type = 'operator' AND b.operator_id IS DISTINCT FROM p_ator) THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO f FROM public.turiva_fechamentos_whatsapp WHERE booking_id = p_reserva FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"estado":"sem_fechamento"}'; END IF;
  IF f.saldo_centavos = 0 OR f.saldo_recebido_em IS NOT NULL THEN RETURN '{"estado":"ja_registrado"}'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.status_operational IN ('completed','cancelled') THEN
    RETURN '{"estado":"bloqueado"}';
  END IF;
  UPDATE public.turiva_fechamentos_whatsapp SET saldo_recebido_por = p_ator, saldo_recebido_em = now()
   WHERE booking_id = p_reserva;
  RETURN '{"estado":"registrado"}';
END $$;
REVOKE ALL ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) TO service_role;

-- ── Trava: não conclui com saldo do embarque em aberto ────────────────────
CREATE OR REPLACE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF new.status_operational = 'completed' AND old.status_operational IS DISTINCT FROM 'completed'
     AND EXISTS (SELECT FROM public.turiva_fechamentos_whatsapp f
                 WHERE f.booking_id = new.id AND f.saldo_centavos > 0 AND f.saldo_recebido_em IS NULL) THEN
    RAISE EXCEPTION 'saldo_whatsapp_pendente' USING ERRCODE = '23514';
  END IF;
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS turiva_fechamento_whatsapp_trava_conclusao ON public.bookings;
CREATE TRIGGER turiva_fechamento_whatsapp_trava_conclusao
  BEFORE UPDATE OF status_operational ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao();

COMMIT;
) OR
    (meio = 'cartao_externo_1x' AND referencia ~ '^NSU:[0-9]{6,12}
  passageiros        jsonb NOT NULL CHECK (jsonb_typeof(passageiros) = 'array'),
  registrado_por     uuid NOT NULL REFERENCES public.users(id),
  registrado_em      timestamptz NOT NULL DEFAULT now(),
  saldo_recebido_por uuid REFERENCES public.users(id),
  saldo_recebido_em  timestamptz,
  UNIQUE (cotacao_tipo, cotacao_id)
);
ALTER TABLE public.turiva_fechamentos_whatsapp ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.turiva_fechamentos_whatsapp FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.turiva_fechamentos_whatsapp TO service_role;

-- ── Fechar a cotação ──────────────────────────────────────────────────────
-- p_reserva: textos já montados pela API (origem, destino/roteiro, observações).
CREATE OR REPLACE FUNCTION public.turiva_fechar_cotacao_whatsapp(
  p_ator uuid, p_tipo text, p_cotacao uuid, p_operador uuid,
  p_total_centavos bigint, p_pago_centavos bigint, p_referencia text,
  p_passageiros jsonb, p_reserva jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
  SELECT * INTO op FROM public.users WHERE id = p_operador AND is_active AND user_type = 'operator';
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
REVOKE ALL ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) TO service_role;

-- ── Saldo recebido no embarque ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.turiva_saldo_whatsapp_recebido(p_ator uuid, p_reserva uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ator public.users; b public.bookings; f public.turiva_fechamentos_whatsapp;
BEGIN
  SELECT * INTO ator FROM public.users WHERE id = p_ator AND is_active;
  IF NOT FOUND OR ator.user_type NOT IN ('admin','operator') THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_reserva FOR UPDATE;
  IF NOT FOUND OR (ator.user_type = 'operator' AND b.operator_id IS DISTINCT FROM p_ator) THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO f FROM public.turiva_fechamentos_whatsapp WHERE booking_id = p_reserva FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"estado":"sem_fechamento"}'; END IF;
  IF f.saldo_centavos = 0 OR f.saldo_recebido_em IS NOT NULL THEN RETURN '{"estado":"ja_registrado"}'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.status_operational IN ('completed','cancelled') THEN
    RETURN '{"estado":"bloqueado"}';
  END IF;
  UPDATE public.turiva_fechamentos_whatsapp SET saldo_recebido_por = p_ator, saldo_recebido_em = now()
   WHERE booking_id = p_reserva;
  RETURN '{"estado":"registrado"}';
END $$;
REVOKE ALL ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) TO service_role;

-- ── Trava: não conclui com saldo do embarque em aberto ────────────────────
CREATE OR REPLACE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF new.status_operational = 'completed' AND old.status_operational IS DISTINCT FROM 'completed'
     AND EXISTS (SELECT FROM public.turiva_fechamentos_whatsapp f
                 WHERE f.booking_id = new.id AND f.saldo_centavos > 0 AND f.saldo_recebido_em IS NULL) THEN
    RAISE EXCEPTION 'saldo_whatsapp_pendente' USING ERRCODE = '23514';
  END IF;
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS turiva_fechamento_whatsapp_trava_conclusao ON public.bookings;
CREATE TRIGGER turiva_fechamento_whatsapp_trava_conclusao
  BEFORE UPDATE OF status_operational ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao();

COMMIT;
)
  ),
  responsavel        jsonb NOT NULL,
  responsavel_viaja  boolean NOT NULL,
  passageiros        jsonb NOT NULL CHECK (jsonb_typeof(passageiros) = 'array'),
  registrado_por     uuid NOT NULL REFERENCES public.users(id),
  registrado_em      timestamptz NOT NULL DEFAULT now(),
  saldo_recebido_por uuid REFERENCES public.users(id),
  saldo_recebido_em  timestamptz,
  UNIQUE (cotacao_tipo, cotacao_id)
);
ALTER TABLE public.turiva_fechamentos_whatsapp ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.turiva_fechamentos_whatsapp FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.turiva_fechamentos_whatsapp TO service_role;

-- ── Fechar a cotação ──────────────────────────────────────────────────────
-- p_reserva: textos já montados pela API (origem, destino/roteiro, observações).
CREATE OR REPLACE FUNCTION public.turiva_fechar_cotacao_whatsapp(
  p_ator uuid, p_tipo text, p_cotacao uuid, p_operador uuid,
  p_total_centavos bigint, p_pago_centavos bigint, p_referencia text,
  p_passageiros jsonb, p_reserva jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
  SELECT * INTO op FROM public.users WHERE id = p_operador AND is_active AND user_type = 'operator';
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
REVOKE ALL ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_fechar_cotacao_whatsapp(uuid,text,uuid,uuid,bigint,bigint,text,jsonb,jsonb) TO service_role;

-- ── Saldo recebido no embarque ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.turiva_saldo_whatsapp_recebido(p_ator uuid, p_reserva uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ator public.users; b public.bookings; f public.turiva_fechamentos_whatsapp;
BEGIN
  SELECT * INTO ator FROM public.users WHERE id = p_ator AND is_active;
  IF NOT FOUND OR ator.user_type NOT IN ('admin','operator') THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_reserva FOR UPDATE;
  IF NOT FOUND OR (ator.user_type = 'operator' AND b.operator_id IS DISTINCT FROM p_ator) THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO f FROM public.turiva_fechamentos_whatsapp WHERE booking_id = p_reserva FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"estado":"sem_fechamento"}'; END IF;
  IF f.saldo_centavos = 0 OR f.saldo_recebido_em IS NOT NULL THEN RETURN '{"estado":"ja_registrado"}'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.status_operational IN ('completed','cancelled') THEN
    RETURN '{"estado":"bloqueado"}';
  END IF;
  UPDATE public.turiva_fechamentos_whatsapp SET saldo_recebido_por = p_ator, saldo_recebido_em = now()
   WHERE booking_id = p_reserva;
  RETURN '{"estado":"registrado"}';
END $$;
REVOKE ALL ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) TO service_role;

-- ── Trava: não conclui com saldo do embarque em aberto ────────────────────
CREATE OR REPLACE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF new.status_operational = 'completed' AND old.status_operational IS DISTINCT FROM 'completed'
     AND EXISTS (SELECT FROM public.turiva_fechamentos_whatsapp f
                 WHERE f.booking_id = new.id AND f.saldo_centavos > 0 AND f.saldo_recebido_em IS NULL) THEN
    RAISE EXCEPTION 'saldo_whatsapp_pendente' USING ERRCODE = '23514';
  END IF;
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS turiva_fechamento_whatsapp_trava_conclusao ON public.bookings;
CREATE TRIGGER turiva_fechamento_whatsapp_trava_conclusao
  BEFORE UPDATE OF status_operational ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.turiva_fechamento_whatsapp_trava_conclusao();

COMMIT;

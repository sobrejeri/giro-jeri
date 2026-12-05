-- Align post-payment parking confirmation with the capacity-by-type rule of the accept step.
-- No historical data rewrite, no gateway call, no automatic refund, no grant change.
-- The old function still exists in migration 109 for review of a possible rollback.
CREATE OR REPLACE FUNCTION public.parking_confirm_payment(
  p_reservation_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  r parking_reservations%ROWTYPE;
  v_lot_id uuid;
  v_lot parking_lots%ROWTYPE;
  v_type_cap integer;
  v_cap integer;
  v_pico integer;
BEGIN
  SELECT lot_id INTO v_lot_id FROM parking_reservations WHERE id=p_reservation_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  -- Use a mesma ordem que o aceite: unidade primeiro, depois a reserva.
  -- Releia o estado DEPOIS da trava, para duas confirmações simultâneas
  -- não emitirem dois sucessos iniciais nem regravarem o bloqueio.
  PERFORM pg_advisory_xact_lock(hashtext(v_lot_id::text));
  SELECT * INTO r FROM parking_reservations WHERE id=p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;
  IF r.lot_id IS DISTINCT FROM v_lot_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_state', 'status', r.status);
  END IF;
  IF r.payment_status = 'paid'
     OR r.status IN ('confirmed','in_lot','withdrawal_requested','withdrawal_authorized','completed') THEN
    RETURN jsonb_build_object('ok', true, 'already', true);
  END IF;
  IF r.status <> 'accepted_awaiting_payment' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_state', 'status', r.status);
  END IF;

  SELECT * INTO v_lot FROM parking_lots WHERE id=r.lot_id;
  SELECT capacity INTO v_type_cap
    FROM parking_tariffs
   WHERE lot_id=r.lot_id AND vehicle_type=r.vehicle_type AND is_active=true AND capacity IS NOT NULL
   ORDER BY version DESC, created_at DESC, id DESC
   LIMIT 1;
  v_cap := COALESCE(v_type_cap, v_lot.capacity);

  -- Pico de ocupação no intervalo, EXCLUINDO os blocos desta própria reserva
  -- (vamos reemitir o confirmado abaixo). Cobre o caso do hold expirado.
  WITH ativos AS (
    SELECT start_at, end_at, qty
      FROM parking_capacity_blocks
     WHERE lot_id = r.lot_id AND status = 'active'
       AND reservation_id IS DISTINCT FROM r.id
       AND (v_type_cap IS NULL OR vehicle_type = r.vehicle_type)
       AND (kind = 'confirmed' OR (kind = 'temp_hold' AND (expires_at IS NULL OR expires_at > now())) OR kind = 'admin')
       AND start_at < r.end_at AND end_at > r.start_at
  ),
  pontos AS (
    SELECT r.start_at AS t
    UNION SELECT start_at FROM ativos WHERE start_at > r.start_at AND start_at < r.end_at
  ),
  ocup AS (
    SELECT COALESCE((SELECT sum(a.qty) FROM ativos a WHERE a.start_at <= p.t AND p.t < a.end_at), 0) AS c
      FROM pontos p
  )
  SELECT COALESCE(max(c), 0) INTO v_pico FROM ocup;

  IF v_pico + 1 > v_cap THEN
    -- Pagou mas a vaga foi comprometida: não confirma. Solta o hold morto e
    -- sinaliza para o tratamento de estorno (não descarta o pagamento).
    UPDATE parking_capacity_blocks SET status = 'released'
      WHERE reservation_id = r.id AND status = 'active';
    RETURN jsonb_build_object('ok', false, 'error', 'no_capacity');
  END IF;

  -- Reemite o bloqueio como CONFIRMADO (solta holds antigos desta reserva).
  UPDATE parking_capacity_blocks SET status = 'released'
    WHERE reservation_id = r.id AND status = 'active';
  INSERT INTO parking_capacity_blocks (lot_id, reservation_id, kind, vehicle_type, start_at, end_at, qty, status)
  VALUES (r.lot_id, r.id, 'confirmed', r.vehicle_type, r.start_at, r.end_at, 1, 'active');

  UPDATE parking_reservations
     SET status = 'confirmed', payment_status = 'paid', updated_at = now()
   WHERE id = r.id;

  RETURN jsonb_build_object('ok', true);
END $$;

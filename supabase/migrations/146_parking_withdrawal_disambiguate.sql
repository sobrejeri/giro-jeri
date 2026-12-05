-- Correct the ambiguous record/table alias in the withdrawal transaction.
-- Preserve the existing RPC signature and restrict it to the Turiva backend.
CREATE OR REPLACE FUNCTION public.parking_consume_withdrawal(
  p_lot_id uuid, p_candidate_hashes text[], p_actor uuid
) RETURNS jsonb
LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  pending_row public.parking_withdrawals%ROWTYPE;
  reservation_row public.parking_reservations%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_lot_id::text));

  SELECT pw.* INTO pending_row
    FROM public.parking_withdrawals pw
    JOIN public.parking_reservations pr ON pr.id = pw.reservation_id
   WHERE pr.lot_id = p_lot_id
     AND pw.status = 'pending'
     AND pw.pin_hash = ANY(p_candidate_hashes)
   LIMIT 1;

  IF NOT FOUND THEN
    UPDATE public.parking_withdrawals pw
       SET attempts = pw.attempts + 1,
           status = CASE WHEN pw.attempts + 1 >= pw.max_attempts THEN 'expired' ELSE pw.status END
      FROM public.parking_reservations pr
     WHERE pw.reservation_id = pr.id AND pr.lot_id = p_lot_id
       AND pw.status = 'pending' AND pw.expires_at > now();
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin');
  END IF;

  IF pending_row.expires_at <= now() THEN
    UPDATE public.parking_withdrawals SET status = 'expired'
      WHERE id = pending_row.id AND status = 'pending';
    RETURN jsonb_build_object('ok', false, 'error', 'expired');
  END IF;

  SELECT * INTO reservation_row FROM public.parking_reservations
    WHERE id = pending_row.reservation_id FOR UPDATE;
  IF NOT FOUND OR reservation_row.status NOT IN ('in_lot','withdrawal_requested','withdrawal_authorized') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_state', 'status', reservation_row.status);
  END IF;

  UPDATE public.parking_withdrawals
     SET status = 'consumed', consumed_at = now(), consumed_by = p_actor
   WHERE id = pending_row.id AND status = 'pending';

  UPDATE public.parking_stays SET exited_at = now(), exited_by = p_actor
   WHERE reservation_id = reservation_row.id AND exited_at IS NULL;

  UPDATE public.parking_capacity_blocks SET status = 'released'
   WHERE reservation_id = reservation_row.id AND status = 'active';

  UPDATE public.parking_reservations
     SET status = 'completed', completed_at = now(), updated_at = now()
   WHERE id = reservation_row.id;

  RETURN jsonb_build_object('ok', true, 'reservation_id', reservation_row.id, 'code', reservation_row.code);
END $$;

REVOKE ALL ON FUNCTION public.parking_consume_withdrawal(uuid,text[],uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.parking_consume_withdrawal(uuid,text[],uuid) TO service_role;

-- The quote and its unpaid reservation commit together; retries reuse that
-- reservation. This does not charge, set a driver, or dispatch the transfer.
CREATE OR REPLACE FUNCTION public.accept_transfer_quote(p_quote_id uuid, p_buyer_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp
AS $$
DECLARE
  q public.transfer_quotes%ROWTYPE;
  b public.bookings%ROWTYPE;
  checked_at timestamptz;
  departure timestamptz;
  lead_hours numeric;
  setting text;
BEGIN
  SELECT * INTO q FROM public.transfer_quotes
    WHERE id=p_quote_id AND user_id=p_buyer_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('state','not_found'); END IF;

  IF q.status='accepted' THEN
    SELECT * INTO b FROM public.bookings
      WHERE id=q.booking_id AND user_id=p_buyer_id AND service_type='transfer' AND service_id=q.id;
    IF NOT FOUND OR b.status_commercial IN ('cancelled','refunded') THEN
      RETURN jsonb_build_object('state','manual_review');
    END IF;
    RETURN jsonb_build_object('state','already_accepted','booking_id',b.id,'booking_code',b.booking_code,
      'quoted_price',b.total_amount);
  END IF;
  IF q.status='expired' THEN RETURN jsonb_build_object('state','expired'); END IF;
  IF q.status<>'quoted' THEN RETURN jsonb_build_object('state','unavailable'); END IF;
  checked_at := clock_timestamp();
  IF q.expires_at IS NOT NULL AND q.expires_at<=checked_at THEN
    UPDATE public.transfer_quotes SET status='expired' WHERE id=q.id;
    RETURN jsonb_build_object('state','expired');
  END IF;

  IF q.quoted_price IS NULL OR q.quoted_price<=0 OR q.quoted_price::text='NaN'
      OR q.people_count NOT BETWEEN 1 AND 50
      OR NOT EXISTS (SELECT 1 FROM public.users WHERE id=q.quoted_by_user_id
        AND is_active IS TRUE AND user_type IN ('operator','admin')) THEN
    RETURN jsonb_build_object('state','unavailable');
  END IF;
  IF q.route_id IS NOT NULL THEN
    SELECT t.min_advance_hours INTO lead_hours FROM public.transfer_routes r
      JOIN public.transfers t ON t.id=r.transfer_id WHERE r.id=q.route_id AND r.is_active AND t.is_active;
    IF NOT FOUND THEN RETURN jsonb_build_object('state','unavailable'); END IF;
  END IF;
  IF lead_hours IS NULL THEN
    SELECT setting_value INTO setting FROM public.system_settings WHERE setting_key='transfer_min_advance_hours';
    lead_hours := CASE WHEN setting ~ '^[0-9]{1,4}([.][0-9]{1,6})?$' THEN setting::numeric ELSE 3 END;
  END IF;
  departure := (q.service_date + q.service_time) AT TIME ZONE 'America/Fortaleza';
  IF departure<=checked_at OR departure<checked_at + make_interval(secs => greatest(lead_hours,0)::double precision * 3600) THEN
    RETURN jsonb_build_object('state','too_late');
  END IF;

  INSERT INTO public.bookings (booking_code,user_id,region_id,service_type,service_id,operator_id,
    booking_mode,service_date,service_time,people_count,origin_text,destination_text,pickup_latitude,
    pickup_longitude,pickup_place_name,total_amount,status_commercial,status_operational,payment_status,acceptance_expires_at)
  VALUES ('GJ'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16)),
    q.user_id,q.region_id,'transfer',q.id,q.quoted_by_user_id,'private',q.service_date,q.service_time,
    q.people_count,q.origin_place_name,q.destination_place_name,q.origin_latitude,q.origin_longitude,
    q.origin_place_name,q.quoted_price,'awaiting_payment','assigned','pending',least(departure,checked_at+interval '24 hours'))
  RETURNING * INTO b;
  UPDATE public.transfer_quotes SET status='accepted', client_responded_at=checked_at, booking_id=b.id WHERE id=q.id;

  RETURN jsonb_build_object('state','accepted','booking_id',b.id,'booking_code',b.booking_code,'quoted_price',b.total_amount);
END $$;

REVOKE ALL ON FUNCTION public.accept_transfer_quote(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_transfer_quote(uuid,uuid) TO service_role;

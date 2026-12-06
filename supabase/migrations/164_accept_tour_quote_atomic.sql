-- Accept one privately quoted tour and create its unpaid booking together.
-- No payment, dispatcher, service-order or customer notification is called.
CREATE FUNCTION public.accept_tour_quote(p_quote_id uuid,p_buyer_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  q public.tour_quotes%ROWTYPE;
  b public.bookings%ROWTYPE;
  t public.tours%ROWTYPE;
  checked_at timestamptz;
  local_now timestamp;
  slot_time time;
  departure timestamptz;
  cutoff time;
  lead_hours int := 3;
  itinerary text;
BEGIN
  SELECT * INTO q FROM public.tour_quotes WHERE id=p_quote_id AND user_id=p_buyer_id FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"state":"not_found"}'; END IF;
  IF q.status IN ('accepted','paid') THEN
    SELECT * INTO b FROM public.bookings WHERE id=q.booking_id AND user_id=p_buyer_id AND service_type='tour' AND service_id=q.id;
    IF NOT FOUND OR b.status_commercial::text IN ('cancelled','refunded','expired') THEN RETURN '{"state":"manual_review"}'; END IF;
    RETURN jsonb_build_object('state','already_accepted','booking_id',b.id,'booking_code',b.booking_code,'quoted_price',b.total_amount);
  END IF;
  IF q.status='expired' THEN RETURN '{"state":"expired"}'; END IF;
  IF q.status IS DISTINCT FROM 'quoted' THEN RETURN '{"state":"unavailable"}'; END IF;
  checked_at:=clock_timestamp();
  IF q.expires_at IS NOT NULL AND q.expires_at<=checked_at THEN
    UPDATE public.tour_quotes SET status='expired' WHERE id=q.id;
    RETURN '{"state":"expired"}';
  END IF;
  IF q.quoted_price IS NULL OR q.quoted_price<=0 OR q.quoted_price::text='NaN'
    OR q.people_count IS NULL OR q.people_count NOT BETWEEN 1 AND 200
    OR NULLIF(btrim(q.vehicle_type),'') IS NULL
    OR q.service_date IS NULL OR NOT isfinite(q.service_date) OR q.service_time IS NULL OR q.service_time>=time '24:00'
    OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=q.quoted_by_user_id AND is_active IS TRUE AND user_type IN ('operator','admin'))
  THEN RETURN '{"state":"unavailable"}'; END IF;
  IF q.tour_id IS NOT NULL THEN
    SELECT * INTO t FROM public.tours WHERE id=q.tour_id AND is_active IS TRUE FOR SHARE;
    IF NOT FOUND THEN RETURN '{"state":"unavailable"}'; END IF;
    IF t.min_advance_hours>=0 THEN lead_hours:=t.min_advance_hours; END IF;
  END IF;
  -- Match the minute-based deadline and configured same-day cutoff displayed in the quote UI.
  slot_time:=date_trunc('minute',q.service_time-time '00:00') + time '00:00';
  cutoff:=COALESCE(date_trunc('minute',t.booking_cutoff_time-time '00:00')+time '00:00',time '12:00');
  local_now:=checked_at AT TIME ZONE 'America/Fortaleza';
  departure:=(q.service_date+slot_time) AT TIME ZONE 'America/Fortaleza';
  IF departure<date_trunc('minute',checked_at+make_interval(hours=>lead_hours))+interval '1 minute'
    OR (q.service_date=local_now::date AND local_now::time>=cutoff)
  THEN RETURN '{"state":"too_late"}'; END IF;
  IF (t.service_window_start IS NOT NULL AND slot_time<date_trunc('minute',t.service_window_start-time '00:00')+time '00:00')
    OR (t.service_window_end IS NOT NULL AND slot_time>date_trunc('minute',t.service_window_end-time '00:00')+time '00:00')
  THEN RETURN '{"state":"outside_window"}'; END IF;

  SELECT concat_ws(' → ', q.origin_place_name, string_agg(NULLIF(btrim(s.value->>'name'),''),' → ' ORDER BY s.n))
  INTO itinerary FROM jsonb_array_elements(CASE WHEN jsonb_typeof(q.stops)='array' THEN q.stops ELSE '[]'::jsonb END)
    WITH ORDINALITY s(value,n);

  INSERT INTO public.bookings (booking_code,user_id,region_id,service_type,service_id,operator_id,booking_mode,
    service_date,service_time,people_count,origin_text,destination_text,pickup_latitude,pickup_longitude,pickup_place_name,
    special_notes,subtotal_amount,total_amount,status_commercial,status_operational,payment_status,acceptance_expires_at)
  VALUES ('GJ'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16)),q.user_id,q.region_id,'tour',q.id,
    q.quoted_by_user_id,'private',q.service_date,slot_time,q.people_count,q.origin_place_name,left(itinerary,300),
    q.origin_latitude,q.origin_longitude,q.origin_place_name,
    NULLIF(concat_ws(' · ', CASE WHEN t.name IS NOT NULL THEN 'Passeio: '||t.name END,
      'Veículo: '||q.vehicle_type, CASE WHEN length(itinerary)>300 THEN 'Roteiro: '||itinerary END,q.special_notes),''),
    q.quoted_price,q.quoted_price,'awaiting_payment','assigned','pending',least(departure,checked_at+interval '24 hours'))
  RETURNING * INTO b;
  UPDATE public.tour_quotes SET status='accepted',client_responded_at=checked_at,booking_id=b.id WHERE id=q.id;
  RETURN jsonb_build_object('state','accepted','booking_id',b.id,'booking_code',b.booking_code,'quoted_price',b.total_amount);
END $$;
REVOKE ALL ON FUNCTION public.accept_tour_quote(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.accept_tour_quote(uuid,uuid) TO service_role;

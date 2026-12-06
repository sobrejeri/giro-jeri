-- Staging contract only. Do not attach a gateway to this RPC until its
-- provider-side idempotency, terminal-state reconciliation, and handling
-- of a missing/ambiguous response are verified. Migration 158 still blocks
-- every hold from the normal payment route.
CREATE TABLE public.transfer_fleet_pix_windows (
  booking_id uuid PRIMARY KEY REFERENCES public.transfer_fleet_allocations(booking_id) ON DELETE RESTRICT,
  request_key uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  planned_at timestamptz NOT NULL,
  pix_expires_at timestamptz NOT NULL,
  reconcile_until timestamptz NOT NULL,
  CHECK (pix_expires_at = planned_at + interval '31 minutes'),
  CHECK (reconcile_until = pix_expires_at + interval '5 minutes')
);
ALTER TABLE public.transfer_fleet_pix_windows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.transfer_fleet_pix_windows FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.plan_transfer_fleet_pix_window(p_booking_id uuid,p_buyer_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,pg_temp AS $$
DECLARE
  b public.bookings%ROWTYPE;
  a public.transfer_fleet_allocations%ROWTYPE;
  w public.transfer_fleet_pix_windows%ROWTYPE;
  t timestamptz;
  quote_limit timestamptz;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.system_settings WHERE setting_key='transfer_fleet_pix_window_test_enabled'
                AND setting_value='true') THEN RETURN jsonb_build_object('state','disabled'); END IF;
  SELECT * INTO b FROM public.bookings WHERE id=p_booking_id AND user_id=p_buyer_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('state','not_found'); END IF;
  IF b.service_type IS DISTINCT FROM 'transfer' OR b.booking_mode IS DISTINCT FROM 'private'
     OR b.status_commercial IS DISTINCT FROM 'awaiting_payment' OR b.payment_status IS DISTINCT FROM 'pending'
  THEN RETURN jsonb_build_object('state','unavailable'); END IF;
  SELECT * INTO a FROM public.transfer_fleet_allocations WHERE booking_id=b.id;
  IF NOT FOUND OR a.hold_expires_at IS NULL OR a.released_at IS NOT NULL
  THEN RETURN jsonb_build_object('state','unavailable'); END IF;
  PERFORM id FROM public.transfer_fleet_resources WHERE id IN (a.driver_id,a.vehicle_id) ORDER BY id FOR UPDATE;
  SELECT * INTO a FROM public.transfer_fleet_allocations WHERE booking_id=b.id FOR UPDATE;
  t := clock_timestamp();
  IF a.hold_expires_at<=t OR a.released_at IS NOT NULL THEN RETURN jsonb_build_object('state','hold_expired'); END IF;

  SELECT * INTO w FROM public.transfer_fleet_pix_windows WHERE booking_id=b.id;
  IF FOUND THEN
    IF w.pix_expires_at<=t THEN RETURN jsonb_build_object('state','pix_window_expired'); END IF;
    IF w.reconcile_until IS DISTINCT FROM a.hold_expires_at OR b.acceptance_expires_at IS DISTINCT FROM w.pix_expires_at
    THEN RETURN jsonb_build_object('state','unavailable'); END IF;
    RETURN jsonb_build_object('state','already_planned','request_key',w.request_key,
      'pix_expires_at',w.pix_expires_at,'hold_until',w.reconcile_until);
  END IF;

  SELECT q.expires_at INTO quote_limit FROM public.transfer_quotes q
    JOIN public.transfer_routes r ON r.id=q.route_id AND r.is_active
    JOIN public.transfers s ON s.id=r.transfer_id AND s.is_active
    JOIN public.transfer_fleet_route_rules rules ON rules.route_id=r.id
    WHERE q.id=b.service_id AND q.booking_id=b.id AND q.user_id=p_buyer_id AND q.status='accepted'
      AND (b.service_date+b.service_time) AT TIME ZONE 'America/Fortaleza'=lower(a.booked_during)
      AND upper(a.booked_during)=lower(a.booked_during)+make_interval(mins=>rules.duration_minutes+rules.turnaround_minutes);
  IF NOT FOUND OR quote_limit IS NULL OR a.hold_expires_at IS DISTINCT FROM b.acceptance_expires_at
     OR NOT EXISTS (SELECT 1 FROM public.users WHERE id=b.operator_id AND is_active IS TRUE AND user_type='operator')
     OR NOT EXISTS (
       SELECT 1 FROM public.transfer_fleet_resources d
       JOIN public.users u ON u.id=d.driver_user_id AND u.is_active IS TRUE
       JOIN public.transfer_fleet_resources v ON v.id=a.vehicle_id AND v.kind='vehicle' AND v.active
       WHERE d.id=a.driver_id AND d.kind='driver' AND d.active
         AND d.operator_id=b.operator_id AND v.operator_id=b.operator_id AND v.seats>=b.people_count
         AND EXISTS (SELECT 1 FROM public.transfer_fleet_availability f WHERE f.resource_id=d.id AND f.available_during @> a.booked_during)
         AND EXISTS (SELECT 1 FROM public.transfer_fleet_availability f WHERE f.resource_id=v.id AND f.available_during @> a.booked_during)
     )
  THEN RETURN jsonb_build_object('state','unavailable'); END IF;

  IF t+interval '36 minutes'>=lower(a.booked_during) OR t+interval '36 minutes'>quote_limit THEN
    RETURN jsonb_build_object('state','insufficient_window');
  END IF;

  INSERT INTO public.transfer_fleet_pix_windows(booking_id,planned_at,pix_expires_at,reconcile_until)
    VALUES (b.id,t,t+interval '31 minutes',t+interval '36 minutes') RETURNING * INTO w;
  UPDATE public.transfer_fleet_allocations SET hold_expires_at=w.reconcile_until WHERE booking_id=b.id;
  UPDATE public.bookings SET acceptance_expires_at=w.pix_expires_at WHERE id=b.id;
  RETURN jsonb_build_object('state','planned','request_key',w.request_key,
    'pix_expires_at',w.pix_expires_at,'hold_until',w.reconcile_until);
END $$;
REVOKE ALL ON FUNCTION public.plan_transfer_fleet_pix_window(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.plan_transfer_fleet_pix_window(uuid,uuid) TO service_role;

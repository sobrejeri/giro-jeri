BEGIN;
CREATE SCHEMA turiva_transfer_review;
REVOKE ALL ON SCHEMA turiva_transfer_review FROM PUBLIC, anon, authenticated, service_role;

-- Independently paused. No allowlist row, real booking mutation, or external
-- side-effect path is installed. One explicitly enrolled transfer per window.
CREATE TABLE turiva_transfer_review.transfer_review_window (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  id uuid NOT NULL UNIQUE DEFAULT pg_catalog.gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id),
  reviewer_id uuid NOT NULL REFERENCES public.users(id),
  enabled boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL CHECK (pg_catalog.isfinite(expires_at))
);
CREATE TABLE turiva_transfer_review.transfer_review_verdicts (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  window_id uuid NOT NULL,
  booking_id uuid NOT NULL,
  reviewer_id uuid NOT NULL,
  revision text NOT NULL CHECK (revision ~ '^[0-9a-f]{64}$'),
  decision text NOT NULL CHECK (decision IN ('approve','reject')),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  UNIQUE (window_id,booking_id,revision)
);
ALTER TABLE turiva_transfer_review.transfer_review_window ENABLE ROW LEVEL SECURITY;
ALTER TABLE turiva_transfer_review.transfer_review_verdicts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON turiva_transfer_review.transfer_review_window,turiva_transfer_review.transfer_review_verdicts
  FROM PUBLIC, anon, authenticated, service_role;

-- No actor parameter: PostgREST supplies auth.uid() from the caller's signed
-- user session. Do not invoke this function with a service credential.
CREATE FUNCTION public.turiva_private_transfer_human_review_v1(
  p_booking_id uuid, p_decision text DEFAULT NULL, p_revision text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp SET TimeZone='UTC' SET DateStyle='ISO, YMD'
AS $review$
DECLARE
  w turiva_transfer_review.transfer_review_window%ROWTYPE;
  viewer uuid;
  context_fields jsonb;
  rev text;
  latest_decision text;
  inserted uuid;
  instant timestamptz;
BEGIN
  IF auth.uid() IS NULL OR p_booking_id IS NULL THEN RETURN NULL; END IF;
  IF (p_decision IS NULL AND p_revision IS NOT NULL)
     OR (p_decision IS NOT NULL AND (p_decision NOT IN ('approve','reject')
       OR p_revision IS NULL OR p_revision !~ '^[0-9a-f]{64}$')) THEN RETURN NULL; END IF;

  -- Revoke/pause waits for an in-flight decision to commit. New decisions
  -- after pause are denied. Bind the privileged role again inside the DB.
  SELECT * INTO w FROM turiva_transfer_review.transfer_review_window WHERE singleton AND booking_id=p_booking_id FOR SHARE;
  instant := clock_timestamp();
  IF w.enabled IS DISTINCT FROM true OR w.expires_at <= instant OR w.expires_at > instant+interval '30 minutes' THEN
    RETURN NULL;
  END IF;
  SELECT u.id INTO viewer FROM public.users u
    WHERE u.id=w.reviewer_id AND u.auth_id=auth.uid() AND u.is_active AND u.user_type='admin'
    FOR SHARE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  -- private_transfer_operation_enabled is deliberately neither required nor
  -- changed: this journal cannot start that separate commercial workflow.
  SELECT jsonb_build_object('bookingId', b.id, 'updatedAt', b.updated_at, 'serviceDate', b.service_date,
    'serviceTime', b.service_time, 'peopleCount', b.people_count, 'commercialStatus', b.status_commercial,
    'operationalStatus', b.status_operational, 'paymentStatus', b.payment_status,
    'operator',b.operator_id, 'region',b.region_id, 'service',b.service_id)
  INTO context_fields
  FROM public.bookings b JOIN public.private_transfer_operation_scope sc ON sc.booking_id=b.id
  JOIN public.users buyer ON buyer.id=sc.buyer_id AND buyer.is_active AND buyer.user_type='tourist'
  JOIN public.users op ON op.id=sc.operator_id AND op.is_active AND op.user_type='operator'
  WHERE b.id=p_booking_id AND b.service_type='transfer' AND b.booking_mode='private'
    AND b.order_group_id IS NULL AND b.status_commercial='awaiting_acceptance'
    AND b.service_date+b.service_time > (clock_timestamp() AT TIME ZONE 'America/Fortaleza')
    AND b.status_operational NOT IN ('cancelled','completed') AND b.payment_status='pending'
    AND b.user_id=sc.buyer_id AND b.operator_id=sc.operator_id AND viewer NOT IN(sc.buyer_id,sc.operator_id)
    AND sc.revoked_at IS NULL AND sc.authorized_at<=clock_timestamp() AND sc.enabled_until>clock_timestamp()
    AND w.expires_at<=sc.enabled_until
    AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.booking_id=b.id)
  FOR SHARE OF b,sc,buyer,op;
  IF NOT FOUND OR w.expires_at<=clock_timestamp() THEN RETURN NULL; END IF;
  rev := encode(sha256(convert_to(context_fields::text, 'UTF8')), 'hex');
  IF p_decision IS NULL THEN
    SELECT v.decision INTO latest_decision FROM turiva_transfer_review.transfer_review_verdicts v
      WHERE v.window_id=w.id AND v.booking_id=p_booking_id AND v.revision=rev;
    RETURN jsonb_build_object('state','ready','revision',rev,'effect','none','decision',latest_decision,
      'serviceDate',context_fields->'serviceDate','serviceTime',context_fields->'serviceTime',
      'peopleCount',context_fields->'peopleCount','commercialStatus','awaiting_acceptance');
  END IF;
  IF p_revision<>rev THEN RETURN jsonb_build_object('state','stale','effect','none'); END IF;
  INSERT INTO turiva_transfer_review.transfer_review_verdicts(window_id,booking_id,reviewer_id,revision,decision)
    VALUES(w.id,p_booking_id,viewer,rev,p_decision) ON CONFLICT(window_id,booking_id,revision) DO NOTHING RETURNING id INTO inserted;
  RETURN jsonb_build_object('state',CASE WHEN inserted IS NULL THEN 'duplicate' ELSE 'recorded' END,'effect','none');
END;
$review$;
REVOKE ALL ON FUNCTION public.turiva_private_transfer_human_review_v1(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.turiva_private_transfer_human_review_v1(uuid,text,text) TO authenticated;
COMMENT ON FUNCTION public.turiva_private_transfer_human_review_v1(uuid,text,text) IS
  'One pre-enrolled private transfer; logs authenticated human recommendation only. Never accepts a booking, contacts a customer, charges, dispatches or concludes the service.';
COMMIT;

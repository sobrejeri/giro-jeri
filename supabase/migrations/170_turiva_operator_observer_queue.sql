-- Shadow-only queue snapshot. This migration creates no accounts, credentials,
-- setting, notification, job or automation. The missing DB switch stays OFF.
CREATE FUNCTION public.turiva_operator_observer_queue_v1()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH sample_window AS (
    SELECT statement_timestamp() AS utc_at,
      statement_timestamp() AT TIME ZONE 'America/Fortaleza' AS local_at
  ), permitted AS MATERIALIZED (
    SELECT utc_at, local_at FROM sample_window
    WHERE EXISTS (
      SELECT 1 FROM public.system_settings
      WHERE setting_key='turiva_operator_observer_enabled' AND setting_value='true'
    )
  ), booking_counts AS (
    SELECT b.service_type::text AS modality,
      count(*) FILTER (WHERE b.status_commercial='awaiting_acceptance') AS awaiting_acceptance,
      count(*) FILTER (WHERE b.status_commercial='awaiting_payment') AS awaiting_payment,
      count(*) FILTER (WHERE b.status_commercial='paid' AND b.payment_status='approved'
        AND b.status_operational='awaiting_dispatch') AS awaiting_dispatch_review
    FROM permitted p
    JOIN public.bookings b ON b.service_date>=p.local_at::date AND b.service_date<=p.local_at::date+14
      AND b.service_date + b.service_time >= p.local_at AND b.service_date + b.service_time < p.local_at + interval '14 days'
    WHERE b.service_type IN ('tour','transfer') AND b.status_commercial IN ('awaiting_acceptance','awaiting_payment','paid')
      AND b.status_operational NOT IN ('cancelled','completed')
      AND NOT b.shared_tour_agenda_only
      AND NOT EXISTS (SELECT 1 FROM public.private_shared_tour_acceptance_scope s WHERE s.booking_id=b.id)
      AND NOT EXISTS (SELECT 1 FROM public.private_transfer_operation_scope s WHERE s.booking_id=b.id)
      AND NOT EXISTS (SELECT 1 FROM public.transfer_private_pix_pilot s WHERE s.booking_id=b.id)
    GROUP BY b.service_type
  ), parking_counts AS (
    SELECT count(*) FILTER (WHERE r.status='awaiting_partner'
      AND (r.acceptance_expires_at IS NULL OR r.acceptance_expires_at>p.utc_at)) AS awaiting_acceptance,
      count(*) FILTER (WHERE r.status='accepted_awaiting_payment'
      AND (r.payment_deadline_at IS NULL OR r.payment_deadline_at>p.utc_at)) AS awaiting_payment,
      count(*) FILTER (WHERE r.status='confirmed' AND r.payment_status='paid') AS awaiting_arrival_review
    FROM permitted p
    JOIN public.parking_reservations r ON r.start_at>=p.utc_at AND r.start_at<p.utc_at+interval '14 days'
    JOIN public.parking_lots l ON l.id=r.lot_id AND l.is_active
    WHERE r.status IN ('awaiting_partner','accepted_awaiting_payment','confirmed')
      AND NOT (r.policy_snapshot ? 'turiva_private_pilot')
  )
  SELECT jsonb_build_object(
    'snapshot_at', p.utc_at,
    'tour', jsonb_build_object('awaiting_acceptance',coalesce(t.awaiting_acceptance,0),
      'awaiting_payment',coalesce(t.awaiting_payment,0),'awaiting_dispatch_review',coalesce(t.awaiting_dispatch_review,0)),
    'transfer', jsonb_build_object('awaiting_acceptance',coalesce(f.awaiting_acceptance,0),
      'awaiting_payment',coalesce(f.awaiting_payment,0),'awaiting_dispatch_review',coalesce(f.awaiting_dispatch_review,0)),
    'parking', jsonb_build_object('awaiting_acceptance',s.awaiting_acceptance,
      'awaiting_payment',s.awaiting_payment,'awaiting_arrival_review',s.awaiting_arrival_review)
  ) FROM permitted p
    LEFT JOIN booking_counts t ON t.modality='tour'
    LEFT JOIN booking_counts f ON f.modality='transfer'
    CROSS JOIN parking_counts s;
$$;
REVOKE ALL ON FUNCTION public.turiva_operator_observer_queue_v1() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_operator_observer_queue_v1() TO service_role;

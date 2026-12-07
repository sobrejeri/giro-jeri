-- Read-only source for one closed civil day in America/Fortaleza.
-- Parameter $1 is a civil date. No identified records or payment payloads.
WITH bounds AS (
  SELECT $1::date AS local_day,
    $1::date::timestamp AT TIME ZONE 'America/Fortaleza' AS starts,
    ($1::date+1)::timestamp AT TIME ZONE 'America/Fortaleza' AS ends
), closed_day AS (
  SELECT * FROM bounds WHERE ends <= statement_timestamp()
), trips AS (
  SELECT b.service_type::text AS modality,
    count(*) FILTER (WHERE b.created_at>=d.starts AND b.created_at<d.ends) AS bookings_registered,
    count(*) FILTER (WHERE b.completed_at>=d.starts AND b.completed_at<d.ends
      AND b.status_operational='completed') AS completions_registered
  FROM closed_day d JOIN public.bookings b
    ON (b.created_at>=d.starts AND b.created_at<d.ends)
    OR (b.completed_at>=d.starts AND b.completed_at<d.ends)
  WHERE b.service_type IN ('tour','transfer') AND NOT b.shared_tour_agenda_only
    AND NOT EXISTS (SELECT 1 FROM public.private_shared_tour_acceptance_scope p WHERE p.booking_id=b.id)
    AND NOT EXISTS (SELECT 1 FROM public.private_transfer_operation_scope p WHERE p.booking_id=b.id)
    AND NOT EXISTS (SELECT 1 FROM public.transfer_private_pix_pilot p WHERE p.booking_id=b.id)
  GROUP BY b.service_type
), parking AS (
  SELECT
    count(*) FILTER (WHERE r.created_at>=d.starts AND r.created_at<d.ends) AS bookings_registered,
    count(*) FILTER (WHERE r.accepted_at>=d.starts AND r.accepted_at<d.ends) AS acceptance_timestamps,
    count(*) FILTER (WHERE r.completed_at>=d.starts AND r.completed_at<d.ends
       AND r.status='completed') AS completions_registered
  FROM closed_day d JOIN public.parking_reservations r
    ON (r.created_at>=d.starts AND r.created_at<d.ends)
    OR (r.accepted_at>=d.starts AND r.accepted_at<d.ends)
    OR (r.completed_at>=d.starts AND r.completed_at<d.ends)
  WHERE NOT COALESCE(r.policy_snapshot ? 'turiva_private_pilot',false)
), quotes AS (
  SELECT
    (SELECT count(*) FROM public.tour_quotes q JOIN closed_day d
       ON q.quoted_at>=d.starts AND q.quoted_at<d.ends) AS tour_prices_registered,
    (SELECT count(*) FROM public.transfer_quotes q JOIN closed_day d
       ON q.quoted_at>=d.starts AND q.quoted_at<d.ends) AS transfer_prices_registered
)
SELECT jsonb_build_object(
  'localDate',d.local_day,'fromInclusive',d.starts,'toExclusive',d.ends,
  'mode','recorded_partial', 'qualifier','Exclui pilotos marcados nos registros cobertos; pode incluir outros registros de teste. Cotar no sistema não comprova envio.',
  'tour',jsonb_build_object('bookingsRegistered',coalesce(t.bookings_registered,0),'completionsRegistered',coalesce(t.completions_registered,0),'quotePricesRegistered',q.tour_prices_registered),
  'transfer',jsonb_build_object('bookingsRegistered',coalesce(f.bookings_registered,0),'completionsRegistered',coalesce(f.completions_registered,0),'quotePricesRegistered',q.transfer_prices_registered),
  'parking',jsonb_build_object('bookingsRegistered',s.bookings_registered,'completionsRegistered',s.completions_registered,'acceptanceTimestamps',s.acceptance_timestamps),
  'notMeasured',jsonb_build_array('requestsNotConvertedToBooking','tourAndTransferAcceptances','quotesDelivered','customersServed','backlogAtClose','humanIncidents','verifiedPayments','grossRevenue','commissions','payouts')
) AS operational_census
FROM closed_day d LEFT JOIN trips t ON t.modality='tour' LEFT JOIN trips f ON f.modality='transfer'
CROSS JOIN parking s CROSS JOIN quotes q;

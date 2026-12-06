-- Read-only issuance context for the simulator. No production route or
-- payment provider is registered. Payer details are never persisted here.
CREATE FUNCTION public.read_transfer_pix_test_issuance(p_booking uuid,p_buyer uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT jsonb_build_object(
    'bookingId',b.id,'requestKey',w.request_key,'plannedAt',w.planned_at,
    'pixExpiresAt',w.pix_expires_at,'holdUntil',w.reconcile_until,
    'collectorId',v.collector_id,'amountCents',v.amount_cents,
    'provider','mercadopago','currency','BRL'
  )
  FROM public.bookings b
  JOIN public.transfer_fleet_allocations a ON a.booking_id=b.id
  JOIN public.transfer_fleet_pix_windows w ON w.booking_id=b.id
  JOIN public.transfer_fleet_pix_verifications v ON v.booking_id=b.id
  WHERE b.id=p_booking AND b.user_id=p_buyer AND b.service_type='transfer'
    AND b.status_commercial='awaiting_payment' AND b.payment_status='pending'
    AND b.total_amount*100=v.amount_cents AND b.acceptance_expires_at=w.pix_expires_at
    AND v.state='checking' AND v.gateway_payment_id IS NULL AND a.released_at IS NULL
    AND a.hold_expires_at=w.reconcile_until
    AND w.pix_expires_at>statement_timestamp()+interval '30 minutes'
    AND EXISTS(SELECT 1 FROM public.system_settings WHERE setting_key='transfer_fleet_pix_window_test_enabled' AND setting_value='true')
$$;
REVOKE ALL ON FUNCTION public.read_transfer_pix_test_issuance(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_transfer_pix_test_issuance(uuid,uuid) TO service_role;

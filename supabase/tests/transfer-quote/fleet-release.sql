DO $$
DECLARE
  op uuid:='81000000-0000-4000-8000-000000000001';
  d1 uuid:='81000000-0000-4000-8000-000000000013';
  d2 uuid:='81000000-0000-4000-8000-000000000014';
  v1 uuid:='81000000-0000-4000-8000-000000000015';
  v2 uuid:='81000000-0000-4000-8000-000000000016';
  original uuid:='81000000-0000-4000-8000-000000000021';
  next_booking uuid:='81000000-0000-4000-8000-000000000022';
  dispatched uuid:='81000000-0000-4000-8000-000000000026';
  refunded uuid:='81000000-0000-4000-8000-000000000027';
  first_release timestamptz;
BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on'
  THEN RAISE EXCEPTION 'Only run in a disposable fixture'; END IF;

  UPDATE public.bookings SET payment_status='partially_refunded' WHERE id=original;
  IF EXISTS(SELECT 1 FROM public.transfer_fleet_allocations WHERE booking_id=original AND released_at IS NOT NULL)
  THEN RAISE EXCEPTION 'partial refund freed the calendar'; END IF;

  UPDATE public.bookings SET status_commercial='cancelled' WHERE id=original;
  SELECT released_at INTO first_release FROM public.transfer_fleet_allocations
   WHERE booking_id=original AND release_reason='cancelled_before_dispatch';
  IF first_release IS NULL THEN RAISE EXCEPTION 'pre-dispatch cancellation did not release'; END IF;

  -- Same interval, driver and vehicle, now reusable by a different eligible booking.
  UPDATE public.bookings SET service_time='09:00' WHERE id=next_booking;
  IF public.reserve_paid_transfer_fleet(next_booking,op,d1,v1) IS DISTINCT FROM 'reserved'
  THEN RAISE EXCEPTION 'released slot not reusable'; END IF;

  UPDATE public.bookings SET status_commercial='paid',payment_status='approved' WHERE id=original;
  IF public.reserve_paid_transfer_fleet(original,op,d1,v1) IS DISTINCT FROM 'manual_review'
  THEN RAISE EXCEPTION 'superseded allocation was reused'; END IF;
  UPDATE public.bookings SET status_commercial='cancelled' WHERE id=original;
  IF (SELECT released_at FROM public.transfer_fleet_allocations WHERE booking_id=original) IS DISTINCT FROM first_release
  THEN RAISE EXCEPTION 'repeated cancellation changed the audit record'; END IF;

  INSERT INTO public.operational_assignments(booking_id,assignment_status,driver_name)
  VALUES(dispatched,'assigned','Motorista fictício');
  UPDATE public.bookings SET status_commercial='cancelled',payment_status='refunded' WHERE id=dispatched;
  IF EXISTS(SELECT 1 FROM public.transfer_fleet_allocations WHERE booking_id=dispatched AND released_at IS NOT NULL)
  THEN RAISE EXCEPTION 'dispatched resource released without operational review'; END IF;

  UPDATE public.bookings SET status_operational='in_progress' WHERE id=next_booking;
  UPDATE public.bookings SET status_commercial='cancelled',status_operational='cancelled' WHERE id=next_booking;
  IF EXISTS(SELECT 1 FROM public.transfer_fleet_allocations WHERE booking_id=next_booking AND released_at IS NOT NULL)
  THEN RAISE EXCEPTION 'falsely released an in-progress service'; END IF;

  UPDATE public.bookings SET payment_status='refunded' WHERE id=refunded;
  IF NOT EXISTS(SELECT 1 FROM public.transfer_fleet_allocations
    WHERE booking_id=refunded AND driver_id=d2 AND vehicle_id=v2
      AND release_reason='refunded_before_dispatch' AND released_at IS NOT NULL)
  THEN RAISE EXCEPTION 'verified full refund did not release before dispatch'; END IF;
END $$;

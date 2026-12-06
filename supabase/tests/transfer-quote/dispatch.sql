DO $$
DECLARE
  target uuid;
BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Only run in a disposable fixture';
  END IF;
  SELECT booking_id INTO STRICT target FROM public.transfer_quotes WHERE id='70000000-0000-4000-8000-000000000010';
  BEGIN
    INSERT INTO public.operational_assignments(booking_id,assignment_status) VALUES(target,'assigned');
    RAISE EXCEPTION 'Unpaid dispatch was not blocked';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'dispatch_requires_paid_booking' THEN RAISE; END IF;
  END;
  UPDATE public.bookings SET status_commercial='paid', payment_status='approved' WHERE id=target;
  INSERT INTO public.operational_assignments(booking_id,assignment_status,driver_name) VALUES(target,'assigned','Motorista fictício');
  UPDATE public.bookings SET status_commercial='refunded', payment_status='refunded' WHERE id=target;
  BEGIN
    UPDATE public.operational_assignments SET driver_name='Outro motorista fictício' WHERE booking_id=target;
    RAISE EXCEPTION 'Redispatch after refund was not blocked';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'dispatch_requires_paid_booking' THEN RAISE; END IF;
  END;
END $$;

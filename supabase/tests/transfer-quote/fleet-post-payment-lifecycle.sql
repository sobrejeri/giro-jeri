-- Disposable rehearsal only. No gateway call, notifications, or physical
-- start happens here. Do not replay the real private R$1 booking.
BEGIN;
DO $$
DECLARE
  buyer uuid:='70000000-0000-4000-8000-000000000001';
  stranger uuid:='70000000-0000-4000-8000-000000000003';
  op uuid:='81000000-0000-4000-8000-000000000001';
  foreign_op uuid:='81000000-0000-4000-8000-000000000002';
  d uuid:='81000000-0000-4000-8000-000000000013';
  v uuid:='81000000-0000-4000-8000-000000000015';
  q uuid:='81000000-0000-4000-8000-000000000197';
  b uuid;
  key uuid;
  pin text;
  wrong_pin text;
  paid_at timestamptz;
  assignment uuid;
  completed_on timestamptz;
BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on'
  THEN RAISE EXCEPTION 'Only run in a disposable fixture'; END IF;

  INSERT INTO public.system_settings(setting_key,setting_value)
  VALUES('transfer_fleet_dispatch_enabled','true'),('transfer_quote_fleet_hold_enabled','true'),
    ('transfer_fleet_pix_window_test_enabled','true'),('transfer_fleet_pix_test_collector_id','500000')
  ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value;
  INSERT INTO public.transfer_fleet_availability(resource_id,available_during)
  SELECT id,tstzrange('2099-01-10 11:00:00+00','2099-01-10 22:00:00+00','[)') FROM (VALUES(d),(v)) ids(id);
  INSERT INTO public.transfer_quotes(id,user_id,route_id,status,expires_at,service_date,service_time,
    quoted_price,people_count,quoted_by_user_id)
  VALUES(q,buyer,'81000000-0000-4000-8000-000000000011','quoted',clock_timestamp()+interval '1 day',
    '2099-01-10','09:00',149.50,1,op);
  INSERT INTO public.transfer_quote_fleet_candidates VALUES(q,d,v);

  b:=(public.accept_transfer_quote_with_hold(q,buyer,d,v)->>'booking_id')::uuid;
  IF b IS NULL THEN RAISE EXCEPTION 'Could not hold quote'; END IF;
  IF public.read_transfer_fleet_dispatch_option(b,foreign_op)->>'state' IS DISTINCT FROM 'not_eligible'
     OR public.read_transfer_fleet_dispatch_option(b,op)->>'state' IS DISTINCT FROM 'payment_not_approved'
  THEN RAISE EXCEPTION 'Wrong dispatch option before payment'; END IF;
  key:=(public.plan_transfer_fleet_pix_window(b,buyer)->>'request_key')::uuid;
  IF key IS NULL THEN RAISE EXCEPTION 'Could not set Pix window'; END IF;
  IF public.arm_transfer_pix_agenda(b,buyer) IS DISTINCT FROM 'armed'
     OR public.bind_transfer_pix_agenda(b,key,'555021') IS DISTINCT FROM 'bound'
  THEN RAISE EXCEPTION 'Could not stage simulated Pix'; END IF;
  IF public.dispatch_paid_transfer_fleet(b,op,d,v) IS DISTINCT FROM 'payment_not_approved'
     OR EXISTS(SELECT 1 FROM public.operational_assignments WHERE booking_id=b)
  THEN RAISE EXCEPTION 'Unpaid quote dispatched'; END IF;

  -- Simulate the booking status write, then enforce that the associated
  -- gateway evidence (not the commercial flag by itself) allows dispatch.
  UPDATE public.bookings SET status_commercial='paid',payment_status='approved' WHERE id=b;
  IF public.dispatch_paid_transfer_fleet(b,op,d,v) IS DISTINCT FROM 'manual_review'
     OR public.settle_transfer_pix_agenda(b,'555020','verified_paid',clock_timestamp()) IS DISTINCT FROM 'not_found'
  THEN RAISE EXCEPTION 'Missing or different receipt permitted dispatch'; END IF;
  IF public.read_transfer_fleet_dispatch_option(b,op)->>'state' IS DISTINCT FROM 'manual_review'
  THEN RAISE EXCEPTION 'Pix without receipt displayed a dispatch option'; END IF;
  BEGIN
    INSERT INTO public.operational_assignments
      (booking_id,assigned_operator_user_id,assigned_driver_user_id,real_vehicle_text,assignment_status)
    VALUES(b,op,NULL,'OTHER','assigned');
    RAISE EXCEPTION 'Legacy dispatch ignored the calendar';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM IS DISTINCT FROM 'transfer_fleet_hold_requires_managed_dispatch' THEN RAISE; END IF;
  END;
  paid_at:=clock_timestamp();
  IF public.settle_transfer_pix_agenda(b,'555021','verified_paid',paid_at) IS DISTINCT FROM 'verified_paid'
  THEN RAISE EXCEPTION 'Could not confirm simulated Pix'; END IF;
  UPDATE public.system_settings SET setting_value='false' WHERE setting_key='transfer_fleet_dispatch_enabled';
  IF public.read_transfer_fleet_dispatch_option(b,op)->>'state' IS DISTINCT FROM 'disabled'
  THEN RAISE EXCEPTION 'Closed dispatch gate exposed a pair'; END IF;
  UPDATE public.system_settings SET setting_value='true' WHERE setting_key='transfer_fleet_dispatch_enabled';
  UPDATE public.transfer_fleet_resources SET active=false WHERE id=v;
  IF public.read_transfer_fleet_dispatch_option(b,op)->>'state' IS DISTINCT FROM 'resource_unavailable'
  THEN RAISE EXCEPTION 'Inactive vehicle listed for dispatch'; END IF;
  UPDATE public.transfer_fleet_resources SET active=true WHERE id=v;
  IF public.read_transfer_fleet_dispatch_option(b,op)->>'vehicle_resource_id' IS DISTINCT FROM v::text
     OR public.read_transfer_fleet_dispatch_option(b,op)->>'driver_resource_id' IS DISTINCT FROM d::text
  THEN RAISE EXCEPTION 'Wrong dispatch pair after verified payment'; END IF;
  IF public.dispatch_paid_transfer_fleet(b,foreign_op,d,v) IS DISTINCT FROM 'not_eligible'
  THEN RAISE EXCEPTION 'Unrelated operator could dispatch'; END IF;
  IF public.dispatch_paid_transfer_fleet(b,op,d,v) IS DISTINCT FROM 'dispatched'
  THEN RAISE EXCEPTION 'Confirmed booking did not dispatch'; END IF;
  IF public.dispatch_paid_transfer_fleet(b,op,d,v) IS DISTINCT FROM 'already_dispatched'
     OR (SELECT count(*) FROM public.operational_assignments WHERE booking_id=b)<>1
  THEN RAISE EXCEPTION 'Dispatch retry created a duplicate'; END IF;
  IF public.read_transfer_fleet_dispatch_option(b,op)->>'state' IS DISTINCT FROM 'already_dispatched'
  THEN RAISE EXCEPTION 'Previously dispatched transfer exposed a second action'; END IF;
  SELECT assignment_id INTO STRICT assignment FROM public.transfer_fleet_allocations WHERE booking_id=b;
  IF assignment IS NULL OR public.read_managed_transfer_completion_pin(b,buyer)->>'state' IS DISTINCT FROM 'unavailable'
  THEN RAISE EXCEPTION 'Wrong initial assignment or early PIN'; END IF;

  -- Test operator status changes with no driver using a real vehicle.
  UPDATE public.bookings SET status_operational='en_route' WHERE id=b;
  IF public.read_managed_transfer_completion_pin(b,buyer)->>'state' IS DISTINCT FROM 'unavailable'
  THEN RAISE EXCEPTION 'PIN revealed before service started'; END IF;
  UPDATE public.bookings SET status_operational='in_progress' WHERE id=b;
  pin:=public.read_managed_transfer_completion_pin(b,buyer)->>'pin';
  wrong_pin:=CASE WHEN pin='1000' THEN '1001' ELSE '1000' END;
  IF pin IS NULL OR pin !~ '^[0-9]{4}$'
     OR public.read_managed_transfer_completion_pin(b,stranger)->>'state' IS DISTINCT FROM 'unavailable'
     OR public.read_managed_transfer_completion_pin(b,op)->>'state' IS DISTINCT FROM 'unavailable'
     OR public.complete_managed_transfer_pin(b,foreign_op,pin) IS DISTINCT FROM 'not_managed'
     OR public.complete_managed_transfer_pin(b,op,wrong_pin) IS DISTINCT FROM 'pin_mismatch'
  THEN RAISE EXCEPTION 'PIN disclosure, role or mismatch guard failed'; END IF;
  BEGIN
    UPDATE public.bookings SET status_operational='completed' WHERE id=b;
    RAISE EXCEPTION 'Direct status update bypassed the PIN';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM IS DISTINCT FROM 'managed_transfer_pin_required' THEN RAISE; END IF;
  END;
  IF public.complete_managed_transfer_pin(b,op,pin) IS DISTINCT FROM 'completed'
  THEN RAISE EXCEPTION 'Right PIN did not confirm service'; END IF;
  SELECT completed_at INTO STRICT completed_on FROM public.bookings WHERE id=b;
  IF completed_on IS NULL OR public.complete_managed_transfer_pin(b,op,pin) IS DISTINCT FROM 'already_completed'
     OR public.read_managed_transfer_completion_pin(b,buyer)->>'state' IS DISTINCT FROM 'unavailable'
     OR NOT EXISTS (
       SELECT 1 FROM public.bookings bk JOIN public.transfer_fleet_allocations af ON af.booking_id=bk.id
       JOIN public.operational_assignments os ON os.id=af.assignment_id
       WHERE bk.id=b AND bk.status_operational='completed' AND bk.completion_confirmed_by=op
       AND bk.completion_confirmed_via='pin' AND bk.completed_at=completed_on
       AND os.id=assignment AND os.assignment_status='completed' AND os.completed_at=completed_on
       AND af.completion_verified_at=completed_on AND af.completion_secret IS NULL
     )
  THEN RAISE EXCEPTION 'Completion retry or audit record failed'; END IF;
END $$;
ROLLBACK;

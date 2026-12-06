-- One fictitious paid pilot and one empty ordinary payment ledger, before
-- activating any of the candidate's newer functions. No network is used.
CREATE TABLE public.fixture_operator_upgrade(
  booking_id uuid PRIMARY KEY,buyer_id uuid NOT NULL,operator_id uuid NOT NULL,
  driver_id uuid NOT NULL,vehicle_id uuid NOT NULL,receipt jsonb NOT NULL,pilot jsonb NOT NULL, booking_status jsonb NOT NULL
);
DO $$
DECLARE
  buyer uuid:='70000000-0000-4000-8000-000000000001';
  op uuid:='81000000-0000-4000-8000-000000000001';
  driver uuid:='81000000-0000-4000-8000-000000000013';
  vehicle uuid:='81000000-0000-4000-8000-000000000015';
  quote uuid:='81000000-0000-4000-8000-000000000196';
  booking uuid;
  claim jsonb;
  t timestamptz:=clock_timestamp();
BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on' THEN RAISE EXCEPTION 'Disposable fixture only'; END IF;
  INSERT INTO public.system_settings VALUES('transfer_quote_fleet_hold_enabled','true'),('private_transfer_pix_pilot_enabled','true');
  INSERT INTO public.transfer_fleet_availability(resource_id,available_during)
    SELECT id,tstzrange('2099-01-07 11:00:00+00','2099-01-07 22:00:00+00','[)') FROM (VALUES(driver),(vehicle)) ids(id);
  INSERT INTO public.transfer_quotes(id,user_id,route_id,status,expires_at,service_date,service_time,quoted_price,people_count,quoted_by_user_id)
    VALUES(quote,buyer,'81000000-0000-4000-8000-000000000011','quoted',t+interval '1 day','2099-01-07','09:00',1,1,op);
  INSERT INTO public.transfer_quote_fleet_candidates VALUES(quote,driver,vehicle);
  booking:=(public.accept_transfer_quote_with_hold(quote,buyer,driver,vehicle)->>'booking_id')::uuid;
  IF booking IS NULL THEN RAISE EXCEPTION 'Could not create historical fixture'; END IF;
  INSERT INTO public.transfer_private_pix_pilot(slot,booking_id,buyer_id,operator_id,collector_id,authorized_at,authorized_until)
    VALUES('r1-transfer-v1',booking,buyer,op,'500000',t-interval '1 minute',t+interval '45 minutes');
  claim:=public.claim_private_transfer_pix_pilot(booking,buyer,'500000');
  IF claim->>'state' IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'Fixture could not claim'; END IF;
  IF public.bind_transfer_pix_agenda(booking,(claim->>'request_key')::uuid,'599932') IS DISTINCT FROM 'bound'
  THEN RAISE EXCEPTION 'Fixture could not bind a receipt'; END IF;
  IF public.settle_transfer_pix_agenda(booking,'599932','verified_paid',clock_timestamp()) IS DISTINCT FROM 'verified_paid'
  THEN RAISE EXCEPTION 'Fixture could not reconcile'; END IF;
  UPDATE public.system_settings SET setting_value='false'
    WHERE setting_key IN('private_transfer_pix_pilot_enabled','transfer_quote_fleet_hold_enabled');
  INSERT INTO public.fixture_operator_upgrade
  SELECT b.id,buyer,op,driver,vehicle,to_jsonb(v),to_jsonb(p),
    jsonb_build_object('commercial',b.status_commercial,'operational',b.status_operational,'payment',b.payment_status)
    FROM public.bookings b JOIN public.transfer_private_pix_pilot p ON p.booking_id=b.id
    JOIN public.transfer_fleet_pix_verifications v ON v.booking_id=b.id WHERE b.id=booking;
END $$;

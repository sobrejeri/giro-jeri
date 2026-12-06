BEGIN;
DO $$
DECLARE
  buyer uuid:='70000000-0000-4000-8000-000000000001';
  op uuid:='81000000-0000-4000-8000-000000000001';
  d uuid:='81000000-0000-4000-8000-000000000013';
  v uuid:='81000000-0000-4000-8000-000000000015';
  q uuid:='81000000-0000-4000-8000-000000000196';
  b uuid;
  t timestamptz;
  claim jsonb;
BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on'
  THEN RAISE EXCEPTION 'Only run in a disposable fixture'; END IF;
  IF to_regclass('public.payments') IS NULL THEN
    CREATE TABLE public.payments(booking_id uuid NOT NULL);
  END IF;
  IF has_function_privilege('authenticated','public.claim_private_transfer_pix_pilot(uuid,uuid,text)','EXECUTE')
     OR has_table_privilege('service_role','public.transfer_private_pix_pilot','INSERT')
  THEN RAISE EXCEPTION 'Excessive pilot grants'; END IF;
  INSERT INTO public.transfer_fleet_availability(resource_id,available_during)
  SELECT id,tstzrange('2099-01-07 11:00:00+00','2099-01-07 22:00:00+00','[)') FROM (VALUES(d),(v)) ids(id);
  INSERT INTO public.transfer_quotes(id,user_id,route_id,status,expires_at,service_date,service_time,
    quoted_price,people_count,quoted_by_user_id)
  VALUES(q,buyer,'81000000-0000-4000-8000-000000000011','quoted',clock_timestamp()+interval '1 day',
    '2099-01-07','09:00',1,1,op);
  INSERT INTO public.transfer_quote_fleet_candidates VALUES(q,d,v);
  b:=(public.accept_transfer_quote_with_hold(q,buyer,d,v)->>'booking_id')::uuid;
  IF b IS NULL OR public.plan_transfer_fleet_pix_window(b,buyer)->>'state' IS DISTINCT FROM 'planned'
  THEN RAISE EXCEPTION 'Could not stage test reservation'; END IF;
  t:=clock_timestamp();
  INSERT INTO public.transfer_private_pix_pilot(slot,booking_id,buyer_id,operator_id,collector_id,authorized_at,authorized_until)
    VALUES('r1-transfer-v1',b,buyer,op,'500000',t-interval '1 minute',t+interval '45 minutes');
  IF public.claim_private_transfer_pix_pilot(b,buyer,'500000')->>'state' IS DISTINCT FROM 'disabled'
  THEN RAISE EXCEPTION 'Pilot enabled by default'; END IF;
  INSERT INTO public.system_settings VALUES('private_transfer_pix_pilot_enabled','true');
  IF public.claim_private_transfer_pix_pilot(b,op,'500000')->>'state' IS DISTINCT FROM 'unavailable'
     OR public.claim_private_transfer_pix_pilot(b,buyer,'500001')->>'state' IS DISTINCT FROM 'unavailable'
  THEN RAISE EXCEPTION 'Pilot accepted wrong buyer or collector'; END IF;
  UPDATE public.bookings SET total_amount=2 WHERE id=b;
  IF public.claim_private_transfer_pix_pilot(b,buyer,'500000')->>'state' IS DISTINCT FROM 'unavailable'
  THEN RAISE EXCEPTION 'Pilot accepted wrong total'; END IF;
  UPDATE public.bookings SET total_amount=1 WHERE id=b;
  claim:=public.claim_private_transfer_pix_pilot(b,buyer,'500000');
  IF claim->>'state' IS DISTINCT FROM 'claimed' OR claim->>'amount_cents' IS DISTINCT FROM '100'
     OR claim->>'request_key' IS NULL
     OR public.claim_private_transfer_pix_pilot(b,buyer,'500000')->>'state' IS DISTINCT FROM 'already_claimed'
  THEN RAISE EXCEPTION 'Pilot did not enforce a single slot'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.transfer_fleet_pix_verifications WHERE booking_id=b AND state='checking')
     OR EXISTS (SELECT 1 FROM public.payments WHERE booking_id=b)
  THEN RAISE EXCEPTION 'Claim not protected or created a payment'; END IF;
  BEGIN
    INSERT INTO public.operational_assignments(booking_id,assignment_status) VALUES(b,'pending');
    RAISE EXCEPTION 'Pilot permitted a physical assignment';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM IS DISTINCT FROM 'private_transfer_pix_pilot_has_no_physical_dispatch' THEN RAISE; END IF;
  END;
END $$;
ROLLBACK;

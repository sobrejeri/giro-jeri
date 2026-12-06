BEGIN;
DO $$
DECLARE
  op uuid:='81000000-0000-4000-8000-000000000001';
  buyer uuid:='70000000-0000-4000-8000-000000000001';
  qid uuid:='81000000-0000-4000-8000-000000000199';
  route uuid:='81000000-0000-4000-8000-000000000011';
  d uuid:='81000000-0000-4000-8000-000000000013';
  v uuid:='81000000-0000-4000-8000-000000000015';
  window_id uuid;
  nb bigint;
  na bigint;
BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on'
  THEN RAISE EXCEPTION 'Only run in a disposable fixture'; END IF;
  IF has_function_privilege('anon','public.precheck_transfer_quote_fleet(uuid,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.precheck_transfer_quote_fleet(uuid,uuid)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.precheck_transfer_quote_fleet(uuid,uuid)','EXECUTE')
    OR has_table_privilege('service_role','public.transfer_quote_fleet_candidates','INSERT')
  THEN RAISE EXCEPTION 'Incorrect precheck grants'; END IF;
  SELECT count(*) INTO nb FROM public.bookings;
  SELECT count(*) INTO na FROM public.transfer_fleet_allocations;
  INSERT INTO public.transfer_quotes(id,user_id,route_id,status,expires_at,service_date,service_time,
    quoted_price,people_count,quoted_by_user_id)
  VALUES(qid,buyer,route,'quoted',now()+interval '1 day','2099-01-02','16:30',150,4,op);
  IF public.precheck_transfer_quote_fleet(qid,op) IS DISTINCT FROM 'not_found'
    OR public.precheck_transfer_quote_fleet(qid,buyer) IS DISTINCT FROM 'manual_review'
  THEN RAISE EXCEPTION 'Wrong owner or unapproved pairing accepted'; END IF;

  INSERT INTO public.transfer_quote_fleet_candidates VALUES(qid,d,v);
  IF public.precheck_transfer_quote_fleet(qid,buyer) IS DISTINCT FROM 'candidate_only' THEN
    RAISE EXCEPTION 'Available adjacent slot should be a candidate';
  END IF;
  UPDATE public.transfer_quotes SET people_count=5 WHERE id=qid;
  IF EXISTS (SELECT 1 FROM public.transfer_quote_fleet_candidates WHERE quote_id=qid)
  THEN RAISE EXCEPTION 'Quote edit did not invalidate pairing'; END IF;
  INSERT INTO public.transfer_quote_fleet_candidates VALUES(qid,d,v);
  IF public.precheck_transfer_quote_fleet(qid,buyer) IS DISTINCT FROM 'manual_review'
  THEN RAISE EXCEPTION 'Insufficient seats accepted'; END IF;

  UPDATE public.transfer_quotes SET people_count=4,service_time='16:29' WHERE id=qid;
  INSERT INTO public.transfer_quote_fleet_candidates VALUES(qid,d,v);
  IF public.precheck_transfer_quote_fleet(qid,buyer) IS DISTINCT FROM 'manual_review'
  THEN RAISE EXCEPTION 'Concurrent fleet allocation ignored'; END IF;
  UPDATE public.transfer_quotes SET service_time='16:30' WHERE id=qid;
  INSERT INTO public.transfer_quote_fleet_candidates VALUES(qid,d,v);
  SELECT id INTO window_id FROM public.transfer_fleet_availability WHERE resource_id=v;
  UPDATE public.transfer_fleet_availability SET available_during=tstzrange(
    lower(available_during), (date '2099-01-02'+time '17:59') AT TIME ZONE 'America/Fortaleza','[)')
  WHERE id=window_id;
  IF public.precheck_transfer_quote_fleet(qid,buyer) IS DISTINCT FROM 'manual_review'
  THEN RAISE EXCEPTION 'A window without the full turnaround was accepted'; END IF;
  IF (SELECT count(*) FROM public.bookings)<>nb OR (SELECT count(*) FROM public.transfer_fleet_allocations)<>na
  THEN RAISE EXCEPTION 'Read-only precheck wrote a booking or an allocation'; END IF;
END $$;
ROLLBACK;

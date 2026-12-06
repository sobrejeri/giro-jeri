DO $$
DECLARE
  buyer uuid:='10000000-0000-4000-8000-000000000001';
  outsider uuid:='10000000-0000-4000-8000-000000000002';
  expiry timestamptz:=clock_timestamp()+interval '1 hour';
BEGIN
  IF NOT public.parking_private_card_authorized(buyer) OR public.parking_private_card_authorized(outsider)
    OR has_table_privilege('authenticated','public.parking_private_card_pilot','SELECT')
    OR has_function_privilege('authenticated','public.parking_claim_private_card(uuid,text,timestamptz)','EXECUTE')
    OR has_table_privilege('service_role','public.parking_private_card_pilot','UPDATE')
  THEN RAISE EXCEPTION 'wrong permissions'; END IF;
  IF public.parking_claim_private_card(outsider,'re_platform01',expiry)->>'state' IS DISTINCT FROM 'unavailable'
     OR public.parking_claim_private_card(buyer,'re_other001',expiry)->>'state' IS DISTINCT FROM 'unavailable'
     OR public.parking_claim_private_card(buyer,'re_platform01',expiry-interval '2 hours')->>'state' IS DISTINCT FROM 'unavailable'
  THEN RAISE EXCEPTION 'invalid config accepted'; END IF;
  UPDATE public.parking_lots SET is_active=true;
  IF public.parking_claim_private_card(buyer,'re_platform01',expiry)->>'state' IS DISTINCT FROM 'unavailable'
  THEN RAISE EXCEPTION 'public lot accepted'; END IF;
  UPDATE public.parking_lots SET is_active=false;
  IF EXISTS(SELECT 1 FROM public.parking_private_card_pilot)
  THEN RAISE EXCEPTION 'wrote an unauthorized claim'; END IF;
END $$;

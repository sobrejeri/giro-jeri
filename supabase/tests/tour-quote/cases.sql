DO $$
DECLARE
  buyer uuid:='70000000-0000-4000-8000-000000000001';
  other uuid:='70000000-0000-4000-8000-000000000003';
  q uuid:='82000000-0000-4000-8000-000000000031';
  blocked uuid:='82000000-0000-4000-8000-000000000037';
  r jsonb;
  b public.bookings%ROWTYPE;
BEGIN
  IF public.accept_tour_quote(q,other)->>'state' IS DISTINCT FROM 'not_found'
    OR public.accept_tour_quote('82000000-0000-4000-8000-000000000032',buyer)->>'state' IS DISTINCT FROM 'expired'
    OR public.accept_tour_quote('82000000-0000-4000-8000-000000000033',buyer)->>'state' IS DISTINCT FROM 'too_late'
    OR public.accept_tour_quote('82000000-0000-4000-8000-000000000034',buyer)->>'state' IS DISTINCT FROM 'unavailable'
    OR public.accept_tour_quote('82000000-0000-4000-8000-000000000035',buyer)->>'state' IS DISTINCT FROM 'outside_window'
    OR public.accept_tour_quote('82000000-0000-4000-8000-000000000036',buyer)->>'state' IS DISTINCT FROM 'unavailable'
    OR public.accept_tour_quote('82000000-0000-4000-8000-000000000038',buyer)->>'state' IS DISTINCT FROM 'unavailable'
  THEN RAISE EXCEPTION 'Invalid tour quotation accepted'; END IF;

  ALTER TABLE public.bookings ADD CONSTRAINT fixture_tour_reject_insert CHECK (service_id IS DISTINCT FROM '82000000-0000-4000-8000-000000000037');
  BEGIN
    PERFORM public.accept_tour_quote(blocked,buyer);
    RAISE EXCEPTION 'Fixture booking write should have failed';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF NOT EXISTS(SELECT 1 FROM public.tour_quotes WHERE id=blocked AND status='quoted' AND booking_id IS NULL)
  THEN RAISE EXCEPTION 'Failed write did not preserve quote'; END IF;
  ALTER TABLE public.bookings DROP CONSTRAINT fixture_tour_reject_insert;

  r:=public.accept_tour_quote(blocked,buyer);
  IF r->>'state' IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'Retry after failed insert failed: %',r; END IF;
  SELECT * INTO STRICT b FROM public.bookings WHERE id=(r->>'booking_id')::uuid;
  IF b.user_id IS DISTINCT FROM buyer OR b.total_amount<>198.50 OR b.subtotal_amount<>198.50
     OR b.status_commercial IS DISTINCT FROM 'awaiting_payment' OR b.payment_status IS DISTINCT FROM 'pending'
     OR b.operator_id IS DISTINCT FROM '81000000-0000-4000-8000-000000000001'::uuid OR b.destination_text IS NULL
     OR length(b.destination_text)>300 OR COALESCE(b.special_notes,'') NOT LIKE '%Parada QA%'
     OR COALESCE(b.special_notes,'') NOT LIKE '%Passeio: Litoral de teste%'
  THEN RAISE EXCEPTION 'Accepted tour did not preserve trusted values and itinerary'; END IF;
  IF public.accept_tour_quote(blocked,buyer)->>'booking_id' IS DISTINCT FROM b.id::text
  THEN RAISE EXCEPTION 'Retry did not reuse booking'; END IF;
  UPDATE public.bookings SET status_commercial='cancelled' WHERE id=b.id;
  IF public.accept_tour_quote(blocked,buyer)->>'state' IS DISTINCT FROM 'manual_review'
  THEN RAISE EXCEPTION 'Cancelled booking automatically reopened'; END IF;
END $$;

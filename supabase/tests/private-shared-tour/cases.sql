-- Run only after transfer quote and shared tour fixtures in a disposable DB.
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS order_group_id uuid;
DO $$
DECLARE
  a uuid:='83000000-0000-4000-8000-000000000031';
  b uuid:='83000000-0000-4000-8000-000000000032';
  departure uuid:='83000000-0000-4000-8000-000000000021';
  x uuid:='81000000-0000-4000-8000-000000000011';
  y uuid:='81000000-0000-4000-8000-000000000012';
BEGIN
  IF has_function_privilege('authenticated','public.accept_private_shared_tour_homologation(uuid,uuid)','execute')
    OR has_table_privilege('service_role','public.private_shared_tour_acceptance_scope','update')
    OR NOT has_function_privilege('service_role','public.accept_private_shared_tour_homologation(uuid,uuid)','execute')
  THEN RAISE EXCEPTION 'Unexpected role access'; END IF;
  IF public.accept_private_shared_tour_homologation(a,x)->>'state'<>'disabled' THEN
    RAISE EXCEPTION 'Feature must be disabled by default';
  END IF;
  INSERT INTO public.system_settings VALUES('private_shared_tour_acceptance_enabled','true');
  INSERT INTO public.users(id,user_type,is_active) VALUES(x,'operator',true),(y,'operator',true);
  INSERT INTO public.private_shared_tour_acceptance_scope(booking_id,operator_id,availability_id,enabled_until)
    VALUES(a,x,departure,clock_timestamp()+interval '1 hour'),(b,y,departure,clock_timestamp()+interval '1 hour');
  UPDATE public.bookings SET acceptance_expires_at=clock_timestamp()+interval '1 hour' WHERE id IN(a,b);
  IF public.accept_private_shared_tour_homologation(a,x)->>'state'<>'manual_review' THEN
    RAISE EXCEPTION 'A public tour must not be accepted by this routine';
  END IF;
  UPDATE public.tours SET is_active=false WHERE id=(SELECT service_id FROM public.bookings WHERE id=a);
  UPDATE public.bookings SET order_group_id=gen_random_uuid() WHERE id=a;
  IF public.accept_private_shared_tour_homologation(a,x)->>'state'<>'manual_review' THEN
    RAISE EXCEPTION 'A test combo cannot be accepted as a single item';
  END IF;
  UPDATE public.bookings SET order_group_id=NULL WHERE id=a;
  IF public.accept_private_shared_tour_homologation(a,y)->>'state'<>'manual_review'
    OR public.accept_private_shared_tour_homologation(a,x)->>'state'<>'accepted'
    OR public.accept_private_shared_tour_homologation(b,y)->>'state'<>'capacity_exceeded'
    OR public.accept_private_shared_tour_homologation(a,x)->>'state'<>'already_accepted'
  THEN RAISE EXCEPTION 'Expected one acceptance, safe retry, and a capacity conflict'; END IF;
  IF (SELECT count(*) FROM public.private_shared_tour_acceptance_scope WHERE held_people=1)<>1
    OR (SELECT used_capacity FROM public.services_availability WHERE id=departure)<>9
    OR NOT EXISTS(SELECT 1 FROM public.bookings WHERE id=b AND operator_id IS NULL AND status_commercial='awaiting_acceptance')
    OR EXISTS(SELECT 1 FROM public.operational_assignments WHERE booking_id IN(a,b))
  THEN RAISE EXCEPTION 'The fixture changed paid occupancy, the losing request, or dispatch'; END IF;
END $$;

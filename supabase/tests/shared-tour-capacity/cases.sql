DO $$
DECLARE
 first_booking uuid:='83000000-0000-4000-8000-000000000031';
BEGIN
 IF has_function_privilege('anon','public.rehearse_shared_tour_capacity_hold(uuid)','EXECUTE')
  OR has_function_privilege('authenticated','public.rehearse_shared_tour_capacity_hold(uuid)','EXECUTE')
  OR has_function_privilege('service_role','public.rehearse_shared_tour_capacity_hold(uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'Rehearsal available outside owner session'; END IF;
 IF public.rehearse_shared_tour_capacity_hold(first_booking) IS DISTINCT FROM 'disabled'
 THEN RAISE EXCEPTION 'Rehearsal not closed by default'; END IF;
 INSERT INTO public.system_settings(setting_key,setting_value) VALUES('shared_tour_capacity_rehearsal_enabled','true');
 IF public.rehearse_shared_tour_capacity_hold(first_booking) IS DISTINCT FROM 'disabled'
 THEN RAISE EXCEPTION 'Explicit fixture session also required'; END IF;
 PERFORM set_config('turiva_shared_tour.fixture','on',true);
 IF public.rehearse_shared_tour_capacity_hold('83000000-0000-4000-8000-000000000033') IS DISTINCT FROM 'unavailable'
  OR public.rehearse_shared_tour_capacity_hold('83000000-0000-4000-8000-000000000034') IS DISTINCT FROM 'manual_review'
  OR public.rehearse_shared_tour_capacity_hold('83000000-0000-4000-8000-000000000035') IS DISTINCT FROM 'manual_review'
  OR public.rehearse_shared_tour_capacity_hold('83000000-0000-4000-8000-000000000036') IS DISTINCT FROM 'capacity_exceeded'
  OR public.rehearse_shared_tour_capacity_hold('83000000-0000-4000-8000-000000000037') IS DISTINCT FROM 'manual_review'
  OR public.rehearse_shared_tour_capacity_hold('83000000-0000-4000-8000-000000000038') IS DISTINCT FROM 'manual_review'
  OR public.rehearse_shared_tour_capacity_hold('83000000-0000-4000-8000-000000000039') IS DISTINCT FROM 'manual_review'
  OR public.rehearse_shared_tour_capacity_hold('83000000-0000-4000-8000-000000000040') IS DISTINCT FROM 'manual_review'
  OR EXISTS(SELECT 1 FROM public.shared_tour_capacity_holds)
 THEN RAISE EXCEPTION 'Invalid, blocked, or unverified departure was counted'; END IF;
END $$;

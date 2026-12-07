-- The first agenda-only rollout is a private rehearsal, not a commercial
-- payment or operational route. Defend against alternate write paths too.
-- Does not change unmarked bookings, turn on the feature, or migrate data.
CREATE FUNCTION public.guard_shared_tour_private_side_effect()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.bookings b
    WHERE b.shared_tour_agenda_only
      AND b.id = NEW.booking_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='shared_tour_private_side_effect_forbidden';
  END IF;
  IF TG_OP = 'UPDATE' AND EXISTS (
    SELECT 1
    FROM public.bookings b
    WHERE b.shared_tour_agenda_only
      AND b.id = OLD.booking_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='shared_tour_private_side_effect_forbidden';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_shared_tour_private_side_effect() FROM PUBLIC;

CREATE TRIGGER trg_guard_shared_tour_private_payment
BEFORE INSERT OR UPDATE ON public.payments
FOR EACH ROW EXECUTE FUNCTION public.guard_shared_tour_private_side_effect();

CREATE TRIGGER trg_guard_shared_tour_private_assignment
BEFORE INSERT OR UPDATE ON public.operational_assignments
FOR EACH ROW EXECUTE FUNCTION public.guard_shared_tour_private_side_effect();


INSERT INTO public.system_settings (setting_key,setting_value)
VALUES ('shared_tour_agenda_private_enabled','false')
ON CONFLICT (setting_key) DO NOTHING;

CREATE FUNCTION public.guard_shared_tour_private_pause()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE toggle text;
BEGIN
  IF NOT NEW.shared_tour_agenda_only THEN RETURN NEW; END IF;
  SELECT setting_value INTO toggle FROM public.system_settings
  WHERE setting_key='shared_tour_agenda_private_enabled' FOR SHARE;
  IF toggle IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='shared_tour_private_paused';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_shared_tour_private_pause() FROM PUBLIC;
CREATE TRIGGER trg_guard_shared_tour_private_pause
BEFORE INSERT ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.guard_shared_tour_private_pause();

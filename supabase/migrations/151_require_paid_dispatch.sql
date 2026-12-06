-- A booking can be assigned to an operator before payment, but no actual
-- dispatch record may be written until that booking is commercially paid.
CREATE OR REPLACE FUNCTION public.require_paid_operational_dispatch()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp
AS $$
DECLARE
  is_paid boolean;
BEGIN
  IF NEW.assignment_status IS DISTINCT FROM 'assigned' THEN RETURN NEW; END IF;
  SELECT (b.status_commercial='paid' AND b.payment_status='approved') INTO is_paid
    FROM public.bookings b WHERE b.id=NEW.booking_id FOR SHARE;
  IF is_paid IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='dispatch_requires_paid_booking';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_require_paid_operational_dispatch ON public.operational_assignments;
CREATE TRIGGER trg_require_paid_operational_dispatch
BEFORE INSERT OR UPDATE ON public.operational_assignments
FOR EACH ROW EXECUTE FUNCTION public.require_paid_operational_dispatch();

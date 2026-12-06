-- Read-only advisory check. Never use as a booking guarantee: the lookup does
-- not place a hold, and legacy/manual jobs may not share this fleet calendar.
-- A pair is approved for the exact quote by operations (including vehicle
-- category, luggage, driver qualification and local route requirements).
CREATE TABLE public.transfer_quote_fleet_candidates (
  quote_id uuid NOT NULL REFERENCES public.transfer_quotes(id) ON DELETE CASCADE,
  driver_id uuid NOT NULL REFERENCES public.transfer_fleet_resources(id),
  vehicle_id uuid NOT NULL REFERENCES public.transfer_fleet_resources(id),
  PRIMARY KEY (quote_id,driver_id,vehicle_id),
  CHECK (driver_id <> vehicle_id)
);

ALTER TABLE public.transfer_quote_fleet_candidates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.transfer_quote_fleet_candidates FROM PUBLIC,anon,authenticated,service_role;

-- Any edit to an approved quote invalidates the previous pairing evidence.
CREATE OR REPLACE FUNCTION public.invalidate_transfer_quote_fleet_candidates()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  DELETE FROM public.transfer_quote_fleet_candidates WHERE quote_id=NEW.id;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.invalidate_transfer_quote_fleet_candidates() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_invalidate_transfer_quote_fleet_candidates
AFTER UPDATE ON public.transfer_quotes
FOR EACH ROW WHEN (OLD IS DISTINCT FROM NEW)
EXECUTE FUNCTION public.invalidate_transfer_quote_fleet_candidates();

CREATE OR REPLACE FUNCTION public.precheck_transfer_quote_fleet(p_quote_id uuid, p_buyer_id uuid)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  q public.transfer_quotes%ROWTYPE;
  lead_hours numeric;
  minutes integer;
  departure timestamptz;
  occupied tstzrange;
  setting text;
BEGIN
  SELECT * INTO q FROM public.transfer_quotes WHERE id=p_quote_id AND user_id=p_buyer_id;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF q.status IS DISTINCT FROM 'quoted' OR q.booking_id IS NOT NULL
     OR q.expires_at IS NULL OR q.expires_at<=statement_timestamp()
     OR q.quoted_price IS NULL OR q.quoted_price<=0 OR q.quoted_price::text='NaN'
     OR q.people_count IS NULL OR q.people_count NOT BETWEEN 1 AND 50
     OR q.service_date IS NULL OR q.service_time IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.users WHERE id=q.quoted_by_user_id
        AND is_active IS TRUE AND user_type IN ('operator','admin'))
  THEN RETURN 'manual_review'; END IF;

  SELECT t.min_advance_hours, rules.duration_minutes+rules.turnaround_minutes
    INTO lead_hours,minutes
    FROM public.transfer_routes r
    JOIN public.transfers t ON t.id=r.transfer_id AND t.is_active
    JOIN public.transfer_fleet_route_rules rules ON rules.route_id=r.id
    WHERE r.id=q.route_id AND r.is_active;
  IF NOT FOUND OR NOT isfinite(q.service_date) THEN RETURN 'manual_review'; END IF;
  IF lead_hours IS NULL THEN
    SELECT setting_value INTO setting FROM public.system_settings WHERE setting_key='transfer_min_advance_hours';
    lead_hours := CASE WHEN setting ~ '^[0-9]{1,4}([.][0-9]{1,6})?$' THEN setting::numeric ELSE 3 END;
  END IF;
  IF lead_hours::text IN ('NaN','Infinity','-Infinity') THEN RETURN 'manual_review'; END IF;
  departure := (q.service_date+q.service_time) AT TIME ZONE 'America/Fortaleza';
  IF departure<=statement_timestamp()
     OR departure<statement_timestamp()+make_interval(secs=>greatest(lead_hours,0)::double precision*3600)
  THEN RETURN 'manual_review'; END IF;
  occupied := tstzrange(departure,departure+make_interval(mins=>minutes),'[)');

  IF EXISTS (
    SELECT 1 FROM public.transfer_quote_fleet_candidates c
    JOIN public.transfer_fleet_resources d ON d.id=c.driver_id AND d.kind='driver' AND d.active
    JOIN public.transfer_fleet_resources v ON v.id=c.vehicle_id AND v.kind='vehicle' AND v.active
    JOIN public.users u ON u.id=d.driver_user_id AND u.is_active IS TRUE
    WHERE c.quote_id=q.id AND d.operator_id=q.quoted_by_user_id AND v.operator_id=q.quoted_by_user_id
      AND v.seats>=q.people_count
      AND EXISTS (SELECT 1 FROM public.transfer_fleet_availability w
                    WHERE w.resource_id=d.id AND w.available_during @> occupied)
      AND EXISTS (SELECT 1 FROM public.transfer_fleet_availability w
                    WHERE w.resource_id=v.id AND w.available_during @> occupied)
      AND NOT EXISTS (SELECT 1 FROM public.transfer_fleet_allocations a
                        WHERE a.released_at IS NULL AND a.driver_id=d.id AND a.booked_during && occupied)
      AND NOT EXISTS (SELECT 1 FROM public.transfer_fleet_allocations a
                        WHERE a.released_at IS NULL AND a.vehicle_id=v.id AND a.booked_during && occupied)
  ) THEN RETURN 'candidate_only'; END IF;
  RETURN 'manual_review';
END $$;

REVOKE ALL ON FUNCTION public.precheck_transfer_quote_fleet(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.precheck_transfer_quote_fleet(uuid,uuid) TO service_role;

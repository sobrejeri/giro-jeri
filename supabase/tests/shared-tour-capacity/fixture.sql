-- Extends the disposable quote database with the existing catalog inventory fields.
DO $$ BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on'
  THEN RAISE EXCEPTION 'Use only in the disposable CI database'; END IF;
END $$;
ALTER TABLE public.bookings ADD COLUMN schedule_id uuid;
CREATE TABLE public.tour_schedules(
 id uuid PRIMARY KEY, tour_id uuid NOT NULL REFERENCES public.tours(id),
 region_id uuid, departure_time time NOT NULL, active_weekdays int[], is_active boolean NOT NULL
);
CREATE TABLE public.services_availability(
 id uuid PRIMARY KEY, service_type text NOT NULL, service_id uuid NOT NULL, region_id uuid,
 schedule_id uuid REFERENCES public.tour_schedules(id), avail_date date NOT NULL, avail_time time,
 total_capacity int NOT NULL, used_capacity int NOT NULL, is_blocked boolean NOT NULL,
 UNIQUE(service_type,service_id,avail_date,avail_time)
);
INSERT INTO public.tour_schedules VALUES
 ('83000000-0000-4000-8000-000000000011','82000000-0000-4000-8000-000000000011','83000000-0000-4000-8000-000000000020','09:00',ARRAY[0,1,2,3,4,5,6],true),
 ('83000000-0000-4000-8000-000000000012','82000000-0000-4000-8000-000000000011','83000000-0000-4000-8000-000000000020','11:00',ARRAY[0,1,2,3,4,5,6],false),
 ('83000000-0000-4000-8000-000000000013','82000000-0000-4000-8000-000000000011','83000000-0000-4000-8000-000000000020','15:00',ARRAY[]::int[],true);
INSERT INTO public.services_availability VALUES
 ('83000000-0000-4000-8000-000000000021','tour','82000000-0000-4000-8000-000000000011','83000000-0000-4000-8000-000000000020','83000000-0000-4000-8000-000000000011','2099-03-01','09:00',10,9,false),
 ('83000000-0000-4000-8000-000000000022','tour','82000000-0000-4000-8000-000000000011','83000000-0000-4000-8000-000000000020','83000000-0000-4000-8000-000000000011','2099-03-02','09:00',10,0,true),
 ('83000000-0000-4000-8000-000000000023','tour','82000000-0000-4000-8000-000000000011','83000000-0000-4000-8000-000000000020','83000000-0000-4000-8000-000000000011','2099-03-04',null,10,0,false);
INSERT INTO public.bookings
 (id,booking_code,user_id,region_id,service_type,service_id,booking_mode,schedule_id,service_date,service_time,
  people_count,total_amount,status_commercial,status_operational,payment_status)
SELECT ('83000000-0000-4000-8000-0000000000'||n)::uuid,'SHARED-QA-'||n,
 '70000000-0000-4000-8000-000000000001',
 CASE WHEN n=38 THEN '83000000-0000-4000-8000-000000000099'::uuid ELSE '83000000-0000-4000-8000-000000000020'::uuid END,
 'tour','82000000-0000-4000-8000-000000000011',CASE WHEN n=37 THEN 'private' ELSE 'shared' END,
 CASE WHEN n=35 THEN '83000000-0000-4000-8000-000000000012'::uuid WHEN n=40 THEN '83000000-0000-4000-8000-000000000013'::uuid
      ELSE '83000000-0000-4000-8000-000000000011'::uuid END,
 CASE WHEN n=33 THEN date '2099-03-02' WHEN n=34 THEN date '2099-03-03' WHEN n=39 THEN date '2099-03-04' ELSE date '2099-03-01' END,
 CASE WHEN n=35 THEN time '11:00' WHEN n=40 THEN time '15:00' ELSE time '09:00' END,
 CASE WHEN n=36 THEN 2 ELSE 1 END,70,'awaiting_acceptance','new','pending'
FROM generate_series(31,40) n;

-- Mirror the hosted booking trigger's match keys under a disposable name.
CREATE FUNCTION public.rehearse_shared_tour_legacy_occupancy() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status_commercial='paid' AND OLD.status_commercial<>'paid'
    AND NEW.booking_mode='shared' AND NEW.schedule_id IS NOT NULL THEN
    UPDATE public.services_availability SET used_capacity=used_capacity+NEW.people_count
    WHERE service_type=NEW.service_type AND service_id=NEW.service_id
      AND avail_date=NEW.service_date AND schedule_id=NEW.schedule_id;
  ELSIF NEW.status_commercial='cancelled' AND OLD.status_commercial='paid'
    AND NEW.booking_mode='shared' AND NEW.schedule_id IS NOT NULL THEN
    UPDATE public.services_availability SET used_capacity=greatest(0,used_capacity-NEW.people_count)
    WHERE service_type=NEW.service_type AND service_id=NEW.service_id
      AND avail_date=NEW.service_date AND schedule_id=NEW.schedule_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rehearse_shared_tour_legacy_occupancy AFTER UPDATE ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.rehearse_shared_tour_legacy_occupancy();

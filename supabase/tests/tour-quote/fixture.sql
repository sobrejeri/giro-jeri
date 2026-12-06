-- Used only after the isolated transfer fixture initialized a disposable DB.
DO $$ BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'This script is only for the disposable database';
  END IF;
END $$;
ALTER TABLE public.bookings ADD COLUMN special_notes text;
ALTER TABLE public.bookings ADD COLUMN subtotal_amount numeric(10,2);
CREATE TABLE public.tours(
  id uuid PRIMARY KEY, name text, is_active boolean, min_advance_hours int,
  booking_cutoff_time time, service_window_start time, service_window_end time
);
CREATE TABLE public.tour_quotes(
  id uuid PRIMARY KEY, user_id uuid NOT NULL, region_id uuid, tour_id uuid, status text NOT NULL,
  booking_id uuid REFERENCES public.bookings(id), expires_at timestamptz, service_date date, service_time time,
  quoted_price numeric(10,2), people_count int, quoted_by_user_id uuid, origin_place_name varchar(300),
  origin_latitude numeric, origin_longitude numeric, client_responded_at timestamptz, stops jsonb,
  vehicle_type text, special_notes text
);
INSERT INTO public.tours VALUES
  ('82000000-0000-4000-8000-000000000011','Litoral de teste',true,1,'15:30','08:00','18:00'),
  ('82000000-0000-4000-8000-000000000012','Inativo',false,1,'15:30','08:00','18:00');
INSERT INTO public.tour_quotes
  (id,user_id,region_id,tour_id,status,expires_at,service_date,service_time,quoted_price,people_count,
  quoted_by_user_id,origin_place_name,stops,vehicle_type,origin_latitude,origin_longitude)
SELECT
  ('82000000-0000-4000-8000-0000000000'||n)::uuid,
  '70000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000020',
  CASE WHEN n=34 THEN '82000000-0000-4000-8000-000000000012'::uuid ELSE '82000000-0000-4000-8000-000000000011'::uuid END,
  'quoted', clock_timestamp()+CASE WHEN n=32 THEN interval '-1 minute' ELSE interval '1 day' END,
  CASE WHEN n=33 THEN current_date-1 ELSE date '2099-03-01' END, CASE WHEN n=35 THEN time '07:59' ELSE time '09:00' END,
  CASE WHEN n=36 THEN NULL ELSE 198.50 END,3,'81000000-0000-4000-8000-000000000001',
  'Embarque QA',jsonb_build_array(jsonb_build_object('name',repeat('a',300)),jsonb_build_object('name','Parada QA')), 'Buggy',-2.8,-40.5
FROM generate_series(31,38) n;
UPDATE public.tour_quotes SET vehicle_type=NULL WHERE id='82000000-0000-4000-8000-000000000038';

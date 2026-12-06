-- Minimum production-shaped schema for an isolated disposable fixture.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE TABLE public.users(id uuid PRIMARY KEY, user_type text, is_active boolean);
ALTER TABLE public.users ADD COLUMN full_name text;
CREATE TABLE public.system_settings(setting_key text PRIMARY KEY, setting_value text);
CREATE TABLE public.transfers(id uuid PRIMARY KEY, is_active boolean, min_advance_hours numeric);
CREATE TABLE public.transfer_routes(id uuid PRIMARY KEY, transfer_id uuid, is_active boolean);
CREATE TABLE public.bookings(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_code text NOT NULL UNIQUE,
  user_id uuid, region_id uuid, service_type text, service_id uuid, operator_id uuid,
  booking_mode text, service_date date, service_time time, people_count int,
  origin_text text, destination_text text, pickup_latitude numeric, pickup_longitude numeric,
  pickup_place_name text, total_amount numeric(10,2), status_commercial text, status_operational text,
  payment_status text, acceptance_expires_at timestamptz, completed_at timestamptz,
  completion_pin text, completion_confirmed_via text, completion_confirmed_by uuid
);
CREATE TABLE public.transfer_quotes(
  id uuid PRIMARY KEY, user_id uuid NOT NULL, region_id uuid, route_id uuid, status text NOT NULL,
  booking_id uuid REFERENCES public.bookings(id), expires_at timestamptz, service_date date, service_time time,
  quoted_price numeric(10,2), people_count int, quoted_by_user_id uuid, origin_place_name text,
  destination_place_name text, origin_latitude numeric, origin_longitude numeric, client_responded_at timestamptz
);
CREATE TABLE public.operational_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id),
  assignment_status text NOT NULL,
  assigned_operator_user_id uuid, assigned_driver_user_id uuid, real_vehicle_text text, completed_at timestamptz,
  driver_name text
);

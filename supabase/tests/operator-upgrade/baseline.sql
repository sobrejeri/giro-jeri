-- Match the relevant enums from the released Supabase schema. Existing
-- transfer fixtures use text, so convert before installing any status-sensitive triggers.
CREATE TYPE public.booking_mode AS ENUM ('private','shared');
CREATE TYPE public.service_type AS ENUM ('tour','transfer');
CREATE TYPE public.status_commercial AS ENUM ('draft','awaiting_acceptance','awaiting_payment','paid','payment_failed','cancelled','refunded','expired');
CREATE TYPE public.status_operational AS ENUM ('new','awaiting_dispatch','confirmed','assigned','en_route','in_progress','completed','occurrence','cancelled');
CREATE TYPE public.payment_status AS ENUM ('pending','approved','failed','expired','refunded','partially_refunded');
ALTER TABLE public.bookings
 ALTER COLUMN booking_mode TYPE public.booking_mode USING booking_mode::public.booking_mode,
 ALTER COLUMN service_type TYPE public.service_type USING service_type::public.service_type,
 ALTER COLUMN status_commercial TYPE public.status_commercial USING status_commercial::public.status_commercial,
 ALTER COLUMN status_operational TYPE public.status_operational USING status_operational::public.status_operational,
 ALTER COLUMN payment_status TYPE public.payment_status USING payment_status::public.payment_status;
CREATE TABLE public.payments(booking_id uuid NOT NULL);

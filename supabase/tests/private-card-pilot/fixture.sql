CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE TABLE public.users(id uuid PRIMARY KEY,user_type text,is_active boolean);
CREATE TABLE public.parking_lots(id uuid PRIMARY KEY,name text,is_active boolean,capacity int);
CREATE TABLE public.parking_reservations(id uuid PRIMARY KEY,user_id uuid,lot_id uuid,status text,payment_status text,policy_snapshot jsonb);
CREATE TABLE public.parking_private_pix_pilot(slot text PRIMARY KEY,reservation_id uuid,confirmed_at timestamptz);
CREATE TABLE public.system_settings(setting_key text PRIMARY KEY,setting_value text);
INSERT INTO public.users VALUES
 ('10000000-0000-4000-8000-000000000001','tourist',true),
 ('10000000-0000-4000-8000-000000000002','tourist',true);
INSERT INTO public.parking_lots VALUES('20000000-0000-4000-8000-000000000001','[TESTE DOT] Unidade B',false,0);
INSERT INTO public.parking_reservations VALUES('30000000-0000-4000-8000-000000000001',
 '10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','confirmed','paid','{"turiva_private_pilot":"r1-v1"}');
INSERT INTO public.parking_private_pix_pilot VALUES('r1-v1','30000000-0000-4000-8000-000000000001',now());
INSERT INTO public.system_settings VALUES('payment_pagarme_platform_recipient_id','re_platform01');

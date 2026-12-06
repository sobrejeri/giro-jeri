-- Disposable calendar fixture, deliberately no provider calls and no customer data.
DO $$ BEGIN
  IF current_setting('turiva_transfers.fixture',true) IS DISTINCT FROM 'on'
  THEN RAISE EXCEPTION 'Only run in a disposable fixture'; END IF;
END $$;
INSERT INTO public.users(id,user_type,is_active) VALUES
 ('81000000-0000-4000-8000-000000000001','operator',true),
 ('81000000-0000-4000-8000-000000000002','operator',true),
 ('81000000-0000-4000-8000-000000000003','driver',true),
 ('81000000-0000-4000-8000-000000000004','driver',true);
INSERT INTO public.transfers VALUES('81000000-0000-4000-8000-000000000010',true,0);
INSERT INTO public.transfer_routes VALUES('81000000-0000-4000-8000-000000000011','81000000-0000-4000-8000-000000000010',true);
INSERT INTO public.transfer_fleet_route_rules VALUES('81000000-0000-4000-8000-000000000011',60,30);
INSERT INTO public.transfer_fleet_resources (id,operator_id,kind,driver_user_id,vehicle_plate,seats) VALUES
 ('81000000-0000-4000-8000-000000000013','81000000-0000-4000-8000-000000000001','driver','81000000-0000-4000-8000-000000000003',null,null),
 ('81000000-0000-4000-8000-000000000014','81000000-0000-4000-8000-000000000001','driver','81000000-0000-4000-8000-000000000004',null,null),
 ('81000000-0000-4000-8000-000000000015','81000000-0000-4000-8000-000000000001','vehicle',null,'ZZZ0A00',4),
 ('81000000-0000-4000-8000-000000000016','81000000-0000-4000-8000-000000000001','vehicle',null,'ZZZ0A01',7),
 ('81000000-0000-4000-8000-000000000017','81000000-0000-4000-8000-000000000002','vehicle',null,'ZZZ0A02',15),
 ('81000000-0000-4000-8000-000000000018','81000000-0000-4000-8000-000000000001','vehicle',null,'ZZZ0A03',7);
INSERT INTO public.transfer_fleet_availability(resource_id,available_during)
SELECT id,tstzrange((date '2099-01-02'+time '08:00') AT TIME ZONE 'America/Fortaleza',
                    (date '2099-01-02'+time '19:00') AT TIME ZONE 'America/Fortaleza','[)')
FROM public.transfer_fleet_resources WHERE id::text NOT LIKE '%0018';
INSERT INTO public.bookings(id,booking_code,operator_id,service_type,booking_mode,service_id,service_date,service_time,people_count,status_commercial,payment_status)
SELECT ('81000000-0000-4000-8000-0000000000'||s.n)::uuid,'FLEET'||s.n,'81000000-0000-4000-8000-000000000001','transfer','private',
       ('81000000-0000-4000-8000-0000000001'||s.n)::uuid,'2099-01-02',s.t::time,s.pax,
       CASE WHEN s.n=23 THEN 'awaiting_payment' ELSE 'paid' END,
       CASE WHEN s.n=23 THEN 'pending' ELSE 'approved' END
FROM (VALUES (21,'09:00',4),(22,'10:00',4),(23,'12:00',4),(24,'12:00',5),(25,'12:00',4),
             (26,'10:30',4),(27,'11:30',4),(28,'15:00',4),(29,'15:00',4)) s(n,t,pax);
INSERT INTO public.transfer_quotes(id,booking_id,user_id,region_id,route_id,status)
SELECT service_id,id,'81000000-0000-4000-8000-000000000003','81000000-0000-4000-8000-000000000099',
       CASE WHEN booking_code='FLEET25' THEN NULL ELSE '81000000-0000-4000-8000-000000000011'::uuid END, 'accepted'
FROM public.bookings WHERE booking_code LIKE 'FLEET%';

DO $$
DECLARE
  op uuid:='81000000-0000-4000-8000-000000000001';
  other_op uuid:='81000000-0000-4000-8000-000000000002';
  d1 uuid:='81000000-0000-4000-8000-000000000013';
  d2 uuid:='81000000-0000-4000-8000-000000000014';
  v1 uuid:='81000000-0000-4000-8000-000000000015';
  v2 uuid:='81000000-0000-4000-8000-000000000016';
  b1 uuid:='81000000-0000-4000-8000-000000000021';
  b2 uuid:='81000000-0000-4000-8000-000000000022';
BEGIN
  IF public.reserve_paid_transfer_fleet(b1,other_op,d1,v1)<>'not_eligible'
    OR public.reserve_paid_transfer_fleet(b1,op,d1,'81000000-0000-4000-8000-000000000017')<>'resource_unavailable'
    OR public.reserve_paid_transfer_fleet(b1,op,d1,'81000000-0000-4000-8000-000000000018')<>'resource_unavailable'
  THEN RAISE EXCEPTION 'wrong owner or unavailable resources allowed'; END IF;
  IF public.reserve_paid_transfer_fleet('81000000-0000-4000-8000-000000000023',op,d1,v1)<>'payment_not_approved'
    OR public.reserve_paid_transfer_fleet('81000000-0000-4000-8000-000000000024',op,d1,v1)<>'capacity_exceeded'
    OR public.reserve_paid_transfer_fleet('81000000-0000-4000-8000-000000000025',op,d1,v1)<>'manual_review'
  THEN RAISE EXCEPTION 'unpaid, over capacity, or unknown duration allowed'; END IF;
  IF public.reserve_paid_transfer_fleet(b1,op,d1,v1)<>'reserved' THEN RAISE EXCEPTION 'valid allocation denied'; END IF;
  IF public.reserve_paid_transfer_fleet(b1,op,d1,v1)<>'already_reserved'
    OR public.reserve_paid_transfer_fleet(b1,op,d1,v2)<>'manual_review'
  THEN RAISE EXCEPTION 'retry or reallocation not guarded'; END IF;
  IF public.reserve_paid_transfer_fleet(b2,op,d1,v2)<>'schedule_conflict'
    OR public.reserve_paid_transfer_fleet(b2,op,d2,v1)<>'schedule_conflict'
  THEN RAISE EXCEPTION 'driver or vehicle double booked during turnaround'; END IF;
  IF public.reserve_paid_transfer_fleet('81000000-0000-4000-8000-000000000026',op,d1,v1)<>'reserved'
  THEN RAISE EXCEPTION 'adjacent ranges should not overlap'; END IF;
  IF public.reserve_paid_transfer_fleet('81000000-0000-4000-8000-000000000027',op,d2,v2)<>'reserved'
  THEN RAISE EXCEPTION 'different resources should not overlap'; END IF;
  IF (SELECT count(*) FROM public.transfer_fleet_allocations)<>3
    OR EXISTS (SELECT 1 FROM public.operational_assignments a JOIN public.bookings b ON a.booking_id=b.id WHERE b.booking_code LIKE 'FLEET%')
    OR has_function_privilege('authenticated','public.reserve_paid_transfer_fleet(uuid,uuid,uuid,uuid)','EXECUTE')
    OR has_table_privilege('service_role','public.transfer_fleet_allocations','INSERT')
  THEN RAISE EXCEPTION 'partial write, dispatch, or excessive access'; END IF;
END $$;

INSERT INTO public.users VALUES
  ('70000000-0000-4000-8000-000000000001','tourist',true),
  ('70000000-0000-4000-8000-000000000002','operator',true),
  ('70000000-0000-4000-8000-000000000003','tourist',true),
  ('70000000-0000-4000-8000-000000000004','operator',false);
INSERT INTO public.system_settings VALUES ('transfer_min_advance_hours','3');
INSERT INTO public.transfers VALUES
  ('70000000-0000-4000-8000-000000000020',true,48);
INSERT INTO public.transfer_routes VALUES
  ('70000000-0000-4000-8000-000000000021','70000000-0000-4000-8000-000000000020',true),
  ('70000000-0000-4000-8000-000000000022','70000000-0000-4000-8000-000000000020',false);
INSERT INTO public.transfer_quotes (id,user_id,region_id,status,expires_at,service_date,service_time,quoted_price,
  people_count,quoted_by_user_id,origin_place_name,destination_place_name)
SELECT ('70000000-0000-4000-8000-00000000001'||n)::uuid,
  '70000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000030','quoted',
  now()+interval '1 day',(now() AT TIME ZONE 'America/Fortaleza')::date+1,'12:00',183.25,
  4,'70000000-0000-4000-8000-000000000002','Origem fictícia','Destino fictício'
FROM generate_series(0,7) n;
UPDATE public.transfer_quotes SET expires_at=now()-interval '1 second' WHERE id='70000000-0000-4000-8000-000000000011';
UPDATE public.transfer_quotes SET route_id='70000000-0000-4000-8000-000000000021' WHERE id='70000000-0000-4000-8000-000000000012';
UPDATE public.transfer_quotes SET route_id='70000000-0000-4000-8000-000000000022' WHERE id='70000000-0000-4000-8000-000000000013';
UPDATE public.transfer_quotes SET quoted_by_user_id='70000000-0000-4000-8000-000000000004' WHERE id='70000000-0000-4000-8000-000000000014';
UPDATE public.transfer_quotes SET status='accepted' WHERE id='70000000-0000-4000-8000-000000000015';
UPDATE public.transfer_quotes SET quoted_price='NaN' WHERE id='70000000-0000-4000-8000-000000000016';
UPDATE public.transfer_quotes SET service_date=(now() AT TIME ZONE 'America/Fortaleza')::date-1 WHERE id='70000000-0000-4000-8000-000000000017';

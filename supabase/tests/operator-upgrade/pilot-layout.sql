-- What already exists from the narrow private pilot; no dispatch service.
ALTER TABLE public.transfer_fleet_allocations
  ADD COLUMN assignment_id uuid UNIQUE REFERENCES public.operational_assignments(id) ON DELETE RESTRICT;
INSERT INTO public.users(id,user_type,is_active) VALUES
 ('81000000-0000-4000-8000-000000000001','operator',true),
 ('81000000-0000-4000-8000-000000000003','driver',true);
INSERT INTO public.transfers VALUES('81000000-0000-4000-8000-000000000010',true,0);
INSERT INTO public.transfer_routes VALUES('81000000-0000-4000-8000-000000000011','81000000-0000-4000-8000-000000000010',true);
INSERT INTO public.transfer_fleet_route_rules VALUES('81000000-0000-4000-8000-000000000011',60,30);
INSERT INTO public.transfer_fleet_resources(id,operator_id,kind,driver_user_id,vehicle_plate,seats) VALUES
 ('81000000-0000-4000-8000-000000000013','81000000-0000-4000-8000-000000000001','driver','81000000-0000-4000-8000-000000000003',null,null),
 ('81000000-0000-4000-8000-000000000015','81000000-0000-4000-8000-000000000001','vehicle',null,'ZZZ0A00',4);

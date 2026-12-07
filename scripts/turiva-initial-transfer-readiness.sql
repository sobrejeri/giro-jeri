-- Read-only readiness for the first supervised private land transfer.
-- Never use these counts as proof of availability, operating capacity or permission.
BEGIN READ ONLY;
WITH bounds AS (
 SELECT tstzrange(now(), now()+interval '14 days','[)') AS horizon
), paired_operators AS (
 SELECT DISTINCT o.id AS operator_id
 FROM public.users o
 JOIN public.transfer_fleet_resources d ON d.operator_id=o.id AND d.kind='driver' AND d.active
 JOIN public.users driver ON driver.id=d.driver_user_id AND driver.is_active
 JOIN public.transfer_fleet_resources v ON v.operator_id=o.id AND v.kind='vehicle' AND v.active AND v.seats>0
 JOIN public.transfer_fleet_availability da ON da.resource_id=d.id
 JOIN public.transfer_fleet_availability va ON va.resource_id=v.id AND da.available_during && va.available_during
 CROSS JOIN bounds b
 WHERE o.is_active AND o.user_type='operator'
   AND (da.available_during*va.available_during)&&b.horizon
), pilot_history AS (
 SELECT operator_id FROM public.private_transfer_operation_scope
 UNION SELECT operator_id FROM public.transfer_private_pix_pilot
), initial_routes(id) AS (
 VALUES ('850a3dfe-4e22-4281-b33e-001affa6178f'::uuid),
        ('835496e7-091d-417c-a04d-75107969af33'),
        ('64660131-1008-4cfd-a7fb-7c4cee2206e3'),
        ('1a13e2ee-e68b-4df6-9315-5bb90fc82555')
), routes AS (
 SELECT r.id,
   EXISTS (SELECT 1 FROM public.transfer_fleet_route_rules x WHERE x.route_id=r.id
      AND CASE WHEN r.id='850a3dfe-4e22-4281-b33e-001affa6178f'::uuid
        THEN x.duration_minutes=40 ELSE x.duration_minutes BETWEEN 60 AND 1440 END
      AND x.turnaround_minutes BETWEEN 0 AND 720) AS has_timing,
   EXISTS (SELECT 1 FROM public.vehicle_pricing_rules p WHERE p.service_type='transfer'
      AND p.service_id=r.id AND p.is_active) AS has_active_matrix_entry
 FROM initial_routes i
 JOIN public.transfer_routes r ON r.id=i.id AND r.is_active AND NOT r.quote_only
 JOIN public.transfers t ON t.id=r.transfer_id AND t.is_active AND t.modal='terrestre'
)
SELECT (SELECT count(*) FROM paired_operators) AS active_operators_with_joint_windows,
 (SELECT count(*) FROM paired_operators x WHERE EXISTS(SELECT 1 FROM pilot_history p WHERE p.operator_id=x.operator_id)) AS with_prior_pilot_association,
 (SELECT count(*) FROM paired_operators x WHERE NOT EXISTS(SELECT 1 FROM pilot_history p WHERE p.operator_id=x.operator_id)) AS without_prior_pilot_association,
 count(*) AS scoped_direct_routes,
 count(*) FILTER (WHERE has_timing) AS routes_with_structured_timing,
 count(*) FILTER (WHERE has_active_matrix_entry) AS routes_with_any_active_matrix_entry,
 'none'::text AS effect
FROM routes;
COMMIT;

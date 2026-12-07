-- Preview only: Jeri -> Jijoca, 40 minutes of driving and two approved unit fares.
-- The 30-minute buffer remains separate from driving and actual repositioning.
-- No mutation; no reverse trip or other route is included.
BEGIN READ ONLY;
WITH proposal(route_id,driving_minutes,unit_fare) AS (
 VALUES ('850a3dfe-4e22-4281-b33e-001affa6178f'::uuid,40,200.00::numeric)
), intended_models(id) AS (
 VALUES ('dfc630a3-7f73-4d8e-bedc-0ec30339afef'::uuid),('b981fa54-1f11-4d8d-acf1-4d6d6c0a2161')
), scoped AS (
 SELECT r.id,r.default_price,p.driving_minutes,p.unit_fare
 FROM proposal p JOIN public.transfer_routes r ON r.id=p.route_id AND r.is_active AND NOT r.quote_only
 JOIN public.transfers t ON t.id=r.transfer_id AND t.is_active AND t.modal='terrestre'
), eligible_vehicles AS (
 SELECT v.id,v.name FROM scoped CROSS JOIN public.vehicles v
 WHERE v.is_active AND v.is_transfer_allowed AND coalesce(v.is_transport,true)
 AND (v.modal IS NULL OR v.modal='terrestre')
), existing AS (
 SELECT count(*)::int AS active_rows
 FROM scoped s JOIN public.vehicle_pricing_rules p
 ON p.service_type='transfer' AND p.service_id=s.id AND p.is_active
)
SELECT
 (SELECT count(*) FROM scoped) AS matched_routes,
 (SELECT count(*) FROM eligible_vehicles) AS selectable_models,
 (SELECT count(*) FROM intended_models m JOIN eligible_vehicles e ON e.id=m.id) AS matched_models,
 (SELECT count(*) FROM eligible_vehicles e WHERE NOT EXISTS(SELECT 1 FROM intended_models m WHERE m.id=e.id)) AS unpriced_models_after_change,
 (SELECT active_rows FROM existing) AS current_active_rows,
 (SELECT default_price FROM scoped) AS checkout_generic_now,
 (SELECT unit_fare FROM scoped) AS proposed_unit_fare,
 (SELECT driving_minutes FROM scoped) AS proposed_route_minutes,
 'none'::text AS effect;
COMMIT;

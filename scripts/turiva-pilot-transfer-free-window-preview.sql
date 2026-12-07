-- Aggregate, read-only review of the existing pilot operator as a candidate.
-- The 90 minute filter is illustrative, not a route-duration decision, a hold,
-- a physical availability assertion, or a waiver of actual movement + 30 min.
BEGIN READ ONLY;
WITH bounds AS (
 SELECT tstzrange(now(),now()+interval '14 days','[)') AS horizon
), previous_pilots AS (
 SELECT operator_id FROM public.private_transfer_operation_scope
 UNION SELECT operator_id FROM public.transfer_private_pix_pilot
), actual_resources AS (
 SELECT r.id,r.operator_id,r.kind
 FROM public.transfer_fleet_resources r
 JOIN previous_pilots p ON p.operator_id=r.operator_id
 JOIN public.users op ON op.id=r.operator_id AND op.is_active AND op.user_type='operator'
 LEFT JOIN public.users du ON du.id=r.driver_user_id AND du.is_active
 WHERE r.active AND ((r.kind='driver' AND du.id IS NOT NULL) OR (r.kind='vehicle' AND r.seats>0))
), cover AS (
 SELECT r.id,r.operator_id,r.kind,
   range_agg(a.available_during*b.horizon) AS covered
 FROM actual_resources r JOIN public.transfer_fleet_availability a ON a.resource_id=r.id
 CROSS JOIN bounds b WHERE a.available_during&&b.horizon
 GROUP BY r.id,r.operator_id,r.kind
), free AS (
 SELECT a.id,a.operator_id,a.kind,
 a.covered-COALESCE((SELECT range_agg(x.booked_during) FROM public.transfer_fleet_allocations x
   WHERE x.released_at IS NULL AND (x.driver_id=a.id OR x.vehicle_id=a.id)),
   '{}'::tstzmultirange) AS open_ranges
 FROM cover a
), pairs AS (
 SELECT d.operator_id,d.id driver_id,v.id vehicle_id,d.open_ranges*v.open_ranges AS joint
 FROM free d JOIN free v ON v.operator_id=d.operator_id AND v.kind='vehicle'
 WHERE d.kind='driver'
), windows AS (
 SELECT p.operator_id,p.driver_id,p.vehicle_id,
   extract(epoch FROM (upper(w.slot)-lower(w.slot)))/60 AS minutes
 FROM pairs p CROSS JOIN LATERAL unnest(p.joint) AS w(slot)
)
SELECT count(DISTINCT operator_id) AS candidate_operators,
 count(DISTINCT (driver_id,vehicle_id)) AS pairs_with_any_free_window,
 count(DISTINCT (driver_id,vehicle_id)) FILTER(WHERE minutes>=90) AS pairs_with_at_least_90_min,
 count(*) FILTER(WHERE minutes>=90) AS windows_at_least_90_min,
 'none'::text AS effect
FROM windows;
COMMIT;
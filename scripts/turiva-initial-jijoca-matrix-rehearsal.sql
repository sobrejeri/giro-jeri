-- PROTOTYPE FOR ISOLATED REHEARSAL ONLY. Never run against production.
-- Caller provides the reviewed current fallback and both real-model fixture
-- prices together. A complete matrix is saved atomically in a single statement.
-- The deployed admin editor does not call this prototype.
WITH requested(expected_fallback,hilux,jardineira) AS (
 SELECT $1::numeric,$2::numeric,$3::numeric
), route AS (
 SELECT r.id
 FROM public.transfer_routes r JOIN public.transfers t ON t.id=r.transfer_id
 CROSS JOIN requested q
 WHERE r.id='850a3dfe-4e22-4281-b33e-001affa6178f'
   AND r.is_active AND NOT r.quote_only AND t.is_active AND t.modal='terrestre'
   AND r.default_price=q.expected_fallback
), proposals(vehicle_id,price) AS (
 SELECT 'dfc630a3-7f73-4d8e-bedc-0ec30339afef'::uuid,hilux FROM requested
 UNION ALL SELECT 'b981fa54-1f11-4d8d-acf1-4d6d6c0a2161'::uuid,jardineira FROM requested
), eligible AS (
 SELECT id FROM public.vehicles WHERE is_active AND is_transfer_allowed
  AND coalesce(is_transport,true) AND (modal IS NULL OR modal='terrestre')
), checks AS (
 SELECT
  (SELECT count(*)=1 FROM route) AS route_matches,
  NOT EXISTS (SELECT 1 FROM public.vehicle_pricing_rules p JOIN route r ON r.id=p.service_id WHERE p.service_type='transfer') AS untouched,
  (SELECT count(*)=2 FROM eligible) AND
    (SELECT count(*)=2 FROM eligible e JOIN proposals p ON p.vehicle_id=e.id) AS models_match,
  (SELECT count(*)=2 FROM proposals WHERE price>0 AND price<10000000
     AND trunc(price*100)=price*100) AS prices_valid
), saved AS (
 INSERT INTO public.vehicle_pricing_rules(vehicle_id,service_type,service_id,region_id,pricing_mode,base_price,is_active)
 SELECT p.vehicle_id,'transfer',r.id,NULL,'per_vehicle',p.price,true
 FROM proposals p CROSS JOIN route r CROSS JOIN checks c
 WHERE c.route_matches AND c.untouched AND c.models_match AND c.prices_valid
 RETURNING vehicle_id
)
SELECT CASE
 WHEN NOT c.route_matches THEN 'route_or_baseline_changed'
 WHEN NOT c.untouched THEN 'matrix_already_exists'
 WHEN NOT c.models_match THEN 'vehicle_scope_changed'
 WHEN NOT c.prices_valid THEN 'both_fares_required'
 ELSE 'matrix_rehearsed'
END AS result,(SELECT count(*)::int FROM saved) AS rows_written
FROM checks c;

-- Read-only; preparatory estimates from existing catalog copy, not operational defaults.
WITH planned(route_id, origin_name, destination_name, proposed_minutes, source_text) AS (
  VALUES
    ('65864a6a-c979-4972-90ac-f8923d2fb42e'::uuid, 'Camocim', 'Jericoacoara', 120, 'Aproximadamente 1h30 minutos a 2 hora (cerca de 95 km).'),
    ('aa58ebd5-7379-4cac-83c8-fe71467c89f3'::uuid, 'Fortaleza', 'Jericoacoara', 300, 'Aproximadamente 4h30 minutos a 5 hora (cerca de 300 km).'),
    ('c9c5e79a-f81f-42d7-bda2-fb0bd1d05aaa'::uuid, 'Jericoacoara', 'Fortaleza', 300, 'Aproximadamente 4h30 minutos a 5 hora (cerca de 300 km).'),
    ('850a3dfe-4e22-4281-b33e-001affa6178f'::uuid, 'Jericoacoara', 'Jijoca de Jericoacoara', 60, 'Aproximadamente 30 minutos a 1 hora (cerca de 16 a 20 km).'),
    ('64660131-1008-4cfd-a7fb-7c4cee2206e3'::uuid, 'Jericoacoara', 'Preá', 60, 'Aproximadamente 30 minutos a 1 hora (cerca de 16 a 20 km).'),
    ('835496e7-091d-417c-a04d-75107969af33'::uuid, 'Jijoca de Jericoacoara', 'Jericoacoara', 60, 'Aproximadamente 30 minutos a 1 hora (cerca de 16 a 20 km).'),
    ('1a13e2ee-e68b-4df6-9315-5bb90fc82555'::uuid, 'Preá', 'Jericoacoara', 60, 'Aproximadamente 30 minutos a 1 hora (cerca de 16 a 20 km).')
)
SELECT p.origin_name,p.destination_name,p.proposed_minutes,
  NULL::int AS turnaround_minutes_pending_confirmation,
  CASE WHEN r.id IS NULL OR t.id IS NULL THEN 'route_missing'
       WHEN r.origin_name IS DISTINCT FROM p.origin_name OR r.destination_name IS DISTINCT FROM p.destination_name
         OR r.is_active IS DISTINCT FROM true OR t.is_active IS DISTINCT FROM true OR r.quote_only IS DISTINCT FROM false
         OR t.modal::text IS DISTINCT FROM 'terrestre' OR position(p.source_text in coalesce(r.description,''))=0 THEN 'catalog_changed'
       WHEN f.route_id IS NOT NULL THEN 'already_configured_no_overwrite'
       ELSE 'proposal_only'
  END AS status
FROM planned p LEFT JOIN public.transfer_routes r ON r.id=p.route_id
LEFT JOIN public.transfers t ON t.id=r.transfer_id
LEFT JOIN public.transfer_fleet_route_rules f ON f.route_id=p.route_id
ORDER BY p.origin_name,p.destination_name;

-- Private internal read-only contrast. Never mount this query as a public API.
-- Inputs ($1..$4): booking, proposed operator, driver RESOURCE, vehicle RESOURCE.
-- IDs come from trusted operator review, not customer input. Output is not
-- an authorization, doesn't validate pricing/payments and never holds resources.
WITH inputs AS (
  SELECT $1::uuid booking_id,$2::uuid operator_id,$3::uuid driver_id,$4::uuid vehicle_id,statement_timestamp() observed_at
), local_route(id) AS (
  VALUES ('850a3dfe-4e22-4281-b33e-001affa6178f'::uuid), -- Jeri to Jijoca
         ('835496e7-091d-417c-a04d-75107969af33'::uuid), -- Jijoca to Jeri
         ('64660131-1008-4cfd-a7fb-7c4cee2206e3'::uuid), -- Jeri to Prea
         ('1a13e2ee-e68b-4df6-9315-5bb90fc82555'::uuid)  -- Prea to Jeri
), checked AS (
  SELECT i.*,b.id matched_booking,b.service_date,b.service_time,b.people_count,b.acceptance_expires_at,b.updated_at,
    CASE WHEN b.total_amount>0 AND b.total_amount<10000000 AND trunc(b.total_amount*100)=b.total_amount*100
      THEN (b.total_amount*100)::bigint END AS booked_amount_cents,
    b.service_date+b.service_time AS local_departure,CASE WHEN t.id IS NOT NULL THEN r.id END matched_route,
    rr.duration_minutes,rr.turnaround_minutes,d.id matched_driver,v.id matched_vehicle,v.seats,
    model.id AS catalog_vehicle_id,
    COALESCE((
      SELECT count(*)=1 AND bool_and(p.base_price>0 AND p.base_price<10000000
        AND trunc(p.base_price*100)=p.base_price*100
        AND p.base_price=bv.unit_price AND bv.unit_price=bv.total_price)
      FROM (
        SELECT rule.base_price,
          dense_rank() OVER (ORDER BY (rule.region_id IS NOT NULL) DESC) AS precedence
        FROM public.vehicle_pricing_rules rule
        WHERE rule.vehicle_id=model.id AND rule.service_type='transfer' AND rule.service_id=r.id
          AND rule.is_active AND (rule.region_id IS NULL OR rule.region_id=b.region_id)
          AND (rule.valid_from IS NULL OR rule.valid_from<=b.service_date)
          AND (rule.valid_until IS NULL OR rule.valid_until>=b.service_date)
      ) p
      WHERE p.precedence=1
    ), false) AS catalog_vehicle_price_current,
    CASE WHEN b.service_date IS NOT NULL AND isfinite(b.service_date) AND b.service_time IS NOT NULL
         THEN (b.service_date+b.service_time) AT TIME ZONE 'America/Fortaleza' END AS departure
  FROM inputs i
  LEFT JOIN public.bookings b ON b.id=i.booking_id
    AND b.service_type='transfer' AND b.booking_mode='private' AND b.order_group_id IS NULL
    AND b.status_commercial='awaiting_acceptance' AND b.status_operational='new'
    AND b.payment_status='pending' AND NOT b.shared_tour_agenda_only
    AND b.people_count BETWEEN 1 AND 80 AND (b.operator_id IS NULL OR b.operator_id=i.operator_id)
    AND NOT EXISTS (SELECT 1 FROM public.transfer_quotes q WHERE q.id=b.service_id OR q.booking_id=b.id)
    AND NOT EXISTS (SELECT 1 FROM public.private_transfer_operation_scope s WHERE s.booking_id=b.id)
    AND NOT EXISTS (SELECT 1 FROM public.transfer_private_pix_pilot s WHERE s.booking_id=b.id)
    AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.booking_id=b.id)
  LEFT JOIN local_route l ON l.id=b.service_id AND (b.route_id IS NULL OR b.route_id=l.id)
  LEFT JOIN public.transfer_routes r ON r.id=l.id AND r.is_active AND r.quote_only IS FALSE
  LEFT JOIN public.transfers t ON t.id=r.transfer_id AND t.is_active AND t.modal='terrestre'
    AND (t.region_id=b.region_id OR b.region_id=ANY(t.region_ids))
  LEFT JOIN public.transfer_fleet_route_rules rr ON rr.route_id=r.id AND t.id IS NOT NULL
  -- Exactly one catalog model and physical car are reviewed in this first pilot.
  LEFT JOIN public.booking_vehicles bv ON bv.booking_id=b.id AND bv.quantity=1
    AND (SELECT count(*) FROM public.booking_vehicles all_models WHERE all_models.booking_id=b.id)=1
  LEFT JOIN public.vehicles model ON model.id=bv.vehicle_id AND model.is_active AND model.is_transfer_allowed
    AND COALESCE(model.is_transport,true) AND (model.modal IS NULL OR model.modal=t.modal)
    AND model.seat_capacity>=b.people_count
  LEFT JOIN public.users op ON op.id=i.operator_id AND op.is_active AND op.user_type='operator'
  LEFT JOIN public.users driver_account ON driver_account.is_active AND driver_account.id=(
    SELECT x.driver_user_id FROM public.transfer_fleet_resources x WHERE x.id=i.driver_id)
  LEFT JOIN public.transfer_fleet_resources d ON d.id=i.driver_id AND d.operator_id=op.id
    AND d.kind='driver' AND d.active AND driver_account.id=d.driver_user_id
  LEFT JOIN public.transfer_fleet_resources v ON v.id=i.vehicle_id AND v.operator_id=op.id
    AND v.kind='vehicle' AND v.active
), timeboxed AS (
  SELECT *,
    CASE WHEN departure>observed_at AND departure<observed_at+interval '14 days'
      AND CASE WHEN matched_route='850a3dfe-4e22-4281-b33e-001affa6178f'::uuid
        THEN duration_minutes=40 ELSE duration_minutes BETWEEN 60 AND 1440 END
      AND turnaround_minutes BETWEEN 0 AND 720
    THEN tstzrange(departure,departure+make_interval(mins=>duration_minutes+turnaround_minutes),'[)') END AS occupied
  FROM checked
), classified AS (
SELECT timeboxed.*,CASE
  WHEN matched_booking IS NULL OR operator_id IS NULL THEN 'booking_not_in_scope'
  WHEN matched_route IS NULL THEN 'route_not_in_scope'
  WHEN departure IS NULL OR departure<=observed_at OR departure>=observed_at+interval '14 days'
    OR (acceptance_expires_at IS NOT NULL AND acceptance_expires_at<=observed_at) THEN 'time_out_of_scope'
  WHEN occupied IS NULL THEN 'route_timing_not_confirmed'
  WHEN catalog_vehicle_id IS NULL THEN 'single_catalog_vehicle_unconfirmed'
  WHEN matched_driver IS NULL OR matched_vehicle IS NULL THEN 'resource_not_verified'
  WHEN seats IS NULL OR seats<people_count THEN 'capacity_exceeded'
  WHEN NOT EXISTS (SELECT 1 FROM public.transfer_fleet_availability a WHERE a.resource_id=matched_driver AND a.available_during @> occupied)
    OR NOT EXISTS (SELECT 1 FROM public.transfer_fleet_availability a WHERE a.resource_id=matched_vehicle AND a.available_during @> occupied)
    THEN 'availability_unconfirmed'
  WHEN EXISTS (SELECT 1 FROM public.transfer_fleet_allocations a WHERE a.released_at IS NULL
      AND (a.driver_id=matched_driver OR a.vehicle_id=matched_vehicle) AND a.booked_during && occupied)
    THEN 'schedule_conflict'
  ELSE 'timing_fit_requires_human_repositioning_and_price_review'
END AS state
FROM timeboxed
)
SELECT state,'none'::text AS effect,
 CASE WHEN state='timing_fit_requires_human_repositioning_and_price_review' THEN jsonb_build_object(
   'bookingId',matched_booking,'routeId',matched_route,'operatorId',operator_id,
   'driverResourceId',matched_driver,'vehicleResourceId',matched_vehicle,
   'bookingVersion',to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   'observedAtMs',floor(extract(epoch from observed_at)*1000)::bigint,
   'startMs',floor(extract(epoch from departure)*1000)::bigint,
   'endMs',floor(extract(epoch from departure+make_interval(mins=>duration_minutes))*1000)::bigint,
   'bookedAmountCents',booked_amount_cents,'catalogVehicleId',catalog_vehicle_id,
   'catalogVehiclePriceCurrent',catalog_vehicle_price_current
 ) END AS review_snapshot
FROM classified;

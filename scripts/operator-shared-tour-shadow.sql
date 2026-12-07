-- Turiva / etapa 12. Somente leitura: uma saída, um passageiro, nenhuma reserva real.
-- Passeio compartilhado: o operador organiza o transporte fora da plataforma.
-- Redefina nome, data e horário apenas após validar o cadastro.
WITH requested AS (
 SELECT 'Litoral Oeste — Tatajuba'::text AS tour_name, date '2026-12-12' AS departure_date,
        time '09:00' AS departure_time, 1::int AS passengers
), target AS (
 SELECT t.id AS tour_id,s.id AS schedule_id,coalesce(s.region_id,t.region_id) AS region_id,
        t.min_advance_hours,t.shared_price_per_person,
        q.departure_date,q.departure_time,q.passengers
 FROM requested q JOIN public.tours t ON t.name=q.tour_name
 JOIN public.tour_schedules s ON s.tour_id=t.id AND s.departure_time=q.departure_time
 JOIN public.regions r ON r.id=coalesce(s.region_id,t.region_id) AND r.is_active
 WHERE t.is_active AND t.is_shared_enabled IS TRUE AND s.is_active
 AND extract(dow FROM q.departure_date)::int=ANY(s.active_weekdays)
), summary AS (
 SELECT (SELECT count(*) FROM target) AS candidate_count,
        (SELECT min(min_advance_hours) FROM target) AS minimum_advance,
        (SELECT min(shared_price_per_person) FROM target) AS listed_price
)
SELECT r.tour_name,r.departure_date,r.departure_time,r.passengers,s.minimum_advance,s.listed_price,
CASE WHEN s.candidate_count<>1 THEN 'review_catalog'
     WHEN s.minimum_advance IS NULL OR s.minimum_advance<0 THEN 'review_advance'
     WHEN ((r.departure_date+r.departure_time) AT TIME ZONE 'America/Fortaleza') < clock_timestamp()+make_interval(hours=>s.minimum_advance) THEN 'outside_advance_window'
     WHEN s.listed_price IS NULL OR s.listed_price<=0 THEN 'review_price'
     ELSE 'eligible_for_scheduling_review' END AS shadow_decision,
false AS booking_accepted,false AS outbound_sent
FROM requested r CROSS JOIN summary s;

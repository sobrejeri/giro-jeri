CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
\ir ../../migrations/145_parking_initial_payment_claim.sql

INSERT INTO parking_reservations(id,code,user_id,lot_id,vehicle_type,start_at,end_at,units,unit_price,total_amount,status,payment_status,payment_deadline_at)
SELECT ('10000000-0000-4000-8000-0000000000'||n)::uuid, 'CLAIM-'||n,
 '10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-0000000000a1',
 'moto',now()+interval '10 day',now()+interval '11 day',1,35,35,'accepted_awaiting_payment','none',now()+interval '15 minute'
FROM (VALUES ('07'),('08')) AS rows(n);
INSERT INTO parking_payments(reservation_id,gateway,amount,idempotency_key,status)
VALUES ('10000000-0000-4000-8000-000000000008','mercadopago',35,'legacy-pix','pending');

DO $$
DECLARE f text := 'public.parking_claim_initial_payment(uuid,uuid,text,numeric)';
BEGIN
  IF has_function_privilege('anon',f,'execute') OR has_function_privilege('authenticated',f,'execute')
     OR NOT has_function_privilege('service_role',f,'execute') THEN
    RAISE EXCEPTION 'checkout RPC is not restricted to the server';
  END IF;
  IF parking_claim_initial_payment('10000000-0000-4000-8000-000000000008',
    '10000000-0000-4000-8000-000000000002','pagarme',35)->>'result' <> 'not_found' THEN
    RAISE EXCEPTION 'checkout RPC did not verify purchaser scope';
  END IF;
  IF parking_claim_initial_payment('10000000-0000-4000-8000-000000000008',
    '10000000-0000-4000-8000-000000000003','pagarme',35)->>'result' <> 'pending' THEN
    RAISE EXCEPTION 'legacy pending Pix must block a new charge';
  END IF;
END $$;

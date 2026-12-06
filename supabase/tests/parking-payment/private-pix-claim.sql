-- Only use the disposable bootstrap fixture. No external payment is made.
DO $$ BEGIN
  IF current_database() <> 'turiva_park_pay_fixture_bootstrap'
    OR current_setting('turiva_parking.fixture', true) IS DISTINCT FROM 'on'
    OR EXISTS (SELECT 1 FROM parking_reservations)
    OR EXISTS (SELECT 1 FROM parking_private_pix_pilot) THEN
    RAISE EXCEPTION 'Expected empty pilot fixture';
  END IF;
END $$;

INSERT INTO users (id) VALUES
  ('30000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000002'),
  ('30000000-0000-4000-8000-000000000003');
INSERT INTO parking_lots (id,owner_user_id,name,capacity,commission_pct,is_active)
VALUES ('30000000-0000-4000-8000-0000000000b1','30000000-0000-4000-8000-000000000001','[TESTE DOT] Unidade B',0,0,false);
INSERT INTO parking_reservations
  (id,code,user_id,lot_id,vehicle_type,start_at,end_at,units,unit_price,total_amount,
    commission_pct,status,payment_deadline_at,policy_snapshot)
SELECT id,code,'30000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-0000000000b1',
  'carro',now()+interval '48 hours',now()+interval '72 hours',1,amount,amount,0,
  'accepted_awaiting_payment',now()+interval '60 minutes',marker::jsonb
FROM (VALUES
  ('30000000-0000-4000-8000-000000000011'::uuid,'PILOT-VALID-A',1,'{"turiva_private_pilot":"r1-v1"}'),
  ('30000000-0000-4000-8000-000000000012'::uuid,'PILOT-VALID-B',1,'{"turiva_private_pilot":"r1-v1"}'),
  ('30000000-0000-4000-8000-000000000013'::uuid,'PILOT-WRONG-PRICE',2,'{"turiva_private_pilot":"r1-v1"}'),
  ('30000000-0000-4000-8000-000000000014'::uuid,'PILOT-UNMARKED',1,'{}')
) AS v(id,code,amount,marker);

DO $$
DECLARE
  booking uuid := '30000000-0000-4000-8000-000000000011';
  lot uuid := '30000000-0000-4000-8000-0000000000b1';
  operator uuid := '30000000-0000-4000-8000-000000000001';
  buyer uuid := '30000000-0000-4000-8000-000000000002';
  stranger uuid := '30000000-0000-4000-8000-000000000003';
BEGIN
  IF has_function_privilege('anon','public.parking_claim_private_pix(uuid,uuid,uuid,uuid,text)','EXECUTE')
    OR has_function_privilege('authenticated','public.parking_claim_private_pix(uuid,uuid,uuid,uuid,text)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.parking_claim_private_pix(uuid,uuid,uuid,uuid,text)','EXECUTE')
    OR has_table_privilege('service_role','public.parking_private_pix_pilot','DELETE') THEN
    RAISE EXCEPTION 'Unexpected pilot permissions';
  END IF;
  IF parking_claim_private_pix(booking,stranger,lot,operator,'123456')->>'result' <> 'unavailable'
    OR parking_claim_private_pix(booking,buyer,lot,stranger,'123456')->>'result' <> 'unavailable'
    OR parking_claim_private_pix(booking,buyer,lot,operator,'wrong')->>'result' <> 'unavailable'
    OR parking_claim_private_pix('30000000-0000-4000-8000-000000000013',buyer,lot,operator,'123456')->>'result' <> 'unavailable'
    OR parking_claim_private_pix('30000000-0000-4000-8000-000000000014',buyer,lot,operator,'123456')->>'result' <> 'unavailable'
    OR EXISTS (SELECT 1 FROM parking_private_pix_pilot) THEN
    RAISE EXCEPTION 'Invalid pilot must not consume the slot';
  END IF;

  UPDATE parking_lots SET is_active=true WHERE id=lot;
  IF parking_claim_private_pix(booking,buyer,lot,operator,'123456')->>'result' <> 'unavailable' THEN
    RAISE EXCEPTION 'Public unit must be rejected';
  END IF;
  UPDATE parking_lots SET is_active=false WHERE id=lot;
  UPDATE parking_reservations SET payment_deadline_at=clock_timestamp()+interval '20 minutes' WHERE id=booking;
  IF parking_claim_private_pix(booking,buyer,lot,operator,'123456')->>'result' <> 'unavailable' THEN
    RAISE EXCEPTION 'A claim with too little time for the QR was accepted';
  END IF;
  UPDATE parking_reservations SET payment_deadline_at=clock_timestamp()+interval '60 minutes' WHERE id=booking;

END $$;

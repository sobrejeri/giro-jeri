\ir ../../migrations/110_parking_entry_withdrawal.sql
\ir ../../migrations/146_parking_withdrawal_disambiguate.sql
INSERT INTO parking_reservations(id,code,entry_code,user_id,lot_id,vehicle_type,start_at,end_at,units,unit_price,total_amount,status,payment_status)
SELECT ('10000000-0000-4000-8000-0000000000'||n)::uuid, 'GATE-'||n, 'ENTRY-'||n,
 '10000000-0000-4000-8000-000000000003',('10000000-0000-4000-8000-0000000000'||lot)::uuid,
 'moto',now()-interval '1 hour',now()+interval '1 hour',1,35,35,status,payment
FROM (VALUES ('09','a1','confirmed','paid'),('10','b1','confirmed','paid'),
 ('11','a1','accepted_awaiting_payment','pending')) AS rows(n,lot,status,payment);

-- Only synthetic hashes used by the disposable database fixture.
DO $$
DECLARE
 lot_a uuid := '10000000-0000-4000-8000-0000000000a1';
 lot_b uuid := '10000000-0000-4000-8000-0000000000b1';
 actor_a uuid := '10000000-0000-4000-8000-000000000001';
 actor_b uuid := '10000000-0000-4000-8000-000000000002';
 a uuid := '10000000-0000-4000-8000-000000000009';
 b uuid := '10000000-0000-4000-8000-000000000010';
BEGIN
 IF has_function_privilege('anon','public.parking_consume_withdrawal(uuid,text[],uuid)','execute')
    OR has_function_privilege('authenticated','public.parking_consume_withdrawal(uuid,text[],uuid)','execute')
    OR NOT has_function_privilege('service_role','public.parking_consume_withdrawal(uuid,text[],uuid)','execute') THEN
   RAISE EXCEPTION 'withdrawal must be available only to the server';
 END IF;
 IF parking_register_entry(lot_a,'ENTRY-10',actor_a)->>'error' IS DISTINCT FROM 'not_found' OR
    parking_register_entry(lot_a,'ENTRY-11',actor_a)->>'error' IS DISTINCT FROM 'bad_state' THEN
   RAISE EXCEPTION 'entry must remain at its unit and require prior payment';
 END IF;
 IF parking_register_entry(lot_a,'ENTRY-09',actor_a)->>'ok' IS DISTINCT FROM 'true' OR
    parking_register_entry(lot_b,'ENTRY-10',actor_b)->>'ok' IS DISTINCT FROM 'true' OR
    parking_register_entry(lot_a,'ENTRY-09',actor_a)->>'already' IS DISTINCT FROM 'true' THEN
   RAISE EXCEPTION 'valid entry did not work idempotently';
 END IF;
 IF (SELECT count(*) FROM parking_stays WHERE reservation_id=a AND exited_at IS NULL) <> 1 THEN
   RAISE EXCEPTION 'entry retry duplicated the stay';
 END IF;
 INSERT INTO parking_withdrawals(reservation_id,pin_hash,pin_salt,expires_at) VALUES
   (a,'fixture-hash-a','synthetic-salt-a',now()+interval '3 minutes'),
   (b,'fixture-hash-b','synthetic-salt-b',now()-interval '1 minute');
 IF parking_consume_withdrawal(lot_a,ARRAY['fixture-hash-b'],actor_a)->>'error' IS DISTINCT FROM 'invalid_pin' OR
    parking_consume_withdrawal(lot_b,ARRAY['fixture-hash-b'],actor_b)->>'error' IS DISTINCT FROM 'expired' OR
    parking_consume_withdrawal(lot_a,ARRAY['fixture-hash-a'],actor_a)->>'ok' IS DISTINCT FROM 'true' OR
    parking_consume_withdrawal(lot_a,ARRAY['fixture-hash-a'],actor_a)->>'error' IS DISTINCT FROM 'invalid_pin' THEN
   RAISE EXCEPTION 'PIN must respect the unit, expiration and one-time use';
 END IF;
 IF (SELECT status FROM parking_reservations WHERE id=a) IS DISTINCT FROM 'completed' OR
    (SELECT status FROM parking_reservations WHERE id=b) IS DISTINCT FROM 'in_lot' OR
    (SELECT count(*) FROM parking_stays WHERE reservation_id=a AND exited_at IS NULL) <> 0 THEN
   RAISE EXCEPTION 'only the verified reservation should leave the lot';
 END IF;
END $$;

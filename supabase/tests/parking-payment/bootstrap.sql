-- Synthetic database smoke only. No auth credentials, QR codes or gateway calls.
BEGIN;
DO $$ BEGIN
  IF current_database() <> 'turiva_park_pay_fixture_bootstrap'
    OR current_setting('turiva_parking.fixture', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Only run in the blank parking bootstrap fixture';
  END IF;
  IF EXISTS (SELECT 1 FROM users)
    OR EXISTS (SELECT 1 FROM parking_lots)
    OR EXISTS (SELECT 1 FROM parking_reservations)
    OR EXISTS (SELECT 1 FROM parking_payments) THEN
    RAISE EXCEPTION 'The bootstrap fixture must start empty';
  END IF;
END $$;

INSERT INTO users (id) VALUES
  ('20000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000002'),
  ('20000000-0000-4000-8000-000000000003');
INSERT INTO parking_lots (id,owner_user_id,name,capacity,commission_pct)
VALUES
  ('20000000-0000-4000-8000-0000000000a1','20000000-0000-4000-8000-000000000001','[TESTE] Pátio A',1,15),
  ('20000000-0000-4000-8000-0000000000b1','20000000-0000-4000-8000-000000000002','[TESTE] Pátio B',2,15);
INSERT INTO parking_tariffs (lot_id,vehicle_type,price_per_unit,capacity)
VALUES
  ('20000000-0000-4000-8000-0000000000a1','carro',1.00,1),
  ('20000000-0000-4000-8000-0000000000b1','carro',2.00,2);
INSERT INTO parking_reservations
  (id,code,user_id,lot_id,vehicle_type,start_at,end_at,units,unit_price,total_amount,commission_pct,request_key)
VALUES
  ('20000000-0000-4000-8000-000000000004','BOOTSTRAP-1','20000000-0000-4000-8000-000000000003',
   '20000000-0000-4000-8000-0000000000a1','carro',now()+interval '2 days',now()+interval '3 days',1,1,1,15,'bootstrap-r1');

DO $$
DECLARE
  booking uuid := '20000000-0000-4000-8000-000000000004';
  owner_a uuid := '20000000-0000-4000-8000-000000000001';
  owner_b uuid := '20000000-0000-4000-8000-000000000002';
  buyer   uuid := '20000000-0000-4000-8000-000000000003';
BEGIN
  IF parking_accept_reservation(booking,owner_b,false)->>'error' IS DISTINCT FROM 'forbidden' THEN
    RAISE EXCEPTION 'Operator B must not accept a booking for lot A';
  END IF;
  IF parking_accept_reservation(booking,owner_a,false)->>'ok' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Operator A must be able to accept';
  END IF;
  IF parking_claim_initial_payment(booking,buyer,'mercadopago',1)->>'result' IS DISTINCT FROM 'claimed'
    OR parking_claim_initial_payment(booking,buyer,'pagarme',1)->>'result' IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'One internal attempt must block a second provider';
  END IF;
  IF (SELECT count(*) FROM parking_payments) <> 1
    OR NOT EXISTS (SELECT 1 FROM parking_payments WHERE reservation_id=booking AND amount=1.00 AND status='pending')
    OR EXISTS (SELECT 1 FROM parking_stays)
    OR (SELECT payment_status FROM parking_reservations WHERE id=booking) = 'paid' THEN
    RAISE EXCEPTION 'The fixture must not mark payment or register physical entry';
  END IF;
END $$;
ROLLBACK;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM parking_reservations) OR EXISTS (SELECT 1 FROM parking_payments)
    OR EXISTS (SELECT 1 FROM parking_lots) THEN
    RAISE EXCEPTION 'Synthetic rows must be rolled back';
  END IF;
END $$;

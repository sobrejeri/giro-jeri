\set ON_ERROR_STOP on
INSERT INTO users VALUES ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002'),('10000000-0000-4000-8000-000000000003');
INSERT INTO parking_lots(id,owner_user_id,name,capacity)
 VALUES ('10000000-0000-4000-8000-0000000000a1','10000000-0000-4000-8000-000000000001','Pátio teste A',3),
        ('10000000-0000-4000-8000-0000000000b1','10000000-0000-4000-8000-000000000002','Pátio teste B',1);
INSERT INTO parking_tariffs(lot_id,vehicle_type,price_per_unit,capacity) VALUES
 ('10000000-0000-4000-8000-0000000000a1','moto',35,1),
 ('10000000-0000-4000-8000-0000000000a1','carro',55,2),
 ('10000000-0000-4000-8000-0000000000b1','moto',50,NULL);
-- Three independent windows so that the expiry, last-spot and refund cases do not interact.
INSERT INTO parking_reservations(id,code,user_id,lot_id,vehicle_type,start_at,end_at,units,unit_price,total_amount,status,payment_status)
SELECT ('10000000-0000-4000-8000-0000000000'||x.suffix)::uuid,
 'PKTEST-'||x.suffix,'10000000-0000-4000-8000-000000000003',
 ('10000000-0000-4000-8000-0000000000'||x.lot)::uuid,x.vehicle,
 now()+make_interval(days=>x.day),now()+make_interval(days=>x.day,hours=>2),1,35,35,
 x.status,CASE WHEN x.status='awaiting_partner' THEN 'none' ELSE 'pending' END
FROM (VALUES ('01','a1','moto',4,'awaiting_partner'),('02','a1','moto',4,'awaiting_partner'),
 ('03','b1','moto',4,'awaiting_partner'),('04','a1','moto',5,'accepted_awaiting_payment'),
 ('05','b1','moto',5,'accepted_awaiting_payment'),('06','a1','moto',6,'awaiting_partner')) x(suffix,lot,vehicle,day,status);
-- Stock already taken after a hold expired; no actual collection is performed.
INSERT INTO parking_capacity_blocks(lot_id,kind,vehicle_type,start_at,end_at,qty)
SELECT lot_id,'admin','moto',start_at,end_at,1 FROM parking_reservations WHERE code IN ('PKTEST-04','PKTEST-05');

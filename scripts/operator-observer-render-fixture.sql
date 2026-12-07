
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE system_settings(setting_key text PRIMARY KEY,setting_value text);
    CREATE TABLE bookings(id int PRIMARY KEY, service_type text,status_commercial text,payment_status text,
      status_operational text,service_date date,service_time time,shared_tour_agenda_only boolean NOT NULL DEFAULT false,
      confidential_text text DEFAULT 'DO-NOT-SERIALIZE');
    CREATE TABLE private_shared_tour_acceptance_scope(booking_id int PRIMARY KEY);
    CREATE TABLE private_transfer_operation_scope(booking_id int PRIMARY KEY);
    CREATE TABLE transfer_private_pix_pilot(booking_id int PRIMARY KEY);
    CREATE TABLE parking_lots(id int PRIMARY KEY,is_active boolean);
    CREATE TABLE parking_reservations(id int PRIMARY KEY,lot_id int,status text,payment_status text,start_at timestamptz,
      acceptance_expires_at timestamptz,payment_deadline_at timestamptz,policy_snapshot jsonb NOT NULL);
    INSERT INTO bookings(id,service_type,status_commercial,payment_status,status_operational,service_date,service_time,shared_tour_agenda_only)
    SELECT id,modality,commerce,payment,op,((now() AT TIME ZONE 'America/Fortaleza')+make_interval(days=>delta))::date,
      (now() AT TIME ZONE 'America/Fortaleza')::time,private
    FROM (VALUES (1,'tour','awaiting_acceptance','pending','new',1,false),
      (2,'transfer','awaiting_payment','pending','assigned',2,false),
      (3,'tour','paid','approved','awaiting_dispatch',2,false),
      (4,'transfer','paid','pending','awaiting_dispatch',1,false),
      (5,'tour','paid','approved','awaiting_dispatch',2,true),
      (6,'tour','awaiting_acceptance','pending','new',2,false),
      (7,'transfer','paid','approved','awaiting_dispatch',2,false),
      (8,'transfer','paid','approved','awaiting_dispatch',2,false),
      (9,'tour','awaiting_acceptance','pending','new',15,false),
      (10,'tour','awaiting_acceptance','pending','new',-1,false)) v(id,modality,commerce,payment,op,delta,private);
    INSERT INTO private_shared_tour_acceptance_scope VALUES (6);
    INSERT INTO private_transfer_operation_scope VALUES (7);
    INSERT INTO transfer_private_pix_pilot VALUES (8);
    INSERT INTO parking_lots VALUES (1,true),(2,false);
    INSERT INTO parking_reservations VALUES
      (1,1,'awaiting_partner','none',now()+interval '1 day',null,null,'{}'),
      (2,1,'accepted_awaiting_payment','pending',now()+interval '2 days',null,now()-interval '1 second','{}'),
      (3,1,'confirmed','paid',now()+interval '2 days',null,null,'{}'),
      (4,1,'confirmed','paid',now()+interval '2 days',null,null,'{"turiva_private_pilot":"fixture"}'),
      (5,2,'confirmed','paid',now()+interval '2 days',null,null,'{}');
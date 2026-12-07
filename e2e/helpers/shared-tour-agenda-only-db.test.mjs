import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = new URL('../../supabase/migrations/167_shared_tour_agenda_only.sql', import.meta.url);
const legacyMigration = new URL('../../supabase/migrations/001_schema_completo.sql', import.meta.url);
test('agenda-only marker separates booking life cycle from existing inventory', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE service_role;
      CREATE ROLE authenticated;
      CREATE TABLE public.users (id uuid PRIMARY KEY);
      INSERT INTO users VALUES ('31000000-0000-4000-8000-000000000001'), ('31000000-0000-4000-8000-000000000002');
      CREATE TABLE public.bookings (
        id int PRIMARY KEY, service_type text NOT NULL, booking_mode text NOT NULL,
        order_group_id text, schedule_id int, service_id int DEFAULT 1, region_id int, service_time time,
        service_date date DEFAULT '2099-12-12', people_count int CHECK (people_count>0),
        status_commercial text DEFAULT 'awaiting_acceptance'
      );
      CREATE TABLE public.services_availability (
        service_type text, service_id int, schedule_id int, avail_date date,
        used_capacity int NOT NULL, total_capacity int NOT NULL,
        CHECK (used_capacity BETWEEN 0 AND total_capacity)
      );
      INSERT INTO services_availability VALUES
        ('tour',1,7,'2099-12-12',3,5), ('transfer',1,7,'2099-12-12',0,5);
      GRANT USAGE ON SCHEMA public TO service_role,authenticated;
      GRANT INSERT, SELECT, UPDATE ON public.bookings TO service_role,authenticated;
      GRANT SELECT, UPDATE ON public.services_availability TO service_role;
      INSERT INTO bookings (id, service_type, booking_mode, schedule_id, people_count)
        VALUES (1,'tour','shared',7,2), (2,'tour','private',7,1), (3,'transfer','shared',7,3);
    `);
    const previous = await readFile(legacyMigration,'utf8');
    await db.exec(previous.slice(previous.indexOf('CREATE OR REPLACE FUNCTION update_availability_on_booking()'),
      previous.indexOf('FOR EACH ROW EXECUTE FUNCTION update_availability_on_booking();')
        + 'FOR EACH ROW EXECUTE FUNCTION update_availability_on_booking();'.length));
    await db.exec(await readFile(migration,'utf8'));
    const capacity = async (type='tour') => (await db.query(
      'SELECT used_capacity FROM public.services_availability WHERE service_type=$1',[type])).rows[0].used_capacity;
    const state = async (id, status) => db.query('UPDATE public.bookings SET status_commercial=$1 WHERE id=$2',[status,id]);
    const insert = async (id,type,mode,pax,group,agendaOnly,schedule=7) => db.query(`
      INSERT INTO public.bookings (id,service_type,booking_mode,schedule_id,people_count,order_group_id,shared_tour_agenda_only,shared_tour_agenda_operator_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,CASE WHEN $7 THEN '31000000-0000-4000-8000-000000000001'::uuid ELSE NULL END)`,[id,type,mode,schedule,pax,group,agendaOnly]);
    assert.deepEqual((await db.query('SELECT DISTINCT shared_tour_agenda_only FROM bookings')).rows,[{shared_tour_agenda_only:false}]);
    await db.exec('SET ROLE authenticated');
    await assert.rejects(insert(10,'tour','shared',100,null,true),{code:'42501'});
    await insert(11,'tour','shared',3,null,false);
    await db.exec('SET ROLE service_role');
    await assert.rejects(insert(12,'tour','private',3,null,true),{code:'23514'});
    await assert.rejects(insert(13,'transfer','shared',3,null,true),{code:'23514'});
    await assert.rejects(insert(14,'tour','shared',3,'group-1',true),{code:'23514'});
    for (const [id,pax,schedule] of [[20,1,7],[21,100,7],[22,201,null]]) {
      await insert(id,'tour','shared',pax,null,true,schedule);
      await state(id,'awaiting_payment');
      await state(id,'paid');
      await state(id,'paid');
      assert.equal(await capacity(),3);
      await state(id,'cancelled');
      assert.equal(await capacity(),3);
    }
    await assert.rejects(db.exec('UPDATE bookings SET shared_tour_agenda_only=false WHERE id=20'),{code:'23514'});
    await assert.rejects(db.exec('UPDATE bookings SET shared_tour_agenda_only=true WHERE id=1'),{code:'23514'});
    await assert.rejects(db.exec("UPDATE bookings SET shared_tour_agenda_operator_id='31000000-0000-4000-8000-000000000002' WHERE id=20"),{code:'23514'});
    await assert.rejects(db.exec("UPDATE bookings SET service_date='2099-12-13' WHERE id=20"),{code:'23514'});
    await state(2,'paid'); assert.equal(await capacity(),3);
    await assert.rejects(state(11,'paid'),{code:'23514'});
    await state(1,'paid'); assert.equal(await capacity(),5);
    await state(1,'paid'); assert.equal(await capacity(),5);
    await state(1,'cancelled'); assert.equal(await capacity(),3);
    await state(3,'paid'); assert.equal(await capacity('transfer'),3);
    await state(3,'cancelled'); assert.equal(await capacity('transfer'),0);
    assert.equal(await capacity(),3);
  } finally { await db.close(); }
});

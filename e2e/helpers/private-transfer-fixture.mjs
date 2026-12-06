import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {createRequire} from 'node:module'

const buyer='70000000-0000-4000-8000-000000000001'
const other='70000000-0000-4000-8000-000000000003'
const op='81000000-0000-4000-8000-000000000001'
const d='81000000-0000-4000-8000-000000000013'
const v='81000000-0000-4000-8000-000000000015'
const quote='81000000-0000-4000-8000-000000000192'
export async function setupTransferFixture(dir){
  const root=join(process.cwd(),'supabase')
  const req=createRequire(join(dir,'package.json'))
  const {PGlite}=req('@electric-sql/pglite')
  const {btree_gist}=req('@electric-sql/pglite/contrib/btree_gist')
  const db=await PGlite.create({extensions:{btree_gist}})
  const load=p=>db.exec(readFileSync(join(root,p),'utf8'))
  await load('tests/transfer-quote/schema.sql')
  await db.exec("SET turiva_transfers.fixture='on'")
  await load('tests/transfer-quote/seed.sql')
  await db.exec('ALTER TABLE public.bookings ADD COLUMN order_group_id uuid; CREATE TABLE public.payments(booking_id uuid NOT NULL REFERENCES public.bookings(id))')
  await load('tests/tour-quote/fixture.sql')
  await load('tests/shared-tour-capacity/fixture.sql')
  for(const n of [150,151,152,154,155,156,157,158,159,160,161,162,163,165,166]){
    const p=readdirSync(join(root,'migrations')).find(f=>f.startsWith(n+'_'))
    await load('migrations/'+p)
  }
  await load('tests/transfer-quote/fleet.sql')
  await db.exec(`
    INSERT INTO public.system_settings VALUES('transfer_fleet_dispatch_enabled','false'),
      ('transfer_quote_fleet_hold_enabled','true')
    ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value;
    INSERT INTO public.transfer_fleet_availability(resource_id,available_during)
    SELECT id,tstzrange('2099-01-09 11:00:00+00','2099-01-09 22:00:00+00','[)')
    FROM (VALUES('${d}'::uuid),('${v}'::uuid)) s(id);
    UPDATE public.users SET full_name='Motorista de teste'
    WHERE id=(SELECT driver_user_id FROM public.transfer_fleet_resources WHERE id='${d}');
    INSERT INTO public.transfer_quotes(id,user_id,route_id,status,expires_at,service_date,service_time,
      quoted_price,people_count,quoted_by_user_id)
    VALUES('${quote}','${buyer}','81000000-0000-4000-8000-000000000011','quoted',clock_timestamp()+interval '1 day',
      '2099-01-09','09:00',149.50,1,'${op}');
    INSERT INTO public.transfer_quote_fleet_candidates VALUES('${quote}','${d}','${v}');
  `)
  const booking=(await db.query("select public.accept_transfer_quote_with_hold($1,$2,$3,$4)->>'booking_id' as id",[quote,buyer,d,v])).rows[0].id
  assert.ok(booking)
  await db.query("update public.bookings set booking_code='TEST-UI-TRANSFER',status_operational='awaiting_dispatch' where id=$1",[booking])
  await db.query("insert into public.private_transfer_operation_scope(booking_id,operator_id,buyer_id,driver_id,vehicle_id,enabled_until) values($1,$2,$3,$4,$5,clock_timestamp()+interval '1 hour')",[booking,op,buyer,d,v])
  return { db, booking, buyer, other, op, d, v }
}


export const transferFixtureUsers={buyer,other,op}

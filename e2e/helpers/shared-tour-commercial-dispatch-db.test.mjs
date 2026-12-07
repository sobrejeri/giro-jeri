import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync,readdirSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const require=createRequire(process.env.PGLITE_FIXTURE_DIR?join(process.env.PGLITE_FIXTURE_DIR,'package.json'):import.meta.url)
const {PGlite}=require('@electric-sql/pglite')
const {uuid_ossp}=require('@electric-sql/pglite/contrib/uuid_ossp')
const {unaccent}=require('@electric-sql/pglite/contrib/unaccent')
const base=fileURLToPath(new URL('../../supabase/migrations/',import.meta.url))
const files=readdirSync(base)
const migrations=[1,14,35,50,88,151,167,168,169]
const op='61000000-0000-4000-8000-000000000001'
const buyer='61000000-0000-4000-8000-000000000002'
const region='61000000-0000-4000-8000-000000000003'
const tour='61000000-0000-4000-8000-000000000004'
const buck=n=>'62000000-0000-4000-8000-0000000000'+String(n).padStart(2,'0')
const key='shared_tour_agenda_commercial_enabled'

async function withDb(t){
  const db=await PGlite.create({extensions:{uuid_ossp,unaccent}})
  t.after(()=>db.close())
  await db.exec(`
    CREATE ROLE service_role BYPASSRLS;
    CREATE ROLE authenticated;
    CREATE ROLE anon;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`)
  for(const number of migrations) {
    const file=files.find(x=>x.startsWith(String(number).padStart(3,'0')+'_'))
    if (number===169) await db.exec(`
      GRANT USAGE ON SCHEMA public,auth TO service_role,authenticated;
      GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO service_role;
      GRANT SELECT,INSERT,UPDATE ON public.bookings,public.payments TO authenticated;`)
    await db.exec(readFileSync(join(base,file),'utf8'))
  }
  await db.exec(`
    INSERT INTO public.users(id,full_name,email,user_type) VALUES
      ('${op}','Operador fixture','op@fixture.invalid','operator'),
      ('${buyer}','Turista fixture','buyer@fixture.invalid','tourist');
    INSERT INTO public.regions(id,name,slug) VALUES('${region}','Regiao fixture','regiao-fixture');
    INSERT INTO public.shared_tour_commercial_receivers VALUES ('mercado_pago','789'),('pagarme','re_fixture');
  `)
  assert.equal((await db.query('SELECT setting_value FROM system_settings WHERE setting_key=$1',[key])).rows[0].setting_value,'false')
  return db
}

const arm=(db,on)=>db.query('UPDATE system_settings SET setting_value=$1 WHERE setting_key=$2',[on?'true':'false',key])
const seed=(db,id,{commercial=true,privateMarker=false,paid=true}={})=>db.query(`
  INSERT INTO bookings(id,booking_code,user_id,operator_id,region_id,service_type,service_id,booking_mode,
    service_date,service_time,people_count,total_amount,status_commercial,payment_status,status_operational,
    shared_tour_commercial_ready,shared_tour_agenda_only,shared_tour_agenda_operator_id)
  VALUES($1::uuid,'S11-'||right($1::uuid::text,2),$2,$3,$4,'tour',$5,'shared','2099-08-10','09:00',100,91.00,
    $6,$7,'awaiting_dispatch',$8,$9,CASE WHEN $9 THEN $3::uuid ELSE NULL END)`,[
  id,buyer,op,region,tour,paid?'paid':'awaiting_payment',paid?'approved':'pending',commercial,privateMarker])
const payment=(db,booking,id,provider='mercado_pago',tx='7654321')=>db.query(`
  INSERT INTO payments(id, booking_id,gateway_name,gateway_transaction_id,amount_gross,status)
  VALUES($1,$2,$3,$4,91.00,'approved')`,[id,booking,provider,tx])
const attest=async(db,booking,id,{provider='mercado_pago',tx='7654321',collector='789',cent=9100,ref=booking,ccy='BRL'}={})=>
  (await db.query(`SELECT record_shared_tour_provider_attestation($1,$2,$3,$4,$5,$6,$7,$8,
    date_trunc('second',current_timestamp)) AS proof`,[booking,id,provider,tx,ref,collector,cent,ccy])).rows[0].proof
const check=async(db,booking)=>(await db.query('SELECT check_shared_tour_commercial_dispatch($1) AS proof',[booking])).rows[0].proof
const dispatch=(db,booking,id,operator=op)=>db.query(`INSERT INTO operational_assignments(id,booking_id,assigned_operator_user_id,assignment_status)
  VALUES($1,$2,$3,'assigned')`,[id,booking,operator])
const stage=(db,booking,status)=>db.query('UPDATE bookings SET status_operational=$1 WHERE id=$2',[status,booking])
const msg=reason=>({code:'P0001',message:reason})

test('actual PostgreSQL migration holds payment/dispatch/pause and does not write financial status',async t=>{
  const db=await withDb(t)
  const b=buck(1),p=buck(2),a=buck(3)
  await assert.rejects(seed(db,b),msg('shared_tour_commercial_disabled'))
  await arm(db,true)
  await seed(db,b)
  await payment(db,b,p)
  assert.deepEqual(await check(db,b),{eligible:false,state:'payment_required'})
  await assert.rejects(dispatch(db,b,a),msg('shared_tour_commercial_payment_required'))
  await assert.rejects(stage(db,b,'in_progress'),msg('shared_tour_commercial_operational_gate'))
  for(const v of [{cent:9000},{collector:'890'},{ref:buck(5)},{ccy:'USD'},{tx:'111'},{provider:'pagarme'}]){
    assert.deepEqual(await attest(db,b,p,v),{ok:false,state:'invalid_receipt'})
  }
  await db.exec('SET ROLE authenticated')
  await assert.rejects(attest(db,b,p),{code:'42501'})
  await db.exec('RESET ROLE')
  await db.exec('SET ROLE service_role')
  await assert.rejects(db.query('UPDATE shared_tour_commercial_receivers SET collector=$1 WHERE gateway=$2',['fake','mercado_pago']),{code:'42501'})
  await assert.rejects(db.query('SELECT * FROM shared_tour_provider_attestations'),{code:'42501'})
  const before=(await db.query('SELECT * FROM payments WHERE id=$1',[p])).rows[0]
  assert.deepEqual(await attest(db,b,p),{ok:true,state:'verified'})
  assert.deepEqual((await db.query('SELECT * FROM payments WHERE id=$1',[p])).rows[0],before)
  await db.exec('RESET ROLE')
  await assert.rejects(stage(db,b,'in_progress'),msg('shared_tour_commercial_operational_gate'))
  await assert.rejects(dispatch(db,b,a,buyer),msg('shared_tour_commercial_wrong_operator'))
  await dispatch(db,b,a)
  await assert.rejects(dispatch(db,b,buck(4)),msg('shared_tour_commercial_assignment_already_exists'))
  await stage(db,b,'in_progress')
  await arm(db,false)
  assert.deepEqual(await check(db,b),{eligible:false,state:'disabled'})
  await assert.rejects(stage(db,b,'completed'),msg('shared_tour_commercial_operational_gate'))
  await db.query("UPDATE payments SET status='refunded' WHERE id=$1",[p])
  await arm(db,true)
  assert.equal((await check(db,b)).eligible,false)
  await db.query("UPDATE payments SET status='approved' WHERE id=$1",[p])
  assert.deepEqual(await attest(db,b,p),{ok:false,state:'revoked'})
})

test('Pagar.me sole configured receiver; private and legacy routes stay separate',async t=>{
  const db=await withDb(t)
  await arm(db,true)
  await db.exec("UPDATE system_settings SET setting_value='true' WHERE setting_key='shared_tour_agenda_private_enabled'")
  const b=buck(10),p=buck(11),priv=buck(12),legacy=buck(13)
  await seed(db,b)
  await seed(db,priv,{commercial:false,privateMarker:true})
  await seed(db,legacy,{commercial:false})
  await assert.rejects(payment(db,priv,buck(15)),msg('shared_tour_private_side_effect_forbidden'))
  await assert.rejects(dispatch(db,priv,buck(16)),msg('shared_tour_private_side_effect_forbidden'))
  await payment(db,b,p,'pagarme','or_fixture098')
  assert.deepEqual(await attest(db,b,p,{provider:'pagarme',tx:'or_fixture098',collector:'re_fixture'}),{ok:true,state:'verified'})
  assert.deepEqual(await check(db,b),{eligible:true,state:'verified'})
  await db.query('UPDATE users SET is_active=false WHERE id=$1',[op])
  assert.equal((await check(db,b)).eligible,false)
  await db.query('UPDATE users SET is_active=true WHERE id=$1',[op])
  await db.query("UPDATE shared_tour_provider_attestations SET verified_at=clock_timestamp()-interval '16 minutes'")
  assert.equal((await check(db,b)).eligible,false)
  await dispatch(db,legacy,buck(14))
})

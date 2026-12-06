import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSharedTourHomologation, sharedFixtures } from './shared-tour-homologation.mjs';

test('authenticated operator acceptance holds one seat, even on retry', {skip: !process.env.PGLITE_FIXTURE_DIR}, async t => {
  const rig = await createSharedTourHomologation(process.env.PGLITE_FIXTURE_DIR);
  t.after(() => rig.close());
  const request = (i, j, body={}) => fetch(rig.origin+'/api/operator/bookings/'+sharedFixtures[j]+'/accept', {
    method:'POST', headers:{authorization:'Bearer '+rig.sessions[i].token,'content-type':'application/json'}, body:JSON.stringify(body),
  });
  assert.equal((await request(0,1)).status,404);
  assert.equal((await request(0,0,{amount:1})).status,400);
  const a = await Promise.all([request(0,0),request(1,1)]);
  assert.deepEqual(a.map(r=>r.status).sort(),[200,409]);
  const win = a.findIndex(r=>r.status===200);
  const lose = win===0?1:0;
  assert.equal((await request(win,win)).status,200);
  assert.equal((await rig.getBooking(win)).operator_id,rig.sessions[win].user.id);
  assert.equal((await rig.getBooking(lose)).status_commercial,'awaiting_acceptance');
  assert.deepEqual((await rig.db.query('select count(*)::int as held from public.shared_tour_capacity_holds where released_at is null')).rows,[{held:1}]);
});

test('the real migration and real API adapter accept exactly one private test booking', {skip: !process.env.PGLITE_FIXTURE_DIR}, async t => {
  const rig = await createSharedTourHomologation(process.env.PGLITE_FIXTURE_DIR,{useRpc:true});
  t.after(() => rig.close());
  const post = (i,j=i,body={}) => fetch(rig.origin+'/api/operator/bookings/'+sharedFixtures[j]+'/accept',{
    method:'POST',headers:{authorization:'Bearer '+rig.sessions[i].token,'content-type':'application/json'},body:JSON.stringify(body),
  });
  assert.equal((await post(0)).status,503); // SQL switch remains off
  await rig.db.exec("INSERT INTO public.system_settings VALUES('private_shared_tour_acceptance_enabled','true')");
  assert.equal((await post(0,1)).status,404);
  assert.equal((await post(0,0,{amount:1})).status,400);
  const requests = await Promise.all([post(0),post(1)]);
  assert.deepEqual(requests.map(r=>r.status).sort(),[200,409]);
  const win=requests.findIndex(r=>r.status===200);
  const lose=1-win;
  assert.match((await requests[lose].json()).error,/Sem vaga/);
  assert.equal((await post(win)).status,200);
  assert.equal((await rig.getBooking(win)).operator_id,rig.sessions[win].user.id);
  assert.equal((await rig.getBooking(lose)).status_commercial,'awaiting_acceptance');
  assert.deepEqual((await rig.db.query(`select
    (select count(*)::int from public.private_shared_tour_acceptance_scope where accepted_at is not null) as holds,
    (select used_capacity from public.services_availability where id='83000000-0000-4000-8000-000000000021') as paid,
    (select count(*)::int from public.operational_assignments) as dispatches`)).rows,[{holds:1,paid:9,dispatches:0}]);
  await rig.db.exec("UPDATE public.system_settings SET setting_value='false' WHERE setting_key='private_shared_tour_acceptance_enabled'");
  assert.equal((await post(win)).status,503);
});

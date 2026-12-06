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

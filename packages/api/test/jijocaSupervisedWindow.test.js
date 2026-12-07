import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewJijocaSupervisedWindow } from '../src/services/jijocaSupervisedWindow.js';
const min=60_000;
const now=Date.parse('2026-12-08T09:00:00-03:00');
const at=(m)=>now+m*min;
const one=(kind)=>({kind,verified:true,confirmedAtMs:at(-1),
  freeWindow:{confirmed:true,startMs:at(30),endMs:at(210)},
  before:{confirmed:true,readyAtMs:at(50),repositionMinutes:20},
  after:{confirmed:true,pickupAtMs:at(200),repositionMinutes:15},
});
const make=(pickup=100)=>({routeId:'850a3dfe-4e22-4281-b33e-001affa6178f',
  durationMinutes:40,durationConfirmed:true,requestedPickupMs:at(pickup),
  schedules:[one('driver'),one('vehicle')],
});

test('driver and vehicle must both fit; displacement plus 30 before and after', () => {
  const input=make(105);
  input.schedules[1].after.repositionMinutes=25;
  assert.deepEqual(previewJijocaSupervisedWindow(input,now),
    {result:'fits_confirmed_windows',reason:'requires_final_human_review',effect:'none'});
  for(const m of [99,106]){
    const output=previewJijocaSupervisedWindow({...input,requestedPickupMs:at(m)},now);
    assert.equal(output.reason,'requested_pickup_outside_window');
    assert.deepEqual(output.evidenceWindow,{earliestPickupMs:at(100),latestPickupMs:at(105)});
    assert.equal(output.effect,'none');
  }
});
test('a common listing window does not imply a feasible transfer', () => {
  const input=make();
  input.schedules[0].before.repositionMinutes=42;
  assert.equal(previewJijocaSupervisedWindow(input,now).reason,'no_joint_window');
});
test('undefined next pickup is not the same as confirmed absence', () => {
  const input=make(160);
  input.schedules[0].after=null;
  delete input.schedules[1].after;
  assert.deepEqual(previewJijocaSupervisedWindow(input,now),
    {result:'manual_review',reason:'movement_unverified',resource:'vehicle',side:'after',effect:'none'});
  input.schedules[1].after=null;
  assert.equal(previewJijocaSupervisedWindow(input,now).result,'fits_confirmed_windows');
});
test('stale or partial evidence never suggests another pickup', () => {
  const input=make();
  input.schedules[0].confirmedAtMs=at(-15);
  assert.equal(previewJijocaSupervisedWindow(input,now).reason,'schedule_unverified');
  input.schedules[0].confirmedAtMs=at(-1);
  input.schedules[1].before.repositionMinutes=undefined;
  assert.equal(previewJijocaSupervisedWindow(input,now).reason,'movement_unverified');
});
test('direction, confirmed duration, resources and future date are enforced', () => {
  const input=make();
  assert.equal(previewJijocaSupervisedWindow({...input,routeId:'835496e7-091d-417c-a04d-75107969af33'},now).reason,'route_not_supported');
  assert.equal(previewJijocaSupervisedWindow({...input,durationConfirmed:false},now).reason,'duration_unverified');
  assert.equal(previewJijocaSupervisedWindow({...input,schedules:[one('driver'),one('driver')]},now).reason,'schedule_unverified');
  assert.equal(previewJijocaSupervisedWindow({...input,requestedPickupMs:at(-1)},now).reason,'pickup_outside_review_horizon');
});

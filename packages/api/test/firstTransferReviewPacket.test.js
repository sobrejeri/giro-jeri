import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeFirstTransferReviewPacket } from '../src/services/firstTransferReviewPacket.js';
import { JIJOCA_OUTBOUND_ROUTE_ID } from '../src/services/jijocaSupervisedWindow.js';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const minutes = 60_000;
function packet(nowMs=Date.parse('2026-12-08T12:00:00Z')) {
  const at = (m) => nowMs + m*minutes;
  const source = {
    bookingId:id(1), routeId:JIJOCA_OUTBOUND_ROUTE_ID, operatorId:id(2),
    driverResourceId:id(3), vehicleResourceId:id(4), catalogVehicleId:id(5),
    bookingVersion:'2026-12-07T15:00:00.000000Z', observedAtMs:at(-1),
    startMs:at(100), endMs:at(140), bookedAmountCents:20000, catalogVehiclePriceCurrent:true,
  };
  const schedule = (kind, resourceId) => ({
    kind,resourceId,verified:true,confirmedAtMs:at(-2),
    freeWindow:{confirmed:true,startMs:at(60),endMs:at(180)},
    before:{confirmed:true,readyAtMs:at(50),repositionMinutes:20},
    after:{confirmed:true,pickupAtMs:at(190),repositionMinutes:20},
  });
  return {
    nowMs,
    agenda:{state:'timing_fit_requires_human_repositioning_and_price_review',effect:'none',review_snapshot:source},
    evidence:{
      ...source,origin:'human_operator_review',confirmedAtMs:at(-1),durationMinutes:40,durationConfirmed:true,
      schedules:[schedule('driver',id(3)),schedule('vehicle',id(4))],
      price:{source:'catalog_vehicle_rate',confirmed:true,currency:'BRL',expectedCents:20000,vehicleResourceId:id(4),catalogVehicleId:id(5)},
    },
  };
}
const ready={state:'ready_for_human_decision',reason:'confirmed_joint_window_and_vehicle_price_checked',effect:'none'};

test('exact 30-minute buffers plus repositioning and dedicated fare pass for human review only', () => {
  assert.deepEqual(makeFirstTransferReviewPacket(packet()),ready);
});
test('missing and conflicting duration fail even if the database preview is clear', () => {
  const p=packet(); p.evidence.durationConfirmed=false;
  assert.equal(makeFirstTransferReviewPacket(p).reason,'duration_unverified');
  p.evidence.durationConfirmed=true; p.evidence.durationMinutes=39;
  assert.equal(makeFirstTransferReviewPacket(p).reason,'duration_unverified');
});
test('one stale resource blocks the report; fresh evidence for the other is not enough', () => {
  const p=packet(); p.evidence.schedules[1].confirmedAtMs=p.nowMs-15*minutes;
  assert.deepEqual(makeFirstTransferReviewPacket(p),{state:'manual_review',reason:'schedule_unverified',resource:'vehicle',side:null,effect:'none'});
});
test('a verified free window ending inside the transfer returns no schedule details', () => {
  const p=packet(); p.evidence.schedules[1].freeWindow.endMs=p.evidence.endMs-1;
  assert.deepEqual(makeFirstTransferReviewPacket(p),{state:'manual_review',reason:'no_joint_window',resource:null,side:null,effect:'none'});
});
test('correct schedule is not enough when there is only a reference rate or a price mismatch', () => {
  const p=packet(); p.agenda.review_snapshot.catalogVehiclePriceCurrent=false;
  assert.equal(makeFirstTransferReviewPacket(p).reason,'vehicle_price_unconfirmed');
  p.agenda.review_snapshot.catalogVehiclePriceCurrent=true; p.evidence.price.expectedCents=25000;
  assert.equal(makeFirstTransferReviewPacket(p).reason,'vehicle_price_unconfirmed');
});
test('a different vehicle and the modified booking version never reuse the original confirmation', () => {
  const p=packet(); p.evidence.schedules[1].resourceId=id(9);
  assert.equal(makeFirstTransferReviewPacket(p).reason,'resource_scope_unverified');
  p.evidence.bookingVersion='2026-12-07T15:00:00.000001Z';
  assert.equal(makeFirstTransferReviewPacket(p).reason,'evidence_stale_or_out_of_scope');
});
test('Jijoca return retains the earlier supervised gap and fare rule', () => {
  const p=packet(); p.evidence.routeId=p.agenda.review_snapshot.routeId='835496e7-091d-417c-a04d-75107969af33';
  for (const schedule of p.evidence.schedules) delete schedule.freeWindow;
  delete p.evidence.durationConfirmed;
  assert.equal(makeFirstTransferReviewPacket(p).reason,'agenda_gap_and_vehicle_price_checked');
});
test('real CLI entry point accepts a fictional packet and prints only the human-review result', () => {
  const cli=fileURLToPath(new URL('../../../scripts/turiva-first-transfer-review.mjs',import.meta.url));
  const out=spawnSync(process.execPath,[cli],{input:JSON.stringify(packet(Date.now())),encoding:'utf8'});
  assert.equal(out.status,0,out.stderr);
  assert.deepEqual(JSON.parse(out.stdout),ready);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requiredSupervisedTransferGap, evaluateSupervisedTransferGaps } from '../src/services/supervisedTransferGap.js';
const min = 60_000;
const at = Date.parse('2026-12-10T15:00:00Z');
function sample() {
  const startMs=at, endMs=at+60*min;
  return {startMs,endMs,schedules:['driver','vehicle'].map(kind=>({
    kind,verified:true,before:{readyAtMs:startMs-50*min,repositionMinutes:20,confirmed:true},
    after:{pickupAtMs:endMs+45*min,repositionMinutes:15,confirmed:true}
  }))};
}
test('adds 30 minutes even when confirmed repositioning is zero',()=>{
  assert.equal(requiredSupervisedTransferGap(0),30);
  assert.equal(requiredSupervisedTransferGap(20),50);
  for(const bad of [null,undefined,-1,1.5,NaN,'20']) assert.equal(requiredSupervisedTransferGap(bad),null);
});
test('50 minutes before and 45 after fit at the exact boundary for both resources',()=>{
  assert.deepEqual(evaluateSupervisedTransferGaps(sample()),{state:'gap_fit_only',reason:'requires_final_human_review',effect:'none'});
});
test('one second missing before the proposed pickup stops the candidate',()=>{
  const f=sample();f.schedules[0].before.readyAtMs+=1000;
  assert.deepEqual(evaluateSupervisedTransferGaps(f),{state:'manual_review',reason:'gap_insufficient',resource:'driver',side:'before',effect:'none'});
});
test('the vehicle must reach its next pickup even when the driver has enough time',()=>{
  const f=sample();f.schedules[1].after.repositionMinutes=16;
  assert.deepEqual(evaluateSupervisedTransferGaps(f),{state:'manual_review',reason:'gap_insufficient',resource:'vehicle',side:'after',effect:'none'});
});
test('missing upcoming evidence cannot be treated as no following pickup',()=>{
  const f=sample();delete f.schedules[0].after;
  assert.equal(evaluateSupervisedTransferGaps(f).reason,'movement_unverified');
  f.schedules[0].after=null;
  assert.equal(evaluateSupervisedTransferGaps(f).state,'gap_fit_only');
});
test('no claimed zero travel or missing resource schedule',()=>{
  const f=sample();f.schedules[0].before={readyAtMs:at-80*min,repositionMinutes:0,confirmed:false};
  assert.equal(evaluateSupervisedTransferGaps(f).reason,'movement_unverified');
  f.schedules.pop();
  assert.equal(evaluateSupervisedTransferGaps(f).reason,'schedule_unverified');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateSharedTourShadow } from './operator-shared-tour-shadow.mjs';

const departure = { tourId:'tour-a', scheduleId:'schedule-a', regionId:'region-a', date:'2099-12-12', time:'09:00:00' };
const good = () => ({
  scope:{...departure},
  request:{...departure,mode:'shared',grouped:false,passengers:7},
  catalog:{...departure,active:true,sharedEnabled:true,scheduleActive:true,advanceRuleSatisfied:true,listedPriceCents:8000},
});
const scenarios=[
  ['one passenger',x=>{x.request.passengers=1}],
  ['one hundred passengers',x=>{x.request.passengers=100}],
  ['one hundred and one passengers, no fixed cap',x=>{x.request.passengers=101}],
  ['no vehicles',x=>{x.fleet=[]}],
  ['insufficient vehicle seats are irrelevant',x=>{x.fleet=[{seatsAvailable:1}];x.request.passengers=100}],
  ['fleet issues are outside the platform',x=>{x.fleet=[null];x.operatorReady=false}],
  ['zero passengers',x=>{x.request.passengers=0},'invalid_passenger_count'],
  ['fractional passenger count',x=>{x.request.passengers=1.5},'invalid_passenger_count'],
  ['wrong date',x=>{x.request.date='2099-12-13'},'outside_selected_departure'],
  ['inactive schedule',x=>{x.catalog.scheduleActive=false},'catalog_or_schedule_unavailable'],
  ['combo excluded from this rehearsal',x=>{x.request.grouped=true},'outside_single_shared_booking'],
  ['privativo unchanged',x=>{x.request.mode='private'},'outside_single_shared_booking'],
  ['unclear notice period',x=>{delete x.catalog.advanceRuleSatisfied},'advance_rule_unverified_or_missed'],
  ['missing price',x=>{delete x.catalog.listedPriceCents},'price_unverified'],
];
for (const [name, edit, reason] of scenarios) {
  test(name,()=>{
    const x=good();edit(x);
    const before=JSON.stringify(x);
    assert.deepEqual(evaluateSharedTourShadow(x),{
      outcome:reason?'manual_review':'eligible_for_scheduling_review',
      reason:reason??'operator_organizes_transport_off_platform',action:'none',seatsReserved:0,
    });
    assert.equal(JSON.stringify(x),before);
  });
}

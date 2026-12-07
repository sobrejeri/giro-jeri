import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateSharedTourShadow } from './operator-shared-tour-shadow.mjs';

const departure = { tourId:'tour-a', scheduleId:'schedule-a', regionId:'region-a', date:'2099-12-12', time:'09:00:00' };
const good = () => ({
  scope: { ...departure },
  request: { ...departure, mode:'shared', grouped:false, passengers:2 },
  catalog: { ...departure, active:true, sharedEnabled:true, scheduleActive:true,
    advanceRuleSatisfied:true, listedPriceCents:8000 },
  inventory: [{ ...departure, total:8, used:6, blocked:false }],
  capacityConfirmed:true, operatorReady:true,
});

const scenarios = [
  ['no observed inventory', x=>{delete x.inventory}, 'inventory_unverified'],
  ['no registered departure', x=>{x.inventory=[]}, 'missing_inventory'],
  ['ambiguous departure capacity', x=>{x.inventory.push({...x.inventory[0]})}, 'ambiguous_inventory'],
  ['wrong region in inventory', x=>{x.inventory[0].regionId='region-b'}, 'missing_inventory'],
  ['wrong time in inventory', x=>{x.inventory[0].time='10:00:00'}, 'missing_inventory'],
  ['wrong date in request', x=>{x.request.date='2099-12-13'}, 'outside_selected_departure'],
  ['combo even with adequate capacity', x=>{x.request.grouped=true}, 'outside_single_shared_booking'],
  ['unknown grouping', x=>{delete x.request.grouped}, 'outside_single_shared_booking'],
  ['unknown advance rules', x=>{delete x.catalog.advanceRuleSatisfied}, 'advance_rule_unverified_or_missed'],
  ['unavailable shared catalogue', x=>{x.catalog.sharedEnabled=false}, 'catalog_or_schedule_unavailable'],
  ['no authorized price', x=>{x.catalog.listedPriceCents=null}, 'price_unverified'],
  ['one traveler too many', x=>{x.request.passengers=3}, 'insufficient_capacity'],
  ['blocked despite listed seats', x=>{x.inventory[0].blocked=true}, 'blocked_or_invalid_inventory'],
  ['inconsistent occupation', x=>{x.inventory[0].used=9}, 'blocked_or_invalid_inventory'],
  ['no accountable operator', x=>{x.operatorReady=false}, 'operational_confirmation_missing'],
  ['capacity not confirmed', x=>{x.capacityConfirmed=false}, 'operational_confirmation_missing'],
];
for(const [label, edit, reason] of scenarios){
  test(label,()=>{
    const x=good(); edit(x);
    assert.deepEqual(evaluateSharedTourShadow(x),{outcome:'manual_review',reason,action:'none',seatsReserved:0});
  });
}
test('exact last seats only qualify for review; replay remains a no-op',()=>{
  const x=good(); const original=JSON.stringify(x);
  const expected={outcome:'eligible_for_review',reason:'criteria_met_in_simulation',action:'none',seatsReserved:0};
  assert.deepEqual(evaluateSharedTourShadow(x),expected);
  assert.deepEqual(evaluateSharedTourShadow(x),expected);
  assert.equal(JSON.stringify(x),original);
});

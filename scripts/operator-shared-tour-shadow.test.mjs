import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateSharedTourShadow } from './operator-shared-tour-shadow.mjs';

const departure = { tourId:'tour-a', scheduleId:'schedule-a', regionId:'region-a', date:'2099-12-12', time:'09:00:00' };
const fleetRow = (i, seats) => ({
  ...departure, vehicleId:'vehicle-'+i, driverId:'driver-'+i, seatsAvailable:seats,
  confirmed:true, scheduleClear:true,
});
const good = () => ({
  scope:{...departure},
  request:{...departure,mode:'shared',grouped:false,passengers:7},
  catalog:{...departure,active:true,sharedEnabled:true,scheduleActive:true,advanceRuleSatisfied:true,listedPriceCents:8000},
  fleet:[fleetRow(1,4),fleetRow(2,3)], operatorReady:true,
});
const scenarios=[
  ['missing confirmation',x=>{delete x.fleet},'fleet_unverified'],
  ['no vehicles yet',x=>{x.fleet=[]},'confirm_extra_vehicles','needs_fleet_confirmation'],
  ['more passengers than current free seats',x=>{x.request.passengers=8},'confirm_extra_vehicles','needs_fleet_confirmation'],
  ['wrong date in request',x=>{x.request.date='2099-12-13'},'outside_selected_departure'],
  ['vehicle offered for a different time',x=>{x.fleet[1].time='10:00:00'},'confirm_extra_vehicles','needs_fleet_confirmation'],
  ['unconfirmed added vehicle',x=>{x.fleet[1].confirmed=false},'confirm_extra_vehicles','needs_fleet_confirmation'],
  ['driver or vehicle schedule conflict',x=>{x.fleet[1].scheduleClear=false},'confirm_extra_vehicles','needs_fleet_confirmation'],
  ['duplicate vehicle',x=>{x.fleet[1].vehicleId=x.fleet[0].vehicleId},'ambiguous_fleet'],
  ['driver assigned twice',x=>{x.fleet[1].driverId=x.fleet[0].driverId},'ambiguous_fleet'],
  ['invalid vehicle seat data',x=>{x.fleet[1].seatsAvailable=-1},'invalid_fleet_record'],
  ['combo excluded',x=>{x.request.grouped=true},'outside_single_shared_booking'],
  ['unclear notice period',x=>{delete x.catalog.advanceRuleSatisfied},'advance_rule_unverified_or_missed'],
  ['no operator responsible',x=>{x.operatorReady=false},'operational_confirmation_missing'],
];
for(const [name,edit,reason,outcome='manual_review'] of scenarios){
  test(name,()=>{const x=good();edit(x);
    assert.deepEqual(evaluateSharedTourShadow(x),{outcome,reason,action:'none',seatsReserved:0});
  });
}
test('seats from both vehicles cover the group without any action',()=>{
  const x=good(), before=JSON.stringify(x);
  assert.deepEqual(evaluateSharedTourShadow(x),{outcome:'eligible_for_review',reason:'criteria_met_in_simulation',action:'none',seatsReserved:0});
  assert.equal(JSON.stringify(x),before);
});
test('no fixed limit on group size; expansion allowed after confirming the full fleet',()=>{
  const x=good();x.request.passengers=201;
  assert.equal(evaluateSharedTourShadow(x).outcome,'needs_fleet_confirmation');
  x.fleet=Array.from({length:41},(_,i)=>fleetRow(i,5));
  assert.equal(evaluateSharedTourShadow(x).outcome,'eligible_for_review');
});

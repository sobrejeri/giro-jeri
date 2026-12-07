import assert from 'node:assert/strict';
import test from 'node:test';
import { checkDirectTransferAgenda } from '../src/services/directTransferAgendaReadiness.js';
function fixture() {
  const id=n=>'a4c81d30-cb7f-4b2b-a138-'+String(n).padStart(12,'0');
  return { booking:{id:id(1),service_type:'transfer',booking_mode:'private',order_group_id:null,service_id:id(2),route_id:null,people_count:3},
    route:{id:id(2),transfer_id:id(3),is_active:true,quote_only:false},service:{id:id(3),is_active:true,modal:'terrestre'},
    source:'direct_not_quote',rule:{route_id:id(2),duration_minutes:60,turnaround_minutes:50},
    repositioning:{confirmed:true,routeId:id(2),requiredMinutes:20} };
}
test('fixed transfer gets exact route id and timing only, never authority to hold resources',()=>{
  const x=fixture();
  assert.deepEqual(checkDirectTransferAgenda(x),{state:'timing_precheck_only',reason:'schedule_still_requires_concurrency_and_capacity_checks',occupiedMinutes:110,effect:'none'});
  x.booking.route_id=x.route.id;
  assert.equal(checkDirectTransferAgenda(x).state,'timing_precheck_only');
});
test('ambiguous source, bundled bookings and conflicting route IDs are not eligible',()=>{
  const x=fixture();
  x.source='quote';
  assert.equal(checkDirectTransferAgenda(x).reason,'source_unverified');
  x.source='direct_not_quote';x.booking.route_id=x.service.id;
  assert.equal(checkDirectTransferAgenda(x).reason,'route_not_verified');
  x.booking.route_id=null;x.booking.order_group_id=x.service.id;
  assert.equal(checkDirectTransferAgenda(x).reason,'unsupported_booking');
});
test('closed, aerial, quote-only and inactive services do not enter the terrestrial precheck',()=>{
  for (const modify of [x=>x.route.is_active=false,x=>x.route.quote_only=true,x=>x.service.is_active=false,x=>x.service.modal='aereo',x=>x.route.transfer_id=x.booking.id]) {
    const item=fixture();modify(item);
    assert.notEqual(checkDirectTransferAgenda(item).state,'timing_precheck_only');
  }
});
test('missing, incompatible and noninteger timing rules fail closed',()=>{
  for (const modify of [x=>x.rule=null,x=>x.rule.route_id=x.booking.id,x=>x.rule.turnaround_minutes=null,x=>x.rule.duration_minutes=0,x=>x.rule.duration_minutes=60.5]) {
    const item=fixture();modify(item);
    assert.equal(checkDirectTransferAgenda(item).reason,'route_timing_missing');
  }
});
test('adjacent slots need confirmed repositioning; an hour on a listing is not clearance',()=>{
  const x=fixture();
  x.repositioning.confirmed=false;
  assert.equal(checkDirectTransferAgenda(x).reason,'repositioning_not_verified');
  x.repositioning.confirmed=true;x.repositioning.requiredMinutes=21;
  assert.equal(checkDirectTransferAgenda(x).reason,'turnaround_insufficient');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSharedTourCapacityPreview } from '../src/services/sharedTourCapacityPreview.js';

const id=n=>'87000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor={id:id(1),user_type:'operator',is_active:true};
const booking={id:id(2),region_id:id(3),service_type:'tour',service_id:id(4),booking_mode:'shared',schedule_id:id(5),
  status_commercial:'awaiting_acceptance',payment_status:'pending',operator_id:null,acceptance_expires_at:'2099-02-28T11:35:00-03:00',
  service_date:'2099-03-01',service_time:'09:00:00',people_count:2};
const schedule={tour_id:id(4),region_id:id(3),departure_time:'09:00:00',is_active:true,tours:{is_active:true},active_weekdays:[0,1,2,3,4,5,6]};
const now=()=>Date.parse('2099-02-28T11:10:00-03:00');
const env=()=>({TURIVA_SHARED_TOUR_CAPACITY_PREVIEW:'true'});
const state=async (rows={},opts={})=>{
  const reads=[];
  const db={from(table){
    const entry={table,where:[]}; reads.push(entry);
    const chain={select(columns){entry.columns=columns;return chain},eq(k,v){entry.where.push([k,v]);return chain},maybeSingle(){
      if (opts.errorAt===table) return {error:new Error('internal detail')};
      return {data:rows[table]===undefined?{bookings:booking,tour_schedules:schedule,services_availability:null}[table]:rows[table]};
    }};
    return chain;
  }};
  const response={code:200,set(k,v){this[k]=v},status(code){this.code=code;return this},json(data){this.data=data}};
  await createSharedTourCapacityPreview({db,env,now,mayAccept:async()=>true,...opts})({user:opts.user??actor,params:{id:id(2)}},response);
  return {response,reads};
};
test('capacity preview is read only, disabled by default and private on errors',async()=>{
  assert.deepEqual((await state({}, {env:()=>({})})).reads,[]);
  const missing=await state({}, {errorAt:'services_availability'});
  assert.equal(missing.response.code,503);
  assert.equal(missing.response['Cache-Control'],'private, no-store');
  assert.doesNotMatch(JSON.stringify(missing.response.data),/internal detail/);
});
test('an unrelated, inactive or expired operator cannot read an available departure',async()=>{
  for(const r of [
    await state({}, {mayAccept:async()=>false}), await state({bookings:{...booking,operator_id:id(7)}}),
    await state({bookings:{...booking,acceptance_expires_at:'2099-02-26T10:00:00-03:00'}}),
    await state({bookings:{...booking,preferred_operator_id:id(7),priority_until:'2099-02-28T11:15:00-03:00'}})
  ]){
    assert.equal(r.response.code,404);
    assert.deepEqual(r.reads.map(x=>x.table),['bookings']);
  }
  assert.equal((await state({}, {user:{...actor,is_active:false}})).response.code,403);
  assert.equal((await state({}, {user:{...actor,user_type:'tourist'}})).response.code,403);
});
test('registered capacity is matched to the exact departure without returning counts or names',async()=>{
  const r=await state({services_availability:{total_capacity:8,used_capacity:6,is_blocked:false}});
  assert.deepEqual(r.response.data,{state:'registered_capacity'});
  assert.deepEqual(r.reads.at(-1).where,[['service_type','tour'],['service_id',id(4)],['region_id',id(3)],
    ['schedule_id',id(5)],['avail_date','2099-03-01'],['avail_time','09:00:00']]);
  assert.ok(!r.reads.some(x=>/full_name|phone|document/.test(x.columns)));
});
test('missing or mismatched slot is manual review; full or blocked departure is unavailable',async()=>{
  for(const rows of [{},{tour_schedules:{...schedule,is_active:false}},
    {tour_schedules:{...schedule,active_weekdays:[]}},{tour_schedules:{...schedule,departure_time:'08:00:00'}}]){
    assert.deepEqual((await state(rows)).response.data,{state:'manual_review',reason:'unregistered_departure'});
  }
  for(const [a,reason] of [[{total_capacity:4,used_capacity:3,is_blocked:false},'insufficient_capacity'],
    [{total_capacity:4,used_capacity:0,is_blocked:true},'blocked']]){
    assert.deepEqual((await state({services_availability:a})).response.data,{state:'unavailable',reason});
  }
  assert.deepEqual((await state({services_availability:{total_capacity:1,used_capacity:2,is_blocked:false}})).response.data,
    {state:'manual_review',reason:'invalid_capacity'});
});

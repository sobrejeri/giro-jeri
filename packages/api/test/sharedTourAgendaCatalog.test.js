import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSharedTourAgendaCatalog } from '../src/services/sharedTourAgenda.js';
const d = {tourId:'ba377e99-be1c-4d71-8de8-aa4ac6d41d0b',regionId:'8706a694-1153-4aa3-a324-806569d8c7ab',date:'2099-12-12',time:'09:00'};
function fixture() {
  const data = {
    tours:[{id:d.tourId,region_id:d.regionId,category_id:'category',is_active:true,is_shared_enabled:true,shared_price_per_person:'80.00'}],
    regions:[{id:d.regionId,is_active:true}],
    tour_schedules:[{id:'one',tour_id:d.tourId,departure_time:d.time,active_weekdays:[new Date(d.date).getUTCDay()],is_active:true}],
    vehicle_pricing_rules:[],
    categories:[{id:'category',modal:'terrestre',is_active:true}], vehicles:[],
  };
  const calls=[];
  const db={from(table){
    calls.push(table);
    const conditions=[];
    return {select(){return this},eq(k,v){conditions.push(r=>r[k]===v);return this},
      in(k,v){conditions.push(r=>v.includes(r[k]));return this},
      then(ok){return Promise.resolve(Array.isArray(data[table])
        ? {data:data[table].filter(r=>conditions.every(f=>f(r)))} : {error:'unverified'}).then(ok)}};
  }};
  return {db,data,calls};
}
test('catalog proof is valid without any configured transport or availability rows', async()=>{
  const {db,calls}=fixture();
  assert.deepEqual(await readSharedTourAgendaCatalog(db,d),{active:true,sharedEnabled:true,modal:'terrestre',
    hasRestrictedVehicles:false,matchesDeparture:true,pricePerPerson:80});
  assert(!calls.some(x=>x==='services_availability'||x==='bookings'));
});
test('absence or error in authoritative catalog data fails closed',async()=>{
  const {db,data}=fixture(); data.categories=undefined;
  assert.equal(await readSharedTourAgendaCatalog(db,d),null);
});
test('conflicting schedule is not an exact departure',async()=>{
  const {db,data}=fixture(); data.tour_schedules.push({...data.tour_schedules[0],id:'two'});
  assert.equal((await readSharedTourAgendaCatalog(db,d)).matchesDeparture,false);
});
test('transport requiring opt-in is not eligible for the shared-road exception',async()=>{
  const {db,data}=fixture();
  data.vehicle_pricing_rules.push({service_type:'tour',service_id:d.tourId,is_active:true,vehicle_id:'vehicle'});
  data.vehicles.push({id:'vehicle',is_transport:true,requires_opt_in:true,modal:'terrestre'});
  assert.equal((await readSharedTourAgendaCatalog(db,d)).hasRestrictedVehicles,true);
});
test('second category outside road prevents the road-only exception',async()=>{
  const {db,data}=fixture();
  data.tours[0].category_ids=['flight'];
  data.categories.push({id:'flight',modal:'aereo',is_active:true});
  assert.equal((await readSharedTourAgendaCatalog(db,d)).modal,null);
});

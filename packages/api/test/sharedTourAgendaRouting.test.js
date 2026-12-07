import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readScopedSharedTourAgenda, getScopedAgendaOperator, planScopedSharedTourAgendaInsert, scopedAgendaRows } from '../src/services/sharedTourAgendaRouting.js'
const t='31000000-0000-4000-8000-000000000011', r='31000000-0000-4000-8000-000000000012'
const op='31000000-0000-4000-8000-000000000021', other='31000000-0000-4000-8000-000000000022'
const dep={tourId:t,regionId:r,date:'2099-12-12',time:'09:00'}
const buyer='31000000-0000-4000-8000-000000000031';
const config={operatorId:op,buyerId:buyer,opensAt:'2099-12-10T18:00:00Z',expiresAt:'2099-12-10T18:15:00Z',departure:dep}
const env={SHARED_TOUR_AGENDA_ENABLED:'true',SHARED_TOUR_AGENDA_SCOPE:JSON.stringify(config)}
const now=Date.parse('2099-12-10T18:03:00Z')
const b={id:'fixture',user_id:buyer,service_type:'tour',booking_mode:'shared',service_id:t,region_id:r,service_date:dep.date,service_time:dep.time,people_count:201,status_commercial:'awaiting_acceptance'}
const marked={...b,shared_tour_agenda_only:true,shared_tour_agenda_operator_id:op}
function dbFixture() {
  const tables={
    system_settings:[{setting_key:'shared_tour_agenda_private_enabled',setting_value:'true'}],
    tours:[{id:t,region_id:r,category_id:'c',is_active:true,is_shared_enabled:true,shared_price_per_person:80}],
    regions:[{id:r,is_active:true}],
    tour_schedules:[{id:'slot',tour_id:t,departure_time:'09:00',active_weekdays:[new Date(dep.date).getUTCDay()],is_active:true}],
    categories:[{id:'c',modal:'terrestre',is_active:true}], vehicle_pricing_rules:[],
    users:[{id:op,user_type:'operator',is_active:true,operator_segment:'tours',region_ids:[r],phone:'fixture'}],
    service_modals:[{id:'road',slug:'terrestre'}],operator_service_preferences:[],bookings:[marked],
  }
  const calls=[]
  const db={from(table){
    calls.push(table)
    const filters=[]
    const result=()=>Array.isArray(tables[table]) ? {data:tables[table].filter(row=>filters.every(f=>f(row)))} : {error:tables[table]}
    return {select(){return this},eq(k,v){filters.push(row=>row[k]===v);return this},in(k,v){filters.push(row=>v.includes(row[k]));return this},
      maybeSingle(){const x=result();return Promise.resolve({...x,data:x.data?.[0]??null})},
      then(ok){return Promise.resolve(result()).then(ok)}}
  }}
  return {db,tables,calls}
}
test('creates a marked request for exact temporary scope only',async()=>{
  const {db,calls}=dbFixture()
  assert.deepEqual(await planScopedSharedTourAgendaInsert(db,b,[],{env:{},now}),{})
  assert.deepEqual(await planScopedSharedTourAgendaInsert(db,{...b,service_time:'09:01'},[],{env,now}),{})
  await assert.rejects(planScopedSharedTourAgendaInsert(db,b,[],{env,now:Date.parse(config.expiresAt)}),{status:409})
  assert.deepEqual(await planScopedSharedTourAgendaInsert(db,{...b,user_id:other},[],{env,now}),{})
  assert.deepEqual(calls,[])
  assert.deepEqual(await planScopedSharedTourAgendaInsert(db,b,[],{env,now}),{shared_tour_agenda_only:true,shared_tour_agenda_operator_id:op})
  assert(!calls.includes('services_availability'))
})
test('paused scopes do not alter already marked requests',async()=>{
  const {db}=dbFixture()
  assert.equal(readScopedSharedTourAgenda({},now),null)
  assert.equal((await scopedAgendaRows(db,[b.id])).get(b.id).shared_tour_agenda_operator_id,op)
  assert.deepEqual(await getScopedAgendaOperator(db,marked,op,{includePhone:true}),{id:op,phone:'fixture'})
  assert.equal(await getScopedAgendaOperator(db,marked,other),null)
})
test('no route fallback for disabled modal, parking account or outside municipality',async()=>{
  const {db,tables}=dbFixture()
  tables.operator_service_preferences=[{operator_id:op,entity_type:'modal',entity_id:'road',is_active:false}]
  assert.equal(await getScopedAgendaOperator(db,marked,op),null)
  await assert.rejects(planScopedSharedTourAgendaInsert(db,b,[],{env,now}),{status:409})
  tables.operator_service_preferences=[]
  tables.users[0].operator_segment='parking'
  assert.equal(await getScopedAgendaOperator(db,marked,op),null)
  tables.users[0].operator_segment='tours'
  tables.users[0].region_ids=[]
  assert.equal(await getScopedAgendaOperator(db,marked,op),null)
})
test('only a missing new attribute falls back to legacy',async()=>{
  const {db,tables}=dbFixture()
  tables.bookings={code:'42703',message:'column shared_tour_agenda_only does not exist'}
  assert.equal((await scopedAgendaRows(db,[b.id])).size,0)
  tables.bookings={code:'08006',message:'disconnected'}
  await assert.rejects(scopedAgendaRows(db,[b.id]),/agenda_scope_unverified/)
})

test('a missing, invalid or repeated identity does not open a scope',()=>{
  for(const buyerId of [null,'invalid',op]){
    assert.equal(readScopedSharedTourAgenda({...env,SHARED_TOUR_AGENDA_SCOPE:JSON.stringify({...config,buyerId})},now),null)
  }
})

test('a closed or unavailable database control prevents new private marking',async()=>{
  const {db,tables}=dbFixture()
  tables.system_settings[0].setting_value='false'
  await assert.rejects(planScopedSharedTourAgendaInsert(db,b,[],{env,now}),{status:409})
  tables.system_settings={code:'08006',message:'offline'}
  await assert.rejects(planScopedSharedTourAgendaInsert(db,b,[],{env,now}),{status:409})
})

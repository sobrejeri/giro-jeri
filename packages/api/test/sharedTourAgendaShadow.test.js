import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planSharedTourAgendaShadow, observeSharedTourAgendaShadow } from '../src/services/sharedTourAgendaShadow.js'

const dep = {tourId:'ba377e99-be1c-4d71-8de8-aa4ac6d41d0b',regionId:'8706a694-1153-4aa3-a324-806569d8c7ab',date:'2099-12-12',time:'09:00'}
const fixture = () => ({
  control:{mode:'shadow',paused:false,opensAt:'2099-12-01T13:00:00Z',expiresAt:'2099-12-01T13:10:00Z',operatorId:'fixture-op',departure:dep},
  candidate:{
    booking:{service_id:dep.tourId,region_id:dep.regionId,service_date:dep.date,service_time:dep.time,
      service_type:'tour',booking_mode:'shared',people_count:201,vehicles:[]},
    catalog:{active:true,sharedEnabled:true,modal:'terrestre',hasRestrictedVehicles:false,matchesDeparture:true,pricePerPerson:80},
  },
  operator:{id:'fixture-op',active:true,regionIds:new Set([dep.regionId]),servesRoad:true},
  now:Date.parse('2099-12-01T13:05:00Z'),
})
for (const [name, update, state] of [
  ['uma saída e operador válidos',()=>{},'review_with_operator'],
  ['falta de controle',x=>{x.control=null},'paused'],
  ['pausa imediata',x=>{x.control.paused=true},'paused'],
  ['somente modo sombra',x=>{x.control.mode='live'},'paused'],
  ['fim do prazo',x=>{x.now=Date.parse(x.control.expiresAt)},'outside_window'],
  ['antes do início',x=>{x.now=Date.parse(x.control.opensAt)-1},'outside_window'],
  ['janela longa não vale',x=>{x.control.expiresAt='2099-12-01T13:35:00Z'},'outside_window'],
  ['data de controle impossível',x=>{x.control.opensAt='2099-11-31T13:00:00Z'},'outside_window'],
  ['operador diferente',x=>{x.operator.id='outro'},'outside_operator_scope'],
  ['operador de outra região',x=>{x.operator.regionIds.clear()},'not_eligible'],
  ['horário do passeio divergente',x=>{x.candidate.booking.service_time='10:00'},'out_of_scope'],
  ['modal com restrição',x=>{x.candidate.catalog.modal='aereo'},'out_of_scope'],
]) test(name,()=>{const x=fixture();update(x);assert.deepEqual(planSharedTourAgendaShadow(x),{state,writeAllowed:false,outboundAllowed:false})})

test('the paused observer does not access the database',async()=>{
  const x=fixture()
  x.control.paused=true
  const db={from(){assert.fail('paused observer must not query the database')}}
  assert.deepEqual(await observeSharedTourAgendaShadow({...x,booking:x.candidate.booking,db}),
    {state:'paused',writeAllowed:false,outboundAllowed:false})
})
test('the observer cannot rely on unverified catalog facts from its caller',async()=>{
  const x=fixture()
  let reads=0
  const db={from(){reads++;return {select(){return this},eq(){return this},then(resolve){resolve({error:'unavailable'})}}}}
  assert.deepEqual(await observeSharedTourAgendaShadow({...x,booking:x.candidate.booking,db}),
    {state:'catalog_unverified',writeAllowed:false,outboundAllowed:false})
  assert.equal(reads,4)
})

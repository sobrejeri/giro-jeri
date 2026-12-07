import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canMarkSharedTourAgendaOnly, evaluateSharedTourAgendaOperator } from '../src/services/sharedTourAgenda.js';

const tourId = 'ba377e99-be1c-4d71-8de8-aa4ac6d41d0b';
const regionId = '8706a694-1153-4aa3-a324-806569d8c7ab';
const sample = () => ({
  enabled:true,
  scope:{tourId,regionId,date:'2099-12-12',time:'09:00'},
  booking:{service_type:'tour',booking_mode:'shared',service_id:tourId,region_id:regionId,service_date:'2099-12-12',
    service_time:'09:00:00',people_count:201,vehicles:[]},
  catalog:{active:true,sharedEnabled:true,modal:'terrestre',hasRestrictedVehicles:false,matchesDeparture:true,pricePerPerson:80},
});
for (const [name, edit, expected] of [
  ['1 pessoa sem carro cadastrado', x=>{x.booking.people_count=1}, true],
  ['100 pessoas', x=>{x.booking.people_count=100}, true],
  ['201 pessoas', ()=>{}, true],
  ['flag ausente',x=>{delete x.enabled},false],
  ['flag não verificada',x=>{x.enabled='true'},false],
  ['fora da região',x=>{x.booking.region_id=tourId},false],
  ['dia diferente',x=>{x.booking.service_date='2099-12-13'},false],
  ['dia impossível',x=>{x.booking.service_date=x.scope.date='2099-02-30'},false],
  ['horário diferente',x=>{x.booking.service_time='10:00'},false],
  ['modal aéreo',x=>{x.catalog.modal='aereo'},false],
  ['modal ignorado',x=>{delete x.catalog.modal},false],
  ['restrição de veículo preservada',x=>{x.catalog.hasRestrictedVehicles=true},false],
  ['restrição não verificada',x=>{delete x.catalog.hasRestrictedVehicles},false],
  ['passeio desativado',x=>{x.catalog.active=false},false],
  ['agenda não verificada',x=>{x.catalog.matchesDeparture=false},false],
  ['privativo',x=>{x.booking.booking_mode='private'},false],
  ['transfer',x=>{x.booking.service_type='transfer'},false],
  ['combo',x=>{x.booking.order_group_id='group'},false],
  ['escolha explícita de veículo',x=>{x.booking.vehicles=[{}]},false],
  ['passageiros fracionários',x=>{x.booking.people_count=1.5},false],
  ['preço ausente',x=>{x.catalog.pricePerPerson=null},false],
]) test(name,()=>{const v=sample();edit(v);assert.equal(canMarkSharedTourAgendaOnly(v),expected)});
const op = {active:true,regionIds:new Set([regionId]),servesRoad:true};
const marked = {...sample().booking,shared_tour_agenda_only:true};
test('operador da região sem usar preferências por modelo de carro',()=>assert.equal(evaluateSharedTourAgendaOperator(marked,op),'eligible'));
test('operador sem modal terrestre ou fora da região',()=>{
  assert.equal(evaluateSharedTourAgendaOperator(marked,{...op,servesRoad:false}),'ineligible');
  assert.equal(evaluateSharedTourAgendaOperator(marked,{...op,regionIds:new Set([tourId])}),'ineligible');
});
test('registros anteriores e combos seguem política anterior',()=>{
  assert.equal(evaluateSharedTourAgendaOperator({...marked,shared_tour_agenda_only:false},op),'legacy');
  assert.equal(evaluateSharedTourAgendaOperator({...marked,order_group_id:'group'},op),'legacy');
});

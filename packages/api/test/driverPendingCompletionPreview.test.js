import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBrazilDriverWhatsApp as phone, listDriverPendingCompletion as list, listDriverPendingPickup as pickup } from '../src/services/driverPendingCompletionPreview.js';
const now = 1800000000000;
const number = '+5585999999999'; // fictional example, never contacted
const binding = { driverId:'driverA', operatorId:'operatorA', version:'v1', phone:number, active:true };
const session = { kind:'verified_driver_whatsapp', driverId:'driverA', operatorId:'operatorA', bindingVersion:'v1', phone:number, verifiedAtMs:now-1000, expiresAtMs:now+60000 };
const ride = { driverId:'driverA',operatorId:'operatorA',bindingVersion:'v1',current:true,serviceType:'private_transfer',status:'in_progress',paymentConfirmed:true,pinRequired:true,pinConsumed:false,publicRef:'TR-01',pickupMs:now-5000,customerPhone:'PRIVATE',pin:'PRIVATE' };
const make = (extra = {}) => ({ nowMs:now, verifiedSession:session, currentBindings:[binding], assignments:[ride], ...extra });
const locked = { state:'verification_required', rides:[] };

test('normalize a Brazilian mobile number without matching a partial suffix', () => {
  assert.equal(phone('(85) 99999-9999'),number);
  assert.equal(phone('+55 (85) 99999-9999'),number);
  assert.equal(phone('99999-9999'),null);
  assert.equal(phone('+85 99999-9999'),null);
  assert.equal(phone(number+' texto'),null);
});
test('a phone typed in the search box never reveals records by itself', () => {
  assert.deepEqual(list(make({verifiedSession:{phone:number}})),locked);
});
test('only attributed rides pending a PIN are displayed; no PIN or customer details', () => {
  const invalid = [
    {...ride,publicRef:'wrong-driver',driverId:'driverB'},
    {...ride,publicRef:'wrong-operator',operatorId:'operatorB'},
    {...ride,publicRef:'old-assignment',current:false},
    {...ride,publicRef:'old-binding',bindingVersion:'v0'},
    {...ride,publicRef:'done',status:'completed'},
    {...ride,publicRef:'cancelled',status:'cancelled'},
    {...ride,publicRef:'not-started',status:'dispatched'},
    {...ride,publicRef:'no-pay',paymentConfirmed:false},
    {...ride,publicRef:'consumed',pinConsumed:true},
  ];
  assert.deepEqual(list(make({assignments:[...invalid,ride,ride]})),
    {state:'verified',rides:[{reference:'TR-01',pickupMs:ride.pickupMs,service:'Transfer privativo'}]});
});
test('session expiry and verified-number reassignment suspend access', () => {
  assert.deepEqual(list(make({nowMs:session.expiresAtMs})),locked);
  assert.deepEqual(list(make({currentBindings:[{...binding,version:'v2'}]})),locked);
});
test('ambiguous shared phone and revoked number require human review', () => {
  assert.deepEqual(list(make({currentBindings:[binding,{...binding,driverId:'driverB'}]})),locked);
  assert.deepEqual(list(make({currentBindings:[{...binding,active:false}]})),locked);
});
test('confirmed driver without pending work sees an empty result instead of other rides', () => {
  assert.deepEqual(list(make({assignments:[]})),{state:'verified',rides:[]});
});

test('fictional driver picks a ride, uses its PIN, and only that ride leaves the list', async () => {
  const { makeFictionalDriverWalkthrough } = await import('../../../scripts/turiva-driver-completion-demo.mjs');
  const demo = makeFictionalDriverWalkthrough();
  assert.equal(demo.list().length,2);
  assert.equal(demo.finish('DEMO-02','0123'),'wrong_pin');
  assert.equal(demo.list().length,2);
  assert.equal(demo.finish('DEMO-02','0456'),'completed_in_demo');
  assert.deepEqual(demo.list().map(x=>x.reference),['DEMO-01']);
  assert.equal(demo.finish('DEMO-02','0456'),'unavailable');
});

test('pickup mode lists only the verified driver’s dispatched rides awaiting pickup', () => {
  const waiting={...ride, publicRef:'PICKUP', status:'dispatched', pickupConfirmed:false};
  const args=make({assignments:[ride,waiting,{...waiting,publicRef:'OTHER',driverId:'other'},
    {...waiting,publicRef:'ALREADY',pickupConfirmed:true},{...waiting,publicRef:'UNKNOWN',pickupConfirmed:null}]});
  assert.deepEqual(pickup(args),{state:'verified',rides:[{reference:'PICKUP',pickupMs:ride.pickupMs,service:'Transfer privativo'}]});
  assert.deepEqual(pickup({...args,verifiedSession:{phone:number}}),locked);
});

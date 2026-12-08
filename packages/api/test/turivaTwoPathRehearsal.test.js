import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectSealedTransferQuote as select, getOwnQuotePreview as own } from '../src/services/sealedTransferQuoteRehearsal.js';
import { previewJijocaSupervisedWindow, JIJOCA_OUTBOUND_ROUTE_ID } from '../src/services/jijocaSupervisedWindow.js';
import { makePickupQrRehearsal } from '../src/services/pickupQrRehearsal.js';
import { listDriverPendingPickup } from '../src/services/driverPendingCompletionPreview.js';
const now=1800000000000;
const min=60000;
const at=m=>now+m*min;
const round={id:'round1',version:'v1',closesAtMs:now,status:'open'};
const proposal=(operatorId,totalCents,extra={})=>({id:'offer-'+operatorId,roundId:round.id,roundVersion:round.version,operatorId,totalCents,
  currency:'BRL',serverReceivedAtMs:at(-5),eligible:true,available:true,matchesTerms:true,...extra});
const quote=(proposals,completedByOperator=new Map(), nowMs=now)=>select({round,proposals,completedByOperator,nowMs});

test('offers are not ranked while collecting; operator sees only own total',()=>{
  const a=proposal('A',15500), b=proposal('B',14000);
  assert.deepEqual(quote([a,b],new Map(),at(-1)),{state:'collecting'});
  assert.equal(own({roundId:round.id,authenticatedOperatorId:'A',proposal:b}),null);
  assert.deepEqual(own({roundId:round.id,authenticatedOperatorId:'A',proposal:a}),{proposalId:'offer-A',totalCents:15500});
});
test('compare total BRL of valid offers and ignore lower, late or incompatible offers',()=>{
  const a=proposal('A',15500), b=proposal('B',14000);
  const low=['wrong','late','unavailable','old'].map((kind,i)=>proposal(kind,101+i,[
    {matchesTerms:false},{serverReceivedAtMs:now},{available:false},{roundVersion:'obsolete'},
  ][i]));
  assert.deepEqual(quote([a,b,...low]),{state:'selected', proposalId:'offer-B',operatorId:'B',totalCents:14000});
  assert.equal(quote(low).reason,'no_valid_offer');
});
test('equal lowest total goes to fewest completed rides, never earlier offer',()=>{
  const a=proposal('A',15000,{serverReceivedAtMs:at(-10)}), b=proposal('B',15000);
  assert.equal(quote([a,b],new Map([['A',3],['B',0]])).operatorId,'B');
  assert.equal(quote([a,b],new Map([['A',0],['B',0]])).reason,'unresolved_tie');
  assert.equal(quote([a,b],new Map([['A',0]])).reason,'completed_counts_unverified');
  assert.equal(quote([a,{...a,id:'duplicate'}]).reason,'duplicate_current_offer');
});

const phone='+5585999999999';
const scope={driverId:'driver-demo',bindingVersion:'driver-v1'};
const schedule=(kind)=>({kind,verified:true,confirmedAtMs:at(-1),freeWindow:{confirmed:true,startMs:at(10),endMs:at(180)},before:{confirmed:true,readyAtMs:at(5),repositionMinutes:10},after:null});
function rehearsal(summary) {
  const trips=[]; // volatile, entirely fictional; not production state
  const qr=makePickupQrRehearsal();
  let booking={id:'demo-'+summary.operatorId,customerId:'demo-customer',driverId:scope.driverId,
    assignmentVersion:'assignment-1',serviceType:'private_transfer',status:'awaiting_customer_acceptance',
    paymentConfirmed:false,operatorId:summary.operatorId,totalCents:summary.totalCents,pickupMs:at(60)};
  function accept(cents) {
    if (cents!==booking.totalCents || booking.status!=='awaiting_customer_acceptance') return false;
    booking.status='awaiting_payment';
    return true;
  }
  function confirmPayment(cents) {
    if(booking.status!=='awaiting_payment' || cents!==booking.totalCents) return false;
    booking.paymentConfirmed=true;
    return true;
  }
  function dispatch(schedules) {
    if(!booking.paymentConfirmed || booking.status!=='awaiting_payment') return false;
    const result=previewJijocaSupervisedWindow({routeId:JIJOCA_OUTBOUND_ROUTE_ID,requestedPickupMs:booking.pickupMs,
      durationMinutes:40,durationConfirmed:true,schedules},now);
    if(result.result!=='fits_confirmed_windows') return false;
    booking.status='dispatched';
    trips.push('dispatch');
    return true;
  }
  function list() {
    return listDriverPendingPickup({nowMs:at(60),verifiedSession:{...scope,operatorId:booking.operatorId,
      kind:'verified_driver_whatsapp',phone,verifiedAtMs:at(59),expiresAtMs:at(65)},
      currentBindings:[{driverId:scope.driverId,operatorId:booking.operatorId,version:scope.bindingVersion,phone,active:true}],
      assignments:[{...scope,operatorId:booking.operatorId,publicRef:booking.id,status:booking.status,
        serviceType:booking.serviceType,current:true,paymentConfirmed:booking.paymentConfirmed,pickupConfirmed:false,pickupMs:booking.pickupMs}]}).rides;
  }
  function issue(){return qr.issue({booking,authenticatedCustomerId:booking.customerId,nowMs:at(60)});}
  function pickup(token){
    const r=qr.confirm({booking,verifiedDriverId:scope.driverId,input:token,nowMs:at(60)+1000});
    if(r.status==='pickup_confirmed') booking.status=r.nextOperationalStatus;
    return r;
  }
  function finish(arrivalConfirmed) {
    if(booking.status!=='in_progress' || arrivalConfirmed!==true) return false;
    booking.status='completed';trips.push('finish');
    return true;
  }
  return {booking,accept,confirmPayment,dispatch,list,issue,pickup,finish,trips};
}

for(const setting of [
  {name:'fixed published-price fixture',selectOffer:()=>({operatorId:'designated',totalCents:18700})},
  {name:'sealed round with tie resolved by the completed count',selectOffer:()=>quote([proposal('A',17500),proposal('B',17500)],new Map([['A',4],['B',1]]))},
]) {
  test(setting.name + ': fictional request to explicit arrival',()=>{
    const selected=setting.selectOffer();
    const s=rehearsal(selected);
    const good=[schedule('driver'),schedule('vehicle')];
    assert.equal(s.dispatch(good),false);
    assert.equal(s.accept(selected.totalCents+1),false);
    assert.equal(s.accept(selected.totalCents),true);
    assert.equal(s.confirmPayment(selected.totalCents-1),false);
    assert.equal(s.dispatch(good),false);
    assert.equal(s.confirmPayment(selected.totalCents),true);
    assert.equal(s.dispatch([good[0],{...good[1],verified:false}]),false);
    assert.equal(s.dispatch(good),true);
    assert.equal(s.dispatch(good),false);
    assert.deepEqual(s.list().map(r=>r.reference),[s.booking.id]);
    assert.equal(s.finish(true),false);
    const q=s.issue();
    assert.equal(s.pickup(q.qrPayload).tripCompleted,false);
    assert.equal(s.booking.status,'in_progress');
    assert.equal(s.list().length,0);
    assert.equal(s.finish(false),false);
    assert.equal(s.finish(true),true);
    assert.equal(s.booking.status,'completed');
    assert.deepEqual(s.trips,['dispatch','finish']);
  });
}

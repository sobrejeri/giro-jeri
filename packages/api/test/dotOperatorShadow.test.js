import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { createDotOperatorShadowRouter } from '../src/routes/dotOperatorShadow.js';
import { replayDotOperatorFixtures, replaySchema } from '../src/services/dotOperatorShadow.js';

const epoch = Date.parse('2026-12-05T11:00:00Z');
const fixture = {
  startsAt:'2026-12-06T11:00:00Z', passengers:4, capacity:4, availabilityConfirmed:true,
  vehicleMatches:true, noConflict:true, priceSource:'authorized_catalog', approvedPriceCents:45000,
};
const e = (id, kind = 'reservation.requested', fields = {}, service = 'tour_private') =>
  ({eventId:'test_evt'+id, subjectId:'test_reservation', service, kind, fixture:{...fixture,...fields}});
const replay = (...events) => replayDotOperatorFixtures(replaySchema.parse({mode:'fixtures',events}).events,epoch);
const check = (item, action, reason) => {
  const result = replay(item);
  assert.equal(result.effects,0);
  assert.equal(result.decisions[0].action,action);
  assert.equal(result.decisions[0].reason,reason);
};

test('aceite: passeio, transfer, pernas de ida/volta, combo e estacionamento',()=>{
  check(e(0),'propose_acceptance','required_fixture_evidence_present');
  check(e(1,undefined,{},'tour_shared'),'propose_acceptance','required_fixture_evidence_present');
  check(e(2,undefined,{passengers:5},'transfer_private'),'human_review','capacity_not_proven');
  check(e(3,undefined,{vehicleMatches:false},'transfer_shared'),'human_review','vehicle_not_proven');
  check(e(4,undefined,{},'transfer_roundtrip'),'human_review','components_not_proven');
  check(e(5,undefined,{componentsConfirmed:true},'combo'),'propose_acceptance','required_fixture_evidence_present');
  check(e(6,undefined,{startsAt:'2026-12-04T10:00:00Z'}),'human_review','start_not_future');
  check(e(7,undefined,{availabilityConfirmed:false},'parking'),'human_review','parking_capacity_not_proven');
  check(e(8,undefined,{passengers:undefined,capacity:undefined},'parking'),'propose_acceptance','required_fixture_evidence_present');
});

test('cotação sem adivinhação, aguardando pagamento, despacho e conclusão',()=>{
  check(e(0,'quote.requested',{priceSource:'manual'},'tour_custom'),'human_review','authorized_price_missing');
  check(e(1,'quote.requested',{},'transfer_custom'),'human_review','itinerary_not_proven');
  check(e(2,'quote.requested',{itineraryComplete:true},'transfer_custom'),'propose_quote','authorized_price_and_complete_itinerary');
  check(e(3,'payment.pending'),'wait','payment_not_verified');
  check(e(4,'payment.verified',{paymentVerified:true,paidCents:1}),'human_review','payment_mismatch');
  check(e(5,'dispatch.requested',{providerEligible:true}),'wait','payment_or_amount_not_verified');
  check(e(55,'dispatch.requested',{paymentVerified:true,paidCents:1,providerEligible:true}),'human_review','payment_mismatch');
  const paid = {paymentVerified:true,paidCents:45000};
  check(e(6,'dispatch.requested',{...paid,providerEligible:false}),'human_review','eligible_provider_not_proven');
  check(e(7,'dispatch.requested',{...paid,providerEligible:true}),'propose_dispatch_and_service_order','paid_and_eligible_provider_proven');
  check(e(8,'service.completion_requested',{...paid,serviceInProgress:true,executionConfirmed:true,pinRequired:true}),'human_review','pin_not_verified');
  check(e(9,'service.completion_requested',{...paid,serviceInProgress:true,executionConfirmed:true,pinRequired:true,pinVerified:true}),'propose_completion','execution_and_required_pin_proven');
  check(e(10,'parking.entry_requested',paid,'parking'),'human_review','onsite_confirmation_missing');
  check(e(11,'parking.exit_requested',{...paid,parkingReservationConfirmed:true,onsiteConfirmed:true},'parking'),'human_review','pin_not_verified');
  check(e(12,'parking.exit_requested',{...paid,parkingReservationConfirmed:true,onsiteConfirmed:true,pinVerified:true},'parking'),'record_verified_parking_movement','onsite_evidence_proven');
  check(e(13,'parking.extension_requested',{},'parking'),'propose_parking_extension','parking_and_rate_proven');
  check(e(14,'message.received'),'draft_reply','no_messaging_side_effect');
  check(e(15,'cancellation.requested'),'human_review','review_policy_and_financial_effects');
  check(e(16,'finance.pending'),'human_review','financial_review_no_mutation');
});

test('pagamento de estacionamento nunca encaminha motorista ou confirma vaga por si só',()=>{
  const paid={paymentVerified:true,paidCents:45000};
  check(e(17,'payment.verified',paid,'parking'),'human_review','parking_reservation_not_confirmed');
  check(e(18,'payment.verified',{...paid,parkingReservationConfirmed:true},'parking'),
    'continue_parking_flow','paid_and_parking_confirmed');
  check(e(19,'dispatch.requested',{...paid,parkingReservationConfirmed:true},'parking'),
    'human_review','parking_has_no_driver_dispatch');
  check(e(20,'parking.exit_requested',{...paid,onsiteConfirmed:true,pinVerified:true},'parking'),
    'human_review','parking_reservation_not_confirmed');
});

test('repetição no lote não duplica proposta e colisão suprime a decisão',()=>{
  const a=e(1), b=e(2);
  const r=replay(a,a,b,{...b,kind:'dispatch.requested'});
  assert.equal(r.received,4);
  assert.equal(r.distinct,2);
  assert.equal(r.duplicateDeliveries,2);
  assert.equal(r.collisions,1);
  assert.deepEqual(r.byAction,{propose_acceptance:1,human_review:1});
  assert.equal(r.decisions[1].reason,'event_id_collision');
});

const token = 'x'.repeat(40);
async function withServer(app, work) {
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  try { await work('http://127.0.0.1:'+server.address().port); }
  finally { await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve())); }
}
function post(root, body, auth = token) {
  return fetch(root+'/api/internal/dot-operator/replay', {
    method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+auth},
    body:typeof body==='string'?body:JSON.stringify(body),
  });
}

test('HTTP: disabled outside test even with flag, credential and fixtures required',async()=>{
  const app=express();
  app.use('/api/internal/dot-operator',createDotOperatorShadowRouter({
    NODE_ENV:'production',TURIVA_DOT_SHADOW_ENABLED:'true',TURIVA_DOT_SHADOW_TOKEN:token,
  }));
  await withServer(app,async root=>{
    assert.equal((await post(root,{mode:'fixtures',events:[e(1)]})).status,404);
  });

  process.env.NODE_ENV='test';
  process.env.TURIVA_DOT_SHADOW_ENABLED='true';
  process.env.TURIVA_DOT_SHADOW_TOKEN=token;
  process.env.SUPABASE_URL='http://127.0.0.1:54321';
  process.env.SUPABASE_SERVICE_ROLE_KEY='not-a-real-key';
  process.env.SUPABASE_ANON_KEY='not-a-real-key';
  const {default: actualApp}=await import('../src/index.js');
  await withServer(actualApp,async root=>{
    const body={mode:'fixtures',events:[e(1)]};
    assert.equal((await post(root,body,'wrong')).status,401);
    for (const invalid of [
      {...body,mode:'live'}, {...body,events:[{...e(1),subjectId:'00000000-0000-0000-0000-000000000000'}]},
      {...body,events:[{...e(1),customerPhone:'personal-data'}]}, {...body,events:[]},
    ]) assert.equal((await post(root,invalid)).status,400);
    assert.equal((await post(root,'{')).status,400);
    assert.equal((await post(root,' '.repeat(33_000))).status,413);
    const ok=await post(root,body);
    assert.equal(ok.status,200);
    assert.equal(ok.headers.get('cache-control'),'no-store');
    assert.equal((await ok.json()).effects,0);
  });
});

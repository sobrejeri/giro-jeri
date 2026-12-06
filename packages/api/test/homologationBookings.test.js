import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blocksHomologationCheckout, isHomologationBooking } from '../src/services/homologationBookings.js';

const fixture = 'd30c6062-6e3c-4ab5-8be7-d26453202390';
const ordinary = 'd30c6062-6e3c-4ab5-8be7-d26453202391';
const env = { TURIVA_HOMOLOGATION_BOOKING_IDS: `  ${fixture.toUpperCase()} , invalid, ` };

test('only an exact configured fixture UUID is treated as homologation', () => {
  assert.equal(isHomologationBooking(fixture, env), true);
  for (const id of [ordinary, 'invalid', fixture.slice(1), '', null]) {
    assert.equal(isHomologationBooking(id, env), false);
  }
  assert.equal(isHomologationBooking(fixture, {}), false);
});

test('a mixed combo is blocked as a whole while ordinary checkout is unaffected', () => {
  assert.equal(blocksHomologationCheckout([{ id: ordinary }, { id: fixture, status_commercial: 'cancelled' }], env), true);
  assert.equal(blocksHomologationCheckout([{ id: fixture }], env), true);
  assert.equal(blocksHomologationCheckout([{ id: ordinary, source_channel: 'test' }], env), false);
  assert.equal(blocksHomologationCheckout([{ id: fixture }], {}), false);
});

test('transfer pilot needs exact booking, exact active operator and both server-side lists', async () => {
  const { canRunTransferFixture, isPrivateOperatorFixture } = await import('../src/services/homologationBookings.js');
  const booking = '81000000-0000-4000-8000-000000000001';
  const actor = {id:'81000000-0000-4000-8000-000000000002',user_type:'operator',is_active:true};
  const env = {
    TURIVA_HOMOLOGATION_BOOKING_IDS: booking,
    TURIVA_TRANSFER_HOMOLOGATION_BOOKING_IDS: booking,
    TURIVA_TRANSFER_HOMOLOGATION_PAIRS: booking+':'+actor.id,
    TURIVA_TRANSFER_FLEET_DISPATCH_ENABLED:'true',
  };
  assert.equal(canRunTransferFixture(booking, actor, env),true);
  assert.equal(canRunTransferFixture(booking,{...actor,user_type:'admin'},env),false);
  assert.equal(canRunTransferFixture(booking,{...actor,is_active:false},env),false);
  assert.equal(canRunTransferFixture(booking,{...actor,id:booking},env),false);
  assert.equal(canRunTransferFixture(actor.id,actor,env),false);
  assert.equal(canRunTransferFixture(booking,actor,{...env,TURIVA_TRANSFER_FLEET_DISPATCH_ENABLED:'false'}),false);
  const misconfigured = {...env,TURIVA_HOMOLOGATION_BOOKING_IDS:''};
  assert.equal(canRunTransferFixture(booking,actor,misconfigured),false);
  assert.equal(isPrivateOperatorFixture(booking,misconfigured),true);
  assert.equal(blocksHomologationCheckout([{id:booking}],misconfigured),true);
});

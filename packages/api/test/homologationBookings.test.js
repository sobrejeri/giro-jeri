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

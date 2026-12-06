import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as whatsapp from '../src/services/whatsapp.js';

const id = '1d2cf260-4b5a-4c02-b0ff-95b44f309215';
const booking = { id };
const unavailable = new Proxy({}, { get() { throw new Error('must not read recipients'); } });

test('booking WhatsApp paths skip test fixtures before database or provider access', async t => {
  const vars = ['ZAPI_INSTANCE_ID','ZAPI_INSTANCE_TOKEN','ZAPI_CLIENT_TOKEN','TURIVA_HOMOLOGATION_BOOKING_IDS'];
  const old = vars.map(name => process.env[name]);
  vars.forEach(name => { process.env[name] = name.startsWith('ZAPI_') ? 'fixture-not-a-credential' : id; });
  t.after(() => vars.forEach((name, i) => {
    if (old[i] === undefined) delete process.env[name]; else process.env[name] = old[i];
  }));
  assert.equal(whatsapp.isWhatsappEnabled(), true);
  const plain = ['notifyOperatorsNewBooking','notifyAdminExpiredBooking','notifyDriverRideStarted',
    'notifyClientBookingAccepted','notifyClientRideStarted','notifyClientRideCompleted',
    'notifyClientReviewRequest','notifyClientPaymentConfirmed','notifyOperatorPaymentReceived','notifyOperatorDirectSale'];
  const wrapped = ['notifyAffiliateCommission','notifyAffiliateCommissionCancelled','notifyAdminPaymentApproved',
    'notifyAdminPaymentRejected','sendOsPdf','notifyDispatchOS'];
  for (const name of plain) {
    assert.deepEqual(await whatsapp[name](unavailable, booking), { skipped: true, reason: 'homologação' }, name);
  }
  for (const name of wrapped) {
    assert.deepEqual(await whatsapp[name](unavailable, { booking }), { skipped: true, reason: 'homologação' }, name);
  }
  assert.deepEqual(await whatsapp.notifyAdminPaymentRejected(unavailable, { bookingId: id }), { skipped: true, reason: 'homologação' });
});

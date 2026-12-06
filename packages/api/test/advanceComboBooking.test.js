import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceBookingIfComboComplete } from '../src/services/advanceComboBooking.js';

const id = 'fixture-passeio-combo';

function fixture(statuses, { beforeWrite, legError, updateError } = {}) {
  const booking = { id, status_commercial: 'awaiting_acceptance', booking_code: 'COMBO-QA', service_type: 'tour' };
  let transitions = 0;
  const db = {
    from(table) {
      if (table === 'booking_legs') return {
        select: fields => {
          assert.equal(fields, 'status_leg');
          return { eq: async (key, value) => {
            assert.deepEqual([key, value], ['booking_id', id]);
            return { data: statuses.map(status_leg => ({ status_leg })), error: legError };
          } };
        },
      };
      assert.equal(table, 'bookings');
      const predicates = [];
      let next;
      const q = {
        update: row => { next = row; return q; },
        eq: (key, value) => { predicates.push([key, value]); return q; },
        select: () => q,
        maybeSingle: async () => {
          await beforeWrite?.(booking);
          if (updateError) return { data: null, error: updateError };
          if (!predicates.every(([key, value]) => booking[key] === value)) return { data: null };
          Object.assign(booking, next);
          transitions++;
          return { data: { ...booking } };
        },
      };
      return q;
    },
  };
  return { db, booking, count: () => transitions };
}

test('validates a passeio combo: pending, expired or fully cancelled cannot open checkout', async () => {
  for (const states of [[], ['accepted', 'awaiting_acceptance'], ['accepted', 'expired'], ['cancelled', 'cancelled']]) {
    const f = fixture(states);
    assert.deepEqual(await advanceBookingIfComboComplete(f.db, id), { advanced: false });
    assert.equal(f.count(), 0);
    assert.equal(f.booking.status_commercial, 'awaiting_acceptance');
  }
});

test('accepted legs can open payment once, including when the customer drops another leg', async () => {
  for (const states of [['accepted', 'accepted'], ['accepted', 'cancelled']]) {
    const f = fixture(states);
    assert.equal((await advanceBookingIfComboComplete(f.db, id)).booking.booking_code, 'COMBO-QA');
    assert.equal(f.booking.status_commercial, 'awaiting_payment');
    assert.deepEqual(await advanceBookingIfComboComplete(f.db, id), { advanced: false });
    assert.equal(f.count(), 1);
  }
});

test('simultaneous last accepts yield one advance and one notification decision', async () => {
  const waiters = [];
  const bothAtWrite = () => new Promise(resolve => {
    waiters.push(resolve);
    if (waiters.length === 2) waiters.forEach(release => release());
  });
  const f = fixture(['accepted', 'accepted'], { beforeWrite: bothAtWrite });
  const results = await Promise.all([advanceBookingIfComboComplete(f.db, id), advanceBookingIfComboComplete(f.db, id)]);
  assert.equal(results.filter(r => r.advanced).length, 1);
  assert.equal(f.count(), 1);
});

test('a paid or cancelled booking is not reopened after legs were read', async () => {
  for (const state of ['paid', 'cancelled']) {
    const f = fixture(['accepted', 'accepted'], { beforeWrite: booking => { booking.status_commercial = state; } });
    assert.deepEqual(await advanceBookingIfComboComplete(f.db, id), { advanced: false });
    assert.equal(f.booking.status_commercial, state);
  }
});

test('read and database guard failures cannot authorize an advance', async () => {
  for (const key of ['legError', 'updateError']) {
    const f = fixture(['accepted'], { [key]: new Error('fixture database rejected') });
    await assert.rejects(advanceBookingIfComboComplete(f.db, id), /fixture database rejected/);
    assert.equal(f.count(), 0);
  }
});

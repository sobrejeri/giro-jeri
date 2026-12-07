import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { MAX_STORED_PASSENGERS, enforceLegacyPassengerLimit } from '../src/services/bookingPassengerCount.js';

// Evaluate the real route schemas, without loading DB, authentication or gateways.
const source = (name) => readFileSync(new URL(`../src/routes/${name}.js`, import.meta.url), 'utf8');
function schemas(name, first, end, names) {
  const file = source(name);
  const start = file.indexOf(`const ${first} = z.object(`);
  const stop = file.indexOf(end, start);
  assert(start >= 0 && stop > start, `schemas not found in ${name}`);
  const code = file.slice(start, stop);
  return Function('z', 'MAX_STORED_PASSENGERS', 'enforceLegacyPassengerLimit',
    `${code}\nreturn {${names.join(',')}};`)(z, MAX_STORED_PASSENGERS, enforceLegacyPassengerLimit);
}
const {createBookingSchema} = schemas('bookings', 'createBookingSchema', '// ── POST /api/bookings ─', ['createBookingSchema']);
const {intentSchema, requestSchema, cartRequestSchema} = schemas(
  'payments', 'intentSchema', 'const router = Router()', ['intentSchema', 'requestSchema', 'cartRequestSchema']);
const id = 'ba377e99-be1c-4d71-8de8-aa4ac6d41d0b';
const payload = {service_type:'tour', booking_mode:'shared', service_id:id, region_id:id,
  service_date:'2099-07-01', service_date_iso:'2099-07-01', service_time:'09:00', total_price:8000};
for (const [name, parse, legacyLimit] of [
  ['bookings', p=>createBookingSchema.safeParse(p), 50],
  ['request', p=>requestSchema.safeParse(p), 200],
  ['intent', p=>intentSchema.safeParse(p), 200],
  ['cart request', p=>cartRequestSchema.safeParse({items:[p]}), 200],
]) {
  test(`${name}: accepts 1, 100 and 201 passengers with no vehicles`,()=>{
    for (const people_count of [1,100,201]) assert(parse({...payload,people_count}).success);
  });
  test(`${name}: avoids weakening the other booking modes`,()=>{
    for (const mode of [{service_type:'transfer'},{booking_mode:'private'},{booking_mode:undefined}]) {
      assert.equal(parse({...payload,...mode,people_count:legacyLimit}).success,
        !(name === 'bookings' && 'booking_mode' in mode && mode.booking_mode === undefined));
      assert.equal(parse({...payload,...mode,people_count:legacyLimit+1}).success,false);
    }
  });
  test(`${name}: invalid or unrepresentable passenger values remain rejected`,()=>{
    for (const people_count of [0,-1,1.5,MAX_STORED_PASSENGERS+1,Infinity])
      assert.equal(parse({...payload,people_count}).success,false);
  });
}

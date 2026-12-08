// Isolated pickup rehearsal. The in-memory state is never a production store.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE=/^[A-HJ-NP-Z2-9]{10}$/;
const PREFIX='TURIVA-EMBARQUE:';
const TTL=120_000;
const MAX_ATTEMPTS=5;
const time=(value)=>Number.isSafeInteger(value)&&value>0;
const eligible=(b)=>b?.serviceType==='private_transfer' && b.status==='dispatched'
  && b.paymentConfirmed===true && Boolean(b.id && b.customerId && b.driverId && b.assignmentVersion);
const sameAssignment=(b,t)=>b.id===t.bookingId && b.customerId===t.customerId
  && b.driverId===t.driverId && b.assignmentVersion===t.assignmentVersion;
const unavailable=()=>({status:'unavailable'});

export function makePickupQrRehearsal(secret = randomBytes(32)) {
  const tokens = new Map();
  const attempts = new Map();
  const digest = (record, code) => createHmac('sha256',secret).update(
    JSON.stringify([record.bookingId,record.assignmentVersion,record.expiresAtMs,code]),
  ).digest();

  function issue({ booking, authenticatedCustomerId, nowMs } = {}) {
    if (!eligible(booking) || authenticatedCustomerId!==booking.customerId || !time(nowMs)) return unavailable();
    if ((attempts.get(booking.id)??0)>=MAX_ATTEMPTS) return {status:'manual_review'};
    const code = Array.from(randomBytes(10), byte => ALPHABET[byte & 31]).join('');
    const record = {bookingId:booking.id,customerId:booking.customerId,driverId:booking.driverId,
      assignmentVersion:booking.assignmentVersion,expiresAtMs:nowMs+TTL};
    tokens.set(booking.id,{...record,value:digest(record,code),used:false});
    return {status:'issued',code,qrPayload:PREFIX+code,expiresAtMs:record.expiresAtMs};
  }

  function confirm({ booking, verifiedDriverId, input, nowMs } = {}) {
    if (!time(nowMs) || !eligible(booking) || verifiedDriverId!==booking.driverId) return unavailable();
    const stored=tokens.get(booking.id);
    if (!stored || !sameAssignment(booking,stored) || stored.used || stored.expiresAtMs<=nowMs) return unavailable();
    const count=attempts.get(booking.id)??0;
    if (count>=MAX_ATTEMPTS) return {status:'manual_review'};
    const raw=typeof input==='string' && input.length<=64 ? input.trim().toUpperCase() : '';
    const code=raw.startsWith(PREFIX) ? raw.slice(PREFIX.length) : raw;
    if (!CODE.test(code) || !timingSafeEqual(stored.value,digest(stored,code))) {
      attempts.set(booking.id,count+1);
      return {status:count+1>=MAX_ATTEMPTS ? 'manual_review' : 'invalid_code'};
    }
    stored.used=true;
    return {status:'pickup_confirmed',nextOperationalStatus:'in_progress',tripCompleted:false};
  }
  return {issue,confirm};
}

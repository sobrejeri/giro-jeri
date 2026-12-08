import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePickupQrRehearsal } from '../src/services/pickupQrRehearsal.js';

const nowMs=1800000000000;
const booking={id:'fictional-booking',customerId:'customer',driverId:'driver',
  assignmentVersion:'v1',serviceType:'private_transfer',status:'dispatched',paymentConfirmed:true};
function fixture() {
  const svc=makePickupQrRehearsal();
  const issue=(extra={})=>svc.issue({booking,authenticatedCustomerId:'customer',nowMs,...extra});
  const confirm=(input,extra={})=>svc.confirm({booking,verifiedDriverId:'driver',nowMs,input,...extra});
  return {issue,confirm};
}
test('client QR confirms only the pickup and cannot be used twice',()=>{
  const {issue,confirm}=fixture();const q=issue();
  assert.match(q.qrPayload,/^TURIVA-EMBARQUE:[A-Z2-9]{10}$/);
  assert.deepEqual(confirm(q.qrPayload),{status:'pickup_confirmed',nextOperationalStatus:'in_progress',tripCompleted:false});
  assert.deepEqual(confirm(q.qrPayload),{status:'unavailable'});
});
test('long manual code is the fallback in the same reservation',()=>{
  const {issue,confirm}=fixture();
  assert.equal(confirm(issue().code.toLowerCase()).status,'pickup_confirmed');
});
test('only the booked customer can issue; service must be paid and dispatched',()=>{
  const {issue}=fixture();
  for(const extra of [{authenticatedCustomerId:'another'},{booking:{...booking,paymentConfirmed:false}},{booking:{...booking,status:'completed'}}]) {
    assert.equal(issue(extra).status,'unavailable');
  }
});
test('another driver, another booking or a new assignment cannot use it',()=>{
  const {issue,confirm}=fixture();const q=issue();
  for(const extra of [{verifiedDriverId:'another'},{booking:{...booking,id:'another'}},{booking:{...booking,assignmentVersion:'v2'}}]) {
    assert.equal(confirm(q.qrPayload,extra).status,'unavailable');
  }
  assert.equal(confirm(q.qrPayload).status,'pickup_confirmed');
});
test('expiry stops the QR even for the correct driver',()=>{
  const {issue,confirm}=fixture();const q=issue();
  assert.equal(confirm(q.qrPayload,{nowMs:q.expiresAtMs}).status,'unavailable');
});
test('a replacement invalidates the previous QR',()=>{
  const {issue,confirm}=fixture();
  const first=issue();const second=issue({nowMs:nowMs+5});
  assert.equal(confirm(first.qrPayload,{nowMs:nowMs+6}).status,'invalid_code');
  assert.equal(confirm(second.qrPayload,{nowMs:nowMs+6}).status,'pickup_confirmed');
});
test('guess limit sends to manual review; refreshing does not reset it',()=>{
  const {issue,confirm}=fixture();const q=issue();
  for(let i=0;i<4;i++) assert.equal(confirm('0000').status,'invalid_code');
  assert.equal(confirm('0000').status,'manual_review');
  assert.equal(issue().status,'manual_review');
  assert.equal(confirm(q.code).status,'manual_review');
});

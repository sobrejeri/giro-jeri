import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { MAX_STORED_PASSENGERS, enforceLegacyPassengerLimit } from '../src/services/bookingPassengerCount.js';

const read = (path) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
const payments = read('routes/payments.js'), operator = read('routes/operator.js'), prices = read('services/priceEngine.js');
const section = (source, from, to) => {
  const start = source.indexOf(from), end = source.indexOf(to, start + from.length);
  assert(start >= 0 && end > start, 'section not found: ' + from);
  return source.slice(start, end);
};
const requestSchema = section(payments, 'const requestSchema =', 'const router = Router()');
const nullHelper = section(payments, 'function nullToUndefined(obj)', '\n}\n') + '\n}\n';
const requestHandler = section(payments, "router.post('/request'", '// ── POST /api/payments/cart-request')
  .replace("await import('./partner.js')", "partnerModule")
  .replace("await import('./affiliate.js')", "affiliateModule");
const queueHandler = section(operator, "router.get('/bookings'", '// ── POST /api/operator/legs/')
  .replaceAll("await import('../services/fleet.js')", "fleetModule");
const priceEngine = section(prices, 'export async function calculateSharedTour', '// =============================================================================')
  .replace('export async function', 'async function');

// These route-handler tests are deliberately offline. Auth, DB, and notifications
// use fixtures; there are no real requests, payments, or WhatsApp calls.
const fixtures = "const routes={};\nconst router={post:(p,a,f)=>routes[p]=f,get:(p,f)=>routes[p]=f},authenticate=()=>{};\nconst customer='5cda97f5-37ed-4dc7-97bb-61ea26bcce0a',service='dd768bf0-f40b-4c6e-a680-ad804928d0f8',region='00a56484-aa4c-4fa8-a45a-5c18869914a7',other='05bc648b-566f-4029-a953-32d5de3a4f34';\nlet rows=[], presentations=[], notifications=[], id=0;\nconst source={\n  tours:[{id:service,name:'Passeio teste',shared_price_per_person:80,is_shared_enabled:true}],\n  bookings:rows, booking_legs:[]\n};\nconst supabase={from(table){\n  assert(Object.hasOwn(source,table),'unexpected table '+table);\n  const filters=[];let hasInsert=false, isUpdate=false, ins;\n  const read=()=>({data:hasInsert? [ins]:isUpdate? []:source[table].filter(x=>filters.every(f=>f(x))),error:null});\n  return {select(){return this},order(){return this},\n    insert(row){assert.equal(table,'bookings');hasInsert=true;ins={id:'fixture-'+(++id),operator_id:null,created_at:new Date().toISOString(),...row};rows.push(ins);return this},\n    update(){assert.equal(table,'bookings');isUpdate=true;return this},\n    eq(k,v){filters.push(x=>x[k]===v);return this},\n    is(k,v){return this.eq(k,v)},\n    lt(k,v){filters.push(x=>x[k]<v);return this},\n    in(k,v){filters.push(x=>v.includes(x[k]));return this},\n    single(){const r=read();return Promise.resolve({...r,data:r.data[0]})}, then(resolve,reject){return Promise.resolve(read()).then(resolve,reject)}\n  };\n}};\nconst getDateSurcharge=async()=>0, applyCoupon=async()=>({discount:0,couponId:null});\n";
const stubs = "const computeChargedTotal=async({data,userId})=>{const r=await calculateSharedTour({tourId:data.service_id,regionId:data.region_id,userId,peopleCount:data.people_count,serviceDate:data.service_date_iso});return {total:r.totalAmount,subtotal:r.subtotalAmount,seasonAdditional:r.seasonAdditional,couponId:null,autoritativo:true}};\nconst validateAdvance=async()=>{},checkQuoteOnly=async()=>null,checkBookingCutoff=async()=>null,checkServiceWindow=async()=>null;\nconst partnerModule={},affiliateModule={},embarqueFixoDoTour=async()=>null;\nconst insertBookingVehicles=async()=>{throw Error('shared request attempted to insert vehicles')};\nconst notifyOperatorsNewBooking=async(db,b)=>notifications.push(['mock-whatsapp',b.id]),notifyOperatorsAndAdmin=b=>notifications.push(['mock-app',b.bookingId]);const fmtDateBR=s=>s;\nconst mensagemDeValidacao=e=>e.message;\nconst BOOKING_COLUMNS='id,people_count'; const attachCustomers=async r=>r, attachServiceNames=async r=>r;\nconst canAcceptPrivateSharedTour=()=>false,isPrivateOperatorFixture=()=>false,isBookingLegsEngineEnabled=async()=>true;\nconst fetchPendingLegs=async()=>[],attachLegContext=async r=>r;\nconst fleetModule={\n operatorRegionSets:async(db,[u])=>new Map([[u,new Set([u==='qa-same-region'?region:other])]]),\n requiredVehiclesByBooking:async()=>new Map(),\n};\n";
const assertions = "function call(path,user,body){return new Promise((resolve,reject)=>{const res={code:200,status(n){this.code=n;return this},json(data){resolve({status:this.code,data})}};routes[path]({user,body},res,reject)})}\nfor(const people_count of [1,100,201]) check('shared request to private mocked queue for '+people_count,async()=>{\n const r=await call('/request',{id:customer},{service_type:'tour',service_id:service,region_id:region,booking_mode:'shared',service_time:'09:00',service_date_iso:'2099-07-01',people_count,total_price:1,vehicles:[]});\n assert.equal(r.status,200);\n assert.equal(r.data.amount,80*people_count);\n assert.equal(r.data.status_commercial,'awaiting_acceptance');\n const f=await call('/bookings',{id:'qa-same-region',user_type:'operator'});\n const item=f.data.pending.find(x=>x.id===r.data.booking_id);\n assert.equal(item.people_count,people_count);assert.equal(item.payment_status,'pending');assert.equal(item.status_operational,'new');\n const excluded=await call('/bookings',{id:'qa-other-region',user_type:'operator'});\n assert(!excluded.data.pending.some(x=>x.id===r.data.booking_id));\n assert.equal(notifications.filter(x=>x[1]===r.data.booking_id).length,2);\n});\n";
Function('z','assert','check','MAX_STORED_PASSENGERS','enforceLegacyPassengerLimit',
  [requestSchema, nullHelper, fixtures, priceEngine, stubs, requestHandler, queueHandler, assertions].join('\n')
)(z, assert, test, MAX_STORED_PASSENGERS, enforceLegacyPassengerLimit);

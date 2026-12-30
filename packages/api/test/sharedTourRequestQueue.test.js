import { ehAluguel } from '../src/lib/tipoServico.js';
import { semReservasTeste, reservaTesteArquivada, bloquearOperacaoTesteArquivado } from '../src/services/arquivoTeste20261226.js';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { destinoDaReserva } from '../src/services/prioridadeAgencia.js';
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
const cartHandler = section(payments, "router.post('/cart-request'", '// ── POST /api/bookings/:id/checkout-accepted')
  .replace("await import('./partner.js')", "partnerModule")
  .replace("await import('./affiliate.js')", "affiliateModule")
  .replace("await import('../services/payouts.js')", "payoutsModule");
const queueHandler = section(operator, "router.get('/bookings'", '// ── POST /api/operator/legs/')
  .replaceAll("await import('../services/fleet.js')", "fleetModule");
const acceptHandler = section(operator, "router.post('/bookings/:id/accept'", '// ── POST /api/operator/bookings/:id/start')
  .replace('createPrivateSharedTourRpcAcceptance({ db: supabase })', 'authenticate').replace("soNasCidades('reserva'), ", '');
const priceEngine = section(prices, 'export async function calculateSharedTour', '// =============================================================================')
  .replace('export async function', 'async function');

// These route-handler tests are deliberately offline. Auth, DB, and notifications
// use fixtures; there are no real requests, payments, or WhatsApp calls.
const fixtures = `const routes={};
const router={post:(p,...handlers)=>routes[p] = handlers.length===3 ? (req,res,next)=>handlers[0](req,res,()=>handlers[2](req,res,next)) : handlers.at(-1),get:(p,f)=>routes[p]=f},authenticate=()=>{};
const customer='5cda97f5-37ed-4dc7-97bb-61ea26bcce0a',service='dd768bf0-f40b-4c6e-a680-ad804928d0f8',region='00a56484-aa4c-4fa8-a45a-5c18869914a7',other='05bc648b-566f-4029-a953-32d5de3a4f34';
let rows=[], notifications=[], id=0, markNext=false;
const source={
  tours:[{id:service,name:'Passeio teste',shared_price_per_person:80,is_shared_enabled:true}],
  bookings:rows, booking_legs:[]
};
const supabase={from(table){
  assert(Object.hasOwn(source,table),'unexpected table '+table);
  const filters=[];let hasInsert=false, patch=null, ins;
  const read=()=>{
    const matching=hasInsert?ins:source[table].filter(x=>filters.every(f=>f(x)));
    if (patch) for (const x of matching) Object.assign(x,patch);
    return {data:matching,error:null};
  };
  return {select(){return this},order(){return this},
    insert(value) {
      assert.equal(table,'bookings');
      hasInsert=true;
      ins=(Array.isArray(value)?value:[value]).map(row=>({
        id:'fixture-'+(++id),operator_id:null,created_at:new Date().toISOString(),...row
      }));
      rows.push(...ins);
      return this;
    },
    update(value){assert.equal(table,'bookings');patch=value;return this},
    eq(k,v){filters.push(x=>x[k]===v);return this},
    is(k,v){return this.eq(k,v)},
    not(k,op,v){filters.push(x=>x[k]!=v);return this},
    lt(k,v){filters.push(x=>x[k]!=null&&x[k]<v);return this},
    gt(k,v){filters.push(x=>x[k]!=null&&x[k]>v);return this},
    maybeSingle(){return this.single()},
    in(k,v){filters.push(x=>v.includes(x[k]));return this},
    single(){const r=read();return Promise.resolve({...r,data:r.data[0]})}, then(resolve,reject){return Promise.resolve(read()).then(resolve,reject)}
  };
}};
const getDateSurcharge=async()=>0, applyCoupon=async()=>({discount:0,couponId:null});
`;
const stubs = `const computeChargedTotal=async({data,userId})=>{const r=await calculateSharedTour({tourId:data.service_id,regionId:data.region_id,userId,peopleCount:data.people_count,serviceDate:data.service_date_iso});return {total:r.totalAmount,subtotal:r.subtotalAmount,seasonAdditional:r.seasonAdditional,couponId:null,autoritativo:true}};
const MERCADO='mercado',DIVIDIR='dividir_pedido',primeirasDaFila=async()=>[],dividirCompra=async()=>null,separarCarrinho=async l=>[[...l.keys()]],lembrarEmpate=()=>{},empatadas=async()=>new Map(),soPara=async()=>new Map(),validateAdvance=async()=>{},checkQuoteOnly=async()=>null,checkBookingCutoff=async()=>null,checkServiceWindow=async()=>null;
const planScopedSharedTourAgendaInsert=async()=>markNext
 ? {shared_tour_agenda_only:true,shared_tour_agenda_operator_id:'qa-same-region'} : {};
const scopedAgendaRows=async(db,ids)=>new Map(rows.filter(x=>x.shared_tour_agenda_only && ids.includes(x.id)).map(x=>[x.id,x]));
const getScopedAgendaOperator=async(db,booking,operator)=>booking.shared_tour_agenda_operator_id===operator ? {id:operator} : null;
const operatorMayAcceptBookingsInRegions=async()=>true;
const conferirCompra=async()=>Object.assign(new Map(),{exclusivos:new Set()}),servicosDoOperador=async()=>new Set(),reservadaParaOutra=async()=>null,reservasDesligadas=async()=>new Set(),reservasSemVeiculo=async()=>new Set(),conferirDia=async()=>{},cupomServe=()=>true,donoDoServico=async()=>null,PESSOA='pessoa',precosProprios=async()=>new Map();
const mpGate=async()=>null,pagamentoPendenteGate=async()=>null,serviceLabel=x=>x;
const notifyUser=({bookingId})=>notifications.push(['mock-accepted',bookingId]);
const notifyClientBookingAccepted=async(db,b)=>notifications.push(['mock-accepted-phone',b.id]);
const payoutsModule={modalDaReserva:async()=>null};
const partnerModule={},affiliateModule={},embarquesDoPasseio=async()=>[],embarqueDoPedido=()=>null,embarquesDosPasseios=async()=>new Map();
const insertBookingVehicles=async()=>{throw Error('shared request attempted to insert vehicles')};
const notifyOperatorsNewBooking=async(db,b)=>notifications.push(['mock-whatsapp',b.id]),notifyOperatorsAndAdmin=b=>notifications.push(['mock-app',b.bookingId]);const fmtDateBR=s=>s;
const mensagemDeValidacao=e=>e.message;
const BOOKING_COLUMNS='id,people_count'; const attachCustomers=async r=>r, attachServiceNames=async r=>r, comVeiculosPedidos=async r=>r, comFila=async (_q,r)=>r, naFila=()=>(_q,_r,next)=>next();
const canAcceptPrivateSharedTour=()=>false,isPrivateOperatorFixture=()=>false,isBookingLegsEngineEnabled=async()=>true;
const fetchPendingLegs=async()=>[],attachLegContext=async r=>r;
const fleetModule={
 operatorRegionSets:async(db,[u])=>new Map([[u,new Set([u==='qa-same-region'?region:other])]]),
};
`;
const assertions = `function call(path,user,body,params){return new Promise((resolve,reject)=>{const res={code:200,status(n){this.code=n;return this},json(data){resolve({status:this.code,data})}};routes[path]({user,body,params},res,reject)})}
for(const people_count of [1,100,201]) check('shared request to private mocked queue for '+people_count,async()=>{
 const r=await call('/request',{id:customer},{service_type:'tour',service_id:service,region_id:region,booking_mode:'shared',service_time:'09:00',service_date_iso:'2099-07-01',people_count,total_price:1,vehicles:[]});
 assert.equal(r.status,200);
 assert.equal(r.data.amount,80*people_count);
 assert.equal(r.data.status_commercial,'awaiting_acceptance');
 const f=await call('/bookings',{id:'qa-same-region',user_type:'operator'});
 const item=f.data.pending.find(x=>x.id===r.data.booking_id);
 assert.equal(item.people_count,people_count);assert.equal(item.payment_status,'pending');assert.equal(item.status_operational,'new');
 const excluded=await call('/bookings',{id:'qa-other-region',user_type:'operator'});
 assert(!excluded.data.pending.some(x=>x.id===r.data.booking_id));
 assert.equal(notifications.filter(x=>x[1]===r.data.booking_id).length,2);
});

const cartItem = (people_count) => ({
  service_type:'tour',service_id:service,region_id:region,booking_mode:'shared',
  service_time:'09:00',service_date_iso:'2099-07-01',people_count,total_price:1,vehicles:[],
});
check('cart route preserves 100 and 201 passengers in an ordinary group without allocating vehicles',async()=>{
 const r=await call('/cart-request',{id:customer},{items:[cartItem(100),cartItem(201)]});
 assert.equal(r.status,200);
 assert(r.data.order_group_id);
 assert.deepEqual(r.data.bookings.map(x=>x.amount),[8000,16080]);
 const f=await call('/bookings',{id:'qa-same-region',user_type:'operator'});
 const ids=r.data.bookings.map(x=>x.booking_id);
 const listed=f.data.pending.filter(x=>ids.includes(x.id));
 assert.deepEqual(listed.map(x=>x.people_count),[100,201]);
 assert(listed.every(x=>x.order_group_id===r.data.order_group_id && x.payment_status==='pending' && !x.shared_tour_agenda_only));
 const outsider=await call('/bookings',{id:'qa-other-region', user_type:'operator'});
 assert(!outsider.data.pending.some(x=>ids.includes(x.id)));
 // No aplicativo, um aviso por serviço; no WhatsApp, um só para o pedido inteiro.
 assert.equal(notifications.filter(x=>ids.includes(x[1])).length,3);
});
check('cart rejects distinct coupon codes before any booking or notification',async()=>{
 const before=rows.length, notified=notifications.length;
 const r=await call('/cart-request',{id:customer},{items:[{...cartItem(100),coupon_code:'LOJA10'},{...cartItem(201),coupon_code:'OUTRO20'}]});
 assert.equal(r.status,400);assert.match(r.data.error,/apenas um cupom/);
 assert.equal(rows.length,before);assert.equal(notifications.length,notified);
});
check('cart rejects both rows when the second shared item is invalid',async()=>{
 const before=rows.length, notified=notifications.length;
 const r=await call('/cart-request',{id:customer},{items:[cartItem(201),cartItem(0)]});
 assert.equal(r.status,400);
 assert.equal(rows.length,before);
 assert.equal(notifications.length,notified);
});

check('marked request goes to intended region, is accepted once, and stays unpaid',async()=>{
 markNext=true;
 try {
  const created=await call('/request',{id:customer},cartItem(201));
  const id=created.data.booking_id;
  const ops={id:'qa-same-region',user_type:'operator'};
  const outsider={id:'qa-other-region',user_type:'operator'};
  assert((await call('/bookings',ops)).data.pending.some(x=>x.id===id && x.people_count===201));
  assert(!(await call('/bookings',outsider)).data.pending.some(x=>x.id===id));
  const accept='/bookings/:id/accept';
  assert.equal((await call(accept,outsider,{}, {id})).status,403);
  const first=await call(accept,ops,{}, {id});
  assert.equal(first.status,200);
  assert.equal(first.data.booking.status_commercial,'awaiting_payment');
  assert.equal(first.data.booking.payment_status,'pending');
  assert.equal((await call(accept,ops,{}, {id})).status,409);
  assert.equal(notifications.filter(x=>x[0]==='mock-accepted' && x[1]===id).length,0);
 } finally { markNext=false; }
});
`;
Function('aceitarSeAluguel','comAluguel','ehAluguel','destinoDaReserva','z','assert','check','MAX_STORED_PASSENGERS','enforceLegacyPassengerLimit','semReservasTeste','reservaTesteArquivada','bloquearOperacaoTesteArquivado','comColegas','comVendedor','dasCidades','pernasDasCidades','quemChegouAntes','registrarAtendimento','cidadeDoPedido','agenciasParadas','exigirAgencia','exigirQuemFacaCompra','faixaDoSinal',
  [requestSchema, nullHelper, fixtures, priceEngine, stubs, requestHandler, cartHandler, queueHandler, acceptHandler, assertions].join('\n')
)(
  // Sem aluguel nestes pedidos: o aceite segue o caminho de sempre.
  (req, res, next) => next(), async () => [], ehAluguel,
  destinoDaReserva, z, assert, test, MAX_STORED_PASSENGERS, enforceLegacyPassengerLimit, semReservasTeste, reservaTesteArquivada, bloquearOperacaoTesteArquivado,
  // Agência sem vendedores: nada muda na fila.
  async () => [], async (_req, linhas) => linhas, async (_req, linhas) => linhas, async (_req, linhas) => linhas, async () => null, async () => {},
  // Sem cidade escolhida no site, vale a do cadastro do passeio.
  async (_db, item) => item.region_id || null, async () => [], async () => {}, async () => {},
  // Banco sem o sinal ajustável: nada é gravado e vale o de sempre.
  async () => null);

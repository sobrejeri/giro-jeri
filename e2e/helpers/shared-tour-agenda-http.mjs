import express from 'express'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import * as gate from '../../packages/api/src/services/sharedTourAgendaRouting.js'
import { z } from 'zod'
import { MAX_STORED_PASSENGERS, enforceLegacyPassengerLimit } from '../../packages/api/src/services/bookingPassengerCount.js'

export const tourId = '47000000-0000-4000-8000-000000000011'
export const region = {id:'47000000-0000-4000-8000-000000000012',name:'Região sintética'}
export const tour = {id:tourId,name:'Passeio navegador compartilhado fixture',region_id:region.id,regions:region,
  is_active:true,is_shared_enabled:true,is_private_enabled:false,shared_price_per_person:80,max_people:4,min_advance_hours:0,
  meeting_point_name:'Embarque de teste',meeting_latitude:-2.8,meeting_longitude:-40.5,fixed_boarding:true}
export const departure = {tourId,regionId:region.id,date:'2090-01-05',time:'09:30'}
const schedule = '47000000-0000-4000-8000-000000000013'
const category = '47000000-0000-4000-8000-000000000014'
const modal = '47000000-0000-4000-8000-000000000015'
const user = (role,i) => ({id:'47000000-0000-4000-8000-00000000002'+i,full_name:'Conta fictícia '+i,
  user_type:role,is_active:true,operator_segment:'tours'})
export const accounts = {buyer:user('tourist',1),local:user('operator',2),other:user('operator',3),otherBuyer:user('tourist',4)}

const sqlFile = (path) => readFileSync(new URL('../../supabase/'+path,import.meta.url),'utf8')
const apiFile = (path) => readFileSync(new URL('../../packages/api/src/'+path,import.meta.url),'utf8')
const part = (text,start,end) => {
  const a=text.indexOf(start), b=text.indexOf(end,a+start.length)
  if(a<0 || b<=a) throw new Error('Fixture cannot discover '+start)
  return text.slice(a,b)
}

async function seed(db) {
  await db.exec(`
    CREATE TABLE public.system_settings(setting_key text PRIMARY KEY,setting_value text);
    CREATE TABLE public.regions(id uuid PRIMARY KEY,is_active bool);
    CREATE TABLE public.categories(id uuid PRIMARY KEY,modal text,is_active bool);
    CREATE TABLE public.service_modals(id uuid PRIMARY KEY,slug text);
    CREATE TABLE public.tour_schedules(id uuid PRIMARY KEY,tour_id uuid,region_id uuid,departure_time time,active_weekdays int[],is_active bool);
    CREATE TABLE public.tours(id uuid PRIMARY KEY,name text,region_id uuid,category_id uuid,category_ids uuid[],is_active bool,is_shared_enabled bool,shared_price_per_person numeric,
      meeting_point_name text,meeting_latitude numeric,meeting_longitude numeric);
    CREATE TABLE public.users(id uuid PRIMARY KEY,is_active bool,user_type text,operator_segment text,region_ids uuid[],phone text);
    CREATE TABLE public.vehicle_pricing_rules(vehicle_id uuid,service_type text,service_id uuid,is_active bool);
    CREATE TABLE public.operator_service_preferences(operator_id uuid,entity_id uuid,entity_type text,is_active bool);
    CREATE TABLE public.booking_legs(id uuid,booking_id uuid);
    CREATE TABLE public.bookings(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),created_at timestamptz DEFAULT now(),
      user_id uuid,operator_id uuid,region_id uuid,service_type text,service_id uuid,booking_mode text,service_date date,service_time time,
      people_count int CHECK (people_count>0),origin_text text,destination_text text,pickup_latitude numeric,pickup_longitude numeric,
      pickup_place_name text,subtotal_amount numeric,season_additional_amount numeric,total_amount numeric,booking_code text UNIQUE,
      status_commercial text,status_operational text,payment_status text,order_group_id uuid,acceptance_expires_at timestamptz,
      preferred_operator_id uuid,priority_until timestamptz,admin_notified_expired_at timestamptz,schedule_id uuid);
    CREATE TABLE public.services_availability(service_type text,service_id uuid,schedule_id uuid,avail_date date,
      used_capacity int,total_capacity int,CHECK(used_capacity BETWEEN 0 AND total_capacity));
    CREATE TABLE public.payments(id uuid DEFAULT gen_random_uuid(),booking_id uuid);
    CREATE TABLE public.operational_assignments(id uuid DEFAULT gen_random_uuid(),booking_id uuid);
    CREATE TABLE public.booking_vehicles(id uuid);
  `)
  const end = 'FOR EACH ROW EXECUTE FUNCTION update_availability_on_booking();'
  await db.exec(part(sqlFile('migrations/001_schema_completo.sql'),'CREATE OR REPLACE FUNCTION update_availability_on_booking()',end)+end)
  await db.exec(sqlFile('migrations/167_shared_tour_agenda_only.sql'))
  await db.exec(sqlFile('migrations/168_shared_tour_agenda_private_side_effect_guard.sql'))
  await db.query("UPDATE system_settings SET setting_value='true' WHERE setting_key='shared_tour_agenda_private_enabled'")
  await db.query('INSERT INTO regions VALUES ($1,true)',[region.id])
  await db.query("INSERT INTO categories VALUES ($1,'terrestre',true)",[category])
  await db.query("INSERT INTO service_modals VALUES ($1,'terrestre')",[modal])
  await db.query("INSERT INTO tours VALUES ($1,$2,$3,$4,'{}',true,true,80,$5,-2.8,-40.5)",[tourId,tour.name,region.id,category,tour.meeting_point_name])
  await db.query("INSERT INTO tour_schedules VALUES ($1,$2,$3,$4,ARRAY[0,1,2,3,4,5,6],true)",[schedule,tourId,region.id,departure.time])
  await db.query("INSERT INTO services_availability VALUES ('tour',$1,$2,$3,3,5)",[tourId,schedule,departure.date])
  for(const [name,u] of Object.entries(accounts)) await db.query(
    'INSERT INTO users VALUES ($1,true,$2,$3,$4::uuid[],NULL)',[u.id,u.user_type,u.operator_segment,name==='local'?[region.id]:[]])
}

// Fixture only. Statements are parameterized. This substitutes the Supabase
// transport, not the Express handlers or the PostgreSQL constraints/triggers.
function sqlTransport(db) {
  const allowed=new Set(['regions','categories','service_modals','tour_schedules','tours','users','vehicle_pricing_rules',
    'operator_service_preferences','booking_legs','bookings','system_settings'])
  const ident = (s) => {if(!/^[a-z_]+$/.test(s)) throw new Error('Invalid fixture identifier');return s}
  return {from(table) {
    if(!allowed.has(table)) throw new Error('Unexpected fixture table '+table)
    let update=null, insert=null
    const tests=[]
    const execute=async()=>{
      let params=[]
      const bind = x => {params.push(x);return '$'+params.length}
      const where=()=> tests.length ? ' WHERE '+tests.map(([k,op,val])=>{
        if(op==='is') return ident(k)+' IS NULL'
        if(op==='in') return val.length ? ident(k)+' IN ('+val.map(bind).join(',')+')':'false'
        return ident(k)+op+bind(val)
      }).join(' AND ') : ''
      let sql
      if (insert) {
        const keys=Object.keys(insert[0]).map(ident)
        sql='INSERT INTO '+table+' ('+keys.join(',')+') VALUES '+insert.map(row=>'('+keys.map(k=>bind(row[k])).join(',')+')').join(',')+' RETURNING *'
      } else if(update) {
        const sets=Object.entries(update).map(([k,v])=>ident(k)+'='+bind(v)).join(',')
        sql='UPDATE '+table+' SET '+sets+where()+' RETURNING *'
      } else sql='SELECT * FROM '+table+where()
      try {
        const {rows}=await db.query(sql,params)
        for (const row of rows) for (const key of ['shared_price_per_person','total_amount','subtotal_amount'])
          if (row[key] != null) row[key]=Number(row[key])
        return {data:rows,error:null,count:rows.length}
      } catch(error) { return {data:null,error} }
    }
    const single=async()=>{const x=await execute();return {...x,data:x.data?.[0]??null}}
    const q={select(){return q},order(){return q},eq(k,v){tests.push([k,'=',v]);return q},
      gt(k,v){tests.push([k,'>',v]);return q},lt(k,v){tests.push([k,'<',v]);return q},
      is(k,v){if(v!==null)throw Error('fixture supports only IS NULL');tests.push([k,'is',v]);return q},
      in(k,v){tests.push([k,'in',v]);return q},update(v){update=v;return q},
      insert(v){insert=Array.isArray(v)?v:[v];return q},single,maybeSingle:single,
      then(resolve,reject){return execute().then(resolve,reject)}}
    return q
  }}
}

export async function startSharedAgendaFixture(fixtureDir) {
  const require=createRequire(join(fixtureDir,'package.json'))
  const {PGlite}=require('@electric-sql/pglite')
  const db=await PGlite.create()
  try {
    await seed(db)
    const venue=sqlTransport(db)
    const observed=[]
    const scopeTime=Date.parse('2090-01-01T18:05:00Z')
    const configuration={operatorId:accounts.local.id,buyerId:accounts.buyer.id,departure,opensAt:'2090-01-01T18:00:00Z',expiresAt:'2090-01-01T18:15:00Z'}
    const scopedEnv=()=>({SHARED_TOUR_AGENDA_ENABLED:'true',SHARED_TOUR_AGENDA_SCOPE:JSON.stringify(configuration)})
    const app=express(),router=express.Router()
    app.use(express.json({limit:'20kb'}))
    app.use('/api',(req,res,next)=>{
      res.set('Cache-Control','private, no-store')
      const role=Object.keys(accounts).find(i=>req.get('authorization')==='Bearer fixture-'+i)
      if(!role) return res.status(401).json({error:'fixture only'})
      req.user=accounts[role]; next()
    })
    app.use('/api',router)
    const p=apiFile('routes/payments.js'), o=apiFile('routes/operator.js'), pe=apiFile('services/priceEngine.js'), admin=apiFile('routes/admin.js')
    const bindRoute = (str,base) => str.replace("router.post('/","router.post('/"+base+'/').replace("router.get('/","router.get('/"+base+'/')
    const st = `
      const auth = (_req,_res,next)=>next(), authenticate=auth
      const requireOperator=(req,res,next)=>req.user.user_type==='operator'?next():res.status(403).json({error:'fixture operator only'})
      const createPrivateSharedTourRpcAcceptance=()=>auth, isPrivateOperatorFixture=()=>false, canAcceptPrivateSharedTour=()=>false
      const isBookingLegsEngineEnabled=async()=>false, checkQuoteOnly=async()=>null, checkBookingCutoff=async()=>null
      const checkServiceWindow=async()=>null, validateAdvance=async()=>{}, embarqueFixoDoTour=async()=>null
      const partnerModule={}, affiliateModule={}, payoutsModule={modalDaReserva:async()=>null}
      const mensagemDeValidacao=e=>e.message, fmtDateBR=x=>x, serviceLabel=x=>x
      const mpGate=async()=>null, pagamentoPendenteGate=async()=>null
      const BOOKING_COLUMNS='*'
      const attachCustomers=async r=>r,attachServiceNames=async rows=>rows.map(r=>({...r,service_name:tour.name,service_date:r.service_date instanceof Date ? r.service_date.toISOString().slice(0,10) : r.service_date}))
      const operatorMayAcceptBookingsInRegions=async(db,id,rows)=>id===accounts.local.id && rows.every(b=>b.region_id===region.id)
      const fleetModule={operatorRegionSets:async(db,ids)=>new Map(ids.map(id=>[id,new Set(id===accounts.local.id?[region.id]:[])])),
        requiredVehiclesByBooking:async()=>new Map()}
      const getDateSurcharge=async()=>0,applyCoupon=async()=>({discount:0,couponId:null})
      const computeChargedTotal=async({data})=>{
        const result=await calculateSharedTour({tourId:data.service_id,peopleCount:data.people_count});
        return {total:result.totalAmount,subtotal:result.subtotalAmount,couponId:null,discountAmount:0,seasonAdditional:0,autoritativo:true};
      }
      const notifyOperatorsNewBooking=async(_db,b)=>observed.push(['operator-outbound-intercepted',b.id])
      const notifyOperatorsAndAdmin=b=>observed.push(['operator-app-intercepted',b.bookingId])
      const notifyUser=b=>observed.push(['client-app-intercepted',b.bookingId])
      const notifyClientBookingAccepted=async(_db,b)=>observed.push(['client-outbound-intercepted',b.id])
      const notifyDispatchOS=async()=>{throw Error('Unexpected external OS')}
      const blocksHomologationCheckout=()=>false
      const getPaymentSettings=async()=>({payment_gateway_env:"fixture"}),gatewayDoMetodo=()=>"fixture"
      const notifyAdminExpiredBooking=async()=>{throw Error('Unexpected expiry')}
      const insertBookingVehicles=async()=>{throw Error('Unexpected fleet mutation')}
    `
    const rewrite=(code)=>code
      .replaceAll("await import('./partner.js')",'partnerModule')
      .replaceAll("await import('./affiliate.js')",'affiliateModule')
      .replaceAll("await import('../services/payouts.js')",'payoutsModule')
      .replaceAll("await import('../services/fleet.js')",'fleetModule')
    const nullBody=part(p,'function nullToUndefined(obj)','\n}\n')+'\n}'
    const chosen=[
      st,
      part(p,'export const intentSchema =','// Solicitação de reserva').replace('export const','const'),
      part(p,'const requestSchema =','const router = Router()'),
      nullBody,
      part(pe,'export async function calculateSharedTour','// =============================================================================').replace('export async function','async function'),
      rewrite(bindRoute(part(p,"router.post('/request'",'// ── POST /api/payments/cart-request'),'payments')),
      rewrite(bindRoute(part(p,"router.post('/cart-request'",'// ── POST /api/bookings/:id/checkout-accepted'),'payments')),
      rewrite(bindRoute(part(o,"router.get('/bookings'",'// ── POST /api/operator/legs/'),'operator')),
      bindRoute(part(o,"router.post('/bookings/:id/accept'",'// ── POST /api/operator/bookings/:id/start'),'operator'),
      bindRoute(part(admin,"router.post('/operational/:id/assign'",'// ── GET /api/admin/bookings/:id/routing'),'admin'),
      bindRoute(part(admin,"router.post('/operational/:id/os-link'",'// ── GET /api/admin/operational'),'admin'),
      bindRoute(part(p,"router.post('/intent'",'// ── POST /api/payments/request'),'payments'),
    ].join('\n')
    Function('router','supabase','z','MAX_STORED_PASSENGERS','enforceLegacyPassengerLimit','accounts','region','tour','observed',
      'planScopedSharedTourAgendaInsert','scopedAgendaRows','getScopedAgendaOperator',chosen)(
      router,venue,z,MAX_STORED_PASSENGERS,enforceLegacyPassengerLimit,accounts,region,tour,observed,
      (db,b,v)=>gate.planScopedSharedTourAgendaInsert(db,b,v,{env:scopedEnv(),now:scopeTime}),
      gate.scopedAgendaRows,gate.getScopedAgendaOperator)
    app.use((_req,res)=>res.status(404).json({error:'not allowed in fixture'}))
    app.use((err,_req,res,_next)=>res.status(err?.status||500).json({error:err.message}))
    const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))})
    return {db,origin:'http://127.0.0.1:'+server.address().port,observed,async pause(){await db.query("UPDATE system_settings SET setting_value='false' WHERE setting_key='shared_tour_agenda_private_enabled'")},
      async close(){await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});await db.close()}}
  } catch (err) { await db.close(); throw err }
}

import { randomUUID } from 'node:crypto'
import { once } from 'node:events'

export const actors = {
  customer: { id:'00000000-0000-4000-8000-0000000000c1', user_type:'tourist', full_name:'Cliente de teste' },
  outsider: { id:'00000000-0000-4000-8000-0000000000c2', user_type:'tourist', full_name:'Outro cliente de teste' },
  staff: { id:'00000000-0000-4000-8000-0000000000de', user_type:'admin', full_name:'Admin de teste' },
  ownerA: { id:'00000000-0000-4000-8000-0000000000a1', user_type:'operator', full_name:'Parceiro teste A' },
  ownerB: { id:'00000000-0000-4000-8000-0000000000b1', user_type:'operator', full_name:'Parceiro teste B' },
}
export const sites = {
  a: { id:'00000000-0000-4000-8000-0000000000aa', name:'Estacionamento Teste A', owner_user_id:actors.ownerA.id },
  b: { id:'00000000-0000-4000-8000-0000000000bb', name:'Estacionamento Teste B', owner_user_id:actors.ownerB.id },
}
const origin='https://parking-fixture.invalid'
const fakeCard='tok_fixture_never_sent'
const apiToken = actor => 'fixture-' + actor
const makeJson = (data,status=200) => Response.json(data,{status})
function filtered(rows,url) {
  return rows.filter(row=>[...url.searchParams].every(([field,predicate])=> {
    if (field==='or' && predicate==='(policy_snapshot->>turiva_private_pilot.is.null,policy_snapshot->>turiva_private_pilot.neq.r1-v1)') {
      return row.policy_snapshot?.turiva_private_pilot !== 'r1-v1'
    }
    const value=field.split('.').reduce((obj,part)=>obj?.[part],row)
    if (predicate.startsWith('eq.')) return String(value)===predicate.slice(3)
    if (predicate==='is.null') return value==null
    if (predicate.startsWith('in.(') && predicate.endsWith(')')) {
      return predicate.slice(4, -1).split(',').includes(String(value))
    }
    if (predicate.startsWith('lt.')) return value<predicate.slice(3)
    if (predicate.startsWith('gt.')) return value>predicate.slice(3)
    if (predicate.startsWith('gte.')) return value>=predicate.slice(4)
    if (predicate.startsWith('lte.')) return value<=predicate.slice(4)
    return true
  }))
}

export async function parkingLifecycleFixture({ split = false, testRate = null, testVehicle = 'moto', privatePilot = false, pilotReceiver = false, rejectConfirmationForLot = null, gatewayBeforeReply = async () => {}, pixStatus = null, privatePixStatus = null } = {}) {
  const shadowToken=randomUUID().replaceAll('-','')+randomUUID().replaceAll('-','')
  const reservations=[]
  const pilotSlots=[]
  const pilotReservationId='00000000-0000-4000-8000-0000000000f1'
  let pilotSubmitted
  const stays=[]
  const withdrawals=[]
  const attempts=[]
  const gateway=[]
  const rejectedNetwork=[]
  const mockReceiverCalls=[]
  const pixGateway=[]
  const notices=[]
  const nativeFetch=globalThis.fetch
  const profiles=Object.values(actors).filter(a=>pilotReceiver||a.user_type!=='admin').map(a=>({...a,auth_id:a.id,email:'fixture@example.invalid', is_active:true}))
  if (split) {
    profiles.find(user=>user.id===actors.ownerA.id).gateway_recipient_id='re_fixture_a'
    profiles.find(user=>user.id===actors.ownerB.id).gateway_recipient_id='re_fixture_b'
  }
  const lots=Object.values(sites).map(lot=>({...lot,is_active:true,capacity:1,commission_pct:15,
    accept_deadline_min:30,photos:[],opening_hours:{is_24h:true}}))
  if (privatePilot) Object.assign(lots[1],{ name:'[TESTE DOT] Unidade B', is_active:false, capacity:0 })
  const tariffs=lots.map((lot,i)=>({id:randomUUID(),lot_id:lot.id,is_active:true,vehicle_type:testVehicle,price_per_unit:testRate??(i?55:35),min_units:1,hours_per_unit:24,unit:'daily',capacity:1,version:1}))
  const settings=[{setting_key:'payment_pagarme_api_key',setting_value:'sk_test_fixture_do_not_send'}]

  if (split) settings.push(
    {setting_key:'payment_split_single_operator',setting_value:'true'},
    {setting_key:'payment_pagarme_platform_recipient_id',setting_value:'re_fixture_platform'},
  )
  const set = {NODE_ENV:'test',TURIVA_DOT_SHADOW_ENABLED:'true',TURIVA_DOT_SHADOW_TOKEN:shadowToken,SUPABASE_URL:origin,SUPABASE_ANON_KEY:'fixture-only',
    SUPABASE_SERVICE_ROLE_KEY:'fixture-only',PAGARME_API_KEY:'',MERCADO_PAGO_ACCESS_TOKEN:'TEST-fixture-only',ZAPI_INSTANCE_ID:'',ZAPI_TOKEN:'',ZAPI_CLIENT_TOKEN:''}
  if (privatePilot) Object.assign(set,{
    TURIVA_PARKING_PRIVATE_PILOT:'true', TURIVA_PILOT_LOT_ID:sites.b.id,
    TURIVA_PILOT_BUYER_ID:actors.customer.id, TURIVA_PILOT_OPERATOR_ID:actors.ownerB.id,
  })
  if (pilotReceiver) Object.assign(set,{
    MERCADO_PAGO_ACCESS_TOKEN:'APP_USR-fixture-only', TURIVA_PILOT_PIX_COLLECTOR_ID:'123456',
  })
  if (privatePixStatus) {
    if (!privatePilot || !pilotReceiver) throw new Error('Private Pix fixture must enable both approved flags')
    Object.assign(set,{ TURIVA_PARKING_PRIVATE_PIX:'true', TURIVA_PARKING_PRIVATE_PIX_ISSUE:'true', TURIVA_PILOT_RESERVATION_ID:pilotReservationId,
      RENDER_SERVICE_ID:'srv-d7jnvqiqqhas738iu8ig', TURIVA_PILOT_PIX_AUTHORIZED_UNTIL:new Date(Date.now()+3600_000).toISOString() })
    profiles.find(p=>p.id===actors.customer.id).document_number='12345678901'
  }
  const previous = Object.fromEntries(Object.keys(set).map(k=>[k,process.env[k]]))
  Object.assign(process.env,set)
  globalThis.fetch=async (input, init={})=>{
    const req=new Request(input,init)
    const url=new URL(req.url)
    if (url.origin==='https://api.pagar.me' && url.pathname==='/core/v5/orders' && req.method==='POST') {
      const body=await req.json()
      if (body.payments?.[0]?.credit_card?.card_token!==fakeCard) throw new Error('A test token is required; no external transmission')
      gateway.push({amount:body.items?.[0]?.amount, code:body.code,
        installments:body.payments?.[0]?.credit_card?.installments,
        ...(split?{split:body.payments?.[0]?.split}:{}),
      })
      await gatewayBeforeReply({gateway:'pagarme',count:gateway.length})
      return makeJson({id:'or_fixture_only',status:'paid',charges:[{id:'ch_fixture_only',status:'paid',last_transaction:{status:'captured'}}]})
    }
    if (pilotReceiver && url.origin==='https://api.mercadopago.com' && req.method==='GET' &&
        ['/users/me','/v1/payment_methods'].includes(url.pathname)) {
      if (req.headers.get('authorization')!=='Bearer APP_USR-fixture-only') throw new Error('Explicit test credential required')
      mockReceiverCalls.push(url.pathname)
      return makeJson(url.pathname==='/users/me' ? {id:123456,site_id:'MLB'} : [{id:'pix',status:'active'}])
    }
    if (privatePixStatus && url.origin==='https://api.mercadopago.com' &&
        req.headers.get('authorization')==='Bearer APP_USR-fixture-only') {
      if (url.pathname==='/v1/payments' && req.method==='POST') {
        const body=await req.json()
        if (body.external_reference!=='turiva-parking-pilot-v1:'+pilotReservationId ||
          req.headers.get('x-idempotency-key')!==pilotSlots[0]?.idempotency_key) throw new Error('Invalid private Pix fixture')
        pixGateway.push(body)
        pilotSubmitted=body
        return makeJson({id:777,external_reference:body.external_reference},201)
      }
      if (url.pathname==='/v1/payments/777' && req.method==='GET' && pilotSubmitted) {
        return makeJson({id:777,external_reference:pilotSubmitted.external_reference,collector_id:123456,
          live_mode:true,payment_method_id:'pix',currency_id:'BRL',transaction_amount:1,
          transaction_amount_refunded:0,refunds:[],date_of_expiration:pilotSubmitted.date_of_expiration,
          point_of_interaction:{transaction_data:{qr_code:'000201fixture-not-payable'}},...privatePixStatus()})
      }
    }
    if (url.origin==='https://api.mercadopago.com' && url.pathname==='/v1/payments' && req.method==='POST') {
      if (req.headers.get('authorization')!=='Bearer TEST-fixture-only') throw new Error('A test Mercado Pago token is required')
      const body=await req.json()
      pixGateway.push(body)
      await gatewayBeforeReply({gateway:'mercadopago',count:pixGateway.length})
      return makeJson({id:1234,status:'pending',date_of_expiration:new Date(Date.now()+120000).toISOString(),
        point_of_interaction:{transaction_data:{qr_code:'pix-fixture',qr_code_base64:'fixture'}}},201)
    }
    if (pixStatus && url.origin==='https://api.mercadopago.com' && url.pathname==='/v1/payments/1234' && req.method==='GET') {
      if (req.headers.get('authorization')!=='Bearer TEST-fixture-only') throw new Error('A test Mercado Pago token is required')
      return makeJson(await pixStatus())
    }
    if (url.origin!==origin) {
      rejectedNetwork.push(url.origin)
      throw new Error('Outside network prohibited in parking fixtures')
    }
    if (url.pathname==='/auth/v1/user') {
      const token=req.headers.get('authorization')?.replace(/^Bearer /,'')
      const key=Object.keys(actors).find(k=>apiToken(k)===token)
      return key ? makeJson({id:actors[key].id,email:'fixture@example.invalid',aud:'authenticated'})
        : makeJson({message:'Invalid test token'},401)
    }
    if (!url.pathname.startsWith('/rest/v1/')) return makeJson({},404)
    const table=url.pathname.slice('/rest/v1/'.length)
    const body=['POST','PATCH'].includes(req.method) ? await req.json() : null
    if (table==='notifications' && req.method==='POST') {
      notices.push(...(Array.isArray(body)?body:[body]))
      return makeJson(body,201)
    }
    if (privatePixStatus && table==='rpc/parking_claim_private_pix') {
      if (body.p_reservation_id!==pilotReservationId || body.p_buyer_id!==actors.customer.id ||
          body.p_lot_id!==sites.b.id || body.p_operator_id!==actors.ownerB.id || body.p_collector_id!=='123456') {
        return makeJson({result:'unavailable'})
      }
      if (pilotSlots.length) return makeJson({result:'already_claimed'})
      const slot={slot:'r1-v1',reservation_id:pilotReservationId,collector_id:'123456',amount_cents:100,currency:'BRL',idempotency_key:randomUUID()}
      pilotSlots.push(slot)
      return makeJson({result:'claimed',idempotency_key:slot.idempotency_key,expires_at:new Date(Date.now()+35*60000).toISOString()})
    }
    if (privatePixStatus && table==='rpc/parking_record_private_pix') {
      const slot=pilotSlots[0]
      if (!slot || slot.idempotency_key!==body.p_idempotency_key || slot.reservation_id!==body.p_reservation_id ||
          body.p_payment_id!=='777') return makeJson(false)
      slot.payment_id=body.p_payment_id
      return makeJson(true)
    }
    if (privatePixStatus && table==='rpc/parking_confirm_private_pix') {
      const slot=pilotSlots[0]
      if (!slot || slot.payment_id!==body.p_payment_id || slot.reservation_id!==body.p_reservation_id ||
          body.p_collector_id!==slot.collector_id || body.p_buyer_id!==actors.customer.id) return makeJson('manual_review')
      if (slot.confirmed) return makeJson('already_confirmed')
      slot.confirmed=true
      return makeJson('confirmed')
    }
    if (table==='rpc/parking_accept_reservation') {
      const r=reservations.find(a=>a.id===body.p_reservation_id)
      const lot=lots.find(l=>l.id===r?.lot_id)
      if (!r || !lot) return makeJson({ok:false,error:'not_found'})
      if (lot.owner_user_id!==body.p_actor) return makeJson({ok:false,error:'forbidden'})
      if (r.status!=='awaiting_partner') return makeJson({ok:false,error:'bad_state'})
      if (reservations.some(a=>a.id!==r.id && a.lot_id===r.lot_id && ['accepted_awaiting_payment','confirmed'].includes(a.status)
        && a.start_at<r.end_at && a.end_at>r.start_at)) return makeJson({ok:false,error:'no_capacity'})
      Object.assign(r,{status:'accepted_awaiting_payment',payment_deadline_at:new Date(Date.now()+900_000).toISOString()})
      return makeJson({ok:true,payment_deadline_at:r.payment_deadline_at})
    }
    if (table==='rpc/parking_claim_initial_payment') {
      const r=reservations.find(a=>a.id===body.p_reservation_id&&a.user_id===body.p_buyer_id)
      if (!r) return makeJson({result:'not_found'})
      if (r.payment_status==='paid') return makeJson({result:'already'})
      if (r.status!=='accepted_awaiting_payment') return makeJson({result:'unavailable'})
      const found=attempts.find(a=>a.reservation_id===r.id&&a.status==='approved')||
        attempts.find(a=>a.reservation_id===r.id&&a.status==='pending')
      if (found) return makeJson({result:found.status==='approved'?'review':'pending',id:found.id,
        gateway:found.gateway,external_ref:found.external_ref,
        raw_response:found.gateway===body.p_gateway&&found.status==='pending'?found.raw_response:null})
      const attempt={id:randomUUID(),reservation_id:r.id,gateway:body.p_gateway,amount:body.p_amount,status:'pending'}
      attempts.push(attempt)
      return makeJson({result:'claimed',id:attempt.id})
    }
    if (table==='rpc/parking_confirm_payment') {
      const r=reservations.find(a=>a.id===body.p_reservation_id)
      if (!r) return makeJson({ok:false,error:'not_found'})
      if (r.payment_status==='paid') return makeJson({ok:true,already:true})
      if (!attempts.some(a=>a.reservation_id===r.id && a.status==='approved')) return makeJson({ok:false,error:'not_paid'})
      if (r.lot_id===rejectConfirmationForLot) return makeJson({ok:false,error:'no_capacity'})
      Object.assign(r,{status:'confirmed',payment_status:'paid'})
      return makeJson({ok:true})
    }
    if (table==='rpc/parking_register_entry') {
      const r=reservations.find(a=>a.lot_id===body.p_lot_id&&a.entry_code===body.p_code)
      if (!r) return makeJson({ok:false,error:'not_found'})
      if (r.status==='in_lot') return makeJson({ok:true,already:true,code:r.code})
      if (r.status!=='confirmed'||r.payment_status!=='paid') return makeJson({ok:false,error:'bad_state'})
      const at=new Date().toISOString()
      Object.assign(r,{status:'in_lot',entered_at:at})
      stays.push({id:randomUUID(),reservation_id:r.id,lot_id:r.lot_id,origin:'turiva',plate:r.plate,
        vehicle_type:r.vehicle_type,client_name:profiles.find(p=>p.id===r.user_id)?.full_name,
        payment_status:'paid',entered_at:at,exited_at:null})
      return makeJson({ok:true,code:r.code})
    }
    if (table==='rpc/parking_consume_withdrawal') {
      const rFor=w=>reservations.find(r=>r.id===w.reservation_id)
      const w=withdrawals.find(x=>x.status==='pending'&&rFor(x)?.lot_id===body.p_lot_id
        && body.p_candidate_hashes.includes(x.pin_hash))
      if (!w) return makeJson({ok:false,error:'invalid_pin'})
      if (Date.parse(w.expires_at)<=Date.now()) return makeJson({ok:false,error:'expired'})
      const r=rFor(w)
      if (!['in_lot','withdrawal_requested','withdrawal_authorized'].includes(r.status)) return makeJson({ok:false,error:'bad_state'})
      const at=new Date().toISOString()
      Object.assign(w,{status:'consumed',consumed_at:at,consumed_by:body.p_actor})
      Object.assign(r,{status:'completed',completed_at:at})
      for (const stay of stays.filter(s=>s.reservation_id===r.id&&!s.exited_at)) stay.exited_at=at
      return makeJson({ok:true,code:r.code})
    }
    if (table==='parking_withdrawals' && req.method==='POST') {
      const row={...body,id:randomUUID(),status:'pending'}
      withdrawals.push(row)
      return makeJson(row,201)
    }
    if (req.method==='PATCH' && (table==='parking_reservations'||table==='parking_withdrawals')) {
      const rows=table==='parking_reservations'?reservations:withdrawals
      for (const r of filtered(rows,url)) Object.assign(r,body)
      return new Response(null,{status:204})
    }
    if (table==='parking_reservations' && req.method==='POST') {
      if (body.request_key && reservations.some(r=>r.user_id===body.user_id && r.request_key===body.request_key)) {
        return makeJson({code:'23505',message:'Fixture: duplicate scoped parking request key'},409)
      }
      const data={...body,id:randomUUID()}
      reservations.push(data)
      return makeJson(data,201)
    }
    if (table==='parking_payments' && req.method==='POST') {
      let data=attempts.find(a=>a.idempotency_key===body.idempotency_key)
      if (!data) {
        data={...body,id:randomUUID()}
        attempts.push(data)
      } else Object.assign(data,body)
      return makeJson(data,201)
    }
    if (table==='parking_payments' && req.method==='PATCH') {
      const matching=filtered(attempts,url)
      for (const a of matching) Object.assign(a,body)
      if (url.searchParams.has('select')) return makeJson(req.headers.get('accept')?.includes('vnd.pgrst.object+json') ? (matching[0]||null) : matching)
      return new Response(null,{status:204})
    }
    const data={users:profiles,parking_private_pix_pilot:pilotSlots,parking_lots:lots,parking_tariffs:tariffs,system_settings:settings,
      parking_reservations:reservations.map(r=>({...r,parking_lots:lots.find(x=>x.id===r.lot_id),
        users:profiles.find(x=>x.id===r.user_id)})),parking_payments:attempts.map(a=>({...a,parking_reservations:reservations.find(x=>x.id===a.reservation_id)})),
      parking_stays:stays,
      parking_withdrawals:withdrawals.map(w=>({...w,parking_reservations:reservations.find(r=>r.id===w.reservation_id)}))}

    if (req.method==='GET') {
      const rows=filtered(data[table]||[],url)
      return makeJson(req.headers.get('accept')?.includes('vnd.pgrst.object+json') ? (rows[0]||null) : rows)
    }
    return makeJson([])
  }

  let server
  const close=async ()=>{
    if (server) await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()))
    globalThis.fetch=nativeFetch
    for (const [k,v] of Object.entries(previous)) v===undefined ? delete process.env[k] : process.env[k]=v
  }
  try {
    const {default: app}=await import('../../packages/api/src/index.js')
    server=app.listen(0,'127.0.0.1')
    await once(server,'listening')
    const base='http://127.0.0.1:'+server.address().port
    const request=(path,{actor,bearer,method='GET',body}={})=>nativeFetch(base+path,{
      method, headers:{...(actor||bearer ? {authorization:'Bearer '+(bearer??apiToken(actor))} : {}),'content-type':'application/json'},
      ...(body===undefined?{}:{body:JSON.stringify(body)}),
    })
    const pay=(id,actor='customer')=>request('/api/parking/reservations/'+id+'/pay',
      {actor,method:'POST',body:{card_token:fakeCard,parcelas:1,idempotency_key:'fixture-payment-'+id}})
    const replay=events=>request('/api/internal/dot-operator/replay',
      {bearer:shadowToken,method:'POST',body:{mode:'fixtures',events}})
    return {request,pay,replay,close,apiToken,gateway,pixGateway,rejectedNetwork,mockReceiverCalls,notices,reservations,attempts,stays,withdrawals,pilotSlots}
  } catch (error) { await close(); throw error }
}

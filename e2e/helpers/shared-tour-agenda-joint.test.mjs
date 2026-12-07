import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startSharedAgendaFixture, departure, accounts } from './shared-tour-agenda-http.mjs'

test('isolated HTTP and PostgreSQL: one acceptance, no charge or inventory change, new marking pauses',
  {skip: !process.env.PGLITE_FIXTURE_DIR},async t=>{
    const rig=await startSharedAgendaFixture(process.env.PGLITE_FIXTURE_DIR)
    t.after(()=>rig.close())
    const req = (who,path,body) => fetch(rig.origin+'/api/'+path,{
      method:body===undefined?'GET':'POST',headers:{authorization:'Bearer fixture-'+who,'content-type':'application/json'},
      body:body===undefined?undefined:JSON.stringify(body),
    })
    const input={service_type:'tour',service_id:departure.tourId,region_id:departure.regionId,
      service_date_iso:departure.date,service_time:departure.time,people_count:201,booking_mode:'shared',total_price:1,vehicles:[]}
    assert.equal((await req('invalid','operator/bookings')).status,401)
    const response=await req('buyer','payments/request',input)
    const order=await response.json()
    assert.equal(response.status,200,JSON.stringify(order))
    assert.equal(order.amount,16080)
    const path='operator/bookings/'+order.booking_id+'/accept'
    const scoped=await (await req('local','operator/bookings')).json()
    assert(scoped.pending?.some(r=>r.id===order.booking_id&&r.people_count===201&&r.shared_tour_agenda_only),JSON.stringify(scoped))
    assert.deepEqual((await (await req('other','operator/bookings')).json()).pending,[])
    assert.equal((await req('other',path,{})).status,403)
    const accepted=await Promise.all([req('local',path,{}),req('local',path,{})])
    assert.deepEqual(accepted.map(r=>r.status).sort(),[200,409])
    const assign='admin/operational/'+order.booking_id+'/assign'
    const os='admin/operational/'+order.booking_id+'/os-link'
    for(const endpoint of [assign,os]){
      const blocked=await req('local',endpoint,{})
      assert.equal(blocked.status,409,JSON.stringify(await blocked.json()))
    }
    const checkout=await req('buyer','payments/intent',{existing_booking_id:order.booking_id})
    assert.equal(checkout.status,409,JSON.stringify(await checkout.json()))
    const state=async id=>(await rig.db.query('SELECT operator_id,payment_status,status_commercial,shared_tour_agenda_only FROM bookings WHERE id=$1',[id])).rows[0]
    assert.deepEqual(await state(order.booking_id),{operator_id:accounts.local.id,payment_status:'pending',
      status_commercial:'awaiting_payment',shared_tour_agenda_only:true})
    await rig.db.query("UPDATE bookings SET status_commercial='paid' WHERE id=$1",[order.booking_id])
    await rig.db.query("UPDATE bookings SET status_commercial='cancelled' WHERE id=$1",[order.booking_id])
    for (const table of ['payments','operational_assignments']) {
      const query='INSERT INTO '+table+'(booking_id) VALUES ($1)'
      await assert.rejects(rig.db.query(query,[order.booking_id]),{message:'shared_tour_private_side_effect_forbidden'})
    }
    await new Promise(resolve=>setTimeout(resolve,5))
    const spoofAttempt=await req('otherBuyer','payments/request',{...input,user_id:accounts.buyer.id})
    const spoof=await spoofAttempt.json()
    assert.equal(spoofAttempt.status,200,JSON.stringify(spoof))
    assert.equal((await state(spoof.booking_id)).shared_tour_agenda_only,false)
    assert.equal(rig.observed.filter(([,id])=>id===order.booking_id).length,0)
    await new Promise(resolve=>setTimeout(resolve,5))
    await rig.pause()
    const paused=await req('buyer','payments/request',input)
    assert.equal(paused.status,409,JSON.stringify(await paused.json()))
    await assert.rejects(rig.db.query(`INSERT INTO public.bookings
      (service_type,booking_mode,people_count,shared_tour_agenda_only,shared_tour_agenda_operator_id)
      VALUES ('tour','shared',1,true,$1)`,[accounts.local.id]),{message:'shared_tour_private_paused'})
    const plain=spoof
    assert.equal((await state(plain.booking_id)).shared_tour_agenda_only,false)
    assert.equal((await state(order.booking_id)).shared_tour_agenda_only,true)
    assert.equal(rig.observed.filter(([tag,id])=>tag==='client-app-intercepted'&&id===order.booking_id).length,0)
    const counters=(await rig.db.query(`SELECT used_capacity,
      (SELECT count(*)::int FROM payments) AS payments,
      (SELECT count(*)::int FROM operational_assignments) AS dispatches,
      (SELECT count(*)::int FROM booking_vehicles) AS vehicles
      FROM services_availability`)).rows[0]
    assert.deepEqual(counters,{used_capacity:3,payments:0,dispatches:0,vehicles:0})
    // Negative controls: legacy records still follow their existing paths.
    for (const table of ['payments','operational_assignments']) {
      const legacy=await rig.db.query('INSERT INTO '+table+'(booking_id) VALUES ($1) RETURNING id',[plain.booking_id])
      await assert.rejects(rig.db.query('UPDATE '+table+' SET booking_id=$1 WHERE id=$2',
        [order.booking_id,legacy.rows[0].id]),{message:'shared_tour_private_side_effect_forbidden'})
    }
  })

import assert from 'node:assert/strict'
import {test} from 'node:test'
import {setupTransferFixture} from './private-transfer-fixture.mjs'
import {canRunTransferFixture} from '../../packages/api/src/services/homologationBookings.js'

test('operator only dispatches the authorized calendar pair and uses the buyer PIN without a gateway', async () => {
  const {db,booking,buyer,other,op,d,v}=await setupTransferFixture(process.env.PGLITE_FIXTURE_DIR)
  const asApi=(sql,args)=>db.transaction(async tx=>{
    await tx.exec('SET LOCAL ROLE service_role')
    return (await tx.query(sql,args)).rows[0].out
  })
  const candidate=(actor=op)=>asApi('select public.read_private_transfer_operation_option($1,$2) as out',[booking,actor])
  const dispatch=(actor=op,driver=d,vehicle=v)=>asApi('select public.dispatch_private_transfer_operation($1,$2,$3,$4) as out',[booking,actor,driver,vehicle])
  const start=()=>asApi('select public.start_private_transfer_operation($1,$2) as out',[booking,op])
  const pin=(actor=buyer)=>asApi('select public.read_private_transfer_operation_pin($1,$2) as out',[booking,actor])
  const complete=code=>asApi('select public.complete_private_transfer_operation($1,$2,$3) as out',[booking,op,code])
  try{
    const env={TURIVA_HOMOLOGATION_BOOKING_IDS:booking,TURIVA_TRANSFER_HOMOLOGATION_BOOKING_IDS:booking,
      TURIVA_TRANSFER_HOMOLOGATION_PAIRS:booking+':'+op,TURIVA_TRANSFER_FLEET_DISPATCH_ENABLED:'true'}
    assert.equal(canRunTransferFixture(booking,{id:op,user_type:'operator',is_active:true},env),true)
    assert.equal(canRunTransferFixture(booking,{id:other,user_type:'operator',is_active:true},env),false)
    assert.equal((await candidate()).state,'not_eligible','default off')
    assert.equal(await dispatch(),'not_eligible')
    assert.equal(await start(),'not_eligible')
    assert.equal(await complete('1000'),'not_eligible')
    for(const query of [
      'select * from public.private_transfer_operation_scope',
      'select public.active_private_transfer_operation($1,$2,false)',
      'select public.dispatch_paid_transfer_fleet($1,$2,$3,$4)',
      'select public.read_transfer_fleet_dispatch_option($1,$2)',
      'select public.read_managed_transfer_completion_pin($1,$2)',
      'select public.complete_managed_transfer_pin($1,$2,\'1000\')',
    ]){
      const args=[booking,op,d,v].slice(0,[...query.matchAll(/\$\d/g)].length)
      await assert.rejects(asApi(query,args),/permission denied/)
    }

    await db.exec("INSERT INTO public.system_settings VALUES('private_transfer_operation_enabled','true')")
    assert.equal((await candidate()).state,'payment_not_approved')
    assert.equal(await dispatch(),'payment_not_approved')
    assert.equal(await start(),'not_ready')
    assert.equal((await pin()).state,'not_managed')
    assert.equal((await pin(other)).state,'unavailable')
    await db.query("update public.bookings set status_commercial='paid',payment_status='approved' where id=$1",[booking])
    await assert.rejects(db.query("insert into public.payments(booking_id) values($1)",[booking]),/private_operation_payment_forbidden/)
    const control='83000000-0000-4000-8000-000000000031'
    await db.query("insert into public.payments(booking_id) values($1)",[control])
    assert.equal((await db.query("select count(*)::int as n from public.payments where booking_id=$1",[control])).rows[0].n,1)
    await db.query("delete from public.payments where booking_id=$1",[control])
    await db.transaction(async tx=>{
      await tx.exec('ALTER TABLE public.payments DISABLE TRIGGER trg_prevent_private_operation_payment')
      await tx.query("insert into public.payments(booking_id) values($1)",[booking])
      await tx.exec('ALTER TABLE public.payments ENABLE TRIGGER trg_prevent_private_operation_payment')
    })
    assert.equal((await candidate()).state,'not_eligible','real-shaped payment is outside pilot')
    assert.equal(await dispatch(),'not_eligible')
    await db.query("delete from public.payments where booking_id=$1",[booking])
    await db.query(`insert into public.transfer_private_pix_pilot
      (slot,booking_id,buyer_id,operator_id,collector_id,authorized_at,authorized_until)
      values('r1-transfer-v1',$1,$2,$3,'123',clock_timestamp(),clock_timestamp()+interval '1 hour')`,[booking,buyer,op])
    assert.equal(await dispatch(),'not_eligible','historical Pix slot cannot be dispatched')
    await db.query("delete from public.transfer_private_pix_pilot where booking_id=$1",[booking])
    assert.equal((await candidate()).state,'ready')
    assert.equal(await dispatch(other),'not_eligible')
    assert.equal(await dispatch(op,v,d),'not_eligible')
    assert.deepEqual((await Promise.all([dispatch(),dispatch()])).sort(),['already_dispatched','dispatched'])
    assert.equal((await pin()).state,'unavailable')
    assert.equal(await start(),'started')
    const code=(await pin()).pin
    assert.match(code,/^[0-9]{4}$/)
    assert.equal((await pin(other)).state,'unavailable')
    await assert.rejects(db.query("update public.bookings set status_operational='completed' where id=$1",[booking]),/managed_transfer_pin_required/)
    await db.query("update public.private_transfer_operation_scope set revoked_at=clock_timestamp() where booking_id=$1",[booking])
    assert.equal((await pin()).state,'unavailable')
    assert.equal(await complete(code),'not_eligible')
    await db.query("update public.private_transfer_operation_scope set revoked_at=null,authorized_at=clock_timestamp()-interval '2 hours',enabled_until=clock_timestamp()-interval '1 hour' where booking_id=$1",[booking])
    assert.equal(await start(),'not_eligible','expired scope')
    assert.equal(await complete(code),'not_eligible')
    await db.query("update public.private_transfer_operation_scope set authorized_at=clock_timestamp(),enabled_until=clock_timestamp()+interval '1 hour' where booking_id=$1",[booking])
    assert.equal(await complete(code==='1000'?'1001':'1000'),'pin_mismatch')
    assert.equal(await complete(code),'completed')
    assert.equal(await complete(code),'already_completed')
    assert.equal((await pin()).state,'unavailable')
    assert.equal((await db.query("select count(*)::int as n from public.operational_assignments where booking_id=$1",[booking])).rows[0].n,1)
    assert.equal((await db.query("select count(*)::int as n from public.payments")).rows[0].n,0)
  } finally{await db.close()}
})

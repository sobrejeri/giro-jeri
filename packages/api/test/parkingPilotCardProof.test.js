import test from 'node:test'
import assert from 'node:assert/strict'
import { readPrivateParkingCardProof } from '../src/services/parking/pilotCardProof.js'

const args = {
  apiKey: 'sk_live_fixture_without_access',
  orderId: 'or_fixture01',
  expectedCode: 'TURIVA-CARD-PILOT-001122334455',
  expectedRecipient: 're_turivafixture',
  authorizedAfter: '2026-12-04T00:00:00.000Z',
}
const create = () => ({
  order: { id: args.orderId, code: args.expectedCode, currency:'BRL', amount: 100, status:'paid',
    created_at:'2026-12-05T00:00:00.000Z', charges: [{ id:'ch_fixture01', payment_method:'credit_card',
      amount:100, paid_amount:100, currency:'BRL', status:'paid', last_transaction:{installments:1, card:{private:'do-not-return'}} }] },
  payables: { data:[{ charge_id:'ch_fixture01', recipient_id:args.expectedRecipient, type:'credit', amount:100, status:'waiting_funds' }] },
})
const scenario = (change=()=>{}, override={}) => {
  const s=create(), calls=[]
  change(s)
  const read = readPrivateParkingCardProof({...args,...override}, async (url, opts) => {
    calls.push([url,opts])
    return { ok: true, json: async () => url.includes('/orders/') ? s.order : s.payables }
  })
  return { read,calls }
}
test('credit proof stays read-only, counts gross, exposes neither token nor any card details', async () => {
  const { read,calls }=scenario()
  assert.deepEqual(await read,{ state:'verified',grossCents:100,installments:1,receivableStatus:'waiting_funds' })
  assert.equal(calls.length,2)
  for (const [raw,opts] of calls) {
    assert.equal(new URL(raw).hostname,'api.pagar.me')
    assert.equal(opts.method,'GET')
    assert.equal(opts.redirect,'error')
    assert.equal(opts.body,undefined)
  }
  assert.equal(new URL(calls[1][0]).searchParams.get('charge_id'),'ch_fixture01')
  assert.equal(new URL(calls[1][0]).searchParams.get('recipient_id'),null)
})
for (const [name,change,n] of [
  ['wrong order', s=>s.order.id='or_other001',1],
  ['wrong reference', s=>s.order.code='wrong',1],
  ['outside authorization', s=>s.order.created_at='2026-12-03T23:00:00Z',1],
  ['wrong total', s=>s.order.amount=1000,1],
  ['partial capture', s=>s.order.charges[0].paid_amount=80,1],
  ['wrong currency', s=>s.order.charges[0].currency='USD',1],
  ['different method', s=>s.order.charges[0].payment_method='pix',1],
  ['extra charge', s=>s.order.charges.push({...s.order.charges[0]}),1],
  ['installments', s=>s.order.charges[0].last_transaction.installments=2,1],
  ['wrong recipient', s=>s.payables.data[0].recipient_id='re_otherpaid',2],
  ['wrong charge payable', s=>s.payables.data[0].charge_id='ch_otherpaid',2],
  ['reversal', s=>s.payables.data[0].type='chargeback',2],
  ['split', s=>s.payables.data.push({...s.payables.data[0],recipient_id:'re_otherpaid'}),2],
  ['more pages', s=>s.payables.paging={next_cursor:'another-page'},2],
]) test('fails closed: '+name,async()=>{
  const { read,calls }=scenario(change)
  assert.deepEqual(await read,{state:'manual_review'})
  assert.equal(calls.length,n)
})
test('an eventual payable and an unapproved payment are both pending, not approved', async()=>{
  let h=scenario(s=>s.payables.data=[])
  assert.deepEqual(await h.read,{state:'awaiting_receivable'})
  h=scenario(s=>{s.order.status='pending';s.order.charges[0].status='pending'})
  assert.deepEqual(await h.read,{state:'awaiting_payment'})
  assert.equal(h.calls.length,1)
})
test('rejects sandbox and malformed order before network; provider error is sanitized',async()=>{
  for (const override of [{apiKey:'sk_test_000000000000000'},{orderId:'or_/../orders'},{expectedCode:'regular-booking'}]){
    const { read,calls }=scenario(()=>{},override)
    assert.deepEqual(await read,{state:'not_configured'})
    assert.equal(calls.length,0)
  }
  const r=await readPrivateParkingCardProof(args,async()=>{throw Error('do-not-expose')})
  assert.deepEqual(r,{state:'provider_unavailable'})
})

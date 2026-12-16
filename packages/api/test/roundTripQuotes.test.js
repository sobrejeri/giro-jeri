import test from 'node:test'
import assert from 'node:assert/strict'
import { readRoundTripQuote, tryGroupedQuoteNotification } from '../src/services/roundTripQuotes.js'

const base = { route_id:'catalog', service_date:'2030-01-05',service_time:'10:30' }
const returnTrip = { volta_data:'2030-01-05', volta_hora:'10:31', chave_grupo:'10000000-0000-4000-8000-000000000001' }
test('round trip is opt-in, catalog selection and all three fields are mandatory', () => {
  assert.equal(readRoundTripQuote(base), null)
  assert.equal(readRoundTripQuote({ ...base, special_notes:'ida e volta (texto legado)' }),null)
  for (const patch of [{volta_data:returnTrip.volta_data}, { ...returnTrip, route_id:null },
    { ...returnTrip, volta_data:'2030-02-30' }, { ...returnTrip, volta_hora:'25:00' },
    { ...returnTrip, volta_hora:'10:30' }, { ...returnTrip, volta_data:'2030-01-04' },
    { ...returnTrip, chave_grupo:'abc' }]) {
    assert.ok(readRoundTripQuote({...base,...patch}).error)
  }
  assert.deepEqual(readRoundTripQuote({...base,...returnTrip}),returnTrip)
})
test('only the newly inserted group may trigger one send and failure is not retried', async () => {
  const sent = []; let errors=0
  const mock = async value => { sent.push(value); throw Error('simulated') }
  const payload = { ida:'ida', volta:'volta' }
  await Promise.all([
    tryGroupedQuoteNotification({novo:true},payload,mock,()=>errors++),
    tryGroupedQuoteNotification({novo:false},payload,mock,()=>errors++),
    tryGroupedQuoteNotification({novo:false},payload,mock,()=>errors++),
  ])
  assert.deepEqual(sent,[payload]); assert.equal(errors,1)
})

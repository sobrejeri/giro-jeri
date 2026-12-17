import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pilotoEstacionamentoNoHistorico, reservasEstacionamentoDaAba } from '../../turista/src/lib/estacionamentoPilotoHistorico.mjs'

const piloto = Object.freeze({
  id:'87b0f706-354a-4b4b-a768-2da56d60ddd9', code:'PKPILOTOR1',
  status:'confirmed', payment_status:'paid', end_at:'2026-12-09T00:30:22Z',
})
const outra = Object.freeze({ ...piloto, id:'outra-reserva', code:'OUTRA-RESERVA' })
const agora = Date.parse('2026-12-17T00:00:00Z')

test('só o piloto vencido sai de Ativas e aparece em Todas sem mudar pagamento', () => {
  assert.equal(pilotoEstacionamentoNoHistorico(piloto, agora), true)
  assert.deepEqual(reservasEstacionamentoDaAba([piloto, outra], 'ativos', agora), [outra])
  assert.deepEqual(reservasEstacionamentoDaAba([piloto, outra], 'todos', agora), [piloto, outra])
  assert.deepEqual(reservasEstacionamentoDaAba([piloto, outra], 'cancelados', agora), [])
  assert.equal(piloto.status,'confirmed')
  assert.equal(piloto.payment_status,'paid')
})
test('não arquiva outras reservas, registro sem data válida ou com nova estadia ativa', () => {
  for (const r of [outra, {...piloto, id:'outro'}, {...piloto, code:'outro'}, {...piloto,end_at:''},
    {...piloto,end_at:'2026-12-18T00:00:00Z'}, {...piloto,payment_status:'pending'}]) {
    assert.equal(pilotoEstacionamentoNoHistorico(r, agora), false)
  }
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { prepararParcelamentoEstacionamento } from '../src/services/parcelas.js'
import { tabelaDeParcelas, totalComJuros } from '../../turista/src/lib/parcelamento.js'

test('estacionamento respeita o limite de 2x configurado pelo administrador', () => {
  const cfg = { payment_max_installments: '2' }
  assert.equal(prepararParcelamentoEstacionamento(100, 1, cfg).total, 100)
  assert.equal(prepararParcelamentoEstacionamento(100, 2, cfg).total, 103.06)
  for (const n of [0, -1, 1.5, 3, 12, '2']) {
    assert.throws(() => prepararParcelamentoEstacionamento(100, n, cfg), { status: 422 })
  }
})
test('configuração inválida interrompe o fluxo em vez de cobrar com limite incorreto', () => {
  for (const n of ['0', '13', '2.5', 'inválido']) {
    assert.throws(() => prepararParcelamentoEstacionamento(100, 1, { payment_max_installments: n }), { status: 503 })
  }
})
test('tela e servidor calculam os mesmos centavos na diária e na diferença da extensão', () => {
  for (const raw of [null, '{"2":2.75}']) {
    for (const base of [1, 19.99, 100, 135.87]) {
      for (const n of [1, 2]) {
        const { parcelas, ...server } = prepararParcelamentoEstacionamento(base, n, {
          payment_max_installments: '2', payment_installment_fees: raw,
        })
        assert.equal(parcelas, n)
        assert.deepEqual(server, totalComJuros(base, n, tabelaDeParcelas(raw)))
      }
    }
  }
})
test('diária e extensão validam antes de registrar a tentativa ou chamar o adquirente', () => {
  const src = readFileSync(new URL('../src/services/parking/payments.js', import.meta.url), 'utf8')
  for (const func of ['cobrarCartaoEConfirmar', 'cobrarExtensaoEAplicar']) {
    const start = src.indexOf(`export async function ${func}(`)
    assert.ok(start !== -1)
    const stops = ['prepararParcelamentoEstacionamento(', 'await registrarTentativa(', 'await criarCobrancaCartao(']
      .map(x => src.indexOf(x, start))
    assert.ok(start < stops[0] && stops[0] < stops[1] && stops[1] < stops[2])
  }
})

// Despacho manual com repasse exige os dados financeiros.
// Saldo pago diretamente ao motorista dispensa esses dados.
import { saldoDireto } from '../../operador/src/lib/saldoDireto.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

// A validação e o formulário de despacho vivem no componente compartilhado
// DespacharModal, usado pelas telas Despacho e Operações (Dashboard).
const fonte = fs.readFileSync(
  new URL('../../operador/src/components/DespacharModal.jsx', import.meta.url), 'utf8')

const i = fonte.indexOf('function podeDespachar')
assert.notEqual(i, -1, 'a validação centralizada precisa existir')
const fn = fonte.slice(i, fonte.indexOf('\n}', i) + 2)

test('mantém a validação de identificação e repasse no fluxo comum', () => {
  for (const campo of ['real_vehicle_text', 'driver_name', 'driver_phone',
                       'driver_document', 'driver_pix_key', 'driver_pix_key_type']) {
    assert.match(fn, new RegExp(`f\\.${campo}\\.trim\\(\\)`), `${campo} tem de ser obrigatório`)
  }
})

test('observações NÃO é exigida', () => {
  assert.ok(!/dispatch_notes/.test(fn), 'observações são opcionais')
})

test('botão e submit usam a MESMA regra', () => {
  assert.match(fonte, /if \(!podeDespachar\(form, direto\)\) return/, 'o submit recusa pela mesma regra')
  assert.match(fonte, /const canDispatch = podeDespachar\(form, direto\)/, 'o botão desabilita pela mesma regra')
})

test('o texto não promete mais que o repasse é opcional', () => {
  const i2 = fonte.indexOf('Dados para o repasse')
  const bloco = fonte.slice(i2, i2 + 400)
  assert.ok(!/Opcional/.test(bloco), 'não pode dizer "Opcional" num campo agora obrigatório')
  assert.match(bloco, /Obrigatório/)
})

test('somente motorista com sinal e sem repasse definido recebe o saldo direto', () => {
  const booking = {payment_model:'deposit', operational_assignments:[{executor_role:'driver'}]}
  assert.equal(saldoDireto(booking), true)
  for (const role of ['guide','pilot']) assert.equal(saldoDireto(booking,role), false)
  assert.equal(saldoDireto({...booking,private_fleet_dispatch:true}), false)
  assert.equal(saldoDireto({...booking,payment_model:'full'}), false)
  assert.equal(saldoDireto({...booking,payment_model:undefined}), false)
  assert.equal(saldoDireto({...booking,operational_assignments:[{executor_role:'driver',driver_payout_amount:'12.00'}]}), false)
})

// "Até N por veículo" nos translados (28/12/2026): o número vem dos veículos que
// fazem a rota. Antes era "Até 4" em todas, mesmo com van de 8 lugares.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { capacidadeDasRotas, maiorCapacidade } from '../src/services/capacidadeRotas.js'

const veiculos = [
  { id: 'buggy', modal: 'terrestre', seat_capacity: 4 }, { id: 'jardineira', modal: 'terrestre', seat_capacity: 12 },
  { id: 'restrito', modal: 'terrestre', seat_capacity: 30, requires_opt_in: true },
  { id: 'heli', modal: 'aereo', seat_capacity: 3, requires_opt_in: true }, { id: 'van', modal: 'terrestre', seat_capacity: 8, owner_operator_id: 'ag' },
]
const meios = new Map([['t', 'terrestre'], ['a', 'aereo']])
const regra = (service_id, vehicle_id, base_price = 100) => ({ service_id, vehicle_id, base_price })
const de = (rota, extra = {}) => maiorCapacidade([{ id: 'r', transfer_id: 't', ...rota }], { veiculos, meios, regras: [], ...extra }).get('r')

test('com preço por veículo, vale o maior deles', () => {
  assert.equal(de({ owner_operator_id: 'ag' }, { regras: [regra('r', 'van'), regra('r', 'buggy')] }), 8)
  assert.equal(de({}, { regras: [regra('r', 'buggy'), regra('r', 'heli')] }), 4, 'veículo de outro meio não conta')
  assert.equal(de({}, { regras: [regra('outra', 'van'), regra('r', 'buggy')] }), 4)
})

test('sem preço por veículo, vale a frota da Turiva do mesmo meio', () => {
  assert.equal(de({}), 12)
  assert.equal(de({ transfer_id: 'a' }), 3)
  assert.equal(de({ owner_operator_id: 'ag' }), undefined, 'rota de agência sem veículo fica sem número')
})

test('na loja, veículo que a agência não usa não entra na conta', () => {
  assert.equal(de({}, { fora: ['jardineira'] }), 4)
  assert.equal(de({}, { fora: ['jardineira', 'buggy'] }), undefined)
})

test('falha na leitura não inventa número nem derruba a lista', async () => {
  const consulta = { select: () => consulta, eq: () => consulta, in: () => consulta, then: (f) => f({ data: null, error: { message: 'fora do ar' } }) }
  assert.equal((await capacidadeDasRotas([{ id: 'r' }], { db: { from: () => consulta } })).size, 0)
})

test('nenhum texto fixo de capacidade nas telas', () => {
  const tela = readFileSync(new URL('../../turista/src/pages/Transfers.jsx', import.meta.url), 'utf8')
  assert.doesNotMatch(tela, /upTo4|até 3 pax/)
  assert.equal(tela.match(/route\.max_pessoas > 0/g).length, 3)
  for (const l of ['pt', 'en', 'es']) {
    const t = JSON.parse(readFileSync(new URL(`../../turista/src/i18n/locales/${l}.json`, import.meta.url), 'utf8')).transfersPg
    assert.match(t.upToVehicle, /\{\{n\}\}/); assert.match(t.upToFlight, /\{\{n\}\}/)
  }
})

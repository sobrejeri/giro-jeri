import test from 'node:test'
import assert from 'node:assert/strict'
import { resolverSinalExterno as resolve } from '../src/lib/sinalExterno.js'

const values = { total: 667, sinal: 100, saldo: 567 }
const query = (estado, fields) => ({ isSuccess: true, data: { estado, ...fields } })

test('only explicit unavailable allows the internal checkout', () => {
  assert.equal(resolve(query('indisponivel')), 'interno')
  assert.equal(resolve({}), 'consultando')
  assert.equal(resolve({ ...query('indisponivel'), isError: true }), 'erro')
  assert.equal(resolve(query('outro')), 'erro')
})

test('external state and cent split come from the server', () => {
  assert.equal(resolve(query('pendente', values)), 'pendente')
  assert.equal(resolve(query('confirmado', values)), 'confirmado')
  assert.equal(resolve(query('pendente')), 'erro')
  assert.equal(resolve(query('confirmado', { ...values, saldo: 555 })), 'erro')
})

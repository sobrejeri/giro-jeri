import test from 'node:test'
import assert from 'node:assert/strict'
import { agenciasCriadoras, filtrarPorAgencia, SEM_AGENCIA } from '../../admin/src/lib/filtroServicosAgencias.js'

const agenciaA = { id: 'a-111111', full_name: 'Z Agência' }
const agenciaB = { id: 'b-222222', full_name: 'A Agência' }
const servico = (id, agency, status) => ({ id, agency, status })
const pendentes = [servico('p1', agenciaA, 'pending'), servico('p2', agenciaB, 'pending')]
const aprovados = [servico('a1', agenciaA, 'approved'), servico('a2', agenciaA, 'approved'), servico('a3', null, 'approved')]
const recusados = [servico('r1', agenciaB, 'rejected')]

test('opções consolidadas nas três abas, únicas e ordenadas', () => {
  const opcoes = agenciasCriadoras([...pendentes, ...aprovados, ...recusados])
  assert.deepEqual(opcoes.map(x => x.id), [agenciaB.id, SEM_AGENCIA, agenciaA.id])
})

test('filtra pela agência exata e mantém a seleção mesmo se a aba não tiver resultados', () => {
  assert.deepEqual(filtrarPorAgencia(pendentes, agenciaA.id).map(x => x.id), ['p1'])
  assert.deepEqual(filtrarPorAgencia(aprovados, agenciaA.id).map(x => x.id), ['a1', 'a2'])
  assert.deepEqual(filtrarPorAgencia(recusados, agenciaA.id), [])
  assert.equal(filtrarPorAgencia(aprovados, ''), aprovados)
  assert.deepEqual(filtrarPorAgencia(aprovados, SEM_AGENCIA).map(x => x.id), ['a3'])
  assert.equal(aprovados.length, 3)
})

test('agências homônimas permanecem distintas e recebem rótulos diferentes', () => {
  const duplicada = { id: 'c-333333', full_name: agenciaA.full_name }
  const lista = [servico('x', agenciaA, 'approved'), servico('y', duplicada, 'approved')]
  const opcoes = agenciasCriadoras(lista)
  assert.equal(opcoes.length, 2)
  assert.notEqual(opcoes[0].rotulo, opcoes[1].rotulo)
  assert.deepEqual(filtrarPorAgencia(lista, duplicada.id).map(x => x.id), ['y'])
})

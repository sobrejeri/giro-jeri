// Do "Meu catálogo" até a compra: o que foi recusado volta para a fila, o preço
// "a partir de" é de um veículo de verdade e o horário já sai dentro da janela.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { revisao, semVeiculo } from '../src/routes/agencyCatalog.js'
import { menoresPrecos } from '../src/services/menorPreco.js'
import { dentroDaJanela, primeiroHorario } from '../../turista/src/lib/antecedencia.js'
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')

test('recusado volta para a aprovação até com mudança só de preço', () => {
  const volta = { approval_status: 'pending', approval_note: null, is_active: false }
  assert.deepEqual(revisao({ approval_status: 'rejected', name: 'A' }, { name: 'A', default_price: 90 }, ['name']), volta)
  assert.deepEqual(revisao({ approval_status: 'approved', name: 'A' }, { name: 'A', default_price: 90 }, ['name']), {}, 'aprovado: preço vale na hora')
  assert.deepEqual(revisao({ approval_status: 'approved', name: 'A' }, { name: 'B' }, ['name']), volta)
})
test('serviço só com veículo fora do ar é avisado', () => {
  assert.equal(semVeiculo([{ id: 'a' }, { id: 'b' }], new Set(['b'])), false)
  assert.equal(semVeiculo([{ id: 'a' }], new Set(['b'])), true); assert.equal(semVeiculo([], new Set(['b'])), true)
})

// banco mínimo: aplica os filtros, inclusive os do veículo (`vehicles.x`)
const banco = (linhas, { semColuna } = {}) => ({ from: () => { let l = linhas, falhou = false
  const le = (x, k) => k.split('.').reduce((o, p) => o?.[p], x)
  const q = { select: (c) => { falhou = !!semColuna && c.includes(semColuna); return q }, eq: (k, v) => { l = l.filter((x) => le(x, k) === v); return q }, in: (k, v) => { l = l.filter((x) => v.includes(x[k])); return q },
    then: (ok, no) => Promise.resolve(falhou ? { data: null, error: { code: '42703' } } : { data: l, error: null }).then(ok, no) }
  return q } })
const carro = (x) => ({ is_active: true, is_tour_allowed: true, is_transfer_allowed: true, is_transport: true, ...x })
const regra = (service_id, base_price, v, service_type = 'tour') => ({ service_type, service_id, base_price, is_active: true, vehicles: carro(v) })

test('"a partir de": ignora serviço opcional, veículo desligado e preço zerado', async () => {
  const db = banco([regra('p', 150, { is_transport: false }), regra('p', 280, { is_active: false }), regra('p', 0), regra('p', 350), regra('p', 300), regra('so', 90, { is_transport: false }), regra('p', 10, {}, 'transfer')])
  assert.deepEqual([...await menoresPrecos('tour', ['p', 'so'], db)], [['p', 300]]); assert.equal((await menoresPrecos('tour', [], db)).size, 0)
  assert.equal((await menoresPrecos('tour', ['p'], banco([regra('p', 300)], { semColuna: 'is_transport' }))).get('p'), 300, 'sem a coluna, a lista não perde o preço')
  await assert.rejects(menoresPrecos('tour', ['p'], { from: () => { const q = { select: () => q, eq: () => q, in: () => q, then: (ok) => ok({ data: null, error: { code: 'X' } }) }; return q } }))
})
test('horário inicial já dentro da janela de saída', () => {
  const em = (h, m = 0) => new Date(2026, 11, 28, h, m), r = (...a) => { const x = primeiroHorario(...a); return `${x.dia.getDate()} ${x.hora}` }
  assert.equal(r(em(9, 10), '15:00:00', '17:00:00'), '28 15:00'); assert.equal(r(em(15, 40), '15:00', '17:00'), '28 16:00')
  assert.equal(r(em(17, 5), '15:00', '17:00'), '29 15:00', 'passou da hora: abre no dia seguinte')
  assert.equal(r(em(9, 10), null, null), '28 09:30'); assert.equal(r(em(23, 50), null, null), '29 00:00')
  assert.equal(r(em(9), '15:10', '15:20'), '29 15:10', 'janela menor que meia hora ainda tem horário')
  assert.equal(dentroDaJanela('14:30', '15:00:00', '17:00:00'), false); assert.equal(dentroDaJanela('17:00', '15:00:00', '17:00:00'), true); assert.equal(dentroDaJanela('03:00', null, null), true)
})
test('o admin não publica serviço sem veículo, e a rota da agência não cai na frota comum', () => {
  const adm = ler('../src/routes/agencyServices.js'), rotas = ler('../src/routes/transfers.js')
  assert.match(adm, /const falta = aprovar \? await faltaVeiculo\(tipo, req\.params\.id\) : null;\s+if \(falta\) return res\.status\(409\)/)
  assert.ok(rotas.indexOf('if (rota.owner_operator_id) return res.json([])') > 0)
  assert.match(ler('../src/services/priceEngine.js'), /!rule \|\| rule\.vehicles\?\.is_active === false/)
})

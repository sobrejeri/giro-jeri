import test from 'node:test'
import assert from 'node:assert/strict'
import { buscarCidades, estadoInicial, findRegionByCity, lugaresAtendidos, municipioDe, municipioDoEndereco, nomeEstado, porEstado } from '../../turista/src/lib/cidadesAtendidas.js'

const r = (id, name, city, state, extra = {}) => ({ id, name, city, state, ...extra })
const regioes = [
  r('jeri', 'Jericoacoara', 'Jijoca de Jericoacoara', 'Ceará', { center_latitude: '-2.7956', center_longitude: '-40.5147' }),
  r('prea', 'Praia do Preá', 'Cruz', 'CE', { center_latitude: -2.8189, center_longitude: -40.4133 }),
  r('cruz', 'Cruz', 'Cruz', 'Ceará', { center_latitude: -2.9181, center_longitude: -40.176 }),
  r('jijoca', 'Jijoca de Jericoacoara', 'Jijoca de Jericoacoara', 'Ceará', { center_latitude: -2.8931, center_longitude: -40.4497 }),
  r('condeba', 'Conde', 'Conde', 'Bahia', { catalog_only: true }), r('condepb', 'Conde', 'Conde', 'Paraíba', { catalog_only: true }),
  r('camocim', 'Camocim', 'Camocim', 'Ceará', { catalog_only: true }), r('acarau', 'Acaraú', 'Acaraú', 'Ceará', { catalog_only: true }),
]
const ids = (l) => l.map((x) => x.id)

test('cidades por estado: sigla e nome juntos, ordem do Admin primeiro', () => {
  const g = porEstado(regioes)
  assert.deepEqual(g.map((x) => x.estado), ['Bahia', 'Ceará', 'Paraíba'])
  assert.deepEqual(ids(g[1].cidades), ['jeri', 'prea', 'cruz', 'jijoca', 'acarau', 'camocim'])
  assert.equal(porEstado([r('x', 'Sem estado', null, null), regioes[0]]).at(-1).estado, '')
  assert.equal(estadoInicial(null, regioes), 'Ceará')
  assert.equal(estadoInicial({ id: 'condepb' }, regioes), 'Paraíba')
  assert.equal(estadoInicial({ id: 'antiga' }, regioes), 'Ceará')
  assert.equal(estadoInicial(null, []), '')
  assert.equal(nomeEstado('ce'), 'Ceará'); assert.equal(nomeEstado('Brasil'), '')
  assert.equal(municipioDe(regioes[1]), 'Cruz'); assert.equal(municipioDe(regioes[2]), '')
})

test('busca só entre as cidades atendidas, sem acento, e o nome vem antes do município', () => {
  assert.deepEqual(ids(buscarCidades(regioes, 'cruz')), ['cruz', 'prea'])
  assert.deepEqual(ids(buscarCidades(regioes, 'prea')), ['prea'])
  assert.deepEqual(ids(buscarCidades(regioes, 'conde paraiba')), ['condepb'])
  assert.deepEqual(ids(buscarCidades(regioes, 'jericoacoara')), ['jeri', 'jijoca'])
  assert.deepEqual(buscarCidades(regioes, 'Fortaleza'), [])
  assert.deepEqual(buscarCidades(regioes, ' '), [])
})

test('GPS: no mesmo município vale a região mais perto', () => {
  assert.equal(findRegionByCity('Cruz', regioes, { estado: 'CE', lat: -2.917, lon: -40.18 }).id, 'cruz')
  assert.equal(findRegionByCity('Cruz', regioes, { estado: 'CE', lat: -2.82, lon: -40.41 }).id, 'prea')
  assert.equal(findRegionByCity('Jijoca de Jericoacoara', regioes, { estado: 'CE', lat: -2.795, lon: -40.514 }).id, 'jeri')
  assert.equal(findRegionByCity('Jijoca de Jericoacoara', regioes, { estado: 'CE', lat: -2.893, lon: -40.45 }).id, 'jijoca')
})

test('homônimo de outro estado não vira cidade atendida', () => {
  assert.equal(findRegionByCity('Conde', regioes, { estado: 'PB' }).id, 'condepb')
  assert.equal(findRegionByCity('Conde', regioes, { estado: 'BA' }).id, 'condeba')
  assert.equal(findRegionByCity('Cruz', regioes, { estado: 'RN' }), null)
  assert.equal(findRegionByCity('', regioes), null)
  // Sem estado nem GPS (loja da agência), segue como era: primeiro pelo município.
  assert.equal(findRegionByCity('Jijoca de Jericoacoara', regioes).id, 'jeri')
})

test('lugar do mapa leva à cidade atendida; o resto não aparece', () => {
  assert.deepEqual(municipioDoEndereco('Pousada X - Rua Y, 10 - Centro, Camocim - CE, 62400-000, Brasil'), { cidade: 'Camocim', estado: 'Ceará' })
  assert.deepEqual(municipioDoEndereco('Guriú, Camocim, CE, Brasil'), { cidade: 'Camocim', estado: 'Ceará' })
  assert.deepEqual(municipioDoEndereco('Fortaleza – CE'), { cidade: 'Fortaleza', estado: 'Ceará' })
  assert.equal(municipioDoEndereco('Rio Grande do Norte, Brasil'), null)
  const s = (place_id, main_text, display_name, mais = {}) => ({ place_id, main_text, display_name, ...mais })
  const l = lugaresAtendidos([
    s(1, 'Guriú', 'Guriú, Camocim - CE, Brasil'), s(2, 'Guriú', 'Guriú, Camocim - CE, Brasil'),
    s(3, 'Fortaleza', 'Fortaleza – CE', { city: 'Fortaleza' }), s(4, 'Camocim de São Félix', 'Camocim de São Félix - PE, Brasil'),
    s(5, 'Pousada', 'Pousada sem endereço', { city: 'Cruz', secondary_text: 'Ceará', lat: -2.82, lon: -40.41 }),
  ], regioes)
  assert.deepEqual(l.map((x) => [x.nome, x.regiao.id]), [['Guriú', 'camocim'], ['Pousada', 'prea']])
})

test('cidade sem serviço aparece à parte, e o estado sem nenhuma vai para o fim', () => {
  const vazias = [r('fort', 'Fortaleza', 'Fortaleza', 'Ceará'), r('arac', 'Aracati', 'Aracati', 'Ceará'), r('mace', 'Maceió', 'Maceió', 'Alagoas')]
  const g = porEstado(regioes, vazias)
  assert.deepEqual(g.map((x) => x.estado), ['Bahia', 'Ceará', 'Paraíba', 'Alagoas'])
  assert.deepEqual(ids(g[1].semServico), ['arac', 'fort'])
  assert.deepEqual([g[3].cidades.length, ids(g[3].semServico)], [0, ['mace']])
  // Cidade guardada sem serviço: abre no estado dela se lá houver onde escolher.
  assert.equal(estadoInicial({ id: 'fort' }, regioes, vazias), 'Ceará')
  assert.equal(estadoInicial({ id: 'mace' }, regioes, vazias), 'Ceará')
})

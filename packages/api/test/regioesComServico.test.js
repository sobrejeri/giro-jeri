import test from 'node:test'
import assert from 'node:assert/strict'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { regioesAtendidas, marcarSemServico } = await import('../src/services/regioesComServico.js')

const base = { passeiosVisiveis: new Set(), rotasVisiveis: new Set(), passeios: [], rotas: [], categorias: [], agencias: [], vagas: [] }
const lista = (mais) => [...regioesAtendidas({ ...base, ...mais }).atendidas].sort()

test('passeio da Turiva atende os municípios das categorias dele', () => {
  const agencias = [{ id: 'a', region_ids: ['jeri', 'cruz', 'fora'] }]
  const passeios = [{ id: 'p', region_id: 'jeri', category_id: 'c1', category_ids: ['c2'] }], categorias = [{ id: 'c1', region_ids: ['jeri'] }, { id: 'c2', region_ids: ['cruz'] }, { id: 'c3', region_ids: ['fora'] }]
  assert.deepEqual(lista({ passeiosVisiveis: new Set(['p']), passeios, categorias, agencias }), ['cruz', 'jeri'])
  assert.deepEqual(lista({ passeios, categorias, agencias }), [], 'fora da vitrine não conta')
})

test('serviço de agência só vale onde ela ainda atende', () => {
  const agencias = [{ id: 'a', region_ids: ['jeri', 'natal'] }]
  const passeios = [{ id: 'p', owner_operator_id: 'a', region_id: 'jeri', region_ids: ['cruz'], category_id: 'c1' }]
  assert.deepEqual(lista({ passeiosVisiveis: new Set(['p']), passeios, agencias, categorias: [{ id: 'c1', region_ids: ['prea'] }] }), ['jeri'])
  agencias.push({ id: 'b', region_ids: ['camocim', 'recife'] })
  const rotas = [{ id: 'r', owner_operator_id: 'a', transfers: { region_id: 'natal', region_ids: ['recife'] } }, { id: 't', transfers: { region_ids: ['camocim'] } }, { id: 'x', owner_operator_id: 'sumiu', transfers: { region_id: 'jeri' } }]
  assert.deepEqual(lista({ rotasVisiveis: new Set(['r', 't', 'x']), rotas, agencias }), ['camocim', 'natal'])
})

test('serviço da Turiva sem agência na cidade não abre a cidade', () => {
  const passeios = [{ id: 'p', region_id: 'jeri', category_id: 'c1' }], categorias = [{ id: 'c1', region_ids: ['jeri', 'camocim'] }]
  const rotas = [{ id: 't', transfers: { region_id: 'jeri', region_ids: ['prea'] } }]
  const tudo = { passeiosVisiveis: new Set(['p']), rotasVisiveis: new Set(['t']), passeios, categorias, rotas }
  assert.deepEqual(lista({ ...tudo, agencias: [{ id: 'a', region_ids: ['jeri'] }, { id: 'b' }] }), ['jeri'])
  assert.deepEqual(lista(tudo), [])
})

test('onde ninguém responde cotação, a cidade abre só com o valor fixo', () => {
  const agencias = [{ id: 'a', region_ids: ['jeri'] }, { id: 'essencial', region_ids: ['jeri', 'cruz', 'natal'] }]
  const passeios = [{ id: 'fixo', region_id: 'jeri', category_id: 'c1' }, { id: 'cotar', region_id: 'jeri', category_id: 'c2' }]
  const categorias = [{ id: 'c1', region_ids: ['jeri', 'cruz'] }, { id: 'c2', region_ids: ['jeri', 'natal'] }]
  const onde = regioesAtendidas({ ...base, passeiosVisiveis: new Set(['fixo', 'cotar']), passeios, categorias, agencias, vagas: [{ region_id: 'prea' }, { region_id: null }], semCotacao: ['essencial'], sobCotacao: new Set(['cotar']) })
  assert.deepEqual([...onde.atendidas].sort(), ['cruz', 'jeri', 'prea'], 'Natal só tem serviço sob cotação')
  assert.deepEqual(marcarSemServico(['jeri', 'cruz', 'prea'].map((id) => ({ id })), onde), [{ id: 'jeri' }, { id: 'cruz', sem_cotacao: true }, { id: 'prea', sem_cotacao: true }])
})

test('a cidade sem serviço vai só com o básico e marcada', () => {
  const regioes = [{ id: 'jeri', name: 'Jericoacoara', description: 'x' }, { id: 'fort', name: 'Fortaleza', city: 'Fortaleza', state: 'Ceará', catalog_only: true, center_latitude: -3.7, center_longitude: -38.5, description: 'interno' }]
  const [a, b] = marcarSemServico(regioes, { atendidas: new Set(['jeri']), comCotacao: new Set(['jeri']) })
  assert.equal(a, regioes[0])
  assert.deepEqual(b, { id: 'fort', name: 'Fortaleza', city: 'Fortaleza', state: 'Ceará', catalog_only: true, sem_servico: true, center_latitude: -3.7, center_longitude: -38.5 })
})

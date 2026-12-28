// Descubra e perfis (28/12/2026): a página da Turiva só com o que é dela, a
// etiqueta de cada publicação e os translados no perfil da agência.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ehEvento, legendaDoPost, localDoPost, postsDaTuriva } from '../../turista/src/lib/publicacao.js'
import { cidadeDaRota, rotasDoPerfil } from '../../turista/src/lib/perfilOperador.js'
import { cidadesDasAgencias } from '../src/services/cidadeDaAgencia.js'

const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
const t = (k) => ({ 'feedPg.promoLabel': 'Promoção', 'feedPg.eventLabel': 'Evento' })[k]

test('a página da Turiva não mistura publicações de agências', () => {
  const posts = [{ id: 1, author_type: 'admin' }, { id: 2, author_type: 'operator' }, { id: 3, author_type: null }, { id: 4 }]
  assert.deepEqual(postsDaTuriva(posts).map((p) => p.id), [1, 3, 4])
  assert.deepEqual(postsDaTuriva(undefined), [])
  const perfil = ler('../../turista/src/pages/PerfilPublico.jsx')
  assert.match(perfil, /const posts = postsDaTuriva\(/)
  assert.match(perfil, /<Stories soTuriva /)
})

test('só é evento o que tem data ou horário', () => {
  assert.equal(ehEvento({ kind: 'event' }), false)
  assert.equal(ehEvento({ kind: 'event', event_date: '2027-01-02' }), true)
  assert.equal(ehEvento({ kind: 'event', event_time: '20h' }), true)
  assert.equal(ehEvento({ kind: 'promo', event_date: '2027-01-02' }), false)
})

test('a etiqueta usa o lugar da publicação ou a cidade da agência, nunca uma cidade fixa', () => {
  assert.equal(legendaDoPost({ kind: 'event', author_type: 'admin' }, t), '')
  assert.equal(legendaDoPost({ kind: 'event', event_date: '2027-01-02', location: 'Preá' }, t), 'Evento · Preá')
  assert.equal(legendaDoPost({ kind: 'promo', author_type: 'operator', author_city: 'Salvador' }, t), 'Promoção · Salvador')
  assert.equal(legendaDoPost({ kind: 'event', author_type: 'operator', author_city: 'Salvador' }, t), 'Salvador')
  assert.equal(localDoPost({ author_type: 'operator', author_city: 'Salvador', location: 'Praia do Forte' }), 'Praia do Forte')
  assert.doesNotMatch(ler('../../turista/src/pages/Feed.jsx'), /post\.location \|\| 'Jericoacoara'/)
})

test('translados do perfil: os que a agência faz e que estão à venda', () => {
  const rotas = rotasDoPerfil([{ id: 'a', regioes: ['ssa'] }, { id: 'fora' }], [{ id: 'a', default_price: 100 }, { id: 'b' }])
  assert.deepEqual(rotas, [{ id: 'a', default_price: 100, regioes: ['ssa'] }])
  assert.deepEqual(rotasDoPerfil(undefined, [{ id: 'a' }]), [])   // servidor anterior
})

test('ao abrir a rota, a cidade só muda se a rota não for da escolhida', () => {
  const cidades = [{ id: 'jeri' }, { id: 'ssa' }]
  assert.equal(cidadeDaRota({ regioes: ['ssa', 'jeri'] }, { id: 'jeri' }, cidades), null)
  assert.deepEqual(cidadeDaRota({ regioes: ['ssa'] }, { id: 'jeri' }, cidades), { id: 'ssa' })
  assert.deepEqual(cidadeDaRota({ regioes: ['ssa'] }, null, cidades), { id: 'ssa' })
  assert.equal(cidadeDaRota({ regioes: [] }, { id: 'jeri' }, cidades), null)
})

test('cidade da agência: a escrita em Minha loja; senão, a única que atende', async () => {
  const tabelas = {
    users: [
      { id: 'escrita', region_ids: ['r1', 'r2'], store_settings: { city: 'Salvador' } },
      { id: 'unica', region_ids: ['r2'], store_settings: null },
      { id: 'varias', region_ids: ['r1', 'r2'], store_settings: null },
      { id: 'nenhuma', region_ids: null, store_settings: null },
    ],
    regions: [{ id: 'r2', name: 'Preá' }],
  }
  const db = { from: (nome) => ({ select: () => ({ in: async (_c, ids) => ({ data: tabelas[nome].filter((l) => ids.includes(l.id)), error: null }) }) }) }
  assert.deepEqual([...await cidadesDasAgencias(['escrita', 'unica', 'varias', 'nenhuma', null], db)], [['escrita', 'Salvador'], ['unica', 'Preá']])
  assert.equal((await cidadesDasAgencias([], db)).size, 0)
})

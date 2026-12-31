import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { foraDaLoja, passeiosDaLoja } from '../src/services/lojaPedidos.js'
import { servicosLigados } from '../../operador/src/lib/regraServicos.js'
const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')

// O que aparece na loja sai só da tela Serviços: painel e servidor com a mesma regra.
const TOURS = [{ id: 'a' }, { id: 'b', quote_only: true }, { id: 'c' }, { id: 'd' }].map(t => ({...t, category_id:'categoria-r'}))
const PREFS = [
  { entity_type: 'tour', entity_id: 'c', is_active: false }, { entity_type: 'tour', entity_id: 'a', is_active: true },
  { entity_type: 'transfer', entity_id: 'r1', is_active: false },
  { entity_type: 'vehicle', entity_id: 'buggy', is_active: false, notes: '__agencia' }, { entity_type: 'vehicle', entity_id: 'heli2', is_active: true },
]
function banco({ prefs = PREFS, pacote = 'completo', erros = {}, semDono = false } = {}) {
  return { from: (t) => {
    let dono = false, um = false; const filtros = []
    const resp = () => {
      if (erros[t]) return { data: null, error: { message: 'x', code: 'XX' } }
      if (t === 'tours') return semDono && dono ? { data: null, error: { code: '42703' } } : { data: TOURS.map((x) => ({ ...x })), error: null }
      if (t === 'users') return { data: um ? { region_ids:['regiao'] } : [], error:null }
      if (['vehicle_pricing_rules', 'transfer_routes', 'transfers', 'service_modals', 'agencia_precos'].includes(t)) return { data: [], error: null }
      if (t === 'categories') return { data: [{id:'categoria-r',region_ids:['regiao']}], error:null }
      if (t === 'vehicles') return { data: [{ id: 'heli' }, { id: 'heli2' }], error: null }
      if (t === 'operator_service_preferences') return { data: prefs.filter((p) => filtros.every((f) => f(p))), error: null }
      return { data: { pacote, vence_em: '2999-01-01' }, error: null }
    }
    const q = { select: () => q, eq: (c, v) => { if (['entity_type', 'is_active'].includes(c)) filtros.push((l) => l[c] === v); return q }, in: () => q, order: () => q, range: () => q, is: () => { dono = true; return q }, maybeSingle: async () => (um = true, resp()), then: (ok, no) => Promise.resolve(resp()).then(ok, no) }
    return q
  } }
}
const naLoja = async (id, opcoes) => (await passeiosDaLoja(id, opcoes)).filter((t) => t.na_loja).map((t) => t.id)

test('fora da loja: o que foi desligado em Serviços e o veículo restrito sem liberação', async () => {
  // Sem nenhum veículo com valor: no Completo o passeio fica, sob cotação ('c' está desligado em Serviços).
  assert.deepEqual(await foraDaLoja('ag', banco()), { passeios: ['c'], rotas: ['r1'], veiculos: ['buggy', 'heli'], doMeio: [], comCotacao: ['a', 'c', 'd'], soCotacao: ['a', 'c', 'd'], fixados: {}, bloqueados: [] })
  assert.deepEqual(await foraDaLoja('ag-fixo', banco({ pacote: 'essencial' })), { passeios: ['c'], rotas: ['r1'], veiculos: ['buggy', 'heli'], doMeio: [], comCotacao: [], soCotacao: [], fixados: {}, bloqueados: [] })
  assert.equal(await foraDaLoja('ag', banco({ erros: { operator_service_preferences: true } })), null)
})
test('passeios da loja: sem linha = ligado; a ordem salva só arruma, não esconde', async () => {
  assert.deepEqual(await naLoja('ag1', { db: banco() }), ['a', 'b', 'd'])
  assert.deepEqual(await naLoja('ag2', { db: banco(), ordem: ['d', 'c'] }), ['d', 'a', 'b'])
  assert.deepEqual(await naLoja('ag3', { db: banco({ prefs: [] }) }), ['a', 'b', 'c', 'd'])
  assert.deepEqual(await naLoja('ag4', { db: banco({ pacote: 'essencial' }) }), ['a', 'd'], 'Essencial: só valor fixo')
  assert.deepEqual(await naLoja('ag5', { db: banco({ semDono: true }) }), ['a', 'b', 'd'], 'banco sem a coluna do dono')
  await assert.rejects(naLoja('ag6', { db: banco({ erros: { operator_service_preferences: true } }) }), 'sem ler os locais personalizados, não exibir todos indevidamente')
  await assert.rejects(passeiosDaLoja('ag7', { db: banco({ erros: { tours: true } }) }), 'falha no catálogo não vira loja vazia')
})
test('o painel conta o mesmo que a loja mostra', async () => {
  const catalogo = [...TOURS, { id: 'pausado', is_active: false }, { id: 'de-outra', owner_operator_id: 'x', quote_only: true }]
  for (const pacote of ['completo', 'essencial']) {
    const s = servicosLigados({ passeios: catalogo, rotas: [{ id: 'r1' }, { id: 'r2' }], veiculos: [{ id: 'buggy' }, { id: 'heli', requires_opt_in: true }, { id: 'heli2', requires_opt_in: true }, { id: 'van' }], prefs: PREFS, soFixos: pacote === 'essencial' })
    assert.deepEqual(s.passeios.filter((t) => s.ligado('tour', t)).map((t) => t.id), await naLoja('painel-' + pacote, { db: banco({ pacote }) }))
    assert.equal(s.contagem.passeios[1], 4, 'nem pausado nem de outra agência')
    assert.deepEqual([s.contagem.rotas, s.contagem.veiculos], [[1, 2], [2, 4]])
    assert.equal(s.daAgencia({ id: 'buggy' }), true); assert.equal(s.daAgencia({ id: 'heli' }), false)
  }
})
test('a lista da loja diz quando o passeio tem valor fixo', () => {
  assert.match(ler('../src/routes/tours.js'), /if \(!c\?\.quote_only && !t\.so_na_loja\) return \{ \.\.\.t, quote_only: c\?\.quote_only \?\? null \}/)
})
test('a escolha antiga de Minha loja não filtra mais nada', () => {
  const op = ler('../src/routes/operator.js')
  assert.match(op, /tour_ids: ordem/); assert.match(op, /por_servicos: true/)
  assert.doesNotMatch(ler('../src/services/lojaPedidos.js'), /tour_ids/)
  assert.doesNotMatch(ler('../src/routes/pdv.js'), /tour_ids/)
})


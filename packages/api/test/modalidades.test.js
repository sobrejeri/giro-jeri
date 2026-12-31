// Modalidade desligada em Meu catálogo → Veículos: quem só voa não mostra nem
// recebe buggy, e quem só anda de buggy não mostra nem recebe voo.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { exigirQuemFaca, exigirQuemFacaCompra, modaisDasCotacoes, modaisDesligados, modaisSemQuemFaca, modalDosServicos, semModalOrfao, SEM_QUEM_FACA } = await import('../src/services/modalidades.js')
const { agenciaDaCompra, foraDaLoja, passeiosDaLoja, pedidosVisiveis } = await import('../src/services/lojaPedidos.js')
const { cotacoesDesligadas } = await import('../src/services/servicoDesligado.js')
const { operadoresDaCotacao } = await import('../src/services/fleet.js')
const { regioesAtendidas } = await import('../src/services/regioesComServico.js')
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')

const AR = 'so-ar', TERRA = 'so-terra', TUDO = 'tudo'
const agencia = (id, extra = {}) => ({ id, username: id, full_name: id, phone: '1', user_type: 'operator', is_active: true, operator_segment: 'fleet', region_ids: ['jeri'], store_settings: { active: true, personalizada: true, whatsapp: '5588999990000' }, ...extra })
const BASE = {
  service_modals: [{ id: 'm-t', slug: 'terrestre' }, { id: 'm-a', slug: 'aereo' }],
  operator_service_preferences: [{ operator_id: AR, entity_type: 'modal', entity_id: 'm-t', is_active: false }, { operator_id: TERRA, entity_type: 'modal', entity_id: 'm-a', is_active: false }, { operator_id: TUDO, entity_type: 'modal', entity_id: 'm-a', is_active: true }],
  users: [agencia(AR), agencia(TERRA), agencia(TUDO)],
  categories: [{ id: 'c-voo', modal: 'aereo', region_ids: ['jeri'] }, { id: 'c-buggy', modal: 'terrestre', region_ids: ['jeri'] }],
  tours: [{ id: 'voo', category_id: 'c-voo', is_active: true, quote_only: true }, { id: 'buggy', category_id: 'c-buggy', is_active: true }, { id: 'proprio', category_id: 'c-buggy', is_active: true, owner_operator_id: AR, approval_status: 'approved' }],
  transfers: [{ id: 't-heli', modal: 'aereo', region_id: 'jeri' }, { id: 't-van', modal: 'terrestre', region_id: 'jeri' }],
  transfer_routes: [{ id: 'r-heli', transfer_id: 't-heli', is_active: true }, { id: 'r-van', transfer_id: 't-van', is_active: true }],
  vehicles: [{ id: 'v-heli', name: 'Helicóptero (até 3 passageiros)', modal: 'aereo', is_transport: true, is_active: true }, { id: 'v-buggy', name: 'Buggy', modal: 'terrestre', is_transport: true, is_active: true }, { id: 'v-guia', name: 'Guia', modal: 'terrestre', is_transport: false, is_active: true }],
}
function banco(mais = {}, erros = {}) {
  const tabelas = { ...BASE, ...mais }
  return { from(nome) {
    const filtros = []; let um = false
    const q = new Proxy({}, { get: (_, k) => {
      if (k === 'then') return (ok) => {
        if (erros[nome]) return ok({ data: null, error: erros[nome] })
        const r = (tabelas[nome] || []).filter((l) => filtros.every((f) => f(l)))
        ok({ data: um ? r[0] || null : r, error: null })
      }
      if (k === 'eq') return (c, v) => (filtros.push((l) => l[c] === v), q)
      if (k === 'in') return (c, v) => (filtros.push((l) => v.includes(l[c])), q)
      if (k === 'is') return (c, v) => (filtros.push((l) => (l[c] ?? null) === v), q)
      if (k === 'not') return (c) => (filtros.push((l) => l[c] != null), q)
      if (k === 'contains') return (c, v) => (filtros.push((l) => v.every((x) => l[c]?.includes(x))), q)
      if (k === 'maybeSingle' || k === 'single') return () => (um = true, q)
      return () => q
    } })
    return q
  } }
}
const ninguem = async () => []

test('cada agência com o meio que desligou; ligado de novo ou nunca mexido não conta', async () => {
  const fora = await modaisDesligados(null, banco())
  assert.deepEqual([...fora].map(([id, m]) => [id, [...m]]), [[AR, ['terrestre']], [TERRA, ['aereo']]])
  assert.equal((await modaisDesligados([TUDO], banco())).size, 0)
  assert.equal((await modaisDesligados(null, banco({}, { operator_service_preferences: { code: '42P01' } }))).size, 0, 'banco sem a tabela')
})
test('loja: some o passeio, a rota e o veículo do meio desligado, nos dois sentidos', async () => {
  const f = async (id) => { const x = await foraDaLoja(id, banco()); return [x.passeios, x.rotas, x.veiculos, x.doMeio].map((l) => [...l].sort()) }
  assert.deepEqual(await f(AR), [['buggy', 'proprio'], ['r-van'], ['v-buggy'], ['buggy', 'proprio', 'r-van']], 'serviço opcional não tem meio')
  assert.deepEqual(await f(TERRA), [['voo'], ['r-heli'], ['v-heli'], ['r-heli', 'voo']])
  assert.deepEqual(await f(TUDO), [[], [], [], []])
  const lista = async (id) => (await passeiosDaLoja(id, { db: banco() })).map((t) => t.id)
  assert.deepEqual(await lista(AR), ['voo'], 'nem aparece como desligado, igual à tela Serviços'); assert.deepEqual(await lista(TERRA), ['buggy'])
  await assert.rejects(foraDaLoja(AR, banco({}, { categories: { code: '08006', message: 'x' } })), 'na dúvida, a loja não volta a mostrar tudo')
})
test('compra na loja: item do meio desligado é recusado, até o que ela criou', async () => {
  const compra = (id, itens) => agenciaDaCompra(id, itens.map((i) => ({ region_id: 'jeri', ...i })), banco())
  assert.equal((await compra(AR, [{ service_type: 'tour', service_id: 'voo' }])).id, AR)
  for (const i of [{ service_type: 'tour', service_id: 'buggy' }, { service_type: 'tour', service_id: 'proprio' }, { service_type: 'transfer', service_id: 'r-van' }]) await assert.rejects(compra(AR, [i]), /não está mais disponível/)
  await assert.rejects(compra(TERRA, [{ service_type: 'transfer', service_id: 'r-heli' }]), /não está mais disponível/)
})
test('o meio da cotação: do serviço, dos veículos pedidos ou de rua', async () => {
  const m = await modaisDasCotacoes([
    { id: 1, service_type: 'tour', service_id: 'voo', vehicle_type: '1× Buggy' }, { id: 2, service_type: 'transfer', service_id: 'r-heli' }, { id: 3, service_type: 'tour', vehicle_type: '1× Helicóptero (até 3 passageiros)' },
    { id: 4, service_type: 'tour', vehicle_type: '2× Buggy, 1× Helicóptero (até 3 passageiros)' }, { id: 5, service_type: 'transfer' }, { id: 6, service_type: 'tour', vehicle_type: 'carro grande' }, { id: 7, service_type: 'tour', service_id: 'apagado' }], banco())
  assert.deepEqual([...m.values()].map((s) => [...s].sort()), [['aereo'], ['aereo'], ['aereo'], ['aereo', 'terrestre'], ['terrestre'], ['terrestre'], ['terrestre']])
  assert.equal((await modalDosServicos([{ service_type: 'tour', service_id: null }, null], banco())).size, 0)
})
test('aviso da cotação vai a quem faz aquele meio', async () => {
  const quem = async (servico, db = banco()) => (await operadoresDaCotacao(db, 'terrestre', { region_id: 'jeri', ...servico })).map((o) => o.id)
  assert.deepEqual(await quem({ service_type: 'tour', service_id: 'voo' }), [AR, TUDO], 'antes o voo ia para quem anda de buggy')
  assert.deepEqual(await quem({ service_type: 'transfer', service_id: 'r-heli' }), [AR, TUDO])
  assert.deepEqual(await quem({ service_type: 'tour', service_id: 'buggy' }), [TERRA, TUDO])
  assert.deepEqual(await quem({ service_type: 'transfer' }), [TERRA, TUDO])
  assert.deepEqual(await quem({ service_type: 'tour', vehicle_type: '1× Helicóptero (até 3 passageiros)' }), [AR, TUDO])
  assert.deepEqual(await quem({ service_type: 'tour', vehicle_type: '1× Buggy, 1× Helicóptero (até 3 passageiros)' }), [TUDO], 'combinado: só quem faz os dois')
  assert.deepEqual(await quem({ service_type: 'transfer' }, banco({ users: [agencia(AR)] })), [], 'ninguém faz: só o admin é avisado')
  assert.deepEqual(await quem({ service_type: 'tour', service_id: 'voo' }, banco({}, { service_modals: { code: '08006', message: 'x' } })), [AR, TERRA, TUDO], 'falha de leitura não cala ninguém')
})
test('lista de cotações do painel segue a mesma regra; o que ela já respondeu e o da loja dela ficam', async () => {
  const tour_quotes = [{ id: 'q-voo', tour_id: 'voo' }, { id: 'q-buggy', tour_id: 'buggy' }, { id: 'q-livre', vehicle_type: '1× Buggy' }, { id: 'q-minha', tour_id: 'buggy', quoted_by_user_id: AR }, { id: 'q-loja', tour_id: 'buggy' }].map((q) => ({ region_id: 'jeri', status: 'pending_quote', ...q }))
  const db = banco({ tour_quotes, loja_pedidos: [{ tipo: 'passeio', cotacao_id: 'q-loja', operator_id: AR }] })
  const ids = async (id) => (await pedidosVisiveis('passeio', tour_quotes.map((q) => ({ id: q.id, status: q.status })), { id, user_type: 'operator' }, db)).map((q) => q.id)
  assert.deepEqual(await ids(AR), ['q-voo', 'q-minha', 'q-loja'])
  assert.deepEqual(await ids(TERRA), ['q-buggy', 'q-livre', 'q-minha'])
})
test('ida e volta de helicóptero: a volta, sem rota gravada, acompanha a ida', async () => {
  const db = banco({ transfer_quotes: [{ id: 'ida', route_id: 'r-heli' }, { id: 'volta' }, { id: 'rua' }], turiva_transfer_quote_group_legs: [{ quote_id: 'ida', group_id: 'g' }, { quote_id: 'volta', group_id: 'g' }] })
  const fora = async (id) => [...await cotacoesDesligadas('translado', ['ida', 'volta', 'rua'], id, db)]
  assert.deepEqual(await fora(AR), ['rua']); assert.deepEqual(await fora(TERRA), ['ida', 'volta']); assert.deepEqual(await fora(TUDO), [])
})

test('site oficial: sai o que ninguém da cidade faz, e o que a dona desligou', async () => {
  const tours = BASE.tours, ids = async (cidade, db, parada = ninguem) => (await semModalOrfao('tour', tours, cidade, parada, db)).map((t) => t.id)
  assert.deepEqual(await ids('jeri', banco()), ['voo', 'buggy'], 'o passeio que ela criou num meio que desligou sai')
  const soAr = banco({ users: [agencia(AR)] })
  assert.deepEqual([...await modaisSemQuemFaca('jeri', ninguem, soAr)], ['terrestre'])
  assert.deepEqual(await ids('jeri', soAr), ['voo'])
  assert.deepEqual(await ids('jeri', banco({ users: [agencia(AR), agencia(TERRA)] }), async () => [TERRA]), ['voo'], 'agência parada não conta')
  assert.deepEqual(await ids('sem-agencia', soAr), ['voo', 'buggy'], 'cidade sem agência é outra regra')
  assert.deepEqual(await ids('jeri', banco({}, { operator_service_preferences: { code: '08006', message: 'x' } })), ['voo', 'buggy', 'proprio'], 'falha de leitura não esvazia a vitrine')
  const recusa = (e) => e.status === 409 && e.cliente && e.message === SEM_QUEM_FACA
  await assert.rejects(exigirQuemFacaCompra([{ service_type: 'tour', service_id: 'buggy', cidade: 'jeri' }], ninguem, soAr), recusa)
  await exigirQuemFacaCompra([{ service_type: 'tour', service_id: 'voo', cidade: 'jeri' }, { service_type: 'tour', service_id: 'sem-categoria', cidade: 'jeri' }], ninguem, soAr)
  await assert.rejects(exigirQuemFaca([{ cidade: 'jeri', meios: new Set(['aereo', 'terrestre']) }], ninguem, soAr), recusa)
})
test('passeio de buggy não abre a cidade de quem só voa', () => {
  const base = { passeiosVisiveis: new Set(['b', 'v']), rotasVisiveis: new Set(['r']), categorias: [{ id: 'c-b', modal: 'terrestre', region_ids: ['jeri', 'cruz'] }, { id: 'c-v', modal: 'aereo', region_ids: ['jeri'] }],
    passeios: [{ id: 'b', category_id: 'c-b' }, { id: 'v', category_id: 'c-v' }], rotas: [{ id: 'r', transfers: { region_id: 'prea', modal: 'terrestre' } }], agencias: [{ id: AR, region_ids: ['jeri', 'cruz', 'prea'] }], vagas: [] }
  const onde = (mais) => [...regioesAtendidas({ ...base, ...mais }).atendidas].sort()
  assert.deepEqual(onde({ semMeio: new Map([[AR, new Set(['terrestre'])]]) }), ['jeri'])
  assert.deepEqual(onde({}), ['cruz', 'jeri', 'prea'])
})
test('regras aplicadas nas rotas', () => {
  assert.match(ler('../src/routes/tours.js'), /if \(!loja\) data = await semModalOrfao\('tour', data, region_id, agenciasParadas\)/)
  assert.match(ler('../src/routes/transfers.js'), /if \(!loja\) data = await semModalOrfao\('transfer', data, region_id, agenciasParadas\)/)
  assert.equal(ler('../src/routes/payments.js').match(/await exigirQuemFacaCompra\(/g).length, 2)
  assert.equal(ler('../src/routes/transfers.js').match(/await exigirQuemFacaCotacao\(/g).length, 2); assert.match(ler('../src/routes/tourQuotes.js'), /await exigirQuemFacaCotacao\(body\.region_id/)
  const op = ler('../src/routes/operator.js'); assert.equal(op.match(/!fora\?\.doMeio\.includes\(/g).length, 2)
  assert.equal(ler('../src/routes/pdv.js').match(/new Set\(desligado\?\.doMeio\)/g).length, 2)
})

test('painel: o serviço próprio de modalidade desligada diz por que está fora do ar', () => {
  const rota = ler('../src/routes/agencyCatalog.js'), tela = ler('../../operador/src/pages/Servicos.jsx')
  assert.match(rota, /meioOff\(modalDe\.get\(t\.category_id\)\)/)
  assert.match(rota, /meioOff\(r\.transfers\?\.modal\)/)
  assert.match(rota, /v\.is_transport === false \? \{\} : meioOff\(v\.modal\)/)
  assert.match(tela, /x\.is_active && !x\.meio_desligado && !foraPeloPlano\(x\)/, 'não conta como no ar')
  assert.match(tela, /Fora do ar: sua agência está como “Não opera” em/)
  assert.match(ler('../../operador/src/components/catalogo/pecas.jsx'), /item\.is_active && item\.meio_desligado \? \['Modalidade desligada'/)
})

test('PC: agência só de exclusivos (helicóptero) escolhe origem e destino', () => {
  const tela = ler('../../turista/src/pages/TransfersDesktop.jsx')
  assert.match(tela, /const rotasDoSeletor\s*=\s*routes\.length\s*\?\s*routes\s*:\s*todasRotas/)
  assert.match(tela, /new Set\(rotasDoSeletor\.map\(r => r\.origin_name\)\)/)
  assert.match(tela, /\{matched && vehicles\.length > 0 && \(/, 'veículo só depois da rota: cada rota tem os seus')
})

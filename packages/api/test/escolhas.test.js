// Agência nova começa com tudo desligado e só faz o que escolheu; meio exclusivo
// (helicóptero) só com liberação da Turiva; serviço só com veículo da frota.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { agenciasPorEscolha, comecarPelaEscolha, leitorDeEscolhas, lerTudo, nuncaTrabalhou, preferenciasDa } = await import('../src/services/escolhas.js')
const { exigirQuemFaca, meiosExclusivos, modaisDesligados } = await import('../src/services/modalidades.js')
const { quemDesligou } = await import('../src/services/servicoDesligado.js')
const { foraDaLoja, veiculosDosServicos } = await import('../src/services/lojaPedidos.js')
const { esquecer } = await import('../src/services/mensalidade.js')
const { emMontagem, lerLoja, lojaPublica, lojaSchema } = await import('../src/lib/lojaAgencia.js')
const { servicosLigados } = await import('../../operador/src/lib/regraServicos.js')
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')

const NOVA = 'nova', ANTIGA = 'antiga', VOA = 'voa'
const agencia = (id, store_settings = {}) => ({ id, user_type: 'operator', is_active: true, region_ids: ['jeri'], store_settings })
const pref = (operator_id, entity_type, entity_id, is_active, notes = null) => ({ id: `${operator_id}-${entity_id}`, operator_id, entity_type, entity_id, is_active, notes })
const BASE = () => ({
  users: [agencia(NOVA, { servicos_por_escolha: true }), agencia(ANTIGA, { active: true }), agencia(VOA)],
  service_modals: [{ id: 'm-t', slug: 'terrestre', is_active: true }, { id: 'm-a', slug: 'aereo', is_active: true }, { id: 'm-x', slug: 'velho', is_active: false }],
  operator_service_preferences: [pref(NOVA, 'tour', 'buggy', true), pref(ANTIGA, 'tour', 'praia', false), pref(VOA, 'vehicle', 'v-heli', true)],
  categories: [{ id: 'c-voo', modal: 'aereo' }, { id: 'c-terra', modal: 'terrestre' }],
  tours: [{ id: 'buggy', category_id: 'c-terra', is_active: true }, { id: 'praia', category_id: 'c-terra', is_active: true }, { id: 'voo', category_id: 'c-voo', is_active: true }, { id: 'da-nova', category_id: 'c-terra', is_active: true, owner_operator_id: NOVA, approval_status: 'approved' }],
  transfers: [{ id: 't-van', modal: 'terrestre' }],
  transfer_routes: [{ id: 'rota', transfer_id: 't-van', is_active: true }],
  vehicles: [{ id: 'v-buggy', modal: 'terrestre', is_transport: true, is_active: true }, { id: 'v-4x4', modal: 'terrestre', is_transport: true, is_active: true }, { id: 'v-heli', modal: 'aereo', is_transport: true, is_active: true, requires_opt_in: true }, { id: 'v-guia', modal: 'terrestre', is_transport: false, is_active: true }],
  vehicle_pricing_rules: [{ id: 'p1', service_type: 'tour', service_id: 'praia', vehicle_id: 'v-4x4', is_active: true }, { id: 'p2', service_type: 'tour', service_id: 'buggy', vehicle_id: 'v-buggy', is_active: true }, { id: 'p3', service_type: 'tour', service_id: 'buggy', vehicle_id: 'v-4x4', is_active: true }],
  bookings: [], tour_quotes: [], transfer_quotes: [], _gravado: [],
})
function banco(mais = {}) {
  const tabelas = { ...BASE(), ...mais }
  return { tabelas, from(nome) {
    const filtros = []; let um = false, faixa = null, gravar = null
    const q = new Proxy({}, { get: (_, k) => {
      if (k === 'then') return (ok) => {
        if (gravar) { tabelas._gravado.push({ nome, ...gravar }); return ok({ data: null, error: null }) }
        let r = (tabelas[nome] || []).filter((l) => filtros.every((f) => f(l)))
        if (faixa) r = r.slice(faixa[0], faixa[1] + 1)
        ok({ data: um ? r[0] || null : r, error: null })
      }
      if (k === 'eq') return (c, v) => (filtros.push((l) => l[c] === v), q)
      if (k === 'in') return (c, v) => (filtros.push((l) => v.includes(l[c])), q)
      if (k === 'is') return (c, v) => (filtros.push((l) => (l[c] ?? null) === v), q)
      if (k === 'not') return (c) => (filtros.push((l) => l[c] != null), q)
      if (k === 'contains') return (c, v) => (filtros.push((l) => v.every((x) => l[c]?.includes(x))), q)
      if (k === 'range') return (a, b) => (faixa = [a, b], q)
      if (k === 'upsert') return (linhas, opcoes) => (gravar = { linhas, opcoes }, q)
      if (k === 'update') return (valores) => (gravar = { valores }, q)
      if (k === 'maybeSingle' || k === 'single') return () => (um = true, q)
      return () => q
    } })
    return q
  } }
}
const ligados = (prefs, tipo) => prefs.filter((p) => p.entity_type === tipo && p.is_active).map((p) => p.entity_id)
const desligados = (prefs, tipo) => prefs.filter((p) => p.entity_type === tipo && !p.is_active).map((p) => p.entity_id).sort()

test('agência nova: o que ela não ligou conta como desligado; a antiga continua como estava', async () => {
  const db = banco()
  assert.deepEqual([...await agenciasPorEscolha(null, db)], [NOVA])
  const nova = await preferenciasDa(NOVA, db)
  assert.deepEqual([ligados(nova, 'tour'), desligados(nova, 'tour'), desligados(nova, 'transfer')], [['buggy'], ['praia', 'voo'], ['rota']], 'o que ela criou não entra na conta')
  assert.equal((await preferenciasDa(ANTIGA, db)).length, 1, 'só a linha que ela gravou')
  const off = await leitorDeEscolhas([NOVA, ANTIGA], db)
  assert.deepEqual([off(NOVA, 'tour', 'buggy'), off(NOVA, 'tour', 'praia'), off(NOVA, 'transfer', 'rota')], [false, true, true])
  assert.deepEqual([off(ANTIGA, 'tour', 'buggy'), off(ANTIGA, 'tour', 'praia'), off(ANTIGA, 'transfer', 'rota')], [false, true, false])
})
test('aviso de pedido: a nova só recebe do que ligou e do que é dela', async () => {
  const quem = async (...ids) => [...await quemDesligou(ids.map((service_id) => ({ service_type: 'tour', service_id })), banco())].sort()
  assert.deepEqual(await quem('buggy'), [])
  assert.deepEqual(await quem('praia'), [ANTIGA, NOVA])
  assert.deepEqual(await quem('buggy', 'voo'), [NOVA], 'carrinho: precisa fazer tudo')
  assert.deepEqual(await quem('da-nova'), [])
})
test('lista com mais de mil linhas é lida inteira', async () => {
  const linhas = Array.from({ length: 2300 }, (_, i) => ({ id: i }))
  assert.equal((await lerTudo(() => banco({ muitas: linhas }).from('muitas').select('id'))).length, 2300)
})

test('começar do zero só para quem nunca trabalhou', async () => {
  const quem = (mais, id = VOA) => nuncaTrabalhou(id, banco(mais))
  assert.equal(await quem({}), true, 'veículo liberado pela Turiva não é trabalho')
  assert.equal(await quem({}, NOVA), false, 'já começou'); assert.equal(await quem({}, ANTIGA), false, 'loja no ar'); assert.equal(await quem({}, 'ninguem'), false)
  for (const loja of [{ frota_conferida: true }, { active: true, whatsapp: '5588999990000' }]) assert.equal(await quem({ users: [agencia(VOA, loja)] }), false)
  assert.equal(await quem({ operator_service_preferences: [pref(VOA, 'transfer', 'rota', false)] }), false)
  assert.equal(await quem({ bookings: [{ id: 'b', operator_id: VOA }] }), false)
  for (const t of ['tour_quotes', 'transfer_quotes']) assert.equal(await quem({ [t]: [{ id: 'q', quoted_by_user_id: VOA }] }), false, t)
  for (const t of ['tours', 'transfer_routes']) assert.equal(await quem({ [t]: [{ id: 's', owner_operator_id: VOA }] }), false, t)
})
test('ao começar: modalidades e veículos comuns desligados, sem passar por cima da Turiva', async () => {
  const db = banco(); await comecarPelaEscolha(VOA, db)
  const [linhas, conta] = db.tabelas._gravado
  assert.deepEqual(linhas.linhas.map((l) => l.entity_id), ['m-t', 'm-a', 'v-buggy', 'v-4x4', 'v-guia'], 'sem a modalidade pausada e sem o helicóptero')
  assert.ok(linhas.linhas.every((l) => l.operator_id === VOA && l.is_active === false && l.notes === '__agencia'))
  assert.deepEqual(linhas.opcoes, { onConflict: 'operator_id,entity_type,entity_id', ignoreDuplicates: true }, 'liberação e bloqueio que já existem ficam')
  assert.equal(conta.nome, 'users'); assert.equal(conta.valores.store_settings.servicos_por_escolha, true)
})

test('meio exclusivo: só para quem foi liberado', async () => {
  const m = await meiosExclusivos(banco())
  assert.deepEqual([m.comuns, m.exclusivos.map((x) => [x.slug, [...x.liberadas]])], [['terrestre'], [['aereo', [VOA]]]])
  const fora = await modaisDesligados([NOVA, ANTIGA, VOA], banco())
  assert.deepEqual([...fora].map(([id, s]) => [id, [...s]]), [[NOVA, ['aereo']], [ANTIGA, ['aereo']]])
  assert.equal((await modaisDesligados([ANTIGA], banco(), { exclusivos: false })).size, 0, 'pedido combinado conta só o que ela desligou')
  const ninguem = { operator_service_preferences: [] }
  assert.equal((await modaisDesligados([ANTIGA], banco(ninguem))).size, 0, 'sem ninguém liberado a regra espera')
  const soAr = { operator_service_preferences: [pref(VOA, 'vehicle', 'v-heli', true), pref(ANTIGA, 'modal', 'm-t', false)] }
  assert.deepEqual([...(await modaisDesligados([ANTIGA], banco(soAr))).get(ANTIGA)], ['terrestre'], 'quem já trabalhava só com voo não fica sem nada')
})
test('quem vale como liberado: veículo religado, veículo próprio aprovado e quem executa a modalidade', async () => {
  const quem = async (mais) => [...(await meiosExclusivos(banco(mais))).exclusivos[0].liberadas]
  assert.deepEqual(await quem({ operator_service_preferences: [pref(ANTIGA, 'vehicle', 'v-heli', false, '__agencia:lib')] }), [ANTIGA])
  assert.deepEqual(await quem({ operator_service_preferences: [pref(ANTIGA, 'vehicle', 'v-heli', false)] }), [], 'bloqueado pela Turiva')
  const proprio = (approval_status) => ({ operator_service_preferences: [], vehicles: [...BASE().vehicles, { id: 'meu', modal: 'aereo', is_active: true, owner_operator_id: NOVA, approval_status }] })
  assert.deepEqual(await quem(proprio('approved')), [NOVA]); assert.deepEqual(await quem(proprio('pending')), [])
  assert.deepEqual(await quem({ operator_service_preferences: [], service_modals: [{ id: 'm-a', slug: 'aereo', executor_operator_id: ANTIGA }] }), [ANTIGA])
})

test('serviço que nenhum veículo marcado faz fica fora da loja; com outro da frota sem valor, sai sob cotação', async () => {
  const mapa = await veiculosDosServicos(NOVA, banco())
  assert.deepEqual([mapa.get('tour:praia'), mapa.get('tour:buggy')?.sort(), mapa.has('tour:da-nova')], [['v-4x4'], ['v-4x4', 'v-buggy'], false])
  const semO4x4 = (mais) => banco({ operator_service_preferences: [pref(VOA, 'vehicle', 'v-heli', true), pref(ANTIGA, 'vehicle', 'v-4x4', false, '__agencia')], ...mais })
  const fora = await foraDaLoja(ANTIGA, semO4x4())
  assert.ok(!fora.passeios.includes('praia') && fora.soCotacao.includes('praia'), 'o buggy dela faz, só não tem valor'); assert.ok(!fora.passeios.includes('buggy') && !fora.soCotacao.includes('buggy'), 'ainda tem o buggy'); assert.ok(fora.passeios.includes('voo'), 'aéreo sem liberação')
  esquecer(ANTIGA) // o plano fica guardado por alguns segundos
  const fixo = await foraDaLoja(ANTIGA, semO4x4({ agencia_mensalidades: [{ operator_id: ANTIGA, pacote: 'essencial' }] }))
  assert.ok(fixo.passeios.includes('praia'), 'no Essencial não há cotação'); assert.deepEqual([fixo.comCotacao, fixo.soCotacao], [[], []])
  esquecer(ANTIGA)
})
test('site oficial: serviço que ninguém da cidade escolheu não é vendido', async () => {
  const pede = (service_id, ids) => exigirQuemFaca([{ cidade: 'jeri', meios: ['terrestre'], servico: { service_type: 'tour', service_id } }], async () => [], banco({ users: BASE().users.filter((u) => ids.includes(u.id)) }))
  await pede('buggy', [NOVA]); await assert.rejects(() => pede('praia', [NOVA, ANTIGA]), { status: 409 }); await pede('praia', [NOVA, VOA])
})

test('loja em montagem não mostra serviço, e a marca é só do servidor', () => {
  assert.equal(emMontagem(lerLoja({})), true); assert.equal(emMontagem(lerLoja({ frota_conferida: true })), false); assert.equal(emMontagem(lerLoja({ active: true, whatsapp: '5588999990000' })), false)
  assert.equal(lojaSchema.safeParse({ servicos_por_escolha: false }).success, false); assert.equal(lojaSchema.safeParse({ servicos_conferidos: true }).success, true)
  const publica = lojaPublica({ active: true, servicos_por_escolha: true, servicos_conferidos: true })
  assert.ok(!('servicos_por_escolha' in publica) && !('servicos_conferidos' in publica))
  assert.match(ler('../src/routes/operator.js'), /MEIO_EXCLUSIVO/)
})
test('painel: usa a mesma regra do servidor', () => {
  const base = { passeios: [{ id: 'praia', modal: 'terrestre', veiculo_ids: ['v-4x4'] }, { id: 'buggy', modal: 'terrestre', veiculo_ids: ['v-buggy', 'v-4x4'] }, { id: 'voo', modal: 'aereo' }], rotas: [], veiculos: BASE().vehicles, modais: [{ id: 'm-t', slug: 'terrestre' }, { id: 'm-a', slug: 'aereo', liberado: false }] }
  const s = servicosLigados({ ...base, prefs: [pref(NOVA, 'vehicle', 'v-4x4', false, '__agencia')] })
  assert.deepEqual([s.passeios.map((x) => x.id), s.foraDaFrota.passeios.map((x) => x.id), s.temFrota], [['buggy'], ['praia'], true])
  const semNada = servicosLigados({ ...base, prefs: ['v-4x4', 'v-buggy'].map((v) => pref(NOVA, 'vehicle', v, false, '__agencia')) })
  assert.equal(semNada.temFrota, false, 'só serviço opcional não basta')
  assert.equal(servicosLigados({ ...base, prefs: semNada.preferencias, proprios: [{ id: 'meu', modal: 'terrestre' }] }).temFrota, true, 'veículo próprio aprovado basta')
})

// Veículo (ou opcional) sem valor num serviço: em vez de reservar na hora, o cliente
// pede a cotação. Quais entram, para quem vai o pedido e o caminho nas telas.
import { test } from 'node:test'
import assert from 'node:assert/strict'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { cartaoDeVeiculo, precosDaLoja, semValor } = await import('../src/services/precosAgencia.js')
const { nomesPedidos, semOsVeiculos } = await import('../src/services/frotaDaCotacao.js')
const { veiculosPedidosSchema } = await import('../src/services/veiculosSobCotacao.js')
const { abrirCotacao, listaDaCotacao, marcadosParaCotar } = await import('../../turista/src/lib/pedirCotacao.js')
const { precisaDePartida, roteiroDoPasseio } = await import('../../turista/src/lib/roteiroFixoPasseio.js')
const { estadoDaCelula, itemParaSalvar, PESSOA, resumoDaGrade } = await import('../../operador/src/lib/gradePrecos.js')

const AG = 'ag', OUTRA = 'outra'
const v = (id, name, x = {}) => ({ id, name, modal: 'terrestre', seat_capacity: 4, is_active: true, is_tour_allowed: true, is_transfer_allowed: true, ...x })
const VEIC = [v('buggy', 'Buggy'), v('hilux', 'Hilux'), v('guia', 'Guia', { is_transport: false }), v('heli', 'Helicóptero', { modal: 'aereo', requires_opt_in: true }),
  v('meu', 'Buggy azul', { owner_operator_id: AG }), v('alheio', 'Outro', { owner_operator_id: OUTRA })]
const regra = (service_id, vehicle_id, base_price, x = {}) => ({ id: service_id + vehicle_id, service_type: 'tour', service_id, vehicle_id, base_price, region_id: null, is_active: true, ...x })
const linha = (vehicle_id, preco, ativo) => ({ id: 'p' + vehicle_id, operator_id: AG, service_type: 'tour', service_id: 't', vehicle_id, preco, ativo })
const pref = (operator_id, entity_id, is_active) => ({ id: operator_id + entity_id, operator_id, entity_type: 'vehicle', entity_id, is_active })
function banco(t = {}) {
  const dados = { vehicles: VEIC, categories: [{ id: 'c', modal: 'terrestre' }], tours: [{ id: 't', category_id: 'c' }, { id: 'q', category_id: 'c', quote_only: true }],
    transfers: [{ id: 'pai', modal: 'terrestre' }], transfer_routes: [{ id: 'r', transfer_id: 'pai', default_price: 200 }], vehicle_pricing_rules: [regra('t', 'buggy', 500)], operator_service_preferences: [], agencia_precos: [], ...t }
  return { from: (nome) => { let l = dados[nome] || []; const erro = dados[nome] === null ? { code: 'PGRST205', message: 'sem tabela' } : null
    const q = { select: () => q, order: () => q, limit: () => q, range: (a, b) => { l = l.slice(a, b + 1); return q }, eq: (c, x) => { l = l.filter((i) => i[c] === x); return q }, is: (c, x) => { l = l.filter((i) => (i[c] ?? null) === x); return q }, in: (c, x) => { l = l.filter((i) => x.includes(i[c])); return q },
      maybeSingle: async () => ({ data: l[0] || null, error: erro }), then: (ok, no) => Promise.resolve({ data: erro ? null : l, error: erro }).then(ok, no) }
    return q } }
}
const ids = (l) => l.map((x) => x.id)

test('entra só o que faz o passeio e não tem valor', async () => {
  const item = async (precos, regras) => (await precosDaLoja('tour', ['t'], { agencia: AG, db: banco({ agencia_precos: precos, ...(regras ? { vehicle_pricing_rules: regras } : {}) }) })).get('t')
  assert.deepEqual(ids(semValor(await item([]), VEIC, 'tour', AG)), ['hilux', 'guia', 'meu'], 'helicóptero e veículo de outra agência ficam fora; o buggy já tem valor')
  assert.deepEqual(ids(semValor(await item([linha('hilux', 700, true), linha('guia', null, false)]), VEIC, 'tour', AG)), ['meu'], 'ganhou valor, ou a agência disse que não faz')
  assert.deepEqual(ids(semValor(await item([], [regra('t', 'buggy', 500), regra('t', 'hilux', 600, { is_active: false })]), VEIC, 'tour', AG)), ['guia', 'meu'], 'o que o Admin desligou naquele passeio não volta por cotação')
  assert.deepEqual(ids(semValor(await item(null), VEIC, 'tour', AG)), ['hilux', 'guia', 'meu'], 'sem a tabela no banco também funciona')
  assert.equal(cartaoDeVeiculo(VEIC[1]).base_price, null)
})
test('o pedido guarda os nomes: passeio e translado', () => {
  assert.deepEqual(nomesPedidos({ service_type: 'tour', vehicle_type: '2× Buggy + 1× Hilux', special_notes: 'Descrição do passeio: praia · Serviços: Guia · sem pressa' }), ['buggy', 'hilux', 'guia'])
  assert.deepEqual(nomesPedidos({ service_type: 'tour', vehicle_type: '1 × Buggy' }), ['buggy'])
  assert.deepEqual(nomesPedidos({ service_type: 'tour', vehicle_type: '5 veículos (ver observações)', special_notes: 'Veículos: 3× Buggy + 2× Hilux' }).slice(1), ['buggy', 'hilux'])
  assert.deepEqual(nomesPedidos({ service_type: 'tour', special_notes: 'Serviços: Guia (sem transporte)' }), ['guia'])
  assert.deepEqual(nomesPedidos({ service_type: 'transfer', special_notes: 'Veículos desejados: Hilux, Buggy\nServiços adicionais: Guia\nChego cedo' }), ['hilux', 'buggy', 'guia'])
  assert.deepEqual(nomesPedidos({ service_type: 'transfer', special_notes: null }), [])
})
test('vai só para quem trabalha com os veículos pedidos', async () => {
  const quem = async (q, t) => [...((await semOsVeiculos([{ id: 'c1', service_type: 'tour', service_id: 't', ...q }], [AG, OUTRA], banco(t))).get('c1') || [])]
  const semHilux = { operator_service_preferences: [pref(AG, 'hilux', false)] }
  assert.deepEqual(await quem({ vehicle_type: '1× Hilux' }, semHilux), [AG]); assert.deepEqual(await quem({ vehicle_type: '1× Buggy' }, semHilux), [])
  assert.deepEqual(await quem({ vehicle_type: '1× Buggy azul' }), [OUTRA], 'veículo próprio só a dona tem')
  assert.deepEqual(await quem({ vehicle_type: '1× Helicóptero' }, { operator_service_preferences: [pref(OUTRA, 'heli', true)] }), [AG], 'o restrito, só quem foi liberado')
  assert.deepEqual(await quem({ vehicle_type: '1× Kombi antiga' }, semHilux), [], 'nome fora do cadastro não esconde o pedido')
  for (const service_id of ['q', null]) assert.deepEqual(await quem({ service_id, vehicle_type: '1× Hilux' }, semHilux), [AG], 'sob cotação e sob medida: também pela frota')
  assert.deepEqual(await quem({ service_id: null, special_notes: 'Serviços: Guia (sem transporte)' }, { operator_service_preferences: [pref(OUTRA, 'guia', false)] }), [OUTRA], 'o opcional conta como o veículo')
  assert.deepEqual(await quem({ service_type: 'transfer', service_id: null, special_notes: 'Veículos desejados: Hilux\nServiços adicionais: Guia' }, { operator_service_preferences: [pref(OUTRA, 'guia', false)] }), [OUTRA])
  assert.deepEqual(await quem({ vehicle_type: '1× Hilux' }, { operator_service_preferences: null }), [], 'falha de leitura nunca esconde')
})
test('pedido: quantidade e identificação dos veículos', () => {
  const id = '9a54862a-1b7a-4451-885e-d8dbe0994b86'
  assert.deepEqual(veiculosPedidosSchema.parse([{ vehicle_id: id, qty: '2' }]), [{ vehicle_id: id, qty: 2 }]); assert.equal(veiculosPedidosSchema.parse(undefined), undefined)
  for (const ruim of [[{ vehicle_id: 'x', qty: 1 }], [{ vehicle_id: id, qty: 0 }], [{ vehicle_id: id, qty: 21 }]]) assert.equal(veiculosPedidosSchema.safeParse(ruim).success, false)
})

test('"Cotar": veículo leva o grupo e os serviços; serviço leva também o veículo escolhido', () => {
  const escolhidos = [{ id: 'buggy', qty: 2, servico: false }, { id: 'foto', qty: 1, servico: true }]
  assert.deepEqual(marcadosParaCotar(VEIC[1], escolhidos, 7), [{ id: 'foto', qty: 1 }, { id: 'hilux', qty: 2 }], '7 pessoas em carro de 4')
  assert.deepEqual(marcadosParaCotar(VEIC[2], escolhidos, 7), [{ id: 'buggy', qty: 2 }, { id: 'foto', qty: 1 }, { id: 'guia', qty: 1 }])
  assert.deepEqual(marcadosParaCotar({ id: 'x' }), [{ id: 'x', qty: 1 }])
  const idas = [], ir = (...a) => idas.push(a)
  abrirCotacao(ir, 'tour', 't', { pessoas: 2 }); abrirCotacao(ir, 'transfer', 'r', { pessoas: 3 })
  assert.deepEqual(idas, [['/passeio-personalizado?passeio=t', { state: { cotacao: { pessoas: 2 } } }], ['/transfers', { state: { cotacaoRotaId: 'r', cotacao: { pessoas: 3 } } }]])
})
test('tela do pedido: que veículos aparecem', () => {
  assert.deepEqual(ids(listaDaCotacao({ id: 't' }, [VEIC[1]], [VEIC[0], VEIC[1]])), ['hilux', 'buggy'])
  assert.deepEqual(ids(listaDaCotacao({ id: 'q', quote_only: true }, [VEIC[1]], [VEIC[0]])), ['hilux'])
  assert.equal(listaDaCotacao({ id: 'q', quote_only: true }, [VEIC[2]], []), null, 'sem veículo próprio, o catálogo inteiro, como antes')
})
test('passeio com valor sai de onde o cliente está, ou do embarque fixo', () => {
  const tour = { id: 't', quote_only: false, quote_stops: [{ name: 'Lagoa' }] }, fixo = { ...tour, meeting_point_name: 'Heliponto', meeting_latitude: -2.8, meeting_longitude: -40.5 }
  assert.deepEqual([precisaDePartida(tour), precisaDePartida(fixo), precisaDePartida({ ...tour, quote_only: true })], [true, false, true])
  assert.equal(roteiroDoPasseio(tour, { nome: ' a ' }), null); assert.equal(roteiroDoPasseio(null), null)
  assert.deepEqual(roteiroDoPasseio(tour, { nome: ' Pousada Exemplo ', lat: -2.7, lon: -40.4 }), { origin_place_name: 'Pousada Exemplo', origin_latitude: -2.7, origin_longitude: -40.4, stops: [{ name: 'Lagoa', lat: null, lng: null, outro: true }] })
  assert.equal('origin_latitude' in roteiroDoPasseio(tour, { nome: 'Pousada' }), false); assert.equal(roteiroDoPasseio(fixo, { nome: 'Outro lugar' }).origin_place_name, 'Heliponto')
  assert.equal(roteiroDoPasseio({ id: 'q', quote_only: true }, {}), null)
})
test('grade de preços: vazio vira "sob cotação" no Completo; "não faço" some', () => {
  const s = { id: 's', tipo: 'tour', modal: 'terrestre', por_pessoa: true, cotacao: true, sem_cotacao: ['hilux'] }, fixo = { ...s, cotacao: false }
  const b = { id: 'buggy', modal: 'terrestre', passeios: true }, h = { ...b, id: 'hilux' }, novo = { ...b, id: 'novo', em_analise: true }, pessoa = { id: PESSOA }
  assert.deepEqual([b, h, novo, pessoa].map((x) => estadoDaCelula(undefined, x, s)), ['cotacao', 'vazia', 'vazia', 'vazia']); assert.equal(estadoDaCelula(undefined, b, fixo), 'vazia')
  const nao = { s: 's', v: 'buggy', turiva: null, meu: null, ativo: false }
  assert.equal(estadoDaCelula(nao, b, s), 'desligada'); assert.equal(resumoDaGrade([b, h], [s], new Map()).cotacao, 1)
  assert.equal(itemParaSalvar(s, b, undefined, { valor: null, ativo: true }), null, 'nada mudou')
  assert.deepEqual(itemParaSalvar(s, b, undefined, { valor: null, ativo: false }), { tipo: 'tour', servico_id: 's', veiculo_id: 'buggy', preco: null, ativo: false })
  assert.deepEqual(itemParaSalvar(s, b, nao, { valor: null, ativo: true }), { tipo: 'tour', servico_id: 's', veiculo_id: 'buggy', preco: null, ativo: true }, 'religou: volta a sair sob cotação')
})

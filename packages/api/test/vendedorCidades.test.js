// Vendedor por cidade: uma agência em dois estados, cada pessoa só com os pedidos das cidades dela.
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { atendeCidades, cidadesDoVendedor } from '../src/lib/vendedores.js'
import { atende, filtrosDeLugar, mostraCidades, porEstado, semVendedor, textoCidades } from '../../operador/src/lib/vendedores.js'
const { supabase } = await import('../src/supabase.js')
const { dasCidades, esquecerVendedores, soNasCidades, vendedoresParaAvisar, zapsDosVendedores } = await import('../src/services/vendedores.js')
const { filtrarCotacoesDaRegiao, recadoFora, regioesDaAgencia, servicosVendaNaRegiao } = await import('../src/services/regionScope.js')

const J = 'jeri', C = 'cruz', B = 'barreirinhas'
const base = () => ({
  users: [
    { id: 'ag', full_name: 'Agência Exemplo', is_active: true, region_ids: [J, C, B] },
    { id: 'ana', full_name: 'Ana Exemplo', phone: '88911110001', is_active: true, region_ids: [J, C] },
    { id: 'beto', full_name: 'Beto Modelo', phone: '88911110002', is_active: true, region_ids: [B] },
    { id: 'caio', full_name: 'Caio Teste', phone: '88911110003', is_active: true, region_ids: null },
  ],
  agencia_vendedores: ['ana', 'beto', 'caio'].map((user_id) => ({ user_id, operator_id: 'ag', pausado_em: null, removido_em: null })),
  bookings: [
    { id: 'r-jeri', region_id: J }, { id: 'r-barr', region_id: B },
    { id: 'c1', region_id: J, order_group_id: 'g' }, { id: 'c2', region_id: B, order_group_id: 'g' },
    { id: 'd1', region_id: J, order_group_id: 'h' }, { id: 'd2', region_id: B, order_group_id: 'h', status_operational: 'cancelled', status_commercial: 'cancelled' },
  ],
  booking_legs: [{ id: 'p1', booking_id: 'r-barr' }],
  tour_quotes: [{ id: 'q-barr', region_id: B, status: 'pending_quote' }],
  transfer_quotes: [{ id: 't-jeri', region_id: J, status: 'pending_quote' }, { id: 'ida', region_id: J }, { id: 'volta', region_id: J }],
  turiva_transfer_quote_group_legs: [{ group_id: 'gt', quote_id: 'ida' }, { group_id: 'gt', quote_id: 'volta' }],
  reserva_vendedor: [], tours: [], categories: [], transfer_routes: [], transfers: [],
})
let banco
supabase.from = (tabela) => {
  let l = [...(banco[tabela] || [])]
  const q = { select: () => q, order: () => q, limit: () => q, range: () => q, eq: (c, v) => { l = l.filter((r) => r[c] === v); return q }, in: (c, vs) => { l = l.filter((r) => vs.includes(r[c])); return q }, is: (c, v) => { l = l.filter((r) => (r[c] ?? null) === v); return q },
    maybeSingle: async () => ({ data: l[0] || null, error: null }), then: (ok, ruim) => Promise.resolve({ data: l, error: null }).then(ok, ruim) }
  return q
}
beforeEach(() => { banco = base(); esquecerVendedores() })
const pessoa = (cidades) => ({ user: { id: 'ag', user_type: 'operator', ...(cidades ? { so_cidades: cidades } : {}) }, vendedor: { id: 'x', cidades } })
const ids = (l) => l.map((x) => x.id)

test('sem escolha atende todas; com escolha, só as que a agência ainda atende', () => {
  assert.equal(cidadesDoVendedor(null, [J, B]), null); assert.equal(cidadesDoVendedor([], [J, B]), null)
  assert.deepEqual(cidadesDoVendedor([J, C, J], [J, B]), [J])
  assert.deepEqual(cidadesDoVendedor([C], [J, B]), []) // a agência deixou de atender: não recebe nada, e não "todas"
  assert.deepEqual(cidadesDoVendedor([C], null), [])
  assert.ok(atendeCidades(null, [])); assert.ok(!atendeCidades([J], [])); assert.ok(atendeCidades([J], [[J, B], [J]])); assert.ok(!atendeCidades([J], [[J], [B]])); assert.ok(!atendeCidades([], [[J]]))
})
test('fila: some o que é de fora, e o carrinho com um serviço de fora some inteiro', async () => {
  const ver = async (c) => ids(await dasCidades(pessoa(c), banco.bookings.slice(0, 4)))
  assert.deepEqual(await ver([J, C]), ['r-jeri']); assert.deepEqual(await ver([B]), ['r-barr']); assert.deepEqual(await ver([J, B]), ['r-jeri', 'r-barr', 'c1', 'c2']); assert.deepEqual(await ver([]), [])
  assert.equal((await ver(null)).length, 4)
  assert.equal((await dasCidades({ user: { id: 'ag' } }, banco.bookings)).length, 6) // a agência vê tudo
})
test('aceite e resposta pelo link do aviso: só nas cidades da pessoa', async () => {
  const tenta = async (tipo, id, c, campo = 'id') => { let r = 'passou'; await soNasCidades(tipo, campo)({ ...pessoa(c), params: { [campo]: id } }, { status: (s) => ({ json: (d) => { r = [s, d.code] } }) }, (e) => { if (e) throw e }); return r }
  const nao = [403, 'fora_da_cidade']
  assert.deepEqual(await tenta('reserva', 'r-barr', [J]), nao); assert.equal(await tenta('reserva', 'r-jeri', [J]), 'passou')
  assert.deepEqual(await tenta('reserva', 'c1', [J]), nao) // o outro serviço do pedido é de fora
  assert.equal(await tenta('reserva', 'd1', [J]), 'passou') // o de fora já foi cancelado
  assert.deepEqual(await tenta('pedido', 'g', [J], 'groupId'), nao); assert.equal(await tenta('pedido', 'g', [J, B], 'groupId'), 'passou')
  assert.deepEqual(await tenta('perna', 'p1', [J], 'legId'), nao); assert.deepEqual(await tenta('passeio', 'q-barr', [J]), nao); assert.equal(await tenta('passeio', 'q-barr', [B]), 'passou')
  assert.deepEqual(await tenta('translado', 't-jeri', [B]), nao); assert.deepEqual(await tenta('idaEVolta', 'gt', [B]), nao); assert.equal(await tenta('idaEVolta', 'gt', [J]), 'passou')
  assert.equal(await tenta('reserva', 'nao-existe', [J]), 'passou') // a rota responde que não achou
  assert.equal(await tenta('reserva', 'r-barr', null), 'passou')
})
test('avisos do pedido novo: só quem trabalha na cidade', async () => {
  const avisa = (x) => vendedoresParaAvisar(['ag'], { templateKey: 'new_transfer_quote', ...x })
  assert.deepEqual(await avisa({ regiao: B }), ['beto', 'caio']); assert.deepEqual(await avisa({ regiao: C }), ['ana', 'caio'])
  assert.deepEqual(await avisa({}), ['caio']) // sem saber a cidade, só quem atende todas
  const zap = async (onde) => (await zapsDosVendedores(['ag'], onde)).map((v) => v.id)
  assert.deepEqual(await zap({ bookingId: 'r-jeri' }), ['ana', 'caio']); assert.deepEqual(await zap({ bookingId: 'c1' }), ['caio']); assert.deepEqual(await zap({ regiao: B }), ['beto', 'caio'])
  banco.users[0].region_ids = [J, C]; esquecerVendedores(); assert.deepEqual(await zap({ regiao: B }), ['caio'])
})
test('cotações e balcão: o alcance é o da agência menos o que não é da pessoa', async () => {
  const ana = pessoa([J, C]).user
  assert.deepEqual([...(await regioesDaAgencia(supabase, ana))], [J, C]); assert.deepEqual([...(await regioesDaAgencia(supabase, { id: 'ag', user_type: 'operator' }))], [J, C, B])
  assert.deepEqual(ids(await filtrarCotacoesDaRegiao(supabase, 'passeio', ana, banco.tour_quotes)), []); assert.deepEqual(ids(await filtrarCotacoesDaRegiao(supabase, 'passeio', pessoa([B]).user, banco.tour_quotes)), ['q-barr'])
  banco.tours = [{ id: 'ta', region_ids: [B], owner_operator_id: 'ag', is_active: true }]
  assert.equal(await servicosVendaNaRegiao(supabase, ana, ['ta']), false); assert.equal(await servicosVendaNaRegiao(supabase, pessoa([B]).user, ['ta']), true)
  assert.match(recadoFora(ana), /cidade que você não atende/); assert.doesNotMatch(recadoFora({ id: 'ag' }), /você não atende/)
})
test('telas: agrupa por estado, resume e aponta cidade sem vendedor', () => {
  const regioes = [{ id: J, nome: 'Jericoacoara', estado: 'Ceará' }, { id: B, nome: 'Barreirinhas', estado: 'Maranhão' }, { id: C, nome: 'Cruz', estado: 'Ceará' }]
  assert.deepEqual(porEstado(regioes).map((e) => [e.estado, e.cidades.length]), [['Ceará', 2], ['Maranhão', 1]])
  assert.deepEqual(filtrosDeLugar(regioes).map((f) => f.nome), ['Ceará', 'Maranhão']); assert.deepEqual(filtrosDeLugar([regioes[0], regioes[2]]).map((f) => f.nome), ['Jericoacoara', 'Cruz'])
  assert.equal(textoCidades(null, regioes), 'Todas as cidades'); assert.equal(textoCidades([C, J], regioes), 'Jericoacoara e Cruz'); assert.match(textoCidades([], regioes), /não recebe pedidos/)
  assert.equal(textoCidades(['1', '2', '3', '4'], ['1', '2', '3', '4'].map((id) => ({ id, nome: 'C' + id }))), 'C1, C2 e mais 2')
  assert.deepEqual(ids(semVendedor(regioes, [{ cidades: [J, C] }])), [B]); assert.deepEqual(semVendedor(regioes, [{ cidades: [J] }, { cidades: null }]), []); assert.deepEqual(semVendedor(regioes, []), [])
  assert.ok(!mostraCidades(undefined)); assert.ok(!mostraCidades([regioes[0]], { cidades: null })); assert.ok(mostraCidades([regioes[0]], { cidades: [] })); assert.ok(mostraCidades(regioes))
  assert.ok(atende({ cidades: null }, B)); assert.ok(atende({}, B)) // servidor antigo não manda as cidades
})

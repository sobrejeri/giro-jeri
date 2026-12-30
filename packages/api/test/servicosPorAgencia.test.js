// O que cada agência pode fazer (passeios, translados, aluguel) e as telas da loja dela.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { lerBloqueados, telasDaLoja } from '../src/lib/tiposLiberados.js'
import { faltaNaLoja, lerLoja, lojaPublica, lojaSchema } from '../src/lib/lojaAgencia.js'
import { bloqueiosDasAgencias, leitorDeEscolhas, preferenciasDa, servicosBloqueados, tipoBloqueado } from '../src/services/escolhas.js'
import { abrirLoja, telasDaqui } from '../../turista/src/lib/lojaAberta.js'
import { linkCotacao, soAluguel } from '../../turista/src/loja/cotacao.js'
import { liberados, semTipo, soAluga } from '../../operador/src/lib/tiposLiberados.js'
const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')

test('só guarda tipos que existem, e só o Admin muda', () => {
  assert.deepEqual(lerBloqueados(['rental', 'tour', 'tour', 'x']), ['tour', 'rental'])
  for (const v of [undefined, null, 'tour', {}]) assert.deepEqual(lerBloqueados(v), [])
  assert.deepEqual(lerLoja(null).servicos_bloqueados, []); assert.deepEqual(lerLoja({ servicos_bloqueados: ['transfer'] }).servicos_bloqueados, ['transfer'])
  const corpo = lojaSchema.safeParse({ bio: 'oi', servicos_bloqueados: [] })
  assert.ok(!corpo.success || !('servicos_bloqueados' in corpo.data), 'a agência não se libera sozinha')
  assert.ok(!('servicos_bloqueados' in lojaPublica(lerLoja({ servicos_bloqueados: ['tour'] }), {})), 'o site não mostra a regra, só as telas')
})
test('as telas da loja: só as do que ela presta', () => {
  const p = [{ region_id: 'jeri' }], r = [{ region_ids: ['jeri', 'preá'] }], a = [{ id: 1 }], cidades = ['jeri', 'preá']
  assert.deepEqual(telasDaLoja({ cidades, passeios: p, rotas: r, alugueis: a }), { passeios: ['jeri'], transfers: ['jeri', 'preá'], aluguel: true })
  assert.deepEqual(telasDaLoja({ cidades, passeios: p, rotas: r, alugueis: a, bloqueados: ['tour', 'transfer'] }), { passeios: [], transfers: [], aluguel: true })
  assert.deepEqual(telasDaLoja({ cidades, passeios: p, rotas: [], alugueis: [] }), { passeios: ['jeri'], transfers: [], aluguel: [] })
  assert.deepEqual(telasDaLoja({ cidades, passeios: [{}], rotas: [], alugueis: [] }).passeios, cidades, 'sem cidade no cadastro vale em todas')
  assert.deepEqual(telasDaLoja({ passeios: p, rotas: [], alugueis: [] }), { passeios: true, transfers: [], aluguel: [] }, 'agência sem cidade marcada')
  assert.deepEqual(telasDaLoja({ cidades, passeios: null, rotas: null, alugueis: [] }), { passeios: true, transfers: true, aluguel: [] }, 'não deu para ler: nada é escondido')
  // Tudo desligado: a loja ainda abre em alguma tela.
  assert.equal(telasDaLoja({ cidades, passeios: [], rotas: [], alugueis: [] }).passeios, true)
  assert.equal(telasDaLoja({ cidades, passeios: [], rotas: [], alugueis: [], bloqueados: ['tour'] }).transfers, true)
  assert.deepEqual(telasDaLoja({ cidades, passeios: [], rotas: [], alugueis: [], bloqueados: ['tour', 'transfer'] }), { passeios: [], transfers: [], aluguel: true })
})
test('no site: a cidade escolhida decide; sem nada nela, valem as telas da loja inteira', () => {
  const loja = (telas) => abrirLoja({ id: 'ag', slug: 'x', nome: 'X', telas })
  assert.equal(telasDaqui('jeri'), null, 'site oficial: todas')
  loja({ passeios: ['jeri'], transfers: ['jeri', 'preá'], aluguel: [] })
  assert.deepEqual(telasDaqui('jeri'), ['passeios', 'transfers']); assert.deepEqual(telasDaqui('preá'), ['transfers']); assert.deepEqual(telasDaqui('outra'), ['passeios', 'transfers']); assert.deepEqual(telasDaqui(), ['passeios', 'transfers'])
  loja({ passeios: [], transfers: [], aluguel: true }); assert.deepEqual(telasDaqui('qualquer'), ['aluguel']); assert.deepEqual(telasDaqui(), ['aluguel'])
  assert.equal(soAluguel(), true); assert.match(decodeURIComponent(linkCotacao('5588', 'X')), /quero alugar um veículo/)
  loja({ passeios: ['jeri'], transfers: [], aluguel: true }); assert.deepEqual(telasDaqui(), ['passeios', 'aluguel'], 'sem cidade: o que ela presta em qualquer uma')
  assert.equal(soAluguel(), false); assert.match(decodeURIComponent(linkCotacao('5588', 'X')), /quero uma cotação/); assert.match(decodeURIComponent(linkCotacao('5588', 'X', { veiculo: 'Buggy' })), /quero alugar: Buggy/)
  loja(undefined); assert.equal(telasDaqui('jeri'), null, 'servidor antigo: como era')
  abrirLoja(null)
})
test('para ligar a loja: veículos para alugar contam, e o pedido fala do que ela pode vender', () => {
  const pronta = { whatsapp: '5588999990000', bio: 'x' }, m = { foto: 'f', capa: 'c' }
  const falta = (l, x) => faltaNaLoja({ ...pronta, ...l }, { ...m, ...x })
  assert.deepEqual(falta({ servicos_bloqueados: ['tour', 'transfer'] }, {}), ['veículos para alugar'])
  for (const personalizada of [true, false]) assert.deepEqual(falta({ personalizada, servicos_bloqueados: ['tour', 'transfer'] }, { alugueis: 1 }), [])
  assert.deepEqual(falta({}, { alugueis: 2 }), [], 'quem faz de tudo pode começar pelo aluguel')
  assert.deepEqual(falta({}, { rotas: 3 }), ['passeios'], 'na loja simples, translado sozinho não abre')
  assert.deepEqual(falta({ servicos_bloqueados: ['tour'] }, { rotas: 3 }), []); assert.deepEqual(falta({ servicos_bloqueados: ['tour'] }, {}), ['translados'])
  assert.deepEqual(falta({ personalizada: true, servicos_bloqueados: ['transfer'] }, { rotas: 3 }), ['passeios'])
})

const USERS = [{ id: 'A', store_settings: { servicos_bloqueados: ['tour', 'transfer'] } }, { id: 'B', store_settings: { servicos_bloqueados: ['rental'] } }, { id: 'C', store_settings: null }]
const TAB = { users: USERS, tours: [{ id: 't1', owner_operator_id: null }, { id: 'meu', owner_operator_id: 'A' }], transfer_routes: [{ id: 'r1', owner_operator_id: null }],
  operator_service_preferences: [{ operator_id: 'A', entity_type: 'tour', entity_id: 't1', is_active: true }, { operator_id: 'C', entity_type: 'tour', entity_id: 't1', is_active: false }] }
const banco = { from: (t) => { let l = TAB[t] || []; const f = (fn) => { l = l.filter(fn); return q }
  const q = { select: () => q, order: () => q, range: () => q, not: () => q, eq: (k, v) => f((x) => !(k in x) || x[k] === v), in: (k, v) => f((x) => !(k in x) || v.includes(x[k])), is: (k, v) => f((x) => (x[k] ?? null) === v), then: (ok, no) => Promise.resolve({ data: l, error: null }).then(ok, no) }
  return q } }
test('servidor: tipo bloqueado vale para o que ela tinha ligado, o que criou e o pedido sob medida', async () => {
  assert.deepEqual([...await bloqueiosDasAgencias(null, banco)].map(([id, s]) => [id, [...s]]), [['A', ['tour', 'transfer']], ['B', ['rental']]])
  assert.equal(await tipoBloqueado('B', 'rental', banco), true); assert.equal(await tipoBloqueado('B', 'tour', banco), false); assert.equal(await tipoBloqueado('C', 'rental', banco), false)
  assert.deepEqual((await preferenciasDa('A', banco)).filter((p) => p.is_active), [], 'nada ligado')
  const off = await leitorDeEscolhas(['A', 'B', 'C'], banco)
  assert.deepEqual([off('A', 'tour', 't1'), off('A', 'tour', null), off('B', 'tour', 't1'), off('B', 'tour', null), off('C', 'tour', 't1')], [true, true, false, false, true])
  assert.deepEqual(await servicosBloqueados('A', banco), { tipos: ['tour', 'transfer'], passeios: ['t1', 'meu'], rotas: ['r1'] })
  assert.deepEqual(await servicosBloqueados('B', banco), { tipos: ['rental'], passeios: [], rotas: [] })
})
test('painel: menu e abas só do que está liberado', () => {
  const a = { servicos_bloqueados: ['tour', 'transfer'] }, b = { servicos_bloqueados: ['rental'] }
  assert.equal(soAluga(a), true); assert.equal(soAluga(b), false); assert.equal(soAluga({}), false); assert.equal(semTipo(b, 'rental'), true)
  assert.equal(liberados(a), 'Aluguel de veículos'); assert.equal(liberados(b), 'Passeios e Translados'); assert.equal(liberados({}), null); assert.equal(liberados(null), null)
  assert.match(ler('../../operador/src/components/layout/Sidebar.jsx'), /i\.to !== '\/precos' \|\| !soAluga\(user\)/)
})
test('Admin: servidor antigo não mostra os interruptores nem recebe o campo novo', () => {
  assert.match(ler('../../admin/src/components/ServicosLiberados.jsx'), /if \(!Array\.isArray\(agencia\.servicos_bloqueados\)\) return null/)
  assert.match(ler('../../admin/src/pages/Cadastros.jsx'), /\.\.\.\(bloqueados\.length \? \{ bloqueados \} : \{\}\)/)
  assert.match(ler('../src/routes/cadastroAgencia.js'), /escolhe_servicos: true/)
})
test('perfil no site da Turiva: quem só aluga mostra os veículos, sem prometer prioridade', () => {
  const perfil = ler('../../turista/src/pages/PerfilOperador.jsx')
  assert.match(perfil, /const alugueis = lojaVisitada \? \[\] : op\?\.store_alugueis \|\| \[\]/)
  assert.match(perfil, /totalServicos = services\.length \+ rotas\.length \+ alugueis\.length/)
  assert.match(perfil, /!lojaVisitada && services\.length \+ rotas\.length > 0/, 'no aluguel atende quem aceita primeiro')
  assert.match(ler('../src/services/aluguel.js'), /region_id: dela\.get\(v\.id\)/, 'o veículo abre na cidade da agência')
})

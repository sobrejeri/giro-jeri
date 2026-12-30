// O menor valor do mercado no turivabrasil.com, quem recebe o pedido primeiro e o que
// o painel mostra (tela Serviços, folha "Seu preço" e grade Preços).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

process.env.SUPABASE_URL ||= 'http://x'
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { menorValor, quemVendePorMenos } = await import('../src/services/precoDeMercado.js')
const { PESSOA, chaveCelula, estadoDaCelula, itemParaSalvar, linhasDoServico, mapaDeCelulas, precoNoCartao, tabelaDePrecos, textoDoSite } = await import('../../operador/src/lib/gradePrecos.js')
const { rotuloServicoProprio, temPrioridade } = await import('../../operador/src/lib/servicoProprio.js')
const ler = (f) => readFileSync(new URL(f, import.meta.url), 'utf8')

const linha = (preco, quando = '2026-01-01', ativo = true) => ({ preco, ativo, updated_at: quando })
const disputa = (quem, valores, trabalha = () => true) => ({ quem, trabalha, valores: new Map(Object.entries(valores).map(([a, v]) => [a, new Map(Object.entries(v))])) })

test('menor valor: ganha quem cobra menos; sem valor próprio vale o da Turiva', () => {
  const d = disputa(['a', 'b', 'c'], { a: { v: linha(500) }, b: { v: linha(450, '2026-02-02') } })
  assert.deepEqual(menorValor(d, 'v', 600), { preco: 450, quem: new Map([['b', '2026-02-02']]) })
  const caras = disputa(['a', 'b'], { a: { v: linha(700) } })
  assert.deepEqual(menorValor(caras, 'v', 600), { preco: 600, quem: new Map([['b', null]]) })
})
test('menor valor: fica fora quem desligou, não tem o veículo ou não está na disputa', () => {
  const d = disputa(['a', 'b'], { a: { v: linha(300, 'x', false) }, b: { v: linha(500) }, fora: { v: linha(100) } })
  assert.equal(menorValor(d, 'v', 600).preco, 500)
  assert.equal(menorValor(disputa(['a', 'b'], { a: { v: linha(300) }, b: { v: linha(500) } }, (a) => a !== 'a'), 'v', 600, 'v').preco, 500)
  assert.equal(menorValor(disputa([], { a: { v: linha(300) } }), 'v', 600), null)
  assert.equal(menorValor(null, 'v', 600), null)
  // Sob cotação (sem preço da Turiva): só disputa quem pôs valor.
  assert.deepEqual([...menorValor(disputa(['a', 'b'], { a: { v: linha(900) } }), 'v', null).quem.keys()], ['a'])
})
const item = (mercado) => ({ mercado: new Map(Object.entries(mercado).map(([l, quem]) => [l, { preco: 1, quem: new Map(Object.entries(quem)) }])) })
const primeiras = (...x) => quemVendePorMenos(...x).sort()
test('quem recebe primeiro: a única; no empate, todas as empatadas, com valor próprio ou no preço da Turiva', () => {
  assert.deepEqual(primeiras(item({ v: { a: '2026-01-01' } }), ['v']), ['a'])
  assert.deepEqual(primeiras(item({ v: { a: '2026-03-01', b: '2026-01-01' } }), ['v']), ['a', 'b'], 'não importa quem pôs o valor antes')
  assert.deepEqual(primeiras(item({ v: { a: null, b: null } }), ['v']), ['a', 'b'], 'quem cobra mais que a Turiva espera')
  assert.deepEqual(primeiras(item({ v: { a: '2026-01-01', b: null } }), ['v']), ['a', 'b'])
  assert.deepEqual(primeiras(item({}), ['v']), []); assert.deepEqual(primeiras(null, ['v']), [])
})
test('dois veículos: precisa ter o menor nos dois; senão abre para todas', () => {
  assert.deepEqual(primeiras(item({ v: { a: '1', b: '2' }, w: { b: '3' } }), ['v', 'w']), ['b'])
  assert.deepEqual(primeiras(item({ v: { a: '1' }, w: { b: '3' } }), ['v', 'w']), [])
  assert.deepEqual(primeiras(item({ v: { a: '1', b: '2' }, w: { a: '9', b: '3' } }), ['v', 'w']), ['a', 'b'])
})

const brl = (v) => 'R$ ' + v
test('Preços: a célula diz o menor do site e se é o dela', () => {
  assert.equal(textoDoSite({ ativo: true, site: 450, primeira: true }, brl), 'Menor no site: R$ 450 · é o seu')
  assert.equal(textoDoSite({ ativo: true, site: 450, turiva: 490, primeira: false }, brl), 'Menor no site: R$ 450')
  assert.equal(textoDoSite({ ativo: true, site: 450, primeira: false, empate: true }, brl), 'Menor no site: R$ 450 · empatado com o seu')
  for (const c of [undefined, { ativo: true }, { ativo: false, site: 450 }, { ativo: true, site: 490, turiva: 490 }]) assert.equal(textoDoSite(c, brl), null)
})
test('serviço sob cotação: o valor da agência vira preço fixo no cartão', () => {
  const s = { id: 's', tipo: 'tour', modal: 'aereo', sob_cotacao: true, cotacao: true, por_pessoa: false }
  const heli = { id: 'h', modal: 'aereo', passeios: true, translados: true }, buggy = { id: 'b', modal: 'terrestre', passeios: true }
  assert.deepEqual(linhasDoServico(s, [heli, buggy]).map((v) => v.id), ['h'])
  assert.equal(estadoDaCelula(undefined, heli, s), 'cotacao'); assert.equal(precoNoCartao(s, [heli], new Map()), null)
  const mapa = mapaDeCelulas([{ s: 's', v: 'h', turiva: null, meu: 2400, ativo: true }])
  assert.deepEqual(precoNoCartao(s, [heli], mapa), { valor: 2400, porPessoa: false, varios: false, meu: true })
  assert.equal(estadoDaCelula({ ...mapa.get(chaveCelula('s', 'h')), ativo: false }, heli, s), 'desligada')
  assert.deepEqual(itemParaSalvar(s, heli, undefined, { valor: 2400, ativo: true }), { tipo: 'tour', servico_id: 's', veiculo_id: 'h', preco: 2400, ativo: true })
  assert.equal(itemParaSalvar({ ...s, por_pessoa: true }, { id: PESSOA }, undefined, { valor: 90, ativo: true }).veiculo_id, null)
})
test('servidor antigo: sem `mercado`, a tela segue com os textos de antes', () => {
  assert.equal(tabelaDePrecos({ available: true, servicos: [], celulas: [], veiculos: [] })?.mercado ?? false, false)
})

test('aviso do pedido: serviço criado por ela e pedido pelo menor preço', () => {
  const ate = new Date(Date.now() + 6e5).toISOString()
  assert.equal(temPrioridade({}), false); assert.ok(temPrioridade({ menor_valor: true })); assert.ok(temPrioridade({ servico_proprio: true }))
  assert.match(rotuloServicoProprio({ menor_valor: true, prioridade_ate: ate }), /^Você tem o menor preço · só você recebeu até \d\d:\d\d$/)
  assert.match(rotuloServicoProprio({ menor_valor: true, empate: true, prioridade_ate: ate }), /empatado com outra agência · quem aceitar primeiro atende$/)
  assert.match(rotuloServicoProprio({ servico_proprio: true, prioridade_ate: ate }), /^Serviço da sua agência · só ela recebeu até/)
  assert.equal(rotuloServicoProprio({ menor_valor: true, prioridade_ate: '2020-01-01' }), 'Você tem o menor preço · já aberto para outras')
})

test('Serviços e Meu catálogo são uma tela só; os endereços antigos continuam abrindo', () => {
  const app = ler('../../operador/src/App.jsx'), tela = ler('../../operador/src/pages/Servicos.jsx'), menu = ler('../../operador/src/components/layout/Sidebar.jsx')
  assert.match(app, /path="catalogo"\s+element=\{<ParaServicos \/>\}/); assert.match(app, /'\/servicos' \+ useLocation\(\)\.hash/)
  assert.doesNotMatch(menu, /catálogo|\/catalogo/)
  for (const aba of ['passeios', 'rotas', 'veiculos', 'temporadas', 'cupons', 'agenda']) assert.ok(tela.includes(`['${aba}',`), aba)
  assert.match(tela, /Criados por você/); assert.match(tela, /Catálogo da Turiva/)
  for (const f of ['../src/lib/manualAgencia.js', '../src/lib/faqTurivaDados.js', '../src/routes/agencyPrices.js', '../src/routes/agencyServices.js', '../src/services/servicoDesligado.js']) assert.doesNotMatch(ler(f), /Meu catálogo|['"]\/catalogo/, f)
})

test('compartilhado: só disputa quem trabalha com um veículo que faz o passeio', () => {
  const d = disputa(['a', 'b'], { a: { pessoa: linha(80) }, b: { pessoa: linha(70) } }, (a, v) => a === 'a' && v === 'buggy')
  assert.deepEqual([...menorValor(d, 'pessoa', 95, null, ['buggy', 'hilux']).quem.keys()], ['a'], 'b é mais barata, mas não tem com o que ir')
  assert.deepEqual([...menorValor(d, 'pessoa', 95).quem.keys()], ['b'], 'sem veículos no cadastro, não filtra')
})

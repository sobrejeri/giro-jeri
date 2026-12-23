// Serviços próprios da agência: aprovação do admin e pedidos só para a dona.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { servicoSchema, slugServico, podeVerCotacao, servicoParaPainel } from '../src/lib/servicoAgencia.js'
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')

test('cadastro: valida nome/resumo e gera slug único', () => {
  assert.equal(servicoSchema.safeParse({ name: 'Qu', short_description: 'curto' }).success, false)
  const ok = servicoSchema.parse({ name: 'Quadriciclo nas dunas', short_description: 'Passeio de quadriciclo ao pôr do sol', price_from: '150' })
  assert.equal(ok.price_from, 150)
  assert.equal(servicoSchema.safeParse({ name: 'Quadriciclo', short_description: 'Passeio de quadriciclo', owner_operator_id: 'x' }).success, false, 'dono nunca vem do cliente')
  assert.match(slugServico('Passeio à Árvore da Preguiça!', 'ab12cd34-ef'), /^passeio-a-arvore-da-preguica-ab12cd34$/)
  assert.equal(servicoParaPainel({ id: 'a', name: 'X', approval_status: null }).status, 'pending')
})

test('cotação de serviço exclusivo: só a dona e o admin veem e cotam', () => {
  const dona = { id: 'op1', user_type: 'operator' }, outra = { id: 'op2', user_type: 'operator' }, admin = { id: 'ad', user_type: 'admin' }
  assert.ok(podeVerCotacao(null, outra), 'catálogo da Turiva: todos')
  assert.ok(podeVerCotacao('op1', dona)); assert.ok(podeVerCotacao('op1', admin))
  assert.equal(podeVerCotacao('op1', outra), false)
  const q = ler('../src/routes/tourQuotes.js')
  assert.match(q, /\.filter\(\(q\) => podeVerCotacao\(q\.owner_operator_id, req\.user\)\)/)
  assert.match(q, /Este pedido é de um serviço exclusivo de outra agência/)
  assert.ok(q.indexOf('if (dono) {') < q.indexOf('await notifyOperatorsAndAdmin({'), 'pedido exclusivo não vai para todas as agências')
})

test('nasce desligado e pendente; admin aprova; rotas protegidas', () => {
  const r = ler('../src/routes/agencyServices.js')
  assert.match(r, /is_active: false, owner_operator_id: req\.user\.id, approval_status: 'pending'/)
  assert.match(r, /approval_status: aprovar \? 'approved' : 'rejected'[^\n]*is_active: aprovar/)
  assert.match(ler('../src/routes/admin.js'), /router\.use\('\/agency-services', requireAdmin, adminServices\)/)
  const op = ler('../src/routes/operator.js')
  assert.ok(op.indexOf('router.use(operatorServices)') > op.indexOf('router.use(authenticate, requireOperator)'))
  assert.match(ler('../src/services/lojaPedidos.js'), /montar\(\)\.is\('owner_operator_id', null\)/, 'o catálogo da loja não mostra serviços de outras agências')
})

// Ficha do cliente do balcão: totais, vínculo pelo WhatsApp e acesso só da própria agência.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { variantesTelefone, mesmaPessoa, resumoCliente, compraDaFicha } from '../src/lib/pdv.js'
import { telefoneBR } from '../../operador/src/lib/textos.js'

const ler = (c) => readFileSync(new URL(c, import.meta.url), 'utf8')

test('o mesmo WhatsApp com ou sem +55 é o mesmo cliente', () => {
  for (const v of ['88999991000', '5588999991000', '+55 (88) 99999-1000']) assert.deepEqual(variantesTelefone(v), ['88999991000', '5588999991000', '+5588999991000', '+88999991000'])
  assert.ok(variantesTelefone('+351912345678').includes('+351912345678'), 'número de fora continua inteiro')
  assert.deepEqual(variantesTelefone('123'), []); assert.deepEqual(variantesTelefone(null), [])
})

test('telefone dividido (pousada, família): o primeiro nome precisa bater', () => {
  assert.equal(mesmaPessoa('José Teste', 'jose'), true)
  assert.equal(mesmaPessoa('Maria Teste', 'João Teste'), false)
  assert.equal(mesmaPessoa('Maria Teste', null), true)
})

test('totais: cancelada e despesa não contam; a receber separado do comprado', () => {
  const r = resumoCliente([
    { total: '0.1', status: 'paid', kind: 'venda', created_at: '2026-12-01T10:00:00Z' }, { total: '0.2', status: 'paid', kind: 'venda_livre', created_at: '2026-12-03T10:00:00Z' },
    { total: 50, status: 'pending', kind: 'venda', created_at: '2026-12-02T10:00:00Z' }, { total: 999, status: 'cancelled', kind: 'venda', created_at: '2026-12-09T10:00:00Z' },
    { total: 999, status: 'paid', kind: 'despesa', created_at: '2026-12-09T10:00:00Z' },
  ])
  assert.deepEqual(r, { comprado: 0.3, a_receber: 50, compras: 3, ultima_compra: '2026-12-03T10:00:00Z' })
  assert.deepEqual(resumoCliente([]), { comprado: 0, a_receber: 0, compras: 0, ultima_compra: null })
})

test('histórico não leva CPF, repasse nem executor', () => {
  const c = compraDaFicha({ id: '1', kind: 'venda', total: '10', status: 'paid', items: [{ repasse: { valor: 5 } }], detalhes: { cliente_cpf: '52998224725', data_hora: '2026-12-24T09:00' } })
  assert.equal(c.data_servico, '2026-12-24'); assert.equal('detalhes' in c || 'items' in c, false)
})

test('ficha e edição filtram pela agência logada; vencida não edita', async () => {
  const r = ler('../src/routes/pdv.js')
  const trecho = r.slice(r.indexOf("router.get('/clientes/:id'"))
  assert.ok((trecho.match(/\.eq\('operator_id', req\.user\.id\)/g) || []).length >= 3)
  const { acessoVencida } = await import('../src/lib/mensalidade.js')
  assert.equal(acessoVencida('PATCH', '/api/operator/pdv/clientes/x'), 'bloqueado')
  assert.equal(telefoneBR('+5588999991000'), '(88) 99999-1000'); assert.equal(telefoneBR('+351912345678'), '+351912345678')
})

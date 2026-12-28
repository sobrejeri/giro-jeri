import test from 'node:test'
import assert from 'node:assert/strict'
import { cidadeDoPedido, exigirAgencia, SEM_AGENCIA } from '../src/services/regionScope.js'

function banco(dados) {
  return { from(t) {
    let linhas = [...(dados[t] || [])]
    const q = { select: () => q, in: (c, v) => { linhas = linhas.filter((r) => v.includes(r[c])); return q }, eq: (c, v) => { linhas = linhas.filter((r) => r[c] === v); return q },
      contains: (c, v) => { linhas = linhas.filter((r) => v.every((x) => (r[c] || []).includes(x))); return q },
      maybeSingle: async () => ({ data: linhas[0] || null, error: null }), then: (ok) => Promise.resolve({ data: linhas, error: dados.erro || null }).then(ok) }
    return q
  } }
}
const op = (id, region_ids, is_active = true) => ({ id, user_type: 'operator', region_ids, is_active })
const base = {
  tours: [{ id: 'litoral', region_id: 'jeri', category_ids: ['cat'] }, { id: 'da-agencia', region_id: 'jeri', region_ids: ['cruz'], owner_operator_id: 'a2' }],
  categories: [{ id: 'cat', region_ids: ['jeri', 'cruz', 'camocim'] }],
  users: [op('a1', ['jeri']), op('a2', ['jeri', 'cruz']), op('a3', ['camocim'], false)],
}
const pedido = (mais) => ({ service_type: 'tour', service_id: 'litoral', region_id: 'jeri', cidade_id: 'cruz', ...mais })

test('passeio oferecido na cidade escolhida vai para quem atende essa cidade', async () => {
  assert.equal(await cidadeDoPedido(banco(base), pedido()), 'cruz')
  assert.equal(await cidadeDoPedido(banco(base), pedido({ service_id: 'da-agencia' })), 'cruz')
})

test('fica a cidade do cadastro quando a escolhida não serve', async () => {
  const db = banco(base)
  assert.equal(await cidadeDoPedido(db, pedido({ cidade_id: 'natal' })), 'jeri', 'o passeio não é oferecido lá')
  assert.equal(await cidadeDoPedido(db, pedido({ cidade_id: 'camocim' })), 'jeri', 'nenhuma agência ativa lá')
  assert.equal(await cidadeDoPedido(db, pedido(), { paradas: async () => ['a2'] }), 'jeri', 'a única de lá está com a mensalidade vencida')
  assert.equal(await cidadeDoPedido(db, pedido({ service_id: 'sumiu' })), 'jeri')
  assert.equal(await cidadeDoPedido(db, pedido({ cidade_id: undefined })), 'jeri', 'site antigo, sem a cidade')
  assert.equal(await cidadeDoPedido(banco({ ...base, erro: { message: 'fora do ar' } }), pedido()), 'jeri')
})

test('translado já vem com a cidade certa; na loja vale o atendimento da agência', async () => {
  const db = banco(base)
  assert.equal(await cidadeDoPedido(db, pedido({ service_type: 'transfer', region_id: 'jeri' })), 'jeri')
  assert.equal(await cidadeDoPedido(db, pedido(), { lojaId: 'a1' }), 'jeri')
  assert.equal(await cidadeDoPedido(db, pedido(), { lojaId: 'a2' }), 'cruz')
})

test('sem agência ativa na cidade, o pedido é recusado; erro de leitura não trava', async () => {
  const db = banco(base), recusa = { status: 409, message: SEM_AGENCIA }
  await exigirAgencia(db, ['jeri', 'cruz', null])
  await exigirAgencia(db, undefined)
  await assert.rejects(exigirAgencia(db, 'natal'), recusa)
  await assert.rejects(exigirAgencia(db, ['jeri', 'camocim']), recusa, 'a de lá está desligada')
  await assert.rejects(exigirAgencia(db, 'cruz', async () => ['a2']), recusa, 'mensalidade vencida')
  await exigirAgencia(banco({ ...base, erro: { message: 'fora do ar' } }), 'natal')
})

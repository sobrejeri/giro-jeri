// Cobrança por ano (12 meses com desconto) e dias grátis de quem se cadastra.
// Tudo sai de "Pix e valor" no admin; sem ajuste, valem 20% e 30 dias.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { ANO, descontoAnual, diasGratis, emMeses, precoAnual, vencimentoAoPagar } = await import('../src/lib/mensalidade.js')
const { conferirCobranca, gerarCobranca, REF } = await import('../src/services/mensalidadePix.js')
const tela = await import('../../operador/src/lib/mensalidade.js')
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8'), H = '2027-01-10'

test('preço do ano: 12 meses com o desconto, em centavos certos', () => {
  assert.equal(precoAnual(99, 20), 950.4); assert.equal(precoAnual(299, 20), 2870.4); assert.equal(precoAnual(99.9, 20), 959.04); assert.equal(precoAnual(79.99, 15), 815.9); assert.equal(precoAnual(99, 0), 1188)
  assert.equal(precoAnual(null, 20), null); assert.equal(precoAnual(99, null), null)
})
test('nunca ajustado vale o padrão; em branco desliga', () => {
  assert.equal(descontoAnual({}), 20); assert.equal(descontoAnual(undefined), 20); assert.equal(descontoAnual({ desconto_anual: '35' }), 35); assert.equal(descontoAnual({ desconto_anual: '0' }), 0); assert.equal(descontoAnual({ desconto_anual: null }), null); assert.equal(descontoAnual({ desconto_anual: '' }), null)
  assert.equal(diasGratis({}), 30); assert.equal(diasGratis({ dias_gratis: '0' }), 0); assert.equal(diasGratis({ dias_gratis: null }), 0); assert.equal(diasGratis({ dias_gratis: '45' }), 45)
  for (const f of [emMeses, tela.emMeses]) assert.deepEqual([30, 60, 45, 1].map(f), ['1 mês', '2 meses', '45 dias', '1 dia'])
})
test('vencimento do ano: soma o que resta e, na troca de plano, converte pelo preço', () => {
  const l = { plano: 'mensal', pacote: 'essencial', vence_em: '2027-01-25' }, pago = { valor: 99, dias: 30 }
  assert.equal(vencimentoAoPagar(l, 'essencial', 950.4, pago, H, ANO).vence_em, '2028-01-25')
  assert.deepEqual(vencimentoAoPagar(l, 'completo', 2870.4, pago, H, ANO), { vence_em: '2028-01-17', dias_antes: 15, dias_depois: 7 })
  assert.equal(vencimentoAoPagar({ ...l, plano: 'teste', pacote: 'completo' }, 'completo', 2870.4, null, H, ANO).vence_em, '2028-01-25', 'mês grátis não se perde')
  // Pagou o ano no Completo e trocou para o Essencial por mês: vale o que pagou por dia.
  assert.equal(vencimentoAoPagar({ plano: 'mensal', pacote: 'completo', vence_em: '2027-02-09' }, 'essencial', 99, { valor: 2870.4, dias: 365 }, H).dias_depois, Math.ceil(30 * (2870.4 / 365) / 3.3))
})
test('Pix do ano: código próprio, 365 dias no registro', async () => {
  let n = 0; const linhas = [], chamadas = []
  const db = { rpc: async (_f, p) => { chamadas.push(p); return { data: '2028-01-10' } }, from() { const fs_ = []; let acao = 'ler', v, um = false
    const q = new Proxy({}, { get: (_, k) => k === 'then' ? (ok) => { let r; if (acao === 'insert') { r = [{ id: 'id-' + (linhas.length + 1), status: 'pendente', ...v }]; linhas.push(...r) } else { r = linhas.filter((l) => fs_.every((f) => f(l))); if (acao === 'update') r.forEach((l) => Object.assign(l, v)) } ok({ data: um ? r[0] || null : r, error: null }) }
      : ['insert', 'update'].includes(k) ? (x) => (acao = k, v = x, q) : k === 'eq' ? (c, x) => (fs_.push((l) => l[c] === x), q) : ['single', 'maybeSingle'].includes(k) ? () => (um = true, q) : () => q }); return q } }
  const descricoes = [], mp = { createPixPayment: async (x) => { descricoes.push(x.description); return { mp_id: 'mp' + ++n, pix_code: 'c' + n, expires_at: new Date(Date.now() + 18e5).toISOString() } }, getMpPaymentCompleto: async () => ({ status: 'approved', transaction_amount: 299, external_reference: REF + 'id-2' }) }
  const g = (dias) => gerarCobranca({ user: { id: 'a', email: 'a@example.test', full_name: 'A' }, valor: 299, pacote: 'completo', dias, db, mp })
  const mes = await g(undefined), ano = await g(ANO); assert.equal(mes.dias, 30); assert.equal(ano.dias, 365); assert.notEqual(mes.id, ano.id, 'mesmo valor, outro período: outro código'); assert.equal((await g(ANO)).id, ano.id)
  assert.match(descricoes[1], /Completo anual/); await conferirCobranca(linhas[1], { db, mp }); assert.equal(chamadas[0].p_dias, 365)
})
test('o que a agência pode pagar: por ano só com plano; servidor antigo não mostra a opção', () => {
  const p = { id: 'completo', nome: 'Completo', valor: 299, vence_em: '2027-02-09', anual: { valor: 2870.4, vence_em: '2028-01-10', dias_antes: 0, dias_depois: 0 } }, m = { pacote: null, valor: 80, pacotes: [p] }
  assert.equal(tela.temAnual(m), true); assert.deepEqual(tela.opcoesDePagamento(m).map((x) => x.id), [null, 'completo'])
  const [a, ...resto] = tela.opcoesDePagamento(m, 'anual'); assert.equal(resto.length, 0); assert.deepEqual([a.id, a.valor, a.mensal, a.vence_em], ['completo', 2870.4, 299, '2028-01-10'])
  assert.equal(tela.temAnual({ pacotes: [{ id: 'completo', valor: 299 }] }), false); assert.equal(tela.temAnual({}), false)
})
test('regras nas rotas: valor sai do servidor e o admin sabe o período avisado', () => {
  const r = ler('../src/routes/mensalidade.js'), c = ler('../src/routes/cadastroAgencia.js'), adm = ler('../../admin/src/components/Mensalidade.jsx')
  assert.match(r, /porAno \? pacote && precoAnual\(porMes, descontoAnual\(a\)\) : porMes/); assert.match(r, /dias: PERIODOS\[periodo\.data\]/); assert.match(r, /'mensalidade_avisou', \{ pacote: pacote \|\| null, periodo \}/); assert.match(r, /periodo_pedido: avisados/)
  assert.match(c, /avisar\('aprovado', c, \{ token, dias: DIAS_PRIMEIRO_ACESSO, gratis \}\)/); assert.match(adm, /planos && anual \? \{ desconto_anual/, 'servidor antigo não recebe campo que não conhece')
})

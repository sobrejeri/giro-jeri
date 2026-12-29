// Loja da agência, segunda etapa: pedidos exclusivos, resultados do mês e Pix
// automático da mensalidade.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { reservarPedido, pedidosVisiveis, donoDoPedido, soDaLoja, lojaDaCotacao, resultadosDaLoja } = await import('../src/services/lojaPedidos.js')
const { gerarCobranca, conferirCobranca, avisoMensalidade, statusCobranca, conferirPendentes, REF } = await import('../src/services/mensalidadePix.js')
const { esquecer } = await import('../src/services/mensalidade.js')
const { acessoVencida } = await import('../src/lib/mensalidade.js')
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')

// Banco de mentira com o mínimo do supabase-js que estes serviços usam.
function banco(tabelas, { erros = {}, rpc = async () => ({ data: null }) } = {}) {
  return { tabelas, rpc, from(nome) {
    const filtros = []; let acao = 'ler', valor, um = false, n = 0
    const passa = (l) => filtros.every((f) => f(l))
    const q = {
      select: () => q, order: () => q, limit: () => q,
      eq: (c, v) => (filtros.push((l) => String(l[c]) === String(v)), q), in: (c, v) => (filtros.push((l) => v.includes(l[c])), q),
      gt: (c, v) => (filtros.push((l) => l[c] > v), q), gte: (c, v) => (filtros.push((l) => l[c] >= v), q),
      not: (c) => (filtros.push((l) => l[c] != null), q), is: (c, v) => (filtros.push((l) => (l[c] ?? null) === v), q),
      insert: (v) => (acao = 'inserir', valor = v, q), update: (v) => (acao = 'mudar', valor = v, q), delete: () => (acao = 'apagar', q),
      maybeSingle: () => (um = true, q), single: () => (um = true, q),
      then(ok) {
        if (erros[nome]) return ok({ data: null, error: erros[nome] })
        const t = tabelas[nome] ||= []; let r
        if (acao === 'inserir') { r = [{ id: `cob-${t.length + 1}`, status: 'pendente', ...valor }]; t.push(...r) }
        else { r = t.filter(passa); if (acao === 'mudar') r.forEach((l) => Object.assign(l, valor)); if (acao === 'apagar') tabelas[nome] = t.filter((l) => !passa(l)) }
        ok({ data: um ? r[0] || null : r, error: null })
      },
    }
    return q
  } }
}
const A = 'aaaaaaaa-0000-4000-8000-000000000001', B = 'aaaaaaaa-0000-4000-8000-000000000002'
const agencia = (id, username, loja = {}) => ({ id, username, partner_slug: null, full_name: 'Agência ' + username, user_type: 'operator', is_active: true, region_ids:['regiao'], store_settings: { active: true, personalizada: true, whatsapp: '5588999990002', ...loja } })
const op = (id) => ({ id, user_type: 'operator' })

test('pedido da loja nasce reservado para a agência; as outras não veem e não cotam', async () => {
  const db = banco({ users: [agencia(A, 'agencia.exemplo'), agencia(B, 'outra.exemplo')], tour_quotes:[{id:'comum',region_id:'regiao'}] })
  const p = await reservarPedido('passeio', '@Agencia.Exemplo', db)
  assert.equal(p.agencia.id, A); assert.match(p.id, /^[0-9a-f-]{36}$/)
  const linhas = [{ id: p.id }, { id: 'comum' }]
  assert.deepEqual((await pedidosVisiveis('passeio', linhas, op(A), db)).map((q) => [q.id, !!q.da_loja]), [[p.id, true], ['comum', false]])
  assert.deepEqual((await pedidosVisiveis('passeio', linhas, op(B), db)).map((q) => q.id), ['comum'])
  assert.equal((await pedidosVisiveis('passeio', linhas, { id: 'x', user_type: 'admin' }, db)).length, 2)
  assert.equal(await donoDoPedido('passeio', p.id, db), A); assert.equal(await donoDoPedido('passeio', 'comum', db), null)
  // "Minhas reservas" da loja
  assert.deepEqual((await soDaLoja('passeio', linhas, 'agencia.exemplo', db)).map((q) => q.id), [p.id])
  assert.deepEqual(await soDaLoja('passeio', linhas, 'outra.exemplo', db), []); assert.equal((await soDaLoja('passeio', linhas, undefined, db)).length, 2)
  assert.equal((await lojaDaCotacao(p.id, db)).caminho, '/loja/agencia.exemplo'); assert.equal(await lojaDaCotacao('comum', db), null)
})
test('loja básica, desligada, vencida ou inexistente não recebe pedido', async () => {
  for (const [slug, loja, extra] of [['a', { personalizada: false }], ['a', { active: false }], ['a', {}, { agencia_mensalidades: [{ operator_id: A, plano: 'mensal', vence_em: '2020-01-01' }] }], ['nao.existe', {}], ['../x', {}]]) {
    esquecer(A); await assert.rejects(reservarPedido('translado', slug, banco({ users: [agencia(A, 'a', loja)], ...extra })), (e) => e.status === 409 && e.cliente)
  }
  esquecer(A)
  await assert.rejects(reservarPedido('translado', 'a', banco({ users: [agencia(A, 'a')] }, { erros: { loja_pedidos: { code: '42P01' } } })), (e) => e.status === 503 && e.cliente)
})
test('sem a tabela nada muda; com o banco fora, não mostra pedido de outra loja', async () => {
  assert.equal((await pedidosVisiveis('passeio', [{ id: 1 }], op(B), banco({ users:[agencia(B,'b')], tour_quotes:[{id:1,region_id:'regiao'}] }, { erros: { loja_pedidos: { code: 'PGRST205' } } }))).length, 1)
  await assert.rejects(pedidosVisiveis('passeio', [{ id: 1 }], op(B), banco({}, { erros: { loja_pedidos: { code: '08006', message: 'fora' } } })))
})
test('as rotas aplicam a exclusividade na lista, no histórico, no valor e na reserva', () => {
  const t = ler('../src/routes/tourQuotes.js'), r = ler('../src/routes/transfers.js')
  for (const [s, tipo] of [[t, 'passeio'], [r, 'translado']]) {
    assert.ok(s.includes(`pedidosVisiveis('${tipo}'`)); assert.ok(s.includes(`podeVerCotacao(await donoDoPedido('${tipo}', existing.id), req.user)`))
    assert.match(s, new RegExp(`await donoDoPedido\\('${tipo}', quote\\.id\\) \\|\\| .{0,120}\\|\\| quote\\.quoted_by_user_id`)); assert.ok(s.includes(`soDaLoja('${tipo}', data, req.query.loja)`))
    // o aviso geral às agências fica depois do retorno do pedido da loja
    assert.ok(s.indexOf('da_loja: true })') < s.lastIndexOf(tipo === 'passeio' ? 'notifyOperatorsNewTourQuote(supabase' : 'notifyOperatorsNewQuote(supabase'))
  }
  assert.equal(r.split("pedidosVisiveis('translado'").length, 3, 'pendentes e histórico')
})

test('resultados: mês atual contra o mesmo trecho do mês anterior, só reserva paga', async () => {
  const dia = (d, v, c) => ({ operator_id: A, dia: d, visitas: v, contatos: c })
  const db = banco({ loja_movimento_dia: [dia('2027-02-01', 5, 1), dia('2027-02-10', 7, 2), dia('2027-01-10', 3, 1), dia('2027-01-11', 90, 9), { ...dia('2027-02-10', 99, 9), operator_id: B }],
    loja_pedidos: [{ operator_id: A, cotacao_id: 'q1', created_at: '2027-02-02T12:00:00Z' }, { operator_id: A, cotacao_id: 'q2', created_at: '2027-02-03T12:00:00Z' }, { operator_id: A, cotacao_id: 'q0', created_at: '2027-01-05T12:00:00Z' }],
    bookings: [{ service_id: 'q1', status_commercial: 'paid', total_amount: '350.10' }, { service_id: 'q2', status_commercial: 'awaiting_payment', total_amount: 900 }] })
  const r = await resultadosDaLoja(A, { db, agora: Date.parse('2027-02-10T15:00:00Z') })
  assert.deepEqual(r.atual, { visitas: 12, contatos: 3, pedidos: 2, reservas: 1, valor: 350.1 })
  assert.deepEqual(r.anterior, { visitas: 3, contatos: 1, pedidos: 1 })
  assert.equal((await resultadosDaLoja(A, { db: banco({}, { erros: { loja_movimento_dia: { code: '42P01' } } }) })).available, false)
})

const user = { id: A, email: 'agencia@example.test', full_name: 'Agência Exemplo' }
const montar = (pg = {}) => {
  const chamadas = [], avisos = []; let n = 0
  const db = banco({}, { rpc: async (nome, p) => { chamadas.push([nome, p]); return db.falha ? { error: { message: db.falha } } : { data: '2027-03-10' } } })
  const mp = { createPixPayment: async (x) => { n += 1; mp.pedido = x; return { mp_id: 'mp' + n, pix_code: 'codigo' + n, qr_base64: 'qr', expires_at: new Date(Date.now() + 30 * 60e3).toISOString() } }, getMpPaymentCompleto: async () => mp.pg }
  mp.pg = { status: 'approved', transaction_amount: 99.9, external_reference: REF + 'cob-1', ...pg }
  return { db, mp, chamadas, avisos, opc: { db, mp, avisar: (a) => avisos.push(['agencia', a]), avisarAdmin: (a) => avisos.push(['admin', a]) }, total: () => n }
}
test('Pix: mesmo código enquanto vale; aprovado registra uma vez só e avisa a agência', async () => {
  const m = montar(); const c = await gerarCobranca({ user, valor: 99.9, db: m.db, mp: m.mp })
  assert.equal(c.pix_code, 'codigo1'); assert.equal(m.mp.pedido.externalRef, REF + 'cob-1'); assert.equal(m.mp.pedido.amount, 99.9)
  assert.equal((await gerarCobranca({ user, valor: 99.9, db: m.db, mp: m.mp })).id, c.id); assert.equal(m.total(), 1)
  await gerarCobranca({ user, valor: 120, db: m.db, mp: m.mp }); assert.equal(m.total(), 2, 'valor mudou: código novo')
  m.mp.pg.status = 'pending'; assert.equal(await statusCobranca('cob-1', A, m.opc), 'pendente'); assert.equal(m.chamadas.length, 0)
  m.mp.pg.status = 'approved'
  const [r] = await Promise.all([avisoMensalidade('mp1', m.opc), conferirCobranca({ ...m.db.tabelas.agencia_mensalidade_cobrancas[0] }, m.opc)]); assert.equal(r, true)
  assert.ok(m.chamadas.every(([n, p]) => n === 'registrar_mensalidade' && p.p_chave === 'cob-1' && p.p_operator === A && p.p_dias === 30), 'a chave é a cobrança: o banco não soma duas vezes')
  assert.equal(m.avisos.length, 1); assert.equal(m.avisos[0][0], 'agencia'); assert.match(m.avisos[0][1].body, /10\/03\/2027/)
  assert.equal(await statusCobranca('cob-1', A, m.opc), 'pago'); assert.equal(await statusCobranca('cob-1', B, m.opc), null, 'cobrança de outra agência')
})
test('Pix que não bate, ou de agência sem cobrança, não libera: vai para o admin conferir', async () => {
  for (const [pg, falha] of [[{ transaction_amount: 1 }], [{ external_reference: 'outro' }], [{}, 'mensalidade_nao_iniciada']]) {
    const m = montar(pg); m.db.falha = falha; await gerarCobranca({ user, valor: 99.9, db: m.db, mp: m.mp })
    assert.equal(await statusCobranca('cob-1', A, m.opc), 'revisar'); assert.deepEqual(m.avisos.map((a) => a[0]), ['admin'])
  }
  const m = montar(); await gerarCobranca({ user, valor: 99.9, db: m.db, mp: m.mp }); m.db.falha = 'fora do ar'
  await assert.rejects(statusCobranca('cob-1', A, m.opc)); assert.equal(m.db.tabelas.agencia_mensalidade_cobrancas[0].status, 'pendente', 'erro do banco: tenta de novo')
  m.db.falha = null; m.mp.pg = null; assert.equal(await statusCobranca('cob-1', A, m.opc), 'pendente', 'Mercado Pago fora do ar')
})
test('aviso de outro pagamento segue o caminho normal; código velho sem pagamento para de ser consultado', async () => {
  const m = montar(); assert.equal(await avisoMensalidade('999', m.opc), false)
  assert.equal(await avisoMensalidade('999', { ...m.opc, db: banco({}, { erros: { agencia_mensalidade_cobrancas: { code: '42P01' } } }) }), false)
  await gerarCobranca({ user, valor: 99.9, db: m.db, mp: m.mp }); m.db.tabelas.agencia_mensalidade_cobrancas[0].expira_em = '2020-01-01T00:00:00Z'; m.mp.pg.status = 'pending'
  await conferirPendentes(m.opc); assert.equal(m.db.tabelas.agencia_mensalidade_cobrancas[0].status, 'expirado')
  // estorno depois de liberar: não bloqueia sozinho, avisa o admin uma vez
  const e = montar(); await gerarCobranca({ user, valor: 99.9, db: e.db, mp: e.mp }); await avisoMensalidade('mp1', e.opc); e.mp.pg.status = 'refunded'
  await avisoMensalidade('mp1', e.opc); await avisoMensalidade('mp1', e.opc); assert.deepEqual(e.avisos.map((a) => a[0]), ['agencia', 'admin'])
  const pag = ler('../src/routes/payments.js'); assert.ok(pag.indexOf('await avisoMensalidade(gatewayId)') > pag.indexOf('await avisoSinal(supabase,gatewayId)'))
  assert.equal(acessoVencida('POST', '/api/operator/mensalidade/pix'), 'livre'); assert.equal(acessoVencida('GET', '/api/operator/mensalidade/pix/x'), 'livre')
})


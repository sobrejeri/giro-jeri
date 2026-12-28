// Planos da agência: Essencial (só valores fixos) e Completo (cotação e zero
// comissão na loja própria). A conversão de dias também existe no banco, em
// turiva_converter_dias (migração 20261227100000).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { converterDias, precoDoPacote, situacao, vencimentoAoPagar } = await import('../src/lib/mensalidade.js')
const { agenciasSemCotacao, comCotacao, esquecer, planosProntos, semCotacao } = await import('../src/services/mensalidade.js')
const { marcarReservasDaLoja, pedidosVisiveis, reservarPedido, vendasSemComissao } = await import('../src/services/lojaPedidos.js')
const { linhasDaReserva, repasseDoSinal, reservasDeSinal } = await import('../src/services/razaoSinal.js')
const { aposSinalConfirmado, garantirRepassesDaLoja } = await import('../src/services/sinalConfirmado.js')
const { conferirCobranca, gerarCobranca, REF } = await import('../src/services/mensalidadePix.js')
const { montarLinhaFila } = await import('../src/services/payoutQueue.js')
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const H = '2027-01-10'

function banco(tabelas, { erros = {}, rpc = async () => ({ data: null }) } = {}) {
  return { tabelas, rpc, from(nome) {
    const filtros = []; let acao = 'ler', valor, um = false, de = 0, ate = 1e9
    const q = new Proxy({}, { get: (_, k) => {
      if (k === 'then') return (ok) => {
        const err = typeof erros[nome] === 'function' ? erros[nome](acao) : erros[nome]
        if (err) return ok({ data: null, error: err })
        const t = tabelas[nome] ||= []; let r
        if (acao === 'insert' || acao === 'upsert') { r = [].concat(valor).map((v) => ({ id: `id-${t.length + 1}`, status: 'pendente', ...v })); t.push(...r) }
        else { r = t.filter((l) => filtros.every((f) => f(l))); if (acao === 'update') r.forEach((l) => Object.assign(l, valor)) }
        r = r.slice(de, ate + 1); ok({ data: um ? r[0] || null : r, error: null })
      }
      if (['insert', 'update', 'upsert'].includes(k)) return (v) => (acao = k, valor = v, q)
      if (k === 'eq') return (c, v) => (filtros.push((l) => String(l[c]) === String(v)), q)
      if (k === 'in') return (c, v) => (filtros.push((l) => v.includes(l[c])), q)
      if (k === 'is') return (c, v) => (filtros.push((l) => (l[c] ?? null) === v), q)
      if (k === 'not') return (c) => (filtros.push((l) => l[c] != null), q)
      if (k === 'gt' || k === 'gte') return (c, v) => (filtros.push((l) => l[c] >= v), q)
      if (k === 'range') return (a, b) => (de = a, ate = b, q)
      if (k === 'maybeSingle' || k === 'single') return () => (um = true, q)
      return () => q
    } })
    return q
  } }
}
const A = 'aaaaaaaa-0000-4000-8000-0000000000a1', B = 'aaaaaaaa-0000-4000-8000-0000000000b2'
const op = (id) => ({ id, user_type: 'operator' })
const plano = (pacote, id = A, extra = {}) => ({ operator_id: id, plano: 'mensal', pacote, vence_em: '2099-01-01', ...extra })

test('preço: o combinado vale só para o plano da agência; o outro sai pela tabela', () => {
  const a = { valor_padrao: '80', valor_essencial: '99', valor_completo: '299' }
  assert.equal(precoDoPacote({ pacote: 'essencial', valor: 70 }, a, 'essencial'), 70)
  assert.equal(precoDoPacote({ pacote: 'essencial', valor: 70 }, a, 'completo'), 299)
  assert.equal(precoDoPacote({ pacote: null, valor: null }, a, null), 80, 'sem plano: como sempre foi')
  assert.equal(precoDoPacote({ pacote: 'completo' }, { valor_padrao: '80' }, 'completo'), null, 'plano sem preço não herda o valor antigo')
  assert.equal(situacao({ plano: 'mensal', pacote: 'completo', vence_em: H }, H).pacote, 'completo'); assert.equal(situacao({ plano: 'mensal', vence_em: H }, H).pacote, null)
})
test('troca de plano: os dias que restam valem o mesmo dinheiro', () => {
  assert.equal(converterDias(40, 99 / 30, 299 / 30), 14); assert.equal(converterDias(15, 299 / 30, 99 / 30), 46)
  assert.equal(converterDias(12, null, 5), 12); assert.equal(converterDias(-3, 1, 1), 0)
  const l = { plano: 'mensal', pacote: 'essencial', vence_em: '2027-01-25' }, pago = { valor: 99, dias: 30 }
  assert.deepEqual(vencimentoAoPagar(l, 'completo', 299, pago, H), { vence_em: '2027-02-14', dias_antes: 15, dias_depois: 5 })
  assert.equal(vencimentoAoPagar(l, 'essencial', 99, pago, H).vence_em, '2027-02-24', 'mesmo plano só soma')
  assert.equal(vencimentoAoPagar({ ...l, plano: 'teste' }, 'completo', 299, null, H).vence_em, '2027-02-24', 'dias de teste não se perdem')
  assert.equal(vencimentoAoPagar({ ...l, vence_em: '2026-12-01' }, 'completo', 299, pago, H).vence_em, '2027-02-09', 'vencida conta de hoje')
})

test('Essencial fica sem cotação; Completo, sem plano, admin e banco sem a migração ficam como sempre', async () => {
  const com = (l, erros) => banco({ agencia_mensalidades: [].concat(l) }, { erros })
  for (const [l, esperado] of [[plano('essencial'), true], [plano('completo'), false], [plano(null), false], [plano(undefined), false], [[], false]]) { esquecer(A); assert.equal(await semCotacao(op(A), com(l)), esperado) }
  esquecer(A); assert.equal(await semCotacao({ id: A, user_type: 'admin' }, com(plano('essencial'))), false)
  esquecer(A); assert.equal(await semCotacao(op(A), com([], { agencia_mensalidades: { code: 'XX', message: 'fora' } })), false, 'na dúvida, não tira nada')
  const dois = com([plano('essencial'), plano('completo', B)])
  assert.deepEqual(await comCotacao([{ id: A }, { id: B }, { id: 'c' }], dois), [{ id: B }, { id: 'c' }])
  assert.deepEqual(await agenciasSemCotacao(com([], { agencia_mensalidades: { code: '42703' } })), []); assert.equal(await planosProntos(com([], { agencia_mensalidades: { code: '42703' } })), false)
})
test('loja do Essencial não recebe cotação; na fila geral só vê o que já é dela', async () => {
  const loja = { id: A, username: 'agencia.exemplo', full_name: 'Agência Exemplo', user_type: 'operator', is_active: true, store_settings: { active: true, personalizada: true, whatsapp: '5588999990002' } }
  esquecer(A); await assert.rejects(reservarPedido('passeio', 'agencia.exemplo', banco({ users: [loja], agencia_mensalidades: [plano('essencial')] })), (e) => e.status === 409 && /valores fixos/.test(e.message))
  esquecer(A); assert.ok((await reservarPedido('passeio', 'agencia.exemplo', banco({ users: [loja], agencia_mensalidades: [plano('completo')] }))).id)
  const db = banco({ users: [{ id:A, region_ids:['regiao'] }, { id:B, region_ids:['regiao'] }], agencia_mensalidades: [plano('essencial')], loja_pedidos: [{ tipo: 'passeio', cotacao_id: 'antiga', operator_id: A }, { tipo: 'passeio', cotacao_id: 'outra', operator_id: B }],
    tour_quotes: [{ id: 'comum', region_id:'regiao' }, { id: 'respondida', quoted_by_user_id: A, region_id:'regiao' }, { id: 'servico', tour_id: 't1', region_id:'regiao' }, { id: 'alheio', tour_id: 't2', region_id:'regiao' }, { id:'servico-fora',tour_id:'t1',region_id:'outra-regiao' }, { id:'comum-fora',region_id:'outra-regiao' }], tours: [{ id: 't1', owner_operator_id: A }, { id: 't2', owner_operator_id: B }] })
  const fila = ['antiga', 'outra', 'comum', 'respondida', 'servico', 'alheio', 'servico-fora', 'comum-fora'].map((id) => ({ id }))
  esquecer(A); assert.deepEqual((await pedidosVisiveis('passeio', fila, op(A), db)).map((q) => q.id), ['antiga', 'respondida', 'servico'], 'o que já foi pedido continua até o fim')
  esquecer(B); assert.deepEqual((await pedidosVisiveis('passeio', fila, op(B), db)).map((q) => q.id), ['outra', 'comum', 'respondida', 'servico', 'alheio'])
  esquecer(A); esquecer(B)
})

const reserva = (id, x = {}) => ({ id, operator_id: A, service_id: 't1', service_type: 'tour', booking_code: 'GJ1', region_id: null, status_commercial: 'paid', payment_status: 'approved', user_id: 'cli', ...x })
test('comissão zero: compra na loja (id) ou cotação da loja (service_id), só com a agência dona', async () => {
  const db = banco({ loja_pedidos: [{ cotacao_id: 'r1', operator_id: A, sem_comissao: true }, { cotacao_id: 'q1', operator_id: A, sem_comissao: true }, { cotacao_id: 'r3', operator_id: A, sem_comissao: false }] })
  const lista = [reserva('r1'), reserva('r2', { service_id: 'q1' }), reserva('r3'), reserva('r1b', { service_id: 'x' }), reserva('r1', { operator_id: B })]
  assert.deepEqual([...await vendasSemComissao(lista.slice(0, 4), db)], ['r1', 'r2']); assert.equal((await vendasSemComissao([lista[4]], db)).size, 0, 'passou para outra agência: comissão normal')
  for (const code of ['42703', '42P01']) assert.equal((await vendasSemComissao(lista, banco({}, { erros: { loja_pedidos: { code } } }))).size, 0)
  await assert.rejects(vendasSemComissao(lista, banco({}, { erros: { loja_pedidos: { code: '08006' } } })))
})
const soma = (l, tipo) => Math.round(l.filter((x) => x.entry_type === tipo).reduce((s, x) => s + x.amount, 0) * 100) / 100
test('contas de R$ 1.000 com sinal de R$ 150: Completo x comissão de 15%', () => {
  const base = { booking: reserva('r1'), origem: 'pix', em: '2027-01-10T12:00:00Z', total: 100000, sinal: 15000, saldo: 85000, taxa: 149 }
  const sem = linhasDaReserva({ ...base, comissao: 0, semComissao: true }), com = linhasDaReserva({ ...base, comissao: 15000 })
  assert.equal(repasseDoSinal({ ...base, comissao: 0, semComissao: true }), 14851); assert.equal(repasseDoSinal({ ...base, comissao: 15000 }), 0)
  assert.deepEqual(['booking_gross', 'commission_platform', 'gateway_fee', 'taxa_agencia', 'payout_operator'].map((t) => soma(sem, t)), [1000, 0, 0, 1.49, 998.51])
  assert.deepEqual(['booking_gross', 'commission_platform', 'gateway_fee', 'taxa_agencia', 'payout_operator'].map((t) => soma(com, t)), [1000, 150, 1.49, 0, 850])
  assert.equal(soma(sem, 'booking_gross'), Math.round((soma(sem, 'payout_operator') + soma(sem, 'taxa_agencia')) * 100) / 100, 'nada some')
  const linha = montarLinhaFila({ ...reserva('r1'), completed_at: '2027-01-11T12:00:00Z', operator: { id: A, is_active: true, full_name: 'Agência' }, sinal: { total: 1000, saldo: 850, comissao: 0, sem_comissao: true, taxa: 1.49 },
    payments: [{ status: 'approved', amount_gross: 150 }], booking_payouts: [{ id: 'p', kind: 'commission', amount: 148.51, status: 'pending', payee_user_id: A }] })
  assert.deepEqual([linha.situacao, linha.plataforma_valor, linha.operador_valor, linha.sem_comissao, linha.taxa_agencia], ['pronto_para_liberar', 0, 148.51, true, 1.49])
})

const venda = (semCom, extra = {}) => banco({ bookings: [reserva('r1')], booking_sinal_plans: [{ booking_id: 'r1', total_centavos: 100000, sinal_centavos: 15000, saldo_centavos: 85000 }],
  system_settings: [{ setting_key: 'payment_split_admin_pct', setting_value: '15' }], loja_pedidos: [{ cotacao_id: 'r1', operator_id: A, sem_comissao: semCom }], ...extra })
test('sinal confirmado: na loja do Completo o repasse nasce com o sinal menos a taxa; no Essencial, nada', async () => {
  const avisos = [], efeitos = { notifyBookingPaid: (_b, p) => avisos.push(p), sendConfirmationEmail: async () => {}, recordAffiliateCommission: async () => {} }
  const c = venda(true); assert.equal((await aposSinalConfirmado('r1', { db: c, efeitos })).feito, true)
  assert.deepEqual(c.tabelas.booking_payouts.map((p) => [p.kind, p.payee_user_id, p.amount, p.status]), [['commission', A, 148.51, 'pending']]); assert.equal(avisos[0].sinal.repasse, 14851)
  const w = venda(true); await aposSinalConfirmado('r1', { db: w, efeitos, origem: 'externo' }); assert.equal(w.tabelas.booking_payouts[0].amount, 150, 'sinal pelo WhatsApp não tem taxa')
  const e = venda(false); await aposSinalConfirmado('r1', { db: e, efeitos }); assert.equal(e.tabelas.booking_payouts, undefined); assert.equal(avisos[2].sinal.repasse, undefined)
})
test('conferência de hora em hora lança só o que faltou, uma vez', async () => {
  const agora = new Date().toISOString(), db = venda(true, { turiva_pix_sinal: [{ booking_id: 'r1', aprovado: agora, teste: false, revisao: false }] })
  assert.equal((await reservasDeSinal({ db }))[0].semComissao, true)
  assert.equal(await garantirRepassesDaLoja({ db }), 1); assert.equal(db.tabelas.booking_payouts[0].amount, 148.51); assert.equal(await garantirRepassesDaLoja({ db }), 0)
  assert.equal(await garantirRepassesDaLoja({ db: venda(false, { turiva_pix_sinal: [{ booking_id: 'r1', aprovado: agora, teste: false, revisao: false }] }) }), 0)
})
test('marca da loja insiste; sem conseguir, avisa o admin e não derruba a compra', async () => {
  let n = 0; const db = banco({}, { erros: { loja_pedidos: () => (++n < 3 ? { code: '08006', message: 'fora' } : null) } })
  assert.equal(await marcarReservasDaLoja([reserva('r1')], A, db, { espera: 1 }), true); assert.equal(db.tabelas.loja_pedidos.length, 1)
  const avisos = []; assert.equal(await marcarReservasDaLoja([reserva('r1')], A, banco({}, { erros: { loja_pedidos: { code: '08006' } } }), { espera: 1, avisar: (a) => avisos.push(a) }), false); assert.match(avisos[0].body, /GJ1/)
  assert.equal(await marcarReservasDaLoja([reserva('r1')], A, banco({}, { erros: { loja_pedidos: { code: '23505' } } }), { espera: 1 }), true, 'já estava marcada')
})

test('Pix do plano: um código por plano, e o plano segue até o registro', async () => {
  let n = 0; const chamadas = [], db = banco({}, { rpc: async (f, p) => { chamadas.push(p); return { data: '2027-03-10' } } })
  const mp = { createPixPayment: async (x) => ({ mp_id: 'mp' + ++n, pix_code: 'c' + n, expires_at: new Date(Date.now() + 18e5).toISOString(), d: x.description }), getMpPaymentCompleto: async () => ({ status: 'approved', transaction_amount: 299, external_reference: REF + 'id-1' }) }
  const user = op(A), g = (pacote, valor) => gerarCobranca({ user, valor, pacote, db, mp })
  const c = await g('completo', 299); assert.equal((await g('completo', 299)).id, c.id); assert.notEqual((await g('essencial', 299)).id, c.id, 'mesmo valor, outro plano: outro código'); assert.notEqual((await g(null, 299)).id, c.id)
  await conferirCobranca(db.tabelas.agencia_mensalidade_cobrancas[0], { db, mp }); assert.equal(chamadas[0].p_pacote, 'completo')
  const semPlano = { ...db.tabelas.agencia_mensalidade_cobrancas[2], id: 'id-1', status: 'pendente', mp_id: 'x' }; await conferirCobranca(semPlano, { db, mp }); assert.equal('p_pacote' in chamadas[1], false, 'sem plano, chama como o banco antigo entende')
})

test('regras aplicadas nas rotas', () => {
  const cat = ler('../src/services/catalogoAgencia.js'), wpp = ler('../src/services/whatsapp.js'), not = ler('../src/services/notify.js')
  assert.match(cat, /quote_only\.not\.is\.true,owner_operator_id\.not\.in/); assert.match(cat, /and\(quote_only\.is\.true,owner_operator_id\.not\.in/)
  assert.equal(wpp.match(/await operadoresDaCotacao\(/g).length, 2); assert.match(not, /operadoresDaCotacao\(supabase, fleetModalSlug, servico\)/)
  for (const f of ['tourQuotes', 'transfers']) assert.match(ler(`../src/routes/${f}.js`), /await semCotacao\(req\.user\) && [^\n]*COTACAO_NO_COMPLETO/)
  const c = ler('../src/routes/agencyCatalog.js'); assert.equal(c.match(/f\.sob_cotacao && await semCotacao\(req\.user\)/g).length, 2); assert.match(c, /ativo && atual\.quote_only && await semCotacao/)
  assert.match(ler('../src/routes/payments.js'), /vendasSemComissao\(\[booking\]\)\)\.has\(booking\.id\)\) return/); assert.match(ler('../src/services/notificationScheduler.js'), /garantirRepassesDaLoja\(\)/)
  const sql = ler('../../../supabase/migrations/20261227100000_turiva_planos_agencia.sql')
  assert.match(sql, /BEFORE INSERT ON public\.loja_pedidos/); assert.match(sql, /DROP FUNCTION IF EXISTS public\.registrar_mensalidade\(uuid, numeric, integer, text, text, uuid, uuid\)/)
})

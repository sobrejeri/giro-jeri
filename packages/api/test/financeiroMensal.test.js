// Fechamento financeiro do admin: mês escolhido, mensalidades, resultado por
// agência e a planilha do contador precisam fechar no mesmo número.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { intervalo } = await import('../src/services/periodos.js')
const { lerRazao, mensalidadesDoPeriodo, repassesDasReservas, sinaisCancelados, situacaoDasMensalidades } = await import('../src/services/financeiroMes.js')
const { reservasDeSinal } = await import('../src/services/razaoSinal.js')
const { vendasDaLoja, vendasSemComissao } = await import('../src/services/lojaPedidos.js')
const fin = await import('../../admin/src/lib/financeiro.js')

function banco(tabelas, erros = {}) {
  return { from(nome) {
    const filtros = []; let um = false, de = 0, ate = 999
    const q = new Proxy({}, { get: (_, k) => {
      if (k === 'then') return (ok) => {
        if (erros[nome]) return ok({ data: null, error: erros[nome] })
        const r = (tabelas[nome] || []).filter((l) => filtros.every((f) => f(l))).slice(de, Math.min(ate, de + 999) + 1)
        ok({ data: um ? r[0] || null : r, error: null })
      }
      if (k === 'eq') return (c, v) => (filtros.push((l) => String(l[c]) === String(v)), q)
      if (k === 'neq') return (c, v) => (filtros.push((l) => l[c] !== v), q)
      if (k === 'in') return (c, v) => (filtros.push((l) => v.includes(l[c])), q)
      if (k === 'is') return (c, v) => (filtros.push((l) => (l[c] ?? null) === v), q)
      if (k === 'not') return (c) => (filtros.push((l) => l[c] != null), q)
      if (k === 'gte') return (c, v) => (filtros.push((l) => l[c] >= v), q)
      if (k === 'lt') return (c, v) => (filtros.push((l) => l[c] < v), q)
      if (k === 'range') return (a, b) => (de = a, ate = b, q)
      if (k === 'maybeSingle') return () => (um = true, q)
      return () => q
    } })
    return q
  } }
}
const A = 'a1', B = 'b2', NOV = intervalo({ mes: '2026-11' })

test('mês inteiro em Jeri: começa à meia-noite do dia 1 e termina antes do mês seguinte', () => {
  assert.deepEqual(NOV, { mes: '2026-11', de: '2026-11-01T03:00:00.000Z', ate: '2026-12-01T03:00:00.000Z' })
  assert.equal(intervalo({ mes: '2026-12' }).ate, '2027-01-01T03:00:00.000Z')
  assert.equal(intervalo({}, '2026-12-23').de, '2026-12-01T03:00:00.000Z'); assert.equal(intervalo({ period: 'day' }, '2026-12-23').ate, null)
  for (const mes of ['2026-13', '2026-1', 'x', '2026-11-01']) assert.throws(() => intervalo({ mes }), (e) => e.status === 400)
  assert.equal(fin.mudarMes('2026-12', 1), '2027-01'); assert.equal(fin.mudarMes('2027-01', -1), '2026-12'); assert.equal(fin.nomeDoMes('2026-03'), 'Março de 2026')
  assert.equal(fin.mesAtual(Date.parse('2027-01-01T02:30:00Z')), '2026-12', 'às 23h30 do dia 31 ainda é dezembro')
  const agora = Date.parse('2026-12-23T12:00:00Z'), g = fin.pontosDoGrafico
  const nov = g(NOV, 'month', [{ date: '2026-11-05', mensalidade: 299 }], agora); assert.equal(nov.length, 30); assert.deepEqual(nov[4], { date: '2026-11-05', mensalidade: 299 }); assert.deepEqual(nov[5], { date: '2026-11-06' })
  assert.equal(g(intervalo({ mes: '2026-12' }), 'month', [], agora).at(-1).date, '2026-12-23')
  const ano = g(intervalo({ period: 'year' }, '2026-12-23'), 'year', [{ date: '2026-11-05', mensalidade: 299 }, { date: '2026-11-30', mensalidade: 99, pix: 0.1 }], agora)
  assert.equal(ano.length, 12); assert.deepEqual(ano[10], { date: '2026-11-01', mensalidade: 398, pix: 0.1 })
})

test('razão com mais de mil linhas é lido até o fim', async () => {
  const db = banco({ financial_ledger: Array.from({ length: 2300 }, (_, i) => ({ id: i, created_at: '2026-11-10T12:00:00Z', entry_type: 'booking_gross', amount: 1 })) })
  assert.equal((await lerRazao({ ...NOV, campos: '*', db })).length, 2300)
  assert.equal((await lerRazao({ ...NOV, campos: '*', tipos: ['gateway_fee'], db })).length, 0)
})

const pg = (id, operator_id, valor, created_at, extra = {}) => ({ id, operator_id, valor, dias: 30, forma: 'pix', chave: 'k' + id, pacote: 'essencial', cancelado_em: null, created_at, ...extra })
test('mensalidades: só as do mês e não desfeitas; taxa apenas no Pix automático', async () => {
  const db = banco({ agencia_mensalidade_pagamentos: [pg(1, A, 99, '2026-11-01T02:59:00Z'), pg(2, A, 99, '2026-11-01T03:00:00Z'), pg(3, B, '299.00', '2026-12-01T02:00:00Z', { pacote: 'completo' }), pg(4, B, 299, '2026-11-15T12:00:00Z', { cancelado_em: '2026-11-16' }), pg(5, B, 299, '2026-12-01T03:00:00Z')],
    agencia_mensalidade_cobrancas: [{ id: 'k3' }], users: [{ id: A, full_name: 'Agência A' }, { id: B, full_name: 'Agência B' }], system_settings: [] })
  const m = await mensalidadesDoPeriodo({ ...NOV, db })
  assert.deepEqual(m.pagamentos.map((p) => [p.id, p.agencia, p.valor, p.taxa]), [[2, 'Agência A', 99, 0], [3, 'Agência B', 299, 2.96]])
  assert.deepEqual([m.recebido, m.taxas], [398, 2.96])
  const falta = { code: '42P01' }
  assert.deepEqual(await mensalidadesDoPeriodo({ ...NOV, db: banco({}, { agencia_mensalidade_pagamentos: falta }) }), { recebido: 0, taxas: 0, pagamentos: [] })
  await assert.rejects(mensalidadesDoPeriodo({ ...NOV, db: banco({}, { agencia_mensalidade_pagamentos: { code: 'XX000' } }) }), 'falha de leitura não vira zero')
})

test('previsto do mês: atrasada, a vencer e depois do mês; teste e cortesia não são dívida', async () => {
  const m = (operator_id, vence_em, extra = {}) => ({ operator_id, plano: 'mensal', pacote: 'essencial', valor: null, vence_em, ...extra })
  const linhas = [m('1', '2026-12-10'), m('2', '2026-12-31', { pacote: 'completo' }), m('3', '2027-01-01'), m('4', '2026-12-28', { valor: 70 }), m('5', '2026-12-20', { plano: 'teste', pacote: 'completo' }), m('6', '2026-12-30', { plano: 'teste' }),
    m('7', null, { plano: 'cortesia', pacote: null }), m('8', '2026-12-25', { pacote: null }), m('9', '2026-12-01')]
  const db = banco({ agencia_mensalidades: linhas, users: linhas.map((l) => ({ id: l.operator_id, full_name: 'Ag ' + l.operator_id, is_active: l.operator_id !== '9' })),
    system_settings: [{ setting_key: 'mensalidade_valor_essencial', setting_value: '99' }, { setting_key: 'mensalidade_valor_completo', setting_value: '299' }] })
  const s = await situacaoDasMensalidades({ db, hoje: '2026-12-23' })
  assert.equal(s.fim_do_mes, '2026-12-31')
  assert.deepEqual([s.atrasado, s.atrasadas.map((a) => a.agencia)], [99, ['Ag 1']])
  assert.deepEqual([s.a_receber, s.a_receber_lista.map((a) => a.valor)], [369, [70, 299]])
  assert.deepEqual([s.em_teste, s.testes_vencidos, s.cortesia, s.sem_preco], [1, 1, 1, 1])
  assert.deepEqual(s.planos, { essencial: 4, completo: 2, sem_plano: 2 })
  assert.equal(await situacaoDasMensalidades({ db: banco({}, { agencia_mensalidades: { code: '42P01' } }) }), null)
})

const sinal = (id, aprovado, status = 'paid') => ({ pix: { booking_id: id, aprovado, teste: false, revisao: false }, b: { id, booking_code: id, operator_id: A, service_type: 'tour', service_id: 's' + id, status_commercial: status, payment_status: status === 'paid' ? 'approved' : 'refunded', created_at: aprovado }, p: { booking_id: id, total_centavos: 100000, sinal_centavos: 15000 } })
const deSinais = (l, extra = {}) => banco({ turiva_pix_sinal: l.map((x) => x.pix), bookings: l.map((x) => x.b), booking_sinal_plans: l.map((x) => x.p), system_settings: [{ setting_key: 'payment_split_admin_pct', setting_value: '15' }], ...extra })
test('reserva entra no mês em que o sinal foi pago; a cancelada fica fora do ganho e aparece à parte', async () => {
  const db = deSinais([sinal('r1', '2026-11-01T02:00:00Z'), sinal('r2', '2026-11-30T23:00:00Z'), sinal('r3', '2026-12-01T02:59:59Z'), sinal('r4', '2026-12-01T03:00:00Z'), sinal('r5', '2026-11-20T10:00:00Z', 'cancelled')],
    { turiva_reembolsos_manuais: [{ booking_id: 'r5', valor_centavos: 10000 }] })
  assert.deepEqual((await reservasDeSinal({ desde: NOV.de, ate: NOV.ate, db })).map((r) => r.booking.id), ['r2', 'r3'])
  assert.deepEqual(await sinaisCancelados({ ...NOV, db }), { qtd: 1, recebido: 150, devolvido: 100 })
  let avisou = 0
  assert.deepEqual(await reservasDeSinal({ desde: NOV.de, db: banco({}, { turiva_pix_sinal: { code: 'XX000' } }), aoFalhar: () => { avisou += 1 } }), []); assert.equal(avisou, 1)
})
test('repasse: o que já saiu e o que falta, sem as reservas de fora', async () => {
  const p = (booking_id, amount, status, kind = 'commission') => ({ booking_id, amount, status, kind })
  const db = banco({ booking_payouts: [p('r1', '148.51', 'pending'), p('r2', 30, 'paid'), p('r3', 50, 'cancelled'), p('r1', 20, 'pending', 'execution'), p('r9', 99, 'pending')] })
  assert.deepEqual(await repassesDasReservas(['r1', 'r2', 'r3'], db), { total: 178.51, repassado: 30, falta: 148.51 })
  assert.deepEqual(await repassesDasReservas([], db), { total: 0, repassado: 0, falta: 0 })
})
test('venda da loja: com ou sem comissão, pela cotação ou pela compra, só da própria agência', async () => {
  const db = banco({ loja_pedidos: [{ cotacao_id: 'r1', operator_id: A, sem_comissao: true }, { cotacao_id: 'q2', operator_id: A, sem_comissao: false }, { cotacao_id: 'r3', operator_id: B, sem_comissao: true }] })
  const rs = [{ id: 'r1', service_id: 's', operator_id: A }, { id: 'r2', service_id: 'q2', operator_id: A }, { id: 'r3', service_id: 's', operator_id: A }]
  assert.deepEqual([...await vendasDaLoja(rs, db)], ['r1', 'r2']); assert.deepEqual([...await vendasSemComissao(rs, db)], ['r1'])
})

const reservas = [{ booking_code: 'GJ1', operator_id: A, operador: 'Agência A', da_loja: false, service_type: 'tour', data: '2026-11-10T12:00:00Z', bruto: 400, sinal: 60, saldo: 340, comissao: 60, taxa: 0.59, afiliado: 5, turiva: 54.41 },
  { booking_code: 'GJ2', operator_id: A, operador: 'Agência A', da_loja: true, service_type: 'transfer', data: '2026-11-11T12:00:00Z', bruto: 1000, sinal: 150, saldo: 850, comissao: 0, taxa: 0, afiliado: 0, turiva: 0 },
  { booking_code: 'GJ3', operator_id: null, operador: '—', da_loja: false, service_type: 'tour', data: '2026-11-12T12:00:00Z', bruto: 100, sinal: 15, saldo: 85, comissao: 15, taxa: 0.15, afiliado: 0, turiva: 14.85 }]
const pagamentos = [{ operator_id: A, agencia: 'Agência A', valor: 299, taxa: 2.96, pacote: 'completo', forma: 'pix', automatico: true, dias: 30, data: '2026-11-05T12:00:00Z' }, { operator_id: B, agencia: 'Agência B', valor: 99, taxa: 0, pacote: 'essencial', forma: 'dinheiro', dias: 30, data: '2026-11-06T12:00:00Z' }]
const resumo = { comissoes_reservas: 75, comissoes_estacionamento: 12, comissoes_plataforma: 87, taxas: 0.74, comissoes_afiliados: 5, resultado_plataforma: 81.26, ganho_total: 476.3, mensalidades: { recebido: 398, taxas: 2.96, pagamentos }, repasse_agencias: { total: 148.51, repassado: 0, falta: 148.51 }, saldo_embarque: 1275 }
test('por agência fecha com o ganho, e a diferença nunca fica escondida', () => {
  const r = fin.porAgencia(reservas, pagamentos, resumo)
  assert.deepEqual(r.linhas.map((l) => [l.nome, l.site, l.loja, l.comissao, l.mensalidade, l.rendeu]), [['Agência A', 400, 1000, 60, 299, 350.45], ['Agência B', 0, 0, 0, 99, 99], ['Sem agência definida', 100, 0, 15, 0, 14.85]])
  assert.equal(r.outros, 0); assert.equal(r.total.rendeu, 476.3)
  assert.equal(fin.porAgencia(reservas, pagamentos, { ...resumo, ganho_total: 470 }).outros, -6.3)
  assert.equal(fin.contaDoGanho(resumo).reduce((t, [, v]) => t + v, 0).toFixed(2), '476.30')
})
test('planilha: quatro abas, com os mesmos totais da tela', () => {
  const abas = fin.planilhaDoPeriodo({ titulo: 'Novembro de 2026', resumo, reservas }), v = (c) => (c && typeof c === 'object' ? c.v : c)
  assert.deepEqual(abas.map((a) => a.nome), ['Resumo', 'Serviços', 'Mensalidades', 'Por agência'])
  assert.equal(v(abas[0].linhas.find((l) => v(l[0]) === '= Ganho no período')[1]), 476.3)
  for (const [i, total] of [[1, 69.26], [2, 395.04], [3, 476.3]]) { const l = abas[i].linhas.at(-1); assert.equal(v(l[0]), 'Total'); assert.equal(v(l.at(-1)), total); assert.equal(l.length, abas[i].linhas[0].length) }
  assert.equal(v(abas[1].linhas[2][4]), 'Loja da agência')
})
test('rotas do admin usam o mesmo intervalo, e o total antigo continua sendo só serviços', () => {
  const admin = fs.readFileSync(new URL('../src/routes/admin.js', import.meta.url), 'utf8')
  assert.match(admin, /ganho_total: round2\(resultado \+ mensalidades\.recebido - mensalidades\.taxas\)/)
  assert.match(admin, /resultado_plataforma: resultado/)
  assert.ok((admin.match(/intervalo\(req\.query\)/g) || []).length >= 3)
})
test('planilha nunca sai pela metade: vagas lidas por partes e lista de reservas sem falha calada', () => {
  const vagas = fs.readFileSync(new URL('../src/services/parking/financial.js', import.meta.url), 'utf8')
  assert.equal((vagas.match(/await paginas\(/g) || []).length, 4); assert.doesNotMatch(vagas, /await q\b/)
  const admin = fs.readFileSync(new URL('../src/routes/admin.js', import.meta.url), 'utf8'), i = admin.indexOf("router.get('/financial-bookings'")
  assert.match(admin.slice(i, i + 6000), /razaoSinal\(\{ desde: de, ate, aoFalhar: \(e\) => \{ throw e; \} \}\)/)
})

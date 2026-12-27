// Vendedores da agência: o que cada um acessa, comissão, desconto, período e textos.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { acessoVendedor, comissaoDe, desativadoPode, diferencaCaixa, lerPeriodo, limiteDoPlano, precoMinimo, resumoVendedor, situacaoVenda, somarEquipe } from '../src/lib/vendedores.js'
import { assinaturaZap, avisoDeAcesso, corDe, hojeCaixa, iniciais, lerFiltro, telaDoVendedor, textoPeriodo } from '../../operador/src/lib/vendedores.js'
import { perfilPainelFAQ, responderFAQ } from '../src/lib/faqTuriva.js'
import { textoDosDados } from '../src/services/ajudaChat.js'
import { linhaVendedor } from '../src/services/whatsapp.js'

const modo = (m, u) => acessoVendedor(m, u)?.modo ?? null

test('acesso: rota que não está na lista fica com a agência', () => {
  for (const [m, u] of [['GET', '/api/operator/profile'], ['PATCH', '/api/operator/profile'], ['GET', '/api/operator/vendedores'], ['POST', '/api/operator/vendedores'], ['GET', '/api/operator/reports'],
    ['POST', '/api/operator/bookings/x/reject'], ['GET', '/api/operator/loja'], ['POST', '/api/operator/pdv/caixas/x/conferir'], ['POST', '/api/operator/pdv/movimentos/x/manter'], ['GET', '/api/admin/users'],
    ['PATCH', '/api/auth/me'], ['GET', '/api/rota-que-ainda-nao-existe'], ['POST', '/api/operator/pdv/catalogo'], ['DELETE', '/api/operator/pdv/clientes/x']]) assert.equal(modo(m, u), null, `${m} ${u}`)
})
test('acesso: conta própria, trabalho da agência e só a reserva dele', () => {
  assert.equal(modo('GET', '/api/auth/me?x=1'), 'proprio'); assert.equal(modo('POST', '/api/auth/me/photo'), 'proprio')
  for (const [m, u] of [['GET', '/api/operator/bookings'], ['POST', '/api/operator/bookings/x/accept'], ['POST', '/api/operator/bookings/group/x/accept'], ['POST', '/api/operator/pdv/vendas'], ['HEAD', '/api/operator/pdv/caixa'],
    ['PATCH', '/api/tour-quotes/x/quote'], ['GET', '/api/operator/minhas-vendas?de=2026-12-01']]) assert.equal(modo(m, u), 'agencia', `${m} ${u}`)
  assert.deepEqual(acessoVendedor('POST', '/api/admin/operational/abc/assign'), { modo: 'reserva', reserva: 'abc' })
  assert.deepEqual(acessoVendedor('POST', '/api/operator/bookings/abc/complete'), { modo: 'reserva', reserva: 'abc' })
})
test('desativado só consulta, fecha o próprio caixa e tira dúvidas', () => {
  assert.ok(desativadoPode('GET', '/api/operator/pdv/movimentos')); assert.ok(desativadoPode('POST', '/api/operator/pdv/caixa/fechar')); assert.ok(desativadoPode('POST', '/api/ajuda'))
  for (const u of ['/api/operator/pdv/caixa/abrir', '/api/operator/pdv/vendas', '/api/operator/bookings/x/accept']) assert.ok(!desativadoPode('POST', u), u)
})
test('plano: um vendedor no Essencial, livre no Completo e sem mensalidade', () => {
  assert.equal(limiteDoPlano('essencial'), 1); assert.equal(limiteDoPlano('completo'), null); assert.equal(limiteDoPlano(undefined), null)
})
test('desconto: menor preço permitido, sem sobra de centavo', () => {
  assert.equal(precoMinimo(95, 10), 85.5); assert.equal(precoMinimo(99.99, 15), 85); assert.equal(precoMinimo(100, 0), 100); assert.equal(precoMinimo(100, 100), 0)
  assert.equal(precoMinimo(100, null), null); assert.equal(precoMinimo(0, 10), null); assert.equal(precoMinimo(null, 10), null)
})
test('comissão: só sobre venda paga; reserva com sinal conta na conclusão; cancelada não conta', () => {
  assert.equal(comissaoDe(95, 10), 9.5); assert.equal(comissaoDe(33.33, 7.5), 2.5)
  assert.equal(situacaoVenda({ origem: 'balcao', status: 'paid' }), 'ganha'); assert.equal(situacaoVenda({ origem: 'balcao', status: 'pending' }), 'prevista'); assert.equal(situacaoVenda({ origem: 'balcao', status: 'cancelled' }), 'nada')
  const s = (x) => situacaoVenda({ status_commercial: 'paid', status_operational: 'assigned', ...x })
  assert.equal(s({}), 'ganha'); assert.equal(s({ payment_model: 'deposit' }), 'prevista'); assert.equal(s({ payment_model: 'deposit', status_operational: 'completed' }), 'ganha')
  assert.equal(s({ status_operational: 'cancelled' }), 'nada'); assert.equal(s({ status_commercial: 'refunded' }), 'nada'); assert.equal(s({ status_commercial: 'awaiting_payment' }), 'prevista')
})
test('resumo: separa balcão e site, recebido e a receber, e soma a equipe em centavos', () => {
  const dia = '2026-12-20T15:00:00Z'
  const r = resumoVendedor({
    movs: [{ kind: 'venda', status: 'paid', total: 95.1, comissao_pct: 10, payment_method: 'pix', paid_at: dia }, { kind: 'venda', status: 'paid', total: 0.2, comissao_pct: 10, payment_method: 'dinheiro', paid_at: dia },
      { kind: 'venda', status: 'pending', total: 100, comissao_pct: 10, created_at: dia }, { kind: 'venda', status: 'cancelled', total: 500, comissao_pct: 10 }, { kind: 'despesa', status: 'paid', total: 20 }],
    reservas: [{ total_amount: 480, comissao_pct: 10, status_commercial: 'paid', status_operational: 'assigned', payment_model: 'deposit', atendida_em: dia }, { total_amount: 90, comissao_pct: 10, status_commercial: 'refunded', status_operational: 'cancelled', atendida_em: dia }],
  })
  assert.deepEqual([r.vendido, r.vendas, r.balcao, r.site, r.a_receber, r.pendentes, r.canceladas, r.despesas], [575.3, 3, 95.3, 480, 100, 1, 2, 20])
  assert.deepEqual([r.comissao, r.comissao_prevista], [9.53, 58]); assert.deepEqual(r.por_forma, { pix: 95.1, cartao: 0, dinheiro: 0.2, outro: 0, site: 480 })
  assert.deepEqual(r.dias, [{ dia: '2026-12-20', valor: 575.3, vendas: 3 }]); assert.equal(somarEquipe([r, r, r]).vendido, 1725.9)
})
test('caixa: o valor conferido pela agência vale mais que a contagem', () => {
  assert.equal(diferencaCaixa({ expected_amount: 100, counted_amount: 98.5 }), -1.5); assert.equal(diferencaCaixa({ expected_amount: 100, counted_amount: 98.5, conferido_valor: 100 }), 0)
  assert.equal(diferencaCaixa({ expected_amount: 100, counted_amount: null }), null); assert.equal(diferencaCaixa({ expected_amount: 100, counted_amount: 0 }), -100)
})
test('período: painel e servidor entendem os mesmos dias', () => {
  const hoje = '2026-12-27'
  for (const [p, de] of [['hoje', hoje], ['7', '2026-12-21'], ['15', '2026-12-13'], ['30', '2026-11-28']]) {
    const f = lerFiltro({ p }, hoje); assert.deepEqual([f.de, f.ate, f.erro], [de, hoje, null]); const s = lerPeriodo(f, hoje); assert.deepEqual([s.de, s.ate], [de, hoje])
  }
  const f = lerFiltro({ p: 'datas', de: '2026-12-01', ate: '2026-12-15' }, hoje); assert.equal(f.erro, null); assert.equal(textoPeriodo(f, hoje), '01/12 a 15/12')
  const s = lerPeriodo(f, hoje); assert.equal(new Date(s.inicio).toISOString(), '2026-12-01T04:00:00.000Z'); assert.ok(new Date(s.fim) <= new Date('2026-12-16T04:00:00Z') && new Date(s.fim) > new Date('2026-12-16T03:58:00Z'))
  for (const x of [{ de: '2026-12-15', ate: '2026-12-01' }, { de: '2026-02-30', ate: '2026-03-01' }, { de: '2025-01-01', ate: '2026-12-01' }]) { assert.ok(lerFiltro({ p: 'datas', ...x }, hoje).erro, JSON.stringify(x)); assert.ok(lerPeriodo(x, hoje).erro, JSON.stringify(x)) }
  // 00:30 no Ceará ainda é o dia anterior do caixa.
  assert.equal(hojeCaixa(Date.parse('2026-12-28T03:30:00Z')), '2026-12-27'); assert.equal(hojeCaixa(Date.parse('2026-12-28T04:00:00Z')), '2026-12-28')
})
test('telas: cinco e o perfil; o resto é da agência', () => {
  for (const t of ['/dashboard', '/reservas', '/caixa', '/clientes/abc', '/financeiro', '/manual/caixa', '/perfil']) assert.ok(telaDoVendedor(t), t)
  for (const t of ['/vendedores', '/servicos', '/catalogo', '/loja', '/plano', '/publicacoes', '/clientesx', '/reputacao']) assert.ok(!telaDoVendedor(t), t)
})
test('ao desativar, bloquear ou excluir, o aviso diz que a agência conclui o que ficou', () => {
  for (const a of ['desativado', 'bloqueado', 'removido']) { assert.match(avisoDeAcesso(a, 'Ana Exemplo', 2).texto[1], /A agência assume.*concluir os 2 serviços pendentes de Ana/); assert.match(avisoDeAcesso(a, 'Ana', 1).texto[1], /concluir o serviço pendente de Ana/) }
  assert.equal(iniciais('Ana Maria Exemplo'), 'AE'); assert.equal(iniciais(''), '?'); assert.equal(corDe('abc'), corDe('abc'))
})
test('chat turivabrasil: o vendedor usa, e o que é da agência não vem de resposta pronta', () => {
  assert.equal(modo('GET', '/api/ajuda'), 'agencia'); assert.equal(modo('POST', '/api/ajuda'), 'agencia')
  const p = perfilPainelFAQ({ user_type: 'operator' }), so = (q) => [!!responderFAQ(p, q), !!responderFAQ(p, q, true)]
  for (const q of ['Como enviar uma cotação?', 'Como despachar uma reserva?', 'Como fechar o caixa?']) assert.deepEqual(so(q), [true, true], q)
  for (const q of ['Quando recebo meu repasse?', 'Qual comissão a Turiva cobra?', 'Onde vejo as vendas da plataforma?', 'Não posso atender o pedido. Como recusar?', 'Como criar um novo passeio?', 'Posso mudar de plano antes do vencimento?']) assert.deepEqual(so(q), [true, false], q)
  const t = textoDosDados({ vendedor: true, plano: null, tela: '/caixa' }); assert.match(t, /vendedor da agência/); assert.doesNotMatch(t, /Plano atual/)
})
test('WhatsApp: a mensagem diz quem atende e de qual agência', () => {
  const l = linhaVendedor({ nome: 'Ana Exemplo', agencia: 'Agência Exemplo Jeri', phone: '5588981110001' }, { contato: true })
  assert.match([l].flat().join('\n'), /👤 Vendedor: \*Ana Exemplo\*, da \*Agência Exemplo Jeri\*/); assert.match([l].flat().join('\n'), /https:\/\/wa\.me\/5588981110001/)
  assert.equal(assinaturaZap({ user_type: 'seller', full_name: 'Ana Exemplo', agencia: { nome: 'Agência Exemplo Jeri' } }), 'Ana Exemplo, vendedor da Agência Exemplo Jeri'); assert.equal(assinaturaZap({ user_type: 'operator', full_name: 'X' }), null)
})

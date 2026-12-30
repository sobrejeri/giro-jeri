// Contas da tela Financeiro (funções puras, sem React): mês escolhido, resultado
// por agência e a planilha do período.
const FUSO = 'America/Fortaleza'
const cent = (v) => Math.round(Number(v || 0) * 100)
const reais = (c) => Math.round(c) / 100

export const NOME_DO_PLANO = { essencial: 'Essencial', completo: 'Completo' }
export const FORMAS = { pix: 'Pix', cartao: 'Cartão', dinheiro: 'Dinheiro', outro: 'Outro' }
export const dataBR = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: FUSO }) : '')

export const mesAtual = (agora = Date.now()) => new Date(agora).toLocaleDateString('en-CA', { timeZone: FUSO }).slice(0, 7)
export function mudarMes(mes, n) {
  const [a, m] = mes.split('-').map(Number), d = new Date(Date.UTC(a, m - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}
// Pontos do gráfico sem buraco: a linha não pode ligar dois dias distantes como
// se houvesse ganho entre eles. No ano, um ponto por mês.
export function pontosDoGrafico({ de, ate }, period, lidos, agora = Date.now()) {
  const hoje = new Date(agora).toLocaleDateString('en-CA', { timeZone: FUSO }), porAno = period === 'year', pontos = new Map()
  for (let d = de.slice(0, 10); d <= hoje && (!ate || d < ate.slice(0, 10)); d = new Date(Date.parse(d + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10)) {
    const k = porAno ? d.slice(0, 7) + '-01' : d
    if (!pontos.has(k)) pontos.set(k, { date: k })
  }
  for (const { date, ...valores } of lidos) {
    const k = porAno ? date.slice(0, 7) + '-01' : date, p = pontos.get(k) || { date: k }
    for (const [g, v] of Object.entries(valores)) if (Number.isFinite(Number(v))) p[g] = Math.round(((p[g] || 0) + Number(v)) * 100) / 100
    pontos.set(k, p)
  }
  return [...pontos.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
}
export function nomeDoMes(mes) {
  const [a, m] = mes.split('-').map(Number)
  const nome = new Date(Date.UTC(a, m - 1, 1)).toLocaleDateString('pt-BR', { month: 'long', timeZone: 'UTC' })
  return `${nome.charAt(0).toUpperCase()}${nome.slice(1)} de ${a}`
}

/**
 * Quanto cada agência vendeu e quanto rendeu para a Turiva: comissão das reservas
 * (já sem taxa e afiliado) mais a mensalidade (já sem a taxa do Pix). O total fecha
 * com o ganho do período: o que não é de agência aparece em linha própria.
 */
export function porAgencia(reservas = [], pagamentos = [], resumo = null) {
  const mapa = new Map()
  const linha = (id, dados) => {
    const k = id || 'sem'
    if (!mapa.has(k)) mapa.set(k, { id: k, nome: id ? dados.nome : 'Sem agência definida', photo: dados.photo || null, tipo: dados.tipo || null, reservas: 0, site: 0, loja: 0, comissao: 0, mensalidade: 0, rendeu: 0, pacote: null })
    return mapa.get(k)
  }
  for (const b of reservas) {
    const l = linha(b.operator_id, { nome: b.operador, photo: b.operador_photo, tipo: b.operador_user_type })
    l.reservas += 1; l[b.da_loja ? 'loja' : 'site'] += cent(b.bruto); l.comissao += cent(b.comissao); l.rendeu += cent(b.turiva)
  }
  for (const p of pagamentos) {
    const l = linha(p.operator_id, { nome: p.agencia, photo: p.photo, tipo: 'operator' })
    l.mensalidade += cent(p.valor); l.rendeu += cent(p.valor) - cent(p.taxa); l.pacote ||= p.pacote
  }
  const linhas = [...mapa.values()].sort((a, b) => b.rendeu - a.rendeu || (b.site + b.loja) - (a.site + a.loja))
  const total = { site: 0, loja: 0, comissao: 0, mensalidade: 0, rendeu: 0 }
  for (const l of linhas) for (const k of Object.keys(total)) total[k] += l[k]
  const estacionamento = cent(resumo?.comissoes_estacionamento)
  const outros = resumo?.ganho_total == null || resumo.dados_incompletos ? 0 : cent(resumo.ganho_total) - total.rendeu - estacionamento
  total.comissao += estacionamento; total.rendeu += estacionamento + outros
  const emReais = (o) => ({ ...o, ...Object.fromEntries(['site', 'loja', 'comissao', 'mensalidade', 'rendeu'].map((k) => [k, reais(o[k])])) })
  return { linhas: linhas.map(emReais), estacionamento: reais(estacionamento), outros: reais(outros), total: emReais(total) }
}

// As linhas de "como se chega no ganho", na ordem da conta.
export function contaDoGanho(r) {
  const taxasMens = Number(r?.mensalidades?.taxas) || 0
  return [
    ['Comissão das reservas', r.comissoes_reservas ?? r.comissoes_plataforma],
    r.comissoes_estacionamento > 0 && ['Comissão do estacionamento', r.comissoes_estacionamento],
    r.mensalidades && ['Mensalidades das agências', r.mensalidades.recebido],
    ['(-) Taxas de pagamento', -reais(cent(r.taxas) + cent(taxasMens))],
    ['(-) Comissão de afiliados', -(Number(r.comissoes_afiliados) || 0)],
  ].filter(Boolean)
}

/** Abas da planilha do período, para o contador. Só o que está na tela. */
export function planilhaDoPeriodo({ titulo, resumo, reservas, agora = new Date() }) {
  const C = (v) => ({ v, estilo: 1 }), D = (v) => ({ v: Number(v) || 0, estilo: 2 }), T = (v) => ({ v: Number(v) || 0, estilo: 3 })
  const soma = (l, k) => reais(l.reduce((t, x) => t + cent(x[k]), 0))
  const pagos = resumo.mensalidades?.pagamentos || [], ag = porAgencia(reservas, pagos, resumo), rep = resumo.repasse_agencias, can = resumo.canceladas
  const ganho = resumo.ganho_total ?? resumo.resultado_plataforma
  const tipo = { tour: 'Passeio', transfer: 'Translado', rental: 'Aluguel' }
  return [
    { nome: 'Resumo', larguras: [46, 18], linhas: [
      [C('Turiva: fechamento financeiro')], ['Período', titulo], ['Gerado em', `${dataBR(agora)}`], [],
      [C('Ganho do Turiva')],
      ...contaDoGanho(resumo).map(([nome, v]) => [nome, D(v)]),
      [C('= Ganho no período'), T(resumo.dados_incompletos ? 0 : ganho)], [],
      [C('Dinheiro das agências (não é receita do Turiva)')],
      ['Saldo pago direto à agência no embarque', D(resumo.saldo_embarque)],
      ...(rep ? [['Parte da agência que entrou na conta do Turiva', D(rep.total)], ['Já repassado', D(rep.repassado)], ['Falta repassar', D(rep.falta)]] : []),
      ...(can?.qtd ? [[], [C('Reservas canceladas com sinal pago (fora do ganho)')], ['Quantidade', can.qtd], ['Sinal recebido', D(can.recebido)], ['Devolvido ao cliente', D(can.devolvido)]] : []),
      [], [C('Observações')],
      ['As reservas entram na data em que o cliente pagou, não na data do serviço.'],
      ['As taxas do Pix são calculadas pelo percentual cadastrado. Confira com o extrato do Mercado Pago.'],
      ['Reserva cancelada depois do fechamento sai do mês em que foi paga.'],
      ...(resumo.dados_incompletos ? [['Período anterior ao registro de comissões: o ganho não pode ser calculado.']] : []),
    ] },
    { nome: 'Serviços', larguras: [12, 14, 12, 28, 18, 12, 14, 14, 14, 14, 12, 12, 14], linhas: [
      ['Data', 'Reserva', 'Tipo', 'Agência', 'Onde vendeu', 'Pagamento', 'Valor total', 'Sinal', 'No embarque', 'Comissão', 'Taxa', 'Afiliado', 'Ganho Turiva'].map(C),
      ...reservas.map((b) => [dataBR(b.data), b.booking_code, tipo[b.service_type] || b.service_type || '', b.operador, b.da_loja ? 'Loja da agência' : 'Site oficial', b.forma_pagamento, D(b.bruto), D(b.sinal), D(b.saldo), D(b.comissao), D(b.taxa), D(b.afiliado), D(b.turiva)]),
      [C('Total'), '', '', '', '', '', ...['bruto', 'sinal', 'saldo', 'comissao', 'taxa', 'afiliado', 'turiva'].map((k) => T(soma(reservas, k)))],
    ] },
    { nome: 'Mensalidades', larguras: [12, 28, 14, 8, 16, 14, 12, 14], linhas: [
      ['Data', 'Agência', 'Plano', 'Dias', 'Pagamento', 'Valor', 'Taxa', 'Líquido'].map(C),
      ...pagos.map((p) => [dataBR(p.data), p.agencia, NOME_DO_PLANO[p.pacote] || 'Sem plano', p.dias, p.automatico ? 'Pix automático' : FORMAS[p.forma] || p.forma, D(p.valor), D(p.taxa), D(reais(cent(p.valor) - cent(p.taxa)))]),
      [C('Total'), '', '', '', '', T(soma(pagos, 'valor')), T(soma(pagos, 'taxa')), T(reais(cent(soma(pagos, 'valor')) - cent(soma(pagos, 'taxa'))))],
    ] },
    { nome: 'Por agência', larguras: [30, 10, 16, 16, 14, 14, 16], linhas: [
      ['Agência', 'Reservas', 'Site oficial', 'Loja da agência', 'Comissão', 'Mensalidade', 'Rendeu ao Turiva'].map(C),
      ...ag.linhas.map((l) => [l.nome, l.reservas, D(l.site), D(l.loja), D(l.comissao), D(l.mensalidade), D(l.rendeu)]),
      ...(ag.estacionamento ? [['Estacionamento', '', '', '', D(ag.estacionamento), '', D(ag.estacionamento)]] : []),
      ...(ag.outros ? [['Outros lançamentos', '', '', '', '', '', D(ag.outros)]] : []),
      [C('Total'), '', T(ag.total.site), T(ag.total.loja), T(ag.total.comissao), T(ag.total.mensalidade), T(ag.total.rendeu)],
    ] },
  ]
}

import { transferGroupLeg } from './operatorQuoteGroups.mjs'
import { trechosSolicitados } from './trechosCotacao.mjs'

const moeda = new Intl.NumberFormat('pt-BR', { style:'currency', currency:'BRL' })
const dinheiro = cents => moeda.format(cents / 100)
const limpa = s => String(s || '').replace(/\b(?:https?:\/\/|www\.)\S+/gi, '').replace(/[\s\u202A-\u202E\u2066-\u2069]+/g, ' ').trim().slice(0,110)
export function valorPropostaCentavos(raw) {
  const t = String(raw ?? '').trim()
  if (!t) return null
  if (!/^(?:\d{1,3}(?:\.\d{3})+,\d{1,2}|\d+(?:[,.]\d{1,2})?)$/.test(t)) return NaN
  const centavos = Math.round(Number(t.includes(',') ? t.replace(/\./g,'').replace(',','.') : t)*100)
  return Number.isSafeInteger(centavos) && centavos <= 999999999 ? centavos : NaN
}

// 15,25% = 1525 pontos-base. A conta é em centavos e arredonda uma vez.
export function percentualReservaBps(raw) {
  const texto = String(raw ?? '').trim()
  if (!texto) return null
  if (!/^\d{1,3}(?:[,.]\d{1,2})?\s*%?$/.test(texto)) return NaN
  const [inteiro, decimal = ''] = texto.replace(/\s*%$/, '').replace(',', '.').split('.')
  const bps = Number(inteiro) * 100 + Number(decimal.padEnd(2, '0'))
  return bps <= 10000 ? bps : NaN
}

export function calcularTaxaReservaCentavos(total, bps) {
  if (bps === null) return null
  if (!Number.isSafeInteger(total) || total <= 0 || total > 999999999 ||
      !Number.isInteger(bps) || bps < 0 || bps > 10000) return NaN
  const valor = Math.floor((total * bps + 5000) / 10000)
  return bps > 0 && bps < 10000 && (valor === 0 || valor === total) ? NaN : valor
}

export function montarPropostaWhatsapp(quote, valor, sinalPrevisto, taxaBps = null) {
  if (!quote || !Number.isSafeInteger(valor) || valor <= 0
      || (sinalPrevisto !== null && (!Number.isSafeInteger(sinalPrevisto) || sinalPrevisto < 0 || sinalPrevisto > valor))) return ''
  const passeio = quote._kind === 'tour'
  // Passeio sem nome (sob medida): o cliente precisa ler o roteiro que pediu, não
  // só o ponto de saída.
  const paradas = Array.isArray(quote.stops) ? quote.stops.map(s => limpa(s?.name)).filter(Boolean) : []
  const trecho = passeio ? limpa(quote.tour_name) || [limpa(quote.origin_place_name), ...paradas].filter(Boolean).join(' → ')
    : [limpa(quote.origin_place_name), limpa(quote.destination_place_name)].filter(Boolean).join(' → ')
  const data = /^\d{4}-\d{2}-\d{2}$/.test(quote.service_date || '') ? quote.service_date.split('-').reverse().join('/') : ''
  const hora = /^([01]\d|2[0-3]):[0-5]\d/.test(quote.service_time || '') ? quote.service_time.slice(0,5) : ''
  if (!data || !hora) return ''
  const pax = Number(quote.people_count || quote.passengers)
  const leg = transferGroupLeg(quote)
  const antigoIdaVolta = !leg && trechosSolicitados(quote)
  const desteTrecho = leg === 'volta' ? ' da volta' : (leg === 'ida' || antigoIdaVolta) ? ' da ida' : ''
  if (taxaBps !== null && (!Number.isInteger(taxaBps) || calcularTaxaReservaCentavos(valor, taxaBps) !== sinalPrevisto)) return ''
  // Formato do WhatsApp: *negrito* e _itálico_. Um bloco por assunto, com
  // ícone, para o cliente achar de bater o olho: o que é, quando, quanto.
  const pessoas = Number.isSafeInteger(pax) && pax > 0 ? pax + (pax === 1 ? ' passageiro' : ' passageiros') : ''
  const detalhes = [
    (passeio ? '🏝️ *Passeio:* ' : '🚐 *Translado' + desteTrecho + ':* ') + (trecho || (passeio ? 'Passeio' : 'Translado')),
    '📅 ' + data + ' às ' + hora,
    pessoas ? '👥 ' + pessoas : '',
  ].filter(Boolean).join('\n')
  const taxaRotulo = Number.isInteger(taxaBps)
    ? 'Taxa de Reserva de ' + (taxaBps / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%'
    : 'Taxa de Reserva'
  const quando = passeio ? 'No dia do passeio'
    : desteTrecho ? 'No dia' + desteTrecho : 'No dia do translado'
  const linhaTotal = '💰 *Valor total' + desteTrecho + ': ' + dinheiro(valor) + '*'
  const linhaNoDia = (quantia) => '🚙 *' + quando + ':* ' + dinheiro(quantia) + ', pago direto a quem vai realizar o serviço'
  const valores = sinalPrevisto === valor
    ? [linhaTotal, '✅ *Para garantir:* ' + dinheiro(valor) + ' (valor total, ' + taxaRotulo + '), pago à Turiva'].join('\n')
    : sinalPrevisto === 0
      ? [linhaTotal, linhaNoDia(valor)].join('\n')
      : [
          linhaTotal,
          ...(sinalPrevisto !== null ? [
            '✅ *Para garantir agora:* só ' + dinheiro(sinalPrevisto) + ' (' + taxaRotulo + '), pago à Turiva',
            linhaNoDia(valor - sinalPrevisto),
          ] : []),
        ].join('\n')
  const outroTrecho = leg === 'ida' || antigoIdaVolta ? 'ℹ️ A volta não está incluída nesta proposta.'
    : leg === 'volta' ? 'ℹ️ A ida não está incluída nesta proposta.' : ''
  const temTaxa = sinalPrevisto !== null && sinalPrevisto > 0
  // Convite a fechar: benefícios reais da Turiva e um pedido de ação claro.
  // Nada de urgência inventada ("últimas vagas") nem promessa que não dá
  // para cumprir.
  // O cliente aceita JÁ mandando nome e CPF de cada passageiro (o despacho
  // precisa). Só depois disso a Turiva envia a cobrança — nunca antes.
  const depois = temTaxa
    ? 'Com os dados em mãos, te enviamos o pagamento da Taxa de Reserva.'
    : sinalPrevisto === 0
      ? 'Com os dados em mãos, a Turiva confirma sua reserva.'
      : 'Com os dados em mãos, combinamos o pagamento por aqui.'
  const convite = '👉 *Quer garantir sua data?* Responda *ACEITO* com o *nome completo e o CPF de cada passageiro*. ' + depois
  const linhas = Number.isSafeInteger(pax) && pax > 0 && pax <= 20 ? pax : 1
  const modelo = '📝 *Modelo para responder:*\nACEITO\n'
    + Array.from({ length: linhas }, (_, n) => (n + 1) + '. Nome completo – CPF').join('\n')
  return [
    '🧡 *Turiva Brasil · Sua proposta chegou!*',
    passeio ? 'Preparamos o seu passeio com carinho:' : 'Preparamos o seu translado:',
    detalhes,
    valores,
    outroTrecho,
    '⭐ *Reservando com a Turiva você tem:*\n• Operador local de confiança\n• Atendimento pelo WhatsApp oficial, do pedido ao passeio\n• Sua reserva acompanhada pelo app',
    convite,
    modelo,
    '_Os dados servem só para a sua reserva e a lista de passageiros. Quanto antes reservar, mais garantida fica a sua data. '
      + (temTaxa
        ? 'A reserva ainda não está confirmada: ela é confirmada depois do pagamento da Taxa de Reserva._'
        : 'A reserva ainda não está confirmada: a Turiva confirma assim que receber os dados._'),
  ].filter(Boolean).join('\n\n')
}

export function abrirPropostaWhatsappUrl(numero, texto) {
  if (!/^[1-9]\d{7,14}$/.test(numero || '') || typeof texto !== 'string' || !texto) return null
  return 'https://wa.me/'+numero+'?text='+encodeURIComponent(texto)
}


export function montarPropostaGrupoWhatsapp(quotes, valores, bps = null, observacoes = '') {
  if (quotes?.length !== 2 || !quotes[0]?.group_id || quotes.some(q => q.group_id !== quotes[0].group_id) ||
    new Set(quotes.map(transferGroupLeg)).size !== 2 || !quotes.every(q => transferGroupLeg(q))) return ''
  const ordenadas = [...quotes].sort((a,b) => (a.group_leg === 'volta') - (b.group_leg === 'volta'))
  const linhas = ordenadas.map(q => {
    const valor = valores[q.group_leg]
    if (!Number.isSafeInteger(valor) || valor < 1 || valor > 999999999 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(q.service_date || '') || !/^\d{2}:\d{2}/.test(q.service_time || '')) return null
    const taxa = calcularTaxaReservaCentavos(valor, bps)
    if (Number.isNaN(taxa)) return null
    return { valor, taxa, texto: '*' + (q.group_leg === 'ida' ? 'Ida' : 'Volta') + ':* ' +
      [limpa(q.origin_place_name), limpa(q.destination_place_name)].join(' → ') + '\n' +
      q.service_date.split('-').reverse().join('/') + ' às ' + q.service_time.slice(0,5) + ' · ' + dinheiro(valor) + (taxa === null ? '' : '\nTaxa: ' + dinheiro(taxa) + ' · Restante no dia: ' + dinheiro(valor-taxa)) }
  })
  if (linhas.some(l => !l)) return ''
  const total = linhas.reduce((t,l) => t+l.valor,0)
  const taxa = bps === null ? null : linhas.reduce((t,l) => t+l.taxa,0)
  return ['🧡 *Turiva Brasil · Proposta de ida e volta*', ...linhas.map(l=>l.texto),
    '👥 ' + Number(ordenadas[0].people_count || 1) + ' passageiro(s)',
    '💰 *Total dos dois serviços: ' + dinheiro(total) + '*',
    taxa === null ? '' : 'Taxa de Reserva (' + (bps/100).toLocaleString('pt-BR') + '%): ' + dinheiro(taxa) +
      '\nRestante a pagar diretamente ao prestador, no dia de cada trecho: ' + dinheiro(total-taxa),
    limpa(observacoes), 'Responda ACEITO para continuarmos com sua reserva. Cada trecho será confirmado separadamente; esta proposta não confirma pagamento nem reserva.'].filter(Boolean).join('\n\n')
}

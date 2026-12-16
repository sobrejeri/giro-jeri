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
  const trecho = passeio ? limpa(quote.tour_name || quote.origin_place_name)
    : [limpa(quote.origin_place_name), limpa(quote.destination_place_name)].filter(Boolean).join(' → ')
  const data = /^\d{4}-\d{2}-\d{2}$/.test(quote.service_date || '') ? quote.service_date.split('-').reverse().join('/') : ''
  const hora = /^([01]\d|2[0-3]):[0-5]\d/.test(quote.service_time || '') ? quote.service_time.slice(0,5) : ''
  if (!data || !hora) return ''
  const pax = Number(quote.people_count || quote.passengers)
  const leg = transferGroupLeg(quote)
  const antigoIdaVolta = !leg && trechosSolicitados(quote)
  const desteTrecho = leg === 'volta' ? ' da volta' : (leg === 'ida' || antigoIdaVolta) ? ' da ida' : ''
  const detalhes = [
    (passeio ? 'Passeio' : 'Translado' + desteTrecho) + (trecho ? ': ' + trecho : ''),
    data + ' às ' + hora + (Number.isSafeInteger(pax) && pax > 0 ? ' · ' + pax + (pax === 1 ? ' passageiro' : ' passageiros') : ''),
  ].join('\n')
  if (taxaBps !== null && (!Number.isInteger(taxaBps) || calcularTaxaReservaCentavos(valor, taxaBps) !== sinalPrevisto)) return ''
  const taxaRotulo = Number.isInteger(taxaBps)
    ? 'Taxa de Reserva (' + (taxaBps / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%)'
    : 'Taxa de Reserva'
  const quando = passeio ? 'No dia do passeio'
    : desteTrecho ? 'No dia' + desteTrecho : 'No dia do translado'
  const noDia = (quantia) => quando + ': pague ' + dinheiro(quantia) + ' diretamente a quem vai realizar o serviço.'
  const valores = sinalPrevisto === valor
    ? taxaRotulo + ': pague o valor total de ' + dinheiro(valor) + ' à Turiva para reservar.'
    : sinalPrevisto === 0
      ? noDia(valor)
      : [
          'Total' + desteTrecho + ': ' + dinheiro(valor),
          ...(sinalPrevisto !== null ? [
            taxaRotulo + ': pague ' + dinheiro(sinalPrevisto) + ' à Turiva agora para reservar.',
            noDia(valor - sinalPrevisto),
          ] : []),
        ].join('\n')
  const outroTrecho = leg === 'ida' || antigoIdaVolta ? 'A volta não está incluída nesta proposta.'
    : leg === 'volta' ? 'A ida não está incluída nesta proposta.' : ''
  return [
    'Proposta | Turiva Brasil',
    detalhes,
    valores,
    outroTrecho,
    'Se estiver de acordo, responda por aqui. A reserva ainda não está confirmada.',
  ].filter(Boolean).join('\n\n')
}

export function abrirPropostaWhatsappUrl(numero, texto) {
  if (!/^[1-9]\d{7,14}$/.test(numero || '') || typeof texto !== 'string' || !texto) return null
  return 'https://wa.me/'+numero+'?text='+encodeURIComponent(texto)
}

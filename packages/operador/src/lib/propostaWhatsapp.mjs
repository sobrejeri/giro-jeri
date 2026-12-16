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

export function montarPropostaWhatsapp(quote, valor, sinalPrevisto) {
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
  return [
    'Olá! Segue sua proposta da Turiva Brasil.',
    (passeio ? 'Passeio' : 'Translado' + desteTrecho) + (trecho ? ': ' + trecho : ''),
    data+' às '+hora + (Number.isSafeInteger(pax) && pax > 0 ? ' · '+pax+(pax===1?' passageiro':' passageiros') : ''),
    'Total'+desteTrecho+': '+dinheiro(valor)+'.',
    sinalPrevisto > 0 ? 'Valor para confirmar a reserva: '+dinheiro(sinalPrevisto)+'.' : '',
    sinalPrevisto !== null && sinalPrevisto < valor ? 'Saldo de '+dinheiro(valor-sinalPrevisto)+' direto ao prestador no embarque.' : '',
    leg === 'ida' || antigoIdaVolta ? 'A volta é tratada separadamente e não está incluída neste valor.' : '',
    leg === 'volta' ? 'A ida é tratada separadamente e não está incluída neste valor.' : '',
    'Se estiver de acordo, me avise por aqui. A reserva ainda não está confirmada.',
  ].filter(Boolean).join('\n')
}

export function abrirPropostaWhatsappUrl(numero, texto) {
  if (!/^[1-9]\d{7,14}$/.test(numero || '') || typeof texto !== 'string' || !texto) return null
  return 'https://wa.me/'+numero+'?text='+encodeURIComponent(texto)
}

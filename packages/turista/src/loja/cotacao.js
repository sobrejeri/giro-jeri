import { telasDaqui } from '../lib/lojaAberta.js'

/** A loja que só aluga veículos, em qualquer cidade, fala de aluguel em todos os textos. */
export const soAluguel = () => { const t = telasDaqui(); return t?.length === 1 && t[0] === 'aluguel' }

// Pedido de cotação pelo WhatsApp da agência. `pedido` é o nome do passeio ou
// { passeio, data: 'AAAA-MM-DD', pessoas }; { veiculo } é um pedido de aluguel.
export function linkCotacao(whatsapp, agencia, pedido) {
  const { passeio, data, pessoas, veiculo } = typeof pedido === 'string' ? { passeio: pedido } : pedido || {}
  if (veiculo || (!passeio && soAluguel())) {
    const quero = veiculo ? `Olá, ${agencia}! Vi na sua loja e quero alugar: ${veiculo}.` : `Olá, ${agencia}! Vi sua loja e quero alugar um veículo.`
    return `https://wa.me/${whatsapp}?text=${encodeURIComponent(quero + '\nDia e hora:\nPor quanto tempo:')}`
  }
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(data || '') ? data.split('-').reverse().join('/') : ''
  const campos = `Data:${dia ? ' ' + dia : ''}\nNúmero de pessoas:${pessoas ? ' ' + pessoas : ''}`
  const texto = passeio
    ? `Olá, ${agencia}! Vi na sua loja e quero uma cotação de: ${passeio}.\n${campos}`
    : `Olá, ${agencia}! Vi sua loja e quero uma cotação.\nPasseio:\n${campos}`
  return `https://wa.me/${whatsapp}?text=${encodeURIComponent(texto)}`
}

// Vitrine da loja no formato do cartão de passeio do app.
export const paraCartao = (s) => s.price_from
  ? { ...s, quote_only: false, is_shared_enabled: !s.own, shared_price_per_person: s.own ? null : s.price_from, from_price: s.own ? s.price_from : null }
  : { ...s, quote_only: true }

// Pedido de cotação pelo WhatsApp da agência. `pedido` é o nome do passeio ou
// { passeio, data: 'AAAA-MM-DD', pessoas }.
export function linkCotacao(whatsapp, agencia, pedido) {
  const { passeio, data, pessoas } = typeof pedido === 'string' ? { passeio: pedido } : pedido || {}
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

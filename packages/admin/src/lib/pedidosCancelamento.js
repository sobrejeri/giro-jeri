// Regras puras dos pedidos de cancelamento com sinal pago (sem React, testáveis).

/** Só o que ainda espera decisão, do serviço mais próximo para o mais distante. */
export const pedidosPendentes = (lista) => (Array.isArray(lista) ? lista : [])
  .filter((x) => x?.pedido && !x.decisao && !x.cancelada)
  .sort((a, b) => String(a.data || '').localeCompare(String(b.data || '')))

/** Serviço já iniciado ou com saldo recebido não pode mais ser cancelado. */
export const podeAprovar = (item) => !item.iniciado && !item.recebido

/** Conversa com o cliente. Número brasileiro salvo sem o 55 ganha o código do país. */
export function linkWhatsapp(telefone, codigo) {
  const texto = String(telefone || '').trim()
  let n = texto.replace(/\D/g, '')
  if (!texto.startsWith('+') && /^\d{10,11}$/.test(n)) n = '55' + n
  if (n.length < 10) return null
  return `https://wa.me/${n}?text=${encodeURIComponent(`Olá! Sobre o cancelamento da reserva ${codigo}:`)}`
}

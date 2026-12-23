// Textos e tom do contador da mensalidade (funções puras).
export const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '')
export function contador(m) {
  if (!m?.controlada || m.dias === null || m.dias === undefined) return null
  const teste = m.plano === 'teste'
  const oque = teste ? 'seu período de teste' : 'sua mensalidade'
  const d = m.dias
  return {
    dias: Math.max(0, d), tom: d <= 1 ? 'urgente' : d <= 7 ? 'atencao' : 'ok', teste,
    texto: d < 0 ? `${teste ? 'Seu período de teste venceu' : 'Sua mensalidade venceu'}` : d === 0 ? `Vence hoje ${oque}`
      : `${d === 1 ? 'Falta' : 'Faltam'} ${d} dia${d === 1 ? '' : 's'} para vencer ${oque}`,
  }
}
// Número do WhatsApp com o 55 quando faltar.
export const linkZap = (tel, texto = '') => { const n = String(tel || '').replace(/\D/g, ''); return n ? `https://wa.me/${n.length <= 11 ? '55' + n : n}${texto ? '?text=' + encodeURIComponent(texto) : ''}` : null }

// Mensalidade vencida: as telas usadas para concluir o que já foi assumido.
export const TELAS_CONCLUIR = ['/dashboard', '/caixa', '/financeiro']

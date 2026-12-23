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

// ── Planos ──────────────────────────────────────────────
export const RESUMO_PLANO = {
  essencial: 'Serviços com valor fixo. A comissão da Turiva continua a mesma.',
  completo: 'Pedidos de cotação e zero comissão no que você vende na sua loja.',
}
// true = tem, false = não tem, texto = o que muda.
export const COMPARACAO = [
  ['Loja com a sua marca', true, true],
  ['Cliente reserva e paga na sua loja', true, true],
  ['Meu catálogo, caixa, clientes e agenda', true, true],
  ['Serviços com valor fixo', true, true],
  ['Pedidos de cotação, da sua loja e do site da Turiva', false, true],
  ['Comissão da Turiva na sua loja', 'Normal', 'Zero'],
  ['Comissão da Turiva no site oficial', 'Normal', 'Normal'],
]
// A Turiva só oferece os planos depois de colocar os preços: até lá, nada de comparação.
export const temPlanos = (m) => !!m?.controlada && (!!m.pacote || m.pacotes?.length > 0)
// O que dá para pagar agora. Quem ainda não tem plano pode seguir como está.
export const opcoesDePagamento = (m) => (!m?.pacotes?.length ? [] : [
  ...(!m.pacote && m.valor ? [{ id: null, nome: 'Continuar como está', valor: m.valor }] : []), ...m.pacotes])
const dias = (n) => `${n} dia${n === 1 ? '' : 's'}`
/** Uma frase sobre a data nova; na troca de plano, explica os dias convertidos. */
export function textoDaTroca(m, p) {
  if (!p?.vence_em) return null
  const data = `Pagando hoje, vale até ${dataBR(p.vence_em)}.`
  if (!p.dias_antes) return data
  if (p.dias_antes === p.dias_depois) return `${data} Os ${dias(p.dias_antes)} que você já tem são somados.`.replace('Os 1 dia que você já tem são somados', 'O dia que você já tem é somado')
  return `${data} Como o preço é outro, ${p.dias_antes === 1 ? 'o dia que você já tem vira' : `os ${dias(p.dias_antes)} que você já tem viram`} ${dias(p.dias_depois)} no ${p.nome}.`
}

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
export const TELAS_CONCLUIR = ['/dashboard', '/caixa', '/aluguel', '/financeiro', '/manual']

// ── Planos ──────────────────────────────────────────────
// A comissão vem do servidor ({ min, max, categorias }), do jeito que o admin
// definiu. Sem ela (servidor antigo ou falha), nenhum número é inventado.
const pct = (v) => (v > 0 ? Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%' : 'Zero')
export const textoComissao = (c) => (c?.min == null ? null : c.min === c.max ? pct(c.max) : `${c.min > 0 ? pct(c.min) : '0%'} a ${pct(c.max)}`)
// Cada categoria com o seu número, quando não é igual para todas.
export const comissaoPorCategoria = (c) => (c?.categorias?.length ? c.categorias.map((x) => `${x.nome} ${x.pct > 0 ? pct(x.pct) : '0%'}`.replace(/ /g, '\u00a0')).join('\u00a0· ') : null)
export const resumoPlano = (id, comissao) => (id === 'completo' ? 'Pedidos de cotação e zero comissão no que você vende na sua loja.'
  : `Serviços com valor fixo. Comissão da Turiva${textoComissao(comissao) ? `: ${textoComissao(comissao).toLowerCase()}` : ' em cada venda'}.`)
// true = tem, false = não tem, texto = o que muda.
// `sinal`: o servidor já deixa a agência escolher quanto o cliente paga na loja;
// `padrao`: o sinal de quem não escolhe.
export const comparacao = (comissao, sinal = false, padrao = 15, valor = textoComissao(comissao) || 'Consulte') => [
  ['Loja com a sua marca', true, true],
  ['Cliente reserva e paga na sua loja', true, true],
  ['Serviços próprios, caixa, clientes e agenda', true, true],
  ['Vendedores ativos', '1', 'Sem limite'],
  ['Serviços com valor fixo', true, true],
  ['Pedidos de cotação, da sua loja e do site da Turiva', false, true],
  ...(sinal ? [['Sinal que o cliente paga na sua loja', pct(padrao), 'Você escolhe']] : []),
  ['Comissão da Turiva na sua loja', valor, 'Zero'],
  ['Comissão da Turiva no site oficial', valor, valor],
]
// A Turiva só oferece os planos depois de colocar os preços: até lá, nada de comparação.
export const temPlanos = (m) => !!m?.controlada && (!!m.pacote || m.pacotes?.length > 0)
// O que dá para pagar agora. Quem ainda não tem plano pode seguir como está; por
// ano, só com plano (o preço e a data vêm prontos do servidor em `anual`).
export const temAnual = (m) => !!m?.pacotes?.some((p) => p.anual)
export const opcoesDePagamento = (m, periodo = 'mensal') => (!m?.pacotes?.length ? []
  : periodo === 'anual' ? m.pacotes.filter((p) => p.anual).map((p) => ({ id: p.id, nome: p.nome, mensal: p.valor, ...p.anual }))
  : [...(!m.pacote && m.valor ? [{ id: null, nome: 'Continuar como está', valor: m.valor }] : []), ...m.pacotes])
export const emMeses = (d) => (d > 0 && d % 30 === 0 ? `${d / 30} ${d === 30 ? 'mês' : 'meses'}` : `${d} dia${d === 1 ? '' : 's'}`)
const dias = (n) => `${n} dia${n === 1 ? '' : 's'}`
/** Uma frase sobre a data nova; na troca de plano, explica os dias convertidos. */
export function textoDaTroca(m, p) {
  if (!p?.vence_em) return null
  const data = `Pagando hoje, vale até ${dataBR(p.vence_em)}.`
  if (!p.dias_antes) return data
  if (p.dias_antes === p.dias_depois) return `${data} Os ${dias(p.dias_antes)} que você já tem são somados.`.replace('Os 1 dia que você já tem são somados', 'O dia que você já tem é somado')
  return `${data} Como o preço é outro, ${p.dias_antes === 1 ? 'o dia que você já tem vira' : `os ${dias(p.dias_antes)} que você já tem viram`} ${dias(p.dias_depois)} no ${p.nome}.`
}

// Repasses da cooperativa: nomes, frases e a planilha.
import { dataCurta } from './vendedores.js'
import { textoPct } from '../../../api/src/lib/taxas.js'

export { textoPct }

export const SITUACAO = {
  aberto: ['A acertar', 'bg-orange-50 text-orange-800'], embarque: ['Recebeu no embarque', 'bg-sky-50 text-sky-800'],
  quitado: ['Nada a passar', 'bg-gray-100 text-gray-600'], pago: ['Acertado', 'bg-emerald-50 text-emerald-800'], agendado: ['Agendado', 'bg-gray-100 text-gray-600'],
}
export const FORMA = { pix: 'Pix', dinheiro: 'Dinheiro', outro: 'Outra forma' }
const real = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const pagamentos = (n) => (n === 1 ? '1 pagamento' : `${n} pagamentos`)
/** API antiga (404) ou banco sem o SQL: a tela de antes continua valendo. */
export const semRelatorio = (e) => e?.status === 404 || e?.dados?.code === 'indisponivel'

/** O que aparece à direita do nome: [valor, legenda, cor]. */
export function saldoDe(p) {
  if (p.a_receber > 0) return [real(p.a_receber), 'a pagar', 'text-gray-900']
  if (p.a_receber < 0) return [real(-p.a_receber), 'a receber', 'text-sky-700']
  return [null, p.feitos || p.pagamentos ? 'em dia' : '', 'text-gray-500']
}
/** Escolhidos para acertar: soma em reais. */
export const somar = (itens) => Math.round(itens.reduce((t, s) => t + Math.round(Number(s.valor) * 100), 0)) / 100

/** As três partes do valor, em linhas [nome, %]. `regra`: { turiva, casa, pessoa }. */
export const tresPartes = (regra) => [['Turiva', regra.turiva], ['Cooperativa', regra.casa], ['Quem fez', regra.pessoa]]
/** O valor de um serviço nas três partes, em reais: [Turiva, cooperativa, quem fez]. */
export const partesDe = (s) => { const dela = Math.round((s.valor + s.embarque) * 100) / 100, turiva = s.turiva || 0; return [turiva, Math.max(0, Math.round((s.bruto - turiva - dela) * 100) / 100), dela] }
/** Como se chegou ao valor de um serviço, em linhas [rótulo, valor]. */
export function contaDoServico(s) {
  const [turiva, casa, dela] = partesDe(s)
  return [['Valor do serviço', real(s.bruto)], ...(s.pela_regra ? [...(s.turiva ? [['Taxa da Turiva', real(turiva)]] : []), ['Parte da cooperativa', real(casa)], ['Parte de quem fez', real(dela)]] : []),
    ...(s.embarque ? [[s.recebeu ? `Pago no embarque a ${s.recebeu}` : 'Já recebeu no embarque', real(s.embarque)]] : [])]
}

// ── Planilha ────────────────────────────────────────────────────────────────
const H = (v) => ({ v, estilo: 1 }), M = (v) => ({ v, tipo: 'n', estilo: 2 }), MT = (v) => ({ v, tipo: 'n', estilo: 3 })
const dia = (iso) => dataCurta(String(iso || '').slice(0, 10), true)
// Pago em: o instante vira o dia do Ceará.
const diaPago = (iso) => (iso ? dia(new Date(Date.parse(iso) - 3 * 3600e3).toISOString()) : '')
export function abasDosRepasses(r, { cooperativa, periodo }) {
  const t = r.total
  return [
    { nome: 'Equipe', larguras: [30, 18, 12, 18, 20, 18, 18, 18], linhas: [
      [H('Repasses da cooperativa')], [cooperativa || ''], [`Período: ${dia(periodo.de)} a ${dia(periodo.ate)}`], ['A pagar e a receber somam os serviços concluídos de qualquer data.'], [],
      ['Pessoa', 'Função', 'Serviços', 'Valor dos serviços', 'Pago no embarque', 'A pagar', 'A receber dela', 'Pago no período'].map(H),
      ...r.pessoas.map((p) => [p.nome, p.categoria, p.feitos, M(p.valor_servicos), M(p.embarque), M(Math.max(0, p.a_receber)), M(Math.max(0, -p.a_receber)), M(p.pago)]),
      [H('Total'), H(''), H(t.feitos), MT(t.valor_servicos), MT(t.embarque), MT(t.a_pagar), MT(t.a_cobrar), MT(t.pago)],
    ] },
    { nome: 'Serviços', larguras: [12, 14, 12, 34, 24, 26, 16, 14, 20, 18, 20, 16, 22, 14, 14, 30], linhas: [
      ['Data', 'Código', 'Origem', 'Serviço', 'Veículo ou opcional', 'Pessoa', 'Valor do serviço', 'Taxa da Turiva', 'Parte da cooperativa', 'Parte de quem fez', 'Pago no embarque', 'Repasse', 'Situação', 'Pago em', 'Forma', 'Observação'].map(H),
      ...r.servicos.map((s) => [dia(s.data), s.codigo || '', s.origem === 'balcao' ? 'Caixa' : 'Reserva', s.servico, s.veiculo || '', s.pessoa_nome, M(s.bruto), ...partesDe(s).map(M), M(s.embarque), M(s.valor), (s.situacao === 'embarque' && s.recebeu ? `Saldo com ${s.recebeu}` : SITUACAO[s.situacao]?.[0]) || '', diaPago(s.pago_em), FORMA[s.forma] || '', s.nota || '']),
    ] },
  ]
}
export const nomeDoArquivo = (f) => `repasses-${f.de === f.ate ? f.de : `${f.de}-a-${f.ate}`}.xlsx`

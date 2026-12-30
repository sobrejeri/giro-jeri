// Contas da tela Preços: que veículo faz que serviço e o que cada célula mostra.
export const PESSOA = 'pessoa'
export const chaveCelula = (servico, veiculo) => servico + ':' + veiculo
export const mapaDeCelulas = (celulas) => new Map((celulas || []).map((c) => [chaveCelula(c.s, c.v), c]))

/** A mesma regra do servidor: opcional só em passeio; veículo, no mesmo meio. */
export function combina(v, s) {
  if (v.id === PESSOA) return s.tipo === 'tour' && s.por_pessoa
  if (s.tipo === 'tour' ? !v.passeios : !v.translados) return false
  if (v.opcional) return s.tipo === 'tour'
  return !s.modal || !v.modal || s.modal === v.modal
}

// Sem valor, no plano Completo: o cliente pede a cotação. Veículo em análise e o que
// a Turiva tirou deste serviço ficam de fora.
const cota = (v, s) => !!s.cotacao && v.id !== PESSOA && !v.em_analise && !(s.sem_cotacao || []).includes(v.id)

/** 'nao' (não combina) · 'vazia' · 'cotacao' (sem valor, sai sob cotação) · 'desligada'
 *  · 'minha' (valor da agência) · 'turiva'. */
export function estadoDaCelula(c, v, s) {
  if (!combina(v, s)) return 'nao'
  if (!c) return cota(v, s) ? 'cotacao' : 'vazia'
  if (!c.ativo) return 'desligada'
  return c.meu != null ? 'minha' : c.turiva != null ? 'turiva' : 'vazia'
}
export const valorDaCelula = (c) => c?.meu ?? c?.turiva ?? null

// A linha "por pessoa" do passeio compartilhado e os veículos que fazem o serviço.
export const LINHA_PESSOA = { id: PESSOA, nome: 'Por pessoa', dica: 'Compartilhado', passeios: true }
export const linhasDoServico = (s, veiculos) => [LINHA_PESSOA, ...(veiculos || [])].filter((v) => combina(v, s) && !v.em_analise)

/** O que o cartão do serviço mostra: o menor valor (opcional não conta) e se a agência
 *  já definiu algum. null = nenhum valor: sai sob cotação ou não aparece. */
export function precoNoCartao(s, veiculos, mapa) {
  const com = linhasDoServico(s, veiculos).filter((v) => !v.opcional).map((v) => { const c = mapa.get(chaveCelula(s.id, v.id)); return { v, e: estadoDaCelula(c, v, s), valor: valorDaCelula(c) } })
    .filter((x) => x.valor > 0 && (x.e === 'minha' || x.e === 'turiva'))
  if (!com.length) return null
  const menor = com.reduce((a, b) => (b.valor < a.valor ? b : a))
  return { valor: menor.valor, porPessoa: menor.v.id === PESSOA, varios: com.length > 1, meu: com.some((x) => x.e === 'minha') }
}
/** A resposta de GET /operator/catalogo/precos pronta para os cartões: `de(id)` → serviço. */
export function tabelaDePrecos(dados) {
  if (!dados?.available) return null
  const mapa = mapaDeCelulas(dados.celulas), porId = new Map((dados.servicos || []).filter((s) => s.proprio || dados.proprios_liberado).map((s) => [s.id, s]))
  return { mapa, veiculos: dados.veiculos || [], sinal: dados.sinal || null, mercado: dados.mercado === true, cotados: (dados.servicos || []).some((s) => s.sob_cotacao !== undefined), de: (id) => porId.get(id) || null, preco: (id) => (porId.has(id) ? precoNoCartao(porId.get(id), dados.veiculos, mapa) : null) }
}

export function resumoDaGrade(veiculos, servicos, mapa) {
  const r = { total: 0, minha: 0, turiva: 0, vazia: 0, cotacao: 0, desligada: 0 }
  for (const v of veiculos) for (const s of servicos) { const e = estadoDaCelula(mapa.get(chaveCelula(s.id, v.id)), v, s); if (e !== 'nao') { r.total++; r[e]++ } }
  return r
}

/** O menor preço do turivabrasil.com nesta célula. Igual ao da Turiva, sem valor da
 *  agência, não acrescenta nada: a linha já mostra o preço da Turiva. */
export const textoDoSite = (c, brl) => (c?.site == null || c.ativo === false || (c.meu == null && c.site === c.turiva) ? null
  : `Menor no site: ${brl(c.site)}${c.primeira ? ' · é o seu' : c.empate ? ' · empatado com o seu' : ''}`)

/** O que mandar para salvar uma célula; null = nada mudou. `valor` já em número. */
export function itemParaSalvar(s, v, c, { valor, ativo }) {
  const base = { tipo: s.tipo, servico_id: s.id, veiculo_id: v.id === PESSOA ? null : v.id }
  // Ficou no valor da Turiva: não vira valor próprio, para acompanhar os reajustes dela.
  const igual = !s.proprio && c?.meu == null && c?.turiva != null && valor === c.turiva
  const item = { ...base, preco: igual ? null : valor, ativo }
  if (!c && item.preco == null && ativo) return null
  if (c && item.preco === (c.meu ?? null) && ativo === c.ativo) return null
  return item
}

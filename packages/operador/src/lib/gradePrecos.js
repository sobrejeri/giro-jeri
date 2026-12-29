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

export function resumoDaGrade(veiculos, servicos, mapa) {
  const r = { total: 0, minha: 0, turiva: 0, vazia: 0, cotacao: 0, desligada: 0 }
  for (const v of veiculos) for (const s of servicos) { const e = estadoDaCelula(mapa.get(chaveCelula(s.id, v.id)), v, s); if (e !== 'nao') { r.total++; r[e]++ } }
  return r
}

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

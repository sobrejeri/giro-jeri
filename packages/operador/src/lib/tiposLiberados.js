import { TIPOS_LIBERAVEIS } from '../../../api/src/lib/tiposLiberados.js'

// O que a administração liberou para a agência (Admin > Mensalidade, taxas e lojas).
// Sem a lista, ou com o servidor antigo, tudo está liberado.
export const semTipo = (user, tipo) => !!user?.servicos_bloqueados?.includes(tipo)
/** Agência que não faz passeio nem translado: só aluga veículos. */
export const soAluga = (user) => semTipo(user, 'tour') && semTipo(user, 'transfer')
/** "Passeios e Aluguel de veículos"; null quando nada está bloqueado. */
export function liberados(user) {
  if (!user?.servicos_bloqueados?.length) return null
  return Object.entries(TIPOS_LIBERAVEIS).filter(([k]) => !semTipo(user, k)).map(([, nome]) => nome).join(' e ')
}

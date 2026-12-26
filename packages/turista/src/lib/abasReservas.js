// O que cada aba de Minhas Reservas mostra. A lista e o NÚMERO da aba saem
// daqui: contando por fora, o número somava cotações que já tinham virado
// reserva (a lista esconde essas para não repetir) e dizia "6" com 1 na tela.
export const STATUS_ATIVOS = ['waiting_payment', 'waiting_acceptance', 'confirmed', 'in_progress']
export const COTACAO_ATIVA = ['pending_quote', 'quoted', 'accepted']
export const COTACAO_ENCERRADA = ['cancelled', 'rejected', 'expired']

// Proposta vencida: o servidor só muda a situação quando alguém tenta aceitar.
// Sem isto ela ficava em Ativas com um "Aceitar" que era recusado.
const comPrazo = (q, agora) => (q.status === 'quoted' && q.expires_at && new Date(q.expires_at).getTime() < agora ? { ...q, status: 'expired' } : q)

/** Tira as cotações que já são reserva: quem aparece é a reserva. Só sai a que
    está mesmo na lista: se as reservas não carregaram, a cotação aceita fica. */
export function cotacoesSemReserva(cotacoes, reservas, agora = Date.now()) {
  const naLista = new Set(reservas.flatMap((b) => [b.id, b.service_id]).filter(Boolean))
  return cotacoes.filter((q) => q.status !== 'paid' && !naLista.has(q.booking_id) && !naLista.has(q.id)).map((q) => comPrazo(q, agora))
}

const RESERVA = { ativos: STATUS_ATIVOS, concluidos: ['completed'], cancelados: ['cancelled', 'expired'] }
const COTACAO = { ativos: COTACAO_ATIVA, concluidos: [], cancelados: COTACAO_ENCERRADA }
export const reservasDaAba = (reservas, aba) => (aba === 'todos' ? reservas : reservas.filter((b) => RESERVA[aba].includes(b._status)))
export const cotacoesDaAba = (cotacoes, aba) => (aba === 'todos' ? cotacoes : cotacoes.filter((q) => COTACAO[aba].includes(q.status)))

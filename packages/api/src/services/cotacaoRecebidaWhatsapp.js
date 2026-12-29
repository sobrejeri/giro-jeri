import { normalizeToE164 } from '../lib/phone.js'

export const mensagemCotacaoRecebida = 'Recebemos seu pedido de cotação! Você receberá por aqui a proposta da Turiva, com um link para visualizar, aceitar e pagar. A reserva ainda não está confirmada.'

// Somente o telefone verificado da conta que criou o pedido pode receber o aviso.
export async function enviarAvisoCotacaoRecebida(db, userId, { enviar, ativo, idaVolta = false }) {
  if (!ativo || !userId) return { skipped: true }
  const { data, error } = await db.from('users').select('phone_e164, phone')
    .eq('id', userId).eq('is_active', true).eq('phone_verified', true).maybeSingle()
  if (error || !data) return { skipped: true }
  const canonico = normalizeToE164(data.phone_e164)
  const cadastrado = normalizeToE164(data.phone)
  if (canonico && cadastrado && canonico !== cadastrado) return { skipped: true }
  const destino = (canonico || cadastrado)?.slice(1)
  if (!destino) return { skipped: true }
  await enviar([destino], idaVolta ? 'Recebemos seu pedido de ida e volta! Você receberá por aqui os valores dos dois trechos, com um link para visualizar, aceitar e pagar. Nenhuma reserva está confirmada ainda.' : mensagemCotacaoRecebida)
  return { skipped: false }
}



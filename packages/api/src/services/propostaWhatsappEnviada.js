import { horarioFuturo } from './contatoPropostaWhatsapp.js'

const tabela = 'turiva_propostas_whatsapp'
const tipos = new Map([['passeio', 'tour_quotes'], ['translado', 'transfer_quotes']])
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

export function createRegistrarPropostaEnviada({ db, now = () => new Date() }) {
  return async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    try {
      if (req.user?.user_type !== 'admin') return res.status(403).json({ error: 'Somente o Admin pode registrar a proposta.' })
      const { tipo, id } = req.params
      const fonte = tipos.get(tipo)
      if (!fonte || !uuid.test(id || '')) return res.status(404).json({ error: 'Cotação não encontrada.' })
      const { total_centavos: total, sinal_centavos: sinal, taxa_bps: bps = null, envio_confirmado: confirmado } = req.body || {}
      if (confirmado !== true || !Number.isSafeInteger(total) || total < 1 || total > 999999999 ||
          (sinal !== null && (!Number.isSafeInteger(sinal) || sinal < 0 || sinal > total))) {
        return res.status(400).json({ error: 'Confira os valores da proposta já enviada.' })
      }
      if (bps !== null && (!Number.isInteger(bps) || bps < 0 || bps > 10000 ||
          sinal !== Math.floor((total * bps + 5000) / 10000) ||
          (bps > 0 && bps < 10000 && (sinal === 0 || sinal === total)))) {
        return res.status(400).json({ error: 'A Taxa de Reserva não corresponde ao percentual informado.' })
      }
      const { data: q, error } = await db.from(fonte)
        .select('id,status,booking_id,service_date,service_time').eq('id', id).maybeSingle()
      if (error) throw error
      if (!q) return res.status(404).json({ error: 'Cotação não encontrada.' })
      if (q.booking_id || !['pending_quote', 'quoted'].includes(q.status) || !horarioFuturo(q, now())) {
        return res.status(409).json({ error: 'Esta cotação já foi encerrada ou passou do horário.' })
      }
      // Registro independente: não muda o aceite do app, pagamento ou despacho.
      // O primeiro registro prevalece mesmo com cliques concorrentes.
      const { error: erroRegistro } = await db.from(tabela).upsert({
        tipo, cotacao_id: id, registrado_por: req.user.id, total_centavos: total, sinal_centavos: sinal, taxa_bps: bps,
      }, { onConflict: 'tipo,cotacao_id', ignoreDuplicates: true })
      if (erroRegistro) throw erroRegistro
      return res.json({ proposta_enviada: true })
    } catch (err) { next(err) }
  }
}

export async function propostaWhatsappRegistrada(db, tipo, id) {
  const { data, error } = await db.from(tabela).select('cotacao_id').eq('tipo', tipo).eq('cotacao_id', id).maybeSingle()
  if (error) throw error
  return !!data
}

export async function comPropostasEnviadas(db, tipo, cotacoes, { admin = true } = {}) {
  const linhas = cotacoes || []
  const ids = [...new Set(linhas.filter(q => q.id && !q.booking_id && ['pending_quote', 'quoted'].includes(q.status)).map(q => q.id))]
  const propostas = new Map()
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from(tabela).select('cotacao_id,total_centavos,sinal_centavos,taxa_bps,enviada_em')
      .eq('tipo', tipo).in('cotacao_id', ids.slice(i, i + 100))
    if (error) throw error
    for (const { cotacao_id, ...dados } of data || []) propostas.set(cotacao_id, dados)
  }
  if (!admin) return linhas.filter(q => !propostas.has(q.id))
  return linhas.map(q => propostas.has(q.id) ? { ...q, proposta_whatsapp: propostas.get(q.id) } : q)
}

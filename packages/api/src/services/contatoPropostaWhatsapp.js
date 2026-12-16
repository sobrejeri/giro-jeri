import { normalizeToE164 } from '../lib/phone.js'

const tabelas = new Map([['passeio', 'tour_quotes'], ['translado', 'transfer_quotes']])
const ativo = new Set(['pending_quote', 'quoted'])
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const relogio = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

export function horarioFuturo(q, agora) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(q.service_date || '')
      || !/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?$/.test(q.service_time || '')) return false
  const local = Object.fromEntries(relogio.formatToParts(agora).map(({type,value}) => [type,value]))
  return q.service_date + ' ' + q.service_time.slice(0, 8)
    > local.year+'-'+local.month+'-'+local.day+' '+local.hour+':'+local.minute+':'+local.second
}

export function createContatoPropostaWhatsapp({ db, now = () => new Date() }) {
  return async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    try {
      if (req.user?.user_type !== 'admin') return res.status(403).json({error:'Somente o Admin pode abrir a proposta pelo WhatsApp.'})
      const { tipo, id } = req.params
      const tabela = tabelas.get(tipo)
      if (!tabela || !uuid.test(id || '')) return res.status(404).json({error:'Cotação não encontrada.'})
      const { data: q, error } = await db.from(tabela)
        .select('user_id, status, booking_id, service_date, service_time').eq('id',id).maybeSingle()
      if (error) throw error
      if (!q) return res.status(404).json({error:'Cotação não encontrada.'})
      if (q.booking_id || !ativo.has(q.status) || !horarioFuturo(q, now())) {
        return res.status(409).json({error:'Esta cotação não está disponível para uma nova proposta.'})
      }
      const { data: usuario, error: contatoErro } = await db.from('users').select('phone_e164, phone')
        .eq('id',q.user_id).eq('is_active',true).eq('phone_verified',true).maybeSingle()
      if (contatoErro) throw contatoErro
      const canonico = normalizeToE164(usuario?.phone_e164)
      const telefone = normalizeToE164(usuario?.phone)
      if (canonico && telefone && canonico !== telefone) return res.json({estado:'sem_contato_verificado'})
      const numero = (canonico || telefone)?.slice(1)
      if (!numero) return res.json({estado:'sem_contato_verificado'})
      return res.json({estado:'contato_verificado', numero})
    } catch (err) { next(err) }
  }
}

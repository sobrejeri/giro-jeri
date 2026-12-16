// Datas do agendamento são civis de Jericoacoara, não do aparelho.
const formato = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})
export function horarioCotacao(quote, agora = new Date()) {
  const data = String(quote?.service_date || '')
  const hora = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d+)?)?$/.exec(String(quote?.service_time || ''))
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !hora || !Number.isFinite(+agora)) return 'sem_horario'
  const civil = new Date(data + 'T00:00:00Z')
  if (!Number.isFinite(+civil) || civil.toISOString().slice(0,10) !== data) return 'sem_horario'
  const agoraCivil = Object.fromEntries(formato.formatToParts(agora).map(({type,value}) => [type,value]))
  const instante = agoraCivil.year+'-'+agoraCivil.month+'-'+agoraCivil.day+'T'+agoraCivil.hour+':'+agoraCivil.minute+':'+agoraCivil.second
  return data+'T'+hora[1]+':'+hora[2]+':'+(hora[3] || '00') > instante ? 'futuro' : 'passado'
}

// Agenda da operação — regras PURAS (sem tela, sem rede), para testar.
//
// Diz, para cada reserva ACEITA, em que situação ela está agora:
//   vencida   — passou do ponto: não paga e o dia do serviço já acabou (o
//               sistema cancela), ou paga e o horário passou sem iniciar;
//   urgente   — pede ação nas próximas 24h: não paga e o pagamento vence hoje
//               ou amanhã, ou paga e ainda sem despacho;
//   pagamento — aceita, aguardando o pagamento do cliente (prazo folgado);
//   ok        — paga e encaminhada (ou em andamento);
//   concluida / cancelada.
// Reserva ainda não aceita (aguardando aceite) não entra: ela fica em "Novas".
//
// A regra de vencimento é a MESMA do servidor (bookingExpiry.js): a reserva não
// paga continua pagável durante todo o dia do serviço e é cancelada depois.

const NAO_PAGAS = ['awaiting_payment', 'payment_failed']
const DIA = 24 * 60 * 60 * 1000

export const NIVEIS = {
  vencida:   { rotulo: 'Vencida',              cor: 'bg-red-500',     anel: 'ring-red-100',     selo: 'bg-white text-red-600', texto: 'text-red-600',     faixa: 'bg-red-50 text-red-700',         ordem: 0 },
  urgente:   { rotulo: 'Atenção (24h)',        cor: 'bg-amber-500',   anel: 'ring-amber-100',   selo: 'bg-white text-amber-600', texto: 'text-amber-600',   faixa: 'bg-amber-50 text-amber-800',     ordem: 1 },
  pagamento: { rotulo: 'Aguardando pagamento', cor: 'bg-sky-500',     anel: 'ring-sky-100',     selo: 'bg-white text-sky-600', texto: 'text-sky-600',     faixa: 'bg-sky-50 text-sky-800',         ordem: 2 },
  ok:        { rotulo: 'Em dia',               cor: 'bg-emerald-500', anel: 'ring-emerald-100', selo: 'bg-white text-emerald-600', texto: 'text-emerald-600', faixa: 'bg-emerald-50 text-emerald-800', ordem: 3 },
  concluida: { rotulo: 'Concluída',            cor: 'bg-gray-400',    anel: 'ring-gray-100',    selo: 'bg-white/70 text-gray-600', texto: 'text-gray-600', faixa: 'bg-gray-50 text-gray-600',       ordem: 4 },
  cancelada: { rotulo: 'Cancelada',            cor: 'bg-gray-300',    anel: 'ring-gray-100',    selo: 'bg-white/60 text-gray-500', texto: 'text-gray-500', faixa: 'bg-gray-50 text-gray-500',       ordem: 5 },
}

const doisDigitos = (n) => String(n).padStart(2, '0')
export const isoDoDia = (d) => `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`
const somaDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoDoDia(d) }
function inicioDoServico(b) {
  if (!b?.service_date) return null
  const d = new Date(`${b.service_date}T${(b.service_time || '23:59').slice(0, 5)}:00`)
  return isNaN(d.getTime()) ? null : d
}
const temOS = (b) => !!(b?.operational_assignments?.[0]?.real_vehicle_text || b?.operational_assignments?.[0]?.driver_name)

/** Situação da reserva agora. null = não entra na agenda (ainda não aceita). */
export function situacaoReserva(b, agora = new Date()) {
  if (!b) return null
  const cancelada = b.status_operational === 'cancelled' || ['cancelled', 'refunded'].includes(b.status_commercial)
  if (cancelada) return { nivel: 'cancelada', motivo: 'Cancelada' }
  if (b.status_commercial === 'awaiting_acceptance' || b.status_commercial === 'draft') return null
  if (b.status_operational === 'completed') return { nivel: 'concluida', motivo: 'Concluída' }

  const hoje = isoDoDia(agora)
  const dia = b.service_date || ''
  if (NAO_PAGAS.includes(b.status_commercial)) {
    if (dia && dia < hoje) return { nivel: 'vencida', motivo: 'Pagamento não feito — data passou' }
    if (dia === hoje) return { nivel: 'urgente', motivo: 'Pagamento vence hoje' }
    if (dia === somaDias(hoje, 1)) return { nivel: 'urgente', motivo: 'Pagamento vence amanhã' }
    return { nivel: 'pagamento', motivo: 'Aguardando pagamento do cliente' }
  }
  if (b.status_commercial !== 'paid') return { nivel: 'pagamento', motivo: 'Aguardando pagamento do cliente' }

  if (b.status_operational === 'in_progress' || b.status_operational === 'en_route') return { nivel: 'ok', motivo: 'Em andamento' }
  const inicio = inicioDoServico(b)
  if (inicio && inicio.getTime() < agora.getTime()) return { nivel: 'vencida', motivo: 'Horário passou sem iniciar' }
  if (!temOS(b) && inicio && inicio.getTime() - agora.getTime() <= DIA) return { nivel: 'urgente', motivo: 'Paga e sem despacho — despache' }
  return { nivel: 'ok', motivo: temOS(b) ? 'Despachada' : 'Paga — despachar' }
}

/** Por dia (YYYY-MM-DD): quantas reservas e a pior situação. */
export function marcasPorDia(reservas, agora = new Date()) {
  const dias = new Map()
  for (const b of reservas || []) {
    const s = situacaoReserva(b, agora)
    if (!s || !b.service_date) continue
    const d = dias.get(b.service_date) || { total: 0, niveis: {}, pior: null }
    d.total += 1
    d.niveis[s.nivel] = (d.niveis[s.nivel] || 0) + 1
    if (!d.pior || NIVEIS[s.nivel].ordem < NIVEIS[d.pior].ordem) d.pior = s.nivel
    dias.set(b.service_date, d)
  }
  return dias
}

/** Totais dos alertas do topo (só o que pede ação). */
export function resumoAlertas(reservas, agora = new Date()) {
  const r = { vencida: 0, urgente: 0, pagamento: 0 }
  for (const b of reservas || []) {
    const s = situacaoReserva(b, agora)
    if (s && s.nivel in r) r[s.nivel] += 1
  }
  return r
}

/** Semanas do mês (domingo a sábado), com os dias de fora do mês para completar. */
export function semanasDoMes(ano, mes) {
  const primeiro = new Date(ano, mes, 1, 12)
  const inicio = new Date(primeiro); inicio.setDate(1 - primeiro.getDay())
  const semanas = []
  const d = new Date(inicio)
  do {
    const semana = []
    for (let i = 0; i < 7; i++) { semana.push({ iso: isoDoDia(d), dia: d.getDate(), doMes: d.getMonth() === mes }); d.setDate(d.getDate() + 1) }
    semanas.push(semana)
  } while (d.getMonth() === mes)
  return semanas
}

/** Reservas ordenadas: primeiro as que pedem ação, depois pelo horário. */
export function ordenarPorAcao(reservas, agora = new Date()) {
  return [...(reservas || [])].sort((a, b) => {
    const sa = situacaoReserva(a, agora), sb = situacaoReserva(b, agora)
    const oa = sa ? NIVEIS[sa.nivel].ordem : 9, ob = sb ? NIVEIS[sb.nivel].ordem : 9
    if (oa !== ob) return oa - ob
    return `${a.service_date} ${a.service_time || ''}`.localeCompare(`${b.service_date} ${b.service_time || ''}`)
  })
}

const ENCERRADA = ['completed', 'cancelled', 'in_progress', 'en_route']

/** Resumo do dia de hoje: serviços (aceitos, não cancelados) e sem despacho.
 *  `valor` soma só o que o cliente PAGOU; o que falta pagar vai em `aReceber`. */
export function resumoDoDia(reservas, agora = new Date()) {
  const hoje = isoDoDia(agora)
  const r = { servicos: 0, concluidos: 0, valor: 0, aReceber: 0, semDespacho: 0 }
  for (const b of reservas || []) {
    if (b?.service_date !== hoje) continue
    const s = situacaoReserva(b, agora)
    if (!s || s.nivel === 'cancelada') continue
    r.servicos += 1
    if (s.nivel === 'concluida') r.concluidos += 1
    const total = Number(b.total_amount || 0)
    // Pagou só o sinal: o saldo do embarque só conta como pago depois de recebido.
    const w = b.dados_ordem || b.saldo
    const falta = b.status_commercial !== 'paid' ? total : w && !w.saldo_recebido ? Math.min(total, Number(w.saldo_centavos || 0) / 100) : 0
    r.valor = Math.round((r.valor + total - falta) * 100) / 100
    r.aReceber = Math.round((r.aReceber + falta) * 100) / 100
    if (b.status_commercial === 'paid' && !temOS(b) && !['in_progress', 'completed', 'en_route'].includes(b.status_operational)) r.semDespacho += 1
  }
  return r
}

/** Reservas futuras da operação, em ordem de data e horário. */
export function proximasSaidas(reservas, agora = new Date()) {
  const lista = []
  const vistos = new Set()
  for (const b of reservas || []) {
    const s = situacaoReserva(b, agora)
    if (!s || ['cancelada', 'concluida'].includes(s.nivel) || ENCERRADA.includes(b.status_operational)) continue
    const inicio = inicioDoServico(b)
    if (!inicio || inicio < agora || (b.id && vistos.has(b.id))) continue
    if (b.id) vistos.add(b.id)
    const acao = b.status_commercial !== 'paid' ? 'pagamento' : temOS(b) ? 'iniciar' : 'despachar'
    lista.push({ b, acao, inicio })
  }
  return lista.sort((a, b) => a.inicio - b.inicio).map(({ b, acao }) => ({ b, acao }))
}

/** Serviços que já começaram e esperam o PIN do cliente, do mais antigo ao mais novo. */
export function emAndamento(reservas) {
  const porId = new Map((reservas || []).filter((b) => b?.status_operational === 'in_progress' && b.status_commercial === 'paid').map((b) => [b.id, b]))
  return [...porId.values()].sort((a, b) => `${a.service_date} ${a.service_time || ''}`.localeCompare(`${b.service_date} ${b.service_time || ''}`))
}

export function proximaSaida(reservas, agora = new Date()) {
  return proximasSaidas(reservas, agora)[0] || null
}

/** Serviço de outro dia que ainda não chegou: "amanhã, 24/12" ou "em 28/12, daqui a 5 dias". null = hoje, já passou ou sem data. */
export function antesDaData(b, hoje) {
  if (!b?.service_date || !hoje || b.service_date <= hoje) return null
  const dias = Math.round((new Date(b.service_date + 'T12:00:00') - new Date(hoje + 'T12:00:00')) / DIA)
  const data = b.service_date.split('-').reverse().slice(0, 2).join('/')
  return dias === 1 ? `amanhã, ${data}` : `em ${data}, daqui a ${dias} dias`
}

/** "Sai em 1h20", "Sai hoje às 16:00", "Amanhã às 07:00", "Em 3 dias · 19/12". */
export function quandoSai(b, agora = new Date()) {
  const inicio = inicioDoServico(b)
  const hhmm = (b.service_time || '').slice(0, 5)
  const min = Math.round((inicio.getTime() - agora.getTime()) / 60000)
  if (min <= 180) {
    const h = Math.floor(min / 60), m = min % 60
    return { texto: 'Sai em ' + (h ? `${h}h${m ? String(m).padStart(2, '0') : ''}` : `${m} min`), logo: true }
  }
  const hoje = isoDoDia(agora)
  if (b.service_date === hoje) return { texto: `Hoje às ${hhmm}`, logo: false }
  if (b.service_date === somaDias(hoje, 1)) return { texto: `Amanhã às ${hhmm}`, logo: false }
  const dias = Math.round((new Date(b.service_date + 'T12:00:00') - new Date(hoje + 'T12:00:00')) / DIA)
  return { texto: `Em ${dias} dias · ${b.service_date.split('-').reverse().slice(0, 2).join('/')} às ${hhmm}`, logo: false }
}

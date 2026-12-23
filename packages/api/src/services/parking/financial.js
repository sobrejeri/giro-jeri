// ── parking/financial.js — Agregação financeira do ESTACIONAMENTO ────────────
//
// Fonte única para somar o estacionamento nos painéis gerais (Dashboard,
// Financeiro). Mesma base da aba Estacionamentos → Repasses (parking_reservations
// pagas, por `created_at`, com a comissão snapshot da reserva), para os números
// baterem entre as telas.
//
// Modelo do estacionamento (INVERSO ao do passeio): o dono do lote fica com o
// bruto; a RECEITA DA PLATAFORMA é a comissão; o "repasse" é o líquido do
// parceiro (bruto − comissão).
//
// Tudo em CENTAVOS para não acumular erro de arredondamento; o chamador divide
// por 100. Best-effort: qualquer erro é relançado para o chamador tratar (os
// endpoints embrulham em try/catch e seguem sem o estacionamento se falhar).

import { supabase } from '../../supabase.js'
import { paginas } from '../razaoSinal.js'
import { onlyCommercialParking, isPrivateParkingReservation } from './pilotIsolation.js'

// Dia de Jeri: em UTC, o que entrava depois das 21h caía no dia seguinte.
const diaJeri = (v) => (v ? new Date(v).toLocaleDateString('en-CA', { timeZone: 'America/Fortaleza' }) : '')
const centavos = (v) => Math.round(Number(v || 0) * 100)

// Totais num intervalo [from, to). `from`/`to` são ISO/date string (ou null).
// → { brutoC, comissaoC, liquidoC, qtd } em centavos.
export async function parkingFinanceiro({ from = null, to = null } = {}) {
  // Por partes: o banco devolve no máximo 1000 linhas por vez.
  const data = await paginas(() => {
    let q = onlyCommercialParking(supabase.from('parking_reservations')
      .select('total_amount, commission_pct, created_at')
      .eq('payment_status', 'paid'))
    if (from) q = q.gte('created_at', from)
    if (to)   q = q.lt('created_at', to)
    return q.order('id')
  })

  let brutoC = 0, comissaoC = 0
  for (const r of data || []) {
    const b = centavos(r.total_amount)
    brutoC += b
    comissaoC += Math.round(b * Number(r.commission_pct || 0) / 100)
  }
  return { brutoC, comissaoC, liquidoC: brutoC - comissaoC, qtd: (data || []).length }
}

// Apuração do estacionamento POR GATEWAY (MP vs Pagar.me vs manual), para o
// recorte "Receita por gateway" do Financeiro. Usa parking_payments (aprovado)
// para saber o gateway, e a reserva paga para bruto/comissão. O estacionamento
// não tem taxa de gateway no nosso razão, então `taxaC` é sempre 0 aqui.
// → { '<gateway>': { brutoC, comissaoC, liquidoC, taxaC, qtd } } em centavos.
export async function parkingFinanceiroPorGateway({ from = null, to = null, lotIds = null } = {}) {
  // Por partes: o banco devolve no máximo 1000 linhas por vez.
  const data = await paginas(() => {
    let q = supabase.from('parking_payments')
      .select('gateway, amount, created_at, parking_reservations!inner(total_amount, commission_pct, payment_status, lot_id, policy_snapshot)')
      .eq('status', 'approved')
    if (from) q = q.gte('created_at', from)
    if (to)   q = q.lt('created_at', to)
    return q.order('id')
  })

  const lotSet = Array.isArray(lotIds) ? new Set(lotIds) : null
  const out = {}
  for (const p of data || []) {
    const r = p.parking_reservations
    if (!r || r.payment_status !== 'paid' || isPrivateParkingReservation(r)) continue
    if (lotSet && !lotSet.has(r.lot_id)) continue // só os lotes pedidos (operador)
    const g = String(p.gateway || 'outros')
    const b = centavos(p.amount ?? r.total_amount)
    const c = Math.round(b * Number(r.commission_pct || 0) / 100)
    out[g] ||= { brutoC: 0, comissaoC: 0, liquidoC: 0, taxaC: 0, qtd: 0 }
    out[g].brutoC   += b
    out[g].comissaoC += c
    out[g].liquidoC += (b - c)
    out[g].qtd      += 1
  }
  return out
}

// Série diária para o gráfico de faturamento: { 'YYYY-MM-DD': { brutoC, comissaoC } }.
export async function parkingFaturamentoDiario({ since } = {}) {
  // Por partes: o banco devolve no máximo 1000 linhas por vez.
  const data = await paginas(() => {
    let q = onlyCommercialParking(supabase.from('parking_reservations')
      .select('total_amount, commission_pct, created_at')
      .eq('payment_status', 'paid'))
    if (since) q = q.gte('created_at', since)
    return q.order('id')
  })

  const porDia = {}
  for (const r of data || []) {
    const dia = diaJeri(r.created_at)
    if (!dia) continue
    const b = centavos(r.total_amount)
    const c = Math.round(b * Number(r.commission_pct || 0) / 100)
    if (!porDia[dia]) porDia[dia] = { brutoC: 0, comissaoC: 0 }
    porDia[dia].brutoC += b
    porDia[dia].comissaoC += c
  }
  return porDia
}

// Série diária do estacionamento QUEBRADA POR GATEWAY, para separar os
// recebimentos/ganho por gateway nos gráficos do Financeiro. Junta o dia e o
// gateway de parking_payments com o bruto/comissão snapshot da reserva (mesma
// conta de parkingFinanceiroPorGateway). `lotIds` filtra aos lotes de um dono
// (operador); sem ele, todos. → { 'YYYY-MM-DD': { '<gateway>': { brutoC, comissaoC } } }.
export async function parkingDiarioPorGateway({ since, lotIds = null } = {}) {
  // Por partes: o banco devolve no máximo 1000 linhas por vez.
  const data = await paginas(() => {
    let q = supabase.from('parking_payments')
      .select('gateway, amount, created_at, parking_reservations!inner(total_amount, commission_pct, payment_status, lot_id, policy_snapshot)')
      .eq('status', 'approved')
    if (since) q = q.gte('created_at', since)
    return q.order('id')
  })

  const lotSet = Array.isArray(lotIds) ? new Set(lotIds) : null
  const porDia = {}
  for (const p of data || []) {
    const r = p.parking_reservations
    if (!r || r.payment_status !== 'paid' || isPrivateParkingReservation(r)) continue
    if (lotSet && !lotSet.has(r.lot_id)) continue // só os lotes pedidos (operador)
    const dia = diaJeri(p.created_at)
    if (!dia) continue
    const g = String(p.gateway || 'outros')
    const b = centavos(p.amount ?? r.total_amount)
    const c = Math.round(b * Number(r.commission_pct || 0) / 100)
    porDia[dia] ||= {}
    porDia[dia][g] ||= { brutoC: 0, comissaoC: 0 }
    porDia[dia][g].brutoC    += b
    porDia[dia][g].comissaoC += c
  }
  return porDia
}

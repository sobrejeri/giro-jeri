// Pagamento das comissões de quem indica: dias 5 e 20, um Pix por pessoa com tudo
// o que já foi concluído. A regra das datas fica em lib/pagamentoAfiliado.js.
import { supabase } from '../supabase.js'
import { diaLocal, ehDiaDePagamento, pagamentoAPartirDe, situacaoDaComissao } from '../lib/pagamentoAfiliado.js'
import { notifyAdmins, notifyUser } from './notify.js'

const CAMPOS = 'id, booking_id, affiliate_id, commission_percent, commission_amount, payout_status, payout_due_date, payout_paid_at, created_at, bookings ( booking_code, service_type, service_date, status_operational, status_commercial, completed_at, total_amount )'
const cents = (v) => Math.round(Number(v || 0) * 100)
const brl = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const curto = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`

/** A linha como as telas usam: situação e data do pagamento de hoje, não a gravada no pagamento da reserva. */
export function comSituacao(c, hoje = diaLocal()) {
  const { situacao, dia } = situacaoDaComissao(c, hoje)
  return { ...c, situacao, pagamento_em: dia, payout_due_date: dia || c.payout_due_date }
}

async function aPagar(db, filtro = (q) => q) {
  const todas = []
  for (let de = 0; ; de += 1000) {
    const { data, error } = await filtro(db.from('commissions').select(CAMPOS).not('affiliate_id', 'is', null).in('payout_status', ['pending', 'ready']))
      .order('created_at').order('id').range(de, de + 999)
    if (error) throw error
    todas.push(...(data || []))
    if ((data || []).length < 1000) return todas.map((c) => comSituacao(c))
  }
}

/** Contato e chave Pix de quem recebe. Sem as colunas da chave (SQL antigo), vem sem ela. */
export async function dadosDosAfiliados(ids, db = supabase) {
  const lista = [...new Set((ids || []).filter(Boolean))], mapa = {}, base = 'id, full_name, email, phone, affiliate_code'
  for (let i = 0; i < lista.length; i += 100) {
    const lote = lista.slice(i, i + 100)
    let { data, error } = await db.from('users').select(`${base}, affiliate_pix_key, affiliate_pix_key_type`).in('id', lote)
    if (error?.code === '42703') ({ data, error } = await db.from('users').select(base).in('id', lote))
    if (error) throw error
    for (const u of data || []) mapa[u.id] = u
  }
  return mapa
}

/** Comissões que esperam a agência concluir o serviço. */
export async function comissoesAguardando(db = supabase) {
  const rows = (await aPagar(db)).filter((c) => c.situacao === 'aguardando')
    .sort((a, b) => String(a.bookings?.service_date || '').localeCompare(String(b.bookings?.service_date || ''))).slice(0, 300)
  const quem = await dadosDosAfiliados(rows.map((c) => c.affiliate_id), db)
  return rows.map((c) => ({ ...c, affiliate: quem[c.affiliate_id] || null }))
}

/** O próximo pagamento, já somado por pessoa, e o que ainda não entra nele. */
export async function proximoPagamento(db = supabase, hoje = diaLocal()) {
  const rows = await aPagar(db), dia = pagamentoAPartirDe(hoje), pessoas = new Map(), fora = { depois: { total: 0, quantidade: 0 }, aguardando: { total: 0, quantidade: 0 } }
  for (const c of rows) {
    const v = cents(c.commission_amount)
    if (c.situacao === 'aguardando' || c.pagamento_em > dia) {
      const f = fora[c.situacao === 'aguardando' ? 'aguardando' : 'depois']; f.total += v; f.quantidade++; continue
    }
    const p = pessoas.get(c.affiliate_id) || { affiliate_id: c.affiliate_id, total: 0, atrasado: false, comissoes: [] }
    p.total += v; p.atrasado ||= c.pagamento_em < hoje
    p.comissoes.push({ id: c.id, valor: v, pct: Number(c.commission_percent), codigo: c.bookings?.booking_code || null, tipo: c.bookings?.service_type || null, servico: c.bookings?.service_date || null, desde: c.pagamento_em })
    pessoas.set(c.affiliate_id, p)
  }
  const quem = await dadosDosAfiliados([...pessoas.keys()], db)
  const lista = [...pessoas.values()].map((p) => ({ ...p, affiliate: quem[p.affiliate_id] || null })).sort((a, b) => b.total - a.total)
  return { dia, hoje: dia === hoje, total: lista.reduce((s, p) => s + p.total, 0), pessoas: lista, ...fora }
}

const erro = (status, msg) => Object.assign(new Error(msg), { status })

/**
 * Registra o Pix feito para uma pessoa. Só serviço concluído; se algo mudou desde
 * que a tela abriu (reserva cancelada, já paga), nada é gravado.
 */
export async function pagarComissoes({ affiliateId, ids, totalCentavos = null }, db = supabase, avisos = { notifyUser }) {
  const lista = [...new Set(ids || [])]
  const linhas = []
  for (let i = 0; i < lista.length; i += 100) linhas.push(...await aPagar(db, (q) => q.in('id', lista.slice(i, i + 100))))
  const mudou = 'A lista mudou desde que você abriu: alguma comissão já foi paga ou a reserva foi cancelada. Confira de novo antes de pagar.'
  if (!lista.length || linhas.length !== lista.length) throw erro(409, mudou)
  const dono = affiliateId || linhas[0].affiliate_id
  if (linhas.some((c) => c.affiliate_id !== dono)) throw erro(400, 'As comissões são de pessoas diferentes.')
  if (linhas.some((c) => c.situacao === 'aguardando')) throw erro(409, 'Este serviço ainda não foi concluído. A comissão só é paga depois da conclusão.')
  const total = linhas.reduce((s, c) => s + cents(c.commission_amount), 0)
  if (totalCentavos != null && totalCentavos !== total) throw erro(409, mudou)

  const agora = new Date().toISOString(), pagas = []
  for (let i = 0; i < lista.length; i += 100) {
    const { data, error } = await db.from('commissions').update({ payout_status: 'paid', payout_paid_at: agora })
      .in('id', lista.slice(i, i + 100)).in('payout_status', ['pending', 'ready']).select('id, commission_amount')
    if (error) throw error
    pagas.push(...(data || []))
  }
  if (!pagas.length) throw erro(409, mudou) // outra tela pagou no mesmo instante
  const valor = pagas.reduce((s, c) => s + cents(c.commission_amount), 0), uma = pagas.length === 1 ? linhas.find((c) => c.id === pagas[0].id) : null
  const referente = uma ? `reserva ${uma.bookings?.booking_code || ''}` : `${pagas.length} reservas`
  avisos.notifyUser({ userId: dono, ...(uma ? { bookingId: uma.booking_id } : {}), templateKey: 'affiliate_payout', title: 'Comissão paga 💸',
    body: `O PIX de ${brl(valor)} foi feito (${referente}). Obrigado por divulgar!` })
  const { notifyAffiliatePaid } = await import('./whatsapp.js')
  notifyAffiliatePaid(db, { affiliateId: dono, amount: valor / 100, bookingCode: uma?.bookings?.booking_code, quantidade: pagas.length })
    .catch((err) => console.error('[whatsapp] aviso de comissão paga falhou:', err.message))
  return { ok: true, pagas: pagas.length, total: valor }
}

/** Nos dias 5 e 20, um aviso para o Admin com quanto e para quantas pessoas pagar. */
export async function lembrarPagamento(db = supabase, { hoje = diaLocal(), avisar = notifyAdmins } = {}) {
  if (!ehDiaDePagamento(hoje)) return false
  const p = await proximoPagamento(db, hoje)
  if (!p.pessoas.length) return false
  const { error } = await db.from('payment_events').insert({ gateway_event_id: `afiliados-pagamento:${hoje}`, event_name: 'afiliados.dia_de_pagamento',
    event_payload_json: { total: p.total, pessoas: p.pessoas.length }, processing_status: 'processed', processed_at: new Date().toISOString() })
  if (error) { if (error.code === '23505') return false; throw error }
  await avisar({ templateKey: 'affiliate_payday', title: `Hoje, ${curto(hoje)}, é dia de pagar os afiliados`,
    body: `${p.pessoas.length === 1 ? '1 pessoa' : `${p.pessoas.length} pessoas`} para receber, ${brl(p.total)} no total. Abra Pessoas e empresas → Afiliados.` })
  return true
}

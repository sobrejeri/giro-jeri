// O que acontece quando o SINAL de uma reserva é confirmado, uma única vez:
// avisa cliente, operador e admin, marca a cotação como paga e registra a
// comissão do afiliado. Antes a confirmação só mudava o status da reserva, e
// ninguém ficava sabendo que o cliente tinha pago.
import { supabase } from '../supabase.js'
import { isPrivateOperatorFixture } from './homologationBookings.js'
import { modalDaReserva, pctDaPlataforma } from './payouts.js'
import { vendasSemComissao } from './lojaPedidos.js'
import { NOTA_DIRETO, chaveDoAviso, fracaoDoPix, repasseDoSinal, reservasDeSinal } from './razaoSinal.js'

const DIA = 24 * 3600e3

// Percentual da Turiva no dia da venda: fica guardado com o aviso, para uma
// mudança futura no cadastro não reescrever o que já foi vendido.
export async function pctDeHoje(db, booking) {
  const slug = await modalDaReserva(booking, db).catch(() => null)
  const [modal, geral] = await Promise.all([
    slug ? db.from('service_modals').select('platform_commission_pct').eq('slug', slug).maybeSingle() : { data: null },
    db.from('system_settings').select('setting_value').eq('setting_key', 'payment_split_admin_pct').maybeSingle(),
  ])
  return pctDaPlataforma(booking, modal.data, geral.data?.setting_value, db)
}

/**
 * @param {string} bookingId
 * `direto`: o sinal foi dividido na hora pelo Mercado Pago ({ turiva, pct, liquido }, em centavos).
 * @param {{ origem?: 'pix'|'externo', aprovadoEm?: string, whatsappCliente?: boolean, direto?: object, db?: object, efeitos?: object }} o
 */
export async function aposSinalConfirmado(bookingId, { origem = 'pix', aprovadoEm = null, whatsappCliente = true, direto = null, db = supabase, efeitos = null } = {}) {
  if (!bookingId || isPrivateOperatorFixture(bookingId)) return { feito: false, motivo: 'homologação' }
  // Aviso de pagamento antigo reenviado pelo Mercado Pago não vira notícia nova.
  if (aprovadoEm && Date.now() - new Date(aprovadoEm).getTime() > DIA) return { feito: false, motivo: 'antigo' }

  const [{ data: booking, error }, { data: plano }] = await Promise.all([
    db.from('bookings').select('*').eq('id', bookingId).maybeSingle(),
    db.from('booking_sinal_plans').select('total_centavos, sinal_centavos, saldo_centavos').eq('booking_id', bookingId).maybeSingle(),
  ])
  if (error) throw error
  if (!booking || !plano || booking.status_commercial !== 'paid' || booking.payment_status !== 'approved') return { feito: false, motivo: 'não paga' }

  const sinal = { sinal: Number(plano.sinal_centavos), saldo: Number(plano.saldo_centavos), total: Number(plano.total_centavos) }
  // Venda na loja da própria agência, plano Completo: sem comissão da Turiva. Se a
  // leitura falhar, a conferência de hora em hora lança o repasse.
  const semComissao = (await vendasSemComissao([booking], db).catch((e) => { console.error('[sinal] plano da agência:', e?.message); return null }))?.has(booking.id) === true
  const pct = direto ? direto.pct : semComissao ? 0 : await pctDeHoje(db, booking).catch(() => null)
  // A UNIQUE de gateway_event_id decide quem avisa: a tela do cliente e o webhook
  // confirmam ao mesmo tempo, e só o primeiro passa.
  const { error: jaFoi } = await db.from('payment_events').insert({
    gateway_event_id: chaveDoAviso(booking.id), event_name: 'sinal.confirmado',
    event_payload_json: { booking_id: booking.id, origem, pct, ...sinal, ...(direto ? { direto: true } : {}) },
    processing_status: 'processed', processed_at: new Date().toISOString(),
  })
  if (jaFoi) {
    if (jaFoi.code !== '23505') console.error('[sinal] aviso não registrado:', jaFoi.code, jaFoi.message)
    return { feito: false, motivo: jaFoi.code === '23505' ? 'repetido' : 'erro' }
  }

  const { notifyBookingPaid, sendConfirmationEmail, recordAffiliateCommission } = efeitos || await import('../routes/payments.js')
  const tentar = async (nome, fn) => { try { await fn() } catch (e) { console.error('[sinal] %s falhou booking=%s err=%s', nome, booking.id, e?.message) } }

  if (booking.service_type !== 'rental') await tentar('cotação paga', async () => {
    const tabela = booking.service_type === 'transfer' ? 'transfer_quotes' : 'tour_quotes'
    const { error: e } = await db.from(tabela).update({ status: 'paid' }).eq('booking_id', booking.id).eq('status', 'accepted')
    if (e) throw e
  })
  // A comissão é % do total e sai do sinal; o que sobra é da agência, em Repasses.
  const taxa = (semComissao || direto) && origem === 'pix'
    ? Math.round(sinal.sinal * fracaoDoPix((await db.from('system_settings').select('setting_value').eq('setting_key', 'gateway_fee_pct_pix').maybeSingle()).data?.setting_value)) : 0
  const devido = direto?.liquido != null ? direto.liquido
    : pct == null && !direto ? 0 : repasseDoSinal({ sinal: sinal.sinal, comissao: direto ? direto.turiva : Math.round(sinal.total * pct / 100), taxa, semComissao, direto: !!direto })
  if (devido > 0 && booking.operator_id) await tentar('repasse da diferença', async () => {
    // Dividido na hora: já está na conta da agência, e a linha nasce paga para ninguém pagar de novo.
    const { error: e } = await db.from('booking_payouts').upsert([{ booking_id: booking.id, kind: 'commission', payee_user_id: booking.operator_id, amount: devido / 100,
      ...(direto ? { status: 'paid', paid_at: aprovadoEm || new Date().toISOString(), notes: NOTA_DIRETO } : { status: 'pending' }) }], { onConflict: 'booking_id,kind', ignoreDuplicates: true })
    if (e && e.code !== '42P01') throw e
  })
  await tentar('comissão do afiliado', () => recordAffiliateCommission(booking))
  await tentar('avisos', () => notifyBookingPaid(booking, {
    amount_gross: sinal.sinal / 100, payment_method: origem === 'pix' ? 'pix' : null, whatsappCliente,
    sinal: devido > 0 && booking.operator_id ? { ...sinal, repasse: devido, semComissao, ...(direto ? { direto: true } : {}) } : sinal,
  }))
  tentar('e-mail', () => sendConfirmationEmail(booking))
  return { feito: true }
}

/**
 * De hora em hora: a parte da agência no sinal é dinheiro dela. Se o repasse não foi
 * lançado na hora (servidor caiu, venda da loja fechada pelo WhatsApp), entra aqui.
 * Só com a taxa guardada no pagamento: uma taxa mudada hoje não cria dívida de venda
 * antiga. Cotação fechada pelo WhatsApp fora da loja é atendida pela própria Turiva.
 * Repetir não duplica: há um repasse de cada tipo por reserva.
 */
export async function garantirRepassesDaLoja({ db = supabase, dias = 10 } = {}) {
  const vendas = (await reservasDeSinal({ desde: new Date(Date.now() - dias * DIA).toISOString(), db }))
    .filter((r) => (r.semComissao || r.direto || (r.taxaGuardada && r.origem !== 'whatsapp')) && r.booking.operator_id && repasseDoSinal(r) > 0)
  let novos = 0
  for (let i = 0; i < vendas.length; i += 100) {
    const lote = vendas.slice(i, i + 100)
    const { data: tem, error } = await db.from('booking_payouts').select('booking_id').eq('kind', 'commission').in('booking_id', lote.map((r) => r.booking.id))
    if (error) { if (error.code === '42P01') return novos; throw error }
    const ja = new Set((tem || []).map((p) => p.booking_id))
    const linhas = lote.filter((r) => !ja.has(r.booking.id)).map((r) => ({ booking_id: r.booking.id, kind: 'commission', payee_user_id: r.booking.operator_id, amount: repasseDoSinal(r) / 100,
      ...(r.direto ? { status: 'paid', paid_at: r.em, notes: NOTA_DIRETO } : { status: 'pending' }) }))
    if (!linhas.length) continue
    const { error: e } = await db.from('booking_payouts').upsert(linhas, { onConflict: 'booking_id,kind', ignoreDuplicates: true })
    if (e) throw e
    novos += linhas.length
  }
  return novos
}

// Uma conferência por minuto em cada Pix: a lista do cliente se atualiza sozinha
// e não pode virar uma chamada ao Mercado Pago a cada volta.
const conferidos = new Map()
const naVez = (l) => {
  const agora = Date.now()
  if (agora - (conferidos.get(l.tentativa) || 0) < 60_000) return false
  if (conferidos.size > 5000) conferidos.clear()
  conferidos.set(l.tentativa, agora)
  return true
}

/** Consulta do cliente: confere no Mercado Pago os sinais dele ainda pendentes. */
export async function conciliarSinaisDoCliente(userId, conferir, db = supabase) {
  const { data: bs } = await db.from('bookings').select('id').eq('user_id', userId)
    .eq('payment_model', 'deposit').eq('status_commercial', 'awaiting_payment').limit(20)
  if (!bs?.length) return 0
  const { data: linhas } = await db.from('turiva_pix_sinal').select('tentativa, mp, booking_id, vence')
    .in('booking_id', bs.map((b) => b.id)).is('aprovado', null).eq('revisao', false).not('mp', 'is', null)
    .gte('criado', new Date(Date.now() - 2 * DIA).toISOString())
  const tarefas = (linhas || []).filter(naVez).slice(0, 5).map((l) => conferir(l).catch(() => {}))
  // A lista não espera um Mercado Pago lento: a conferência termina por trás.
  if (tarefas.length) await Promise.race([Promise.all(tarefas), new Promise((ok) => setTimeout(ok, 3000).unref?.())])
  return linhas?.length || 0
}

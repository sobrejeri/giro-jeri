// Devolução de um sinal que foi dividido na hora: o dinheiro está na conta da agência, com
// a comissão na conta da Turiva. O Admin devolve pela Turiva, com a autorização que a
// agência deu ao conectar a conta, e o Mercado Pago tira de cada uma a parte dela. Se a
// agência estiver sem saldo, ele recusa e nada muda aqui.
import { createHash } from 'node:crypto'
import { hojeJeri } from './settlement.js'
import { devolverPagamentoMp, getMpPaymentCompleto } from './mercadoPago.js'
import { recebedorDaTentativa, recebidosDiretos } from './recebimentoDireto.js'

const centavos = (v) => Math.round(Number(v || 0) * 100)
const brl = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const recusa = (status, message) => Object.assign(new Error(message), { status, publico: true })

/** O Mercado Pago confirmou que voltou dinheiro: a parte da agência diminui junto. */
export async function registrarDevolucaoDireta(db, { tentativa, booking_id, mp, quem, p }) {
  const total = centavos(p?.transaction_amount), voltou = centavos(p?.transaction_amount_refunded)
  if (!(voltou > 0) || !(total > 0)) return
  const { error } = await db.rpc('turiva_pix_direto_valores', { tid: tentativa, pagamento: String(mp), voltou })
  if (error) throw error
  const tudo = voltou >= total, resta = tudo ? 0 : Math.round((quem.liquido ?? total - quem.turiva) * (total - voltou) / total)
  const { error: e } = await db.from('booking_payouts').update({ ...(tudo ? { status: 'cancelled' } : { amount: resta / 100 }), notes: tudo ? 'Devolvido ao cliente pelo Mercado Pago' : `Recebido direto no Mercado Pago, com ${brl(voltou)} devolvidos ao cliente` })
    .eq('booking_id', booking_id).eq('kind', 'commission').eq('status', 'paid')
  if (e) throw e
}

/** Quem está com o dinheiro desta reserva, para a janela de devolução. null = a Turiva. */
export async function sinalDireto(db, bookingId) {
  const l = (await recebidosDiretos([bookingId], db, { emRevisao: true })).get(bookingId)
  if (!l) return null
  const [{ data: u }, { data: s }, quem] = await Promise.all([
    db.from('users').select('full_name').eq('id', l.recebedor_id).maybeSingle(),
    db.from('booking_sinal_plans').select('sinal_centavos').eq('booking_id', bookingId).maybeSingle(),
    recebedorDaTentativa(db, l.tentativa),
  ])
  const sinal = Number(s?.sinal_centavos || 0)
  return { agencia: u?.full_name || 'Agência', sinal, turiva: l.turiva, parte_agencia: Math.max(0, sinal - l.turiva), devolvido: l.devolvido, conectada: !!quem?.token }
}

export async function devolverDireto(db, { ator, bookingId, valor }, { consultar = getMpPaymentCompleto, devolver = devolverPagamentoMp } = {}) {
  const { data: conta, error } = await db.rpc('turiva_reembolso_manual', { p_ator: ator, p_booking_id: bookingId })
  if (error) throw error
  // Pix pago fora do prazo: não confirmou a reserva, mas o dinheiro está na conta da agência.
  const emRevisao = conta?.estado === 'pix_em_revisao'
  if (conta?.estado !== 'ok' && !emRevisao) return { estado: conta?.estado || 'nao_encontrada' }
  if (!emRevisao && valor > conta.restante_centavos) return { estado: 'acima_do_recebido' }
  const l = (await recebidosDiretos([bookingId], db, { emRevisao: true })).get(bookingId)
  if (!l) throw recusa(409, 'Este sinal entrou na conta da Turiva. Devolva pelo Mercado Pago da Turiva e registre aqui.')
  const quem = await recebedorDaTentativa(db, l.tentativa)
  if (!quem?.token) throw recusa(409, 'A agência desconectou a conta do Mercado Pago. Peça para ela devolver pelo aplicativo dela e depois registre aqui.')
  const antes = await consultar(l.mp, quem.token)
  if (!antes) throw recusa(503, 'O Mercado Pago não respondeu. Tente de novo em instantes.')
  if (String(antes.collector_id) !== quem.conta || antes.external_reference !== 'turiva-sinal:' + l.tentativa) throw recusa(409, 'A cobrança não confere com esta reserva. Confira no Mercado Pago.')
  const total = centavos(antes.transaction_amount), jaVoltou = centavos(antes.transaction_amount_refunded)
  if (valor > total - jaVoltou) {
    await registrarDevolucaoDireta(db, { tentativa: l.tentativa, booking_id: bookingId, mp: l.mp, quem, p: antes })
    throw recusa(409, `O Mercado Pago já devolveu ${brl(jaVoltou)} deste sinal. Atualize a tela e registre a devolução com o comprovante.`)
  }
  // A mesma devolução repetida (toque duplo, internet que caiu) não sai duas vezes.
  const chave = createHash('sha256').update(`devolver:${l.mp}:${jaVoltou}:${valor}`).digest('hex').slice(0, 36)
  let r
  try { r = await devolver(l.mp, { valor: valor === total ? null : valor / 100, sellerAccessToken: quem.token, chave }) } catch (e) {
    console.error('[mp-direto] devolução recusada booking=%s status=%s %s', bookingId, e?.status, e?.message)
    if (e?.status >= 400 && e.status < 500) throw recusa(409, 'O Mercado Pago não aceitou a devolução. O motivo mais comum é a conta da agência estar sem saldo. Combine com ela o saldo e tente de novo, ou devolva por Pix e registre aqui.')
    throw recusa(503, 'O Mercado Pago não confirmou a devolução. Atualize a tela antes de tentar de novo.')
  }
  if (!r?.id || ['rejected', 'cancelled'].includes(r.status)) throw recusa(409, 'O Mercado Pago não concluiu a devolução. Confira na conta da agência antes de tentar de novo.')
  const depois = await consultar(l.mp, quem.token), voltou = Math.max(centavos(depois?.transaction_amount_refunded), jaVoltou + valor)
  const guardar = async (nome, fn) => { try { await fn() } catch (e) { console.error('[mp-direto] %s booking=%s %s', nome, bookingId, e?.message) } }
  await guardar('revisão', async () => { const { error: e } = await db.rpc('turiva_pix_alerta', { tid: l.tentativa, pagamento: String(l.mp) }); if (e) throw e })
  await guardar('parte da agência', () => registrarDevolucaoDireta(db, { tentativa: l.tentativa, booking_id: bookingId, mp: l.mp, quem, p: { ...antes, transaction_amount_refunded: voltou / 100 } }))
  await guardar('auditoria', async () => { const { error: e } = await db.from('audit_logs').insert({ user_id: ator, action_type: 'update', entity_type: 'bookings', entity_id: bookingId, new_values_json: { acao: 'devolucao_mercado_pago', valor_centavos: valor, referencia: `MP-${r.id}` } }); if (e) throw e })
  if (emRevisao) return { estado: 'devolvido', referencia: `MP-${r.id}`, registrado: true, processando: r.status === 'in_process' }
  const { data: reg, error: e2 } = await db.rpc('turiva_reembolso_manual', { p_ator: ator, p_booking_id: bookingId, p_valor: valor, p_data: hojeJeri(), p_meio: 'gateway', p_referencia: `MP-${r.id}` })
  if (e2 || reg?.estado !== 'registrado') console.error('[mp-direto] devolução feita e não registrada booking=%s refund=%s %s', bookingId, r.id, e2?.message || reg?.estado)
  return { estado: 'devolvido', referencia: `MP-${r.id}`, registrado: !e2 && reg?.estado === 'registrado', processando: r.status === 'in_process' }
}

// ── notificationScheduler.js ───────────────────────────────────────────────
// Agendador interno (sem serviço externo) para as notificações automáticas que
// dependem de horário: aniversário (1x/ano) e lembrete de reserva aguardando
// pagamento (1x/reserva). Roda ao subir e de hora em hora. O dedupe é pela
// tabela notification_sends (UNIQUE user_id+kind+ref): "reservamos" a linha
// ANTES de enviar, então nunca duplica, mesmo com reinícios.
//
// Antes da migração 092 a tabela não existe → o insert falha e nada é enviado
// (comportamento seguro, sem erro fatal).

import { supabase } from '../supabase.js'
import { notifyUser, getTemplate } from './notify.js'
import { avisarVencimentoDoPlano } from './whatsapp.js'
import { isPrivateOperatorFixture } from './homologationBookings.js'
import { cancelExpiredUnpaidBookings } from './bookingExpiry.js'
import { isPrivateParkingReservation, onlyCommercialParking } from './parking/pilotIsolation.js'

const HORA = 60 * 60 * 1000

// Data/hora em America/Fortaleza (mesmo fuso das regras do app).
function fortaleza() {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Fortaleza',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false,
  }).formatToParts(new Date())
  const g = (t) => p.find((x) => x.type === t)?.value
  return { yyyy: g('year'), mm: g('month'), dd: g('day'), hour: Number(g('hour')) }
}

// Reserva a linha de dedupe; true = ainda não enviado (pode enviar agora).
async function claim(userId, kind, ref) {
  const { error } = await supabase
    .from('notification_sends')
    .insert({ user_id: userId, kind, ref: String(ref) })
  return !error // erro (inclui UNIQUE 23505 e tabela ausente) → não envia
}

async function runBirthdays() {
  const tpl = await getTemplate('birthday')
  if (!tpl?.enabled) return
  const { yyyy, mm, dd } = fortaleza()
  const { data: users } = await supabase
    .from('users').select('id, birth_date').not('birth_date', 'is', null)
  for (const u of users || []) {
    if (String(u.birth_date).slice(5, 10) !== `${mm}-${dd}`) continue
    if (!(await claim(u.id, 'birthday', yyyy))) continue
    await notifyUser({ userId: u.id, templateKey: 'birthday', title: tpl.title, body: tpl.body })
  }
}

async function runCartReminders() {
  const tpl = await getTemplate('cart_reminder')
  if (!tpl?.enabled) return
  const agora = Date.now()
  const min = new Date(agora - 48 * HORA).toISOString() // não incomoda reservas muito antigas
  const max = new Date(agora - 3 * HORA).toISOString()  // espera 3h antes de lembrar
  const { data: bookings } = await supabase
    .from('bookings')
    .select('id, user_id, created_at')
    .eq('status_commercial', 'awaiting_payment')
    .gte('created_at', min).lte('created_at', max)
  for (const b of bookings || []) {
    if (isPrivateOperatorFixture(b.id)) continue
    if (!b.user_id) continue
    if (!(await claim(b.user_id, 'cart_reminder', b.id))) continue
    await notifyUser({ userId: b.user_id, bookingId: b.id, templateKey: 'cart_reminder', title: tpl.title, body: tpl.body })
  }
}

// Carrinho montado mas NÃO solicitado (097): o app manda um snapshot leve
// enquanto há itens; ao solicitar/esvaziar, o snapshot vai a 0. Lembra quem
// deixou o carrinho parado por 3h+, no máximo 1x por "abandono" (reminded_at).
// Uma nova mexida no carrinho zera o reminded_at (a rota faz isso) e reabre a
// janela, então quem volta e some de novo é lembrado outra vez.
async function runCartPending() {
  const tpl = await getTemplate('cart_pending')
  if (!tpl?.enabled) return
  const agora = Date.now()
  const min = new Date(agora - 72 * HORA).toISOString() // ignora carrinhos velhos
  const max = new Date(agora - 3 * HORA).toISOString()  // espera 3h de inatividade
  const { data: carts } = await supabase
    .from('cart_snapshots')
    .select('user_id, item_count, updated_at, reminded_at')
    .gt('item_count', 0)
    .lte('updated_at', max)
    .gte('updated_at', min)
    .is('reminded_at', null)
  for (const c of carts || []) {
    if (!c.user_id) continue
    // Trava o lembrete ANTES de enviar (condição no reminded_at nulo) para não
    // duplicar entre ticks/reinícios concorrentes.
    const { data: claimed } = await supabase
      .from('cart_snapshots')
      .update({ reminded_at: new Date().toISOString() })
      .eq('user_id', c.user_id)
      .is('reminded_at', null)
      .gt('item_count', 0)
      .select('user_id')
      .maybeSingle()
    if (!claimed) continue
    await notifyUser({ userId: c.user_id, templateKey: 'cart_pending', title: tpl.title, body: tpl.body })
  }
}

// Data (YYYY-MM-DD) de hoje e amanhã em Fortaleza — para buscar as reservas
// cujo serviço acontece nas próximas horas sem varrer o histórico todo.
function datasProximas() {
  const { yyyy, mm, dd } = fortaleza()
  const hoje = `${yyyy}-${mm}-${dd}`
  const d = new Date(`${hoje}T12:00:00-03:00`)
  d.setDate(d.getDate() + 1)
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
  return [hoje, p]
}

// Lembrete "o serviço está próximo": avisa o CLIENTE e o OPERADOR quando faltam
// até ~2h para a execução. Roda de hora em hora; a janela de 2h + o dedupe por
// reserva garantem 1 aviso por reserva, sem depender de service_datetime (que
// tem fuso ambíguo) — o horário é montado de service_date+service_time em
// America/Fortaleza (UTC−3, sem horário de verão).
const JANELA_AVISO = 2 * HORA
async function runServiceReminders() {
  const tpl = await getTemplate('service_soon')
  if (!tpl?.enabled) return
  const agora = Date.now()
  const { data: bookings } = await supabase
    .from('bookings')
    .select('id, user_id, operator_id, booking_code, service_type, service_date, service_time, status_operational')
    .eq('status_commercial', 'paid')
    .in('service_date', datasProximas())
  for (const b of bookings || []) {
    if (isPrivateOperatorFixture(b.id)) continue
    if (!b.service_time) continue
    if (['completed', 'cancelled'].includes(b.status_operational)) continue
    const alvo = new Date(`${b.service_date}T${String(b.service_time).slice(0, 5)}:00-03:00`).getTime()
    if (isNaN(alvo)) continue
    const diff = alvo - agora
    if (diff <= 0 || diff > JANELA_AVISO) continue

    const hhmm  = String(b.service_time).slice(0, 5)
    const label = b.service_type === 'tour' ? 'passeio' : b.service_type === 'rental' ? 'aluguel' : 'transfer'

    // Cliente
    if (b.user_id && await claim(b.user_id, 'service_soon', b.id)) {
      await notifyUser({
        userId: b.user_id, bookingId: b.id, templateKey: 'service_soon',
        title: 'Seu serviço começa em breve ⏰',
        body: `Seu ${label} (${b.booking_code}) começa às ${hhmm}. Prepare-se!`,
      })
    }
    // Operador atribuído (kind separado para não colidir com o dedupe do cliente)
    if (b.operator_id && await claim(b.operator_id, 'service_soon_op', b.id)) {
      await notifyUser({
        userId: b.operator_id, bookingId: b.id, templateKey: 'service_soon',
        title: 'Serviço em breve ⏰',
        body: label === 'aluguel' ? `Aluguel ${b.booking_code}: o cliente retira às ${hhmm}. Deixe o veículo pronto.` : `${label === 'passeio' ? 'Passeio' : 'Transfer'} ${b.booking_code} às ${hhmm}. Prepare o embarque.`,
      })
    }
  }
}

// Prazos do ESTACIONAMENTO: expira solicitações sem aceite e reservas aceitas
// sem pagamento, liberando a capacidade. O próprio UPDATE condicional (eq status
// + lte prazo) é a trava: só uma passada transiciona cada reserva, sem duplicar.
async function runParkingDeadlines() {
  const agora = new Date().toISOString()

  // 1) Aguardando aceite com prazo vencido → expired_no_answer (avisa o cliente).
  const { data: semAceite } = await onlyCommercialParking(supabase
    .from('parking_reservations')
    .update({ status: 'expired_no_answer', updated_at: agora })
    .eq('status', 'awaiting_partner')
    .lte('acceptance_expires_at', agora)
    .not('acceptance_expires_at', 'is', null)
    .select('id, user_id, code, policy_snapshot'))
  for (const r of semAceite || []) {
    if (r.user_id && !isPrivateParkingReservation(r) && await claim(r.user_id, 'parking_expired_answer', r.id)) {
      await notifyUser({
        userId: r.user_id, templateKey: 'parking_expired',
        title: 'Reserva de vaga expirada',
        body: `O estacionamento não respondeu a tempo (${r.code}). Tente outro ou um novo horário.`,
      })
    }
  }

  // 2) Aceita sem pagamento no prazo → expired_no_payment + libera capacidade.
  const { data: semPgto } = await onlyCommercialParking(supabase
    .from('parking_reservations')
    .update({ status: 'expired_no_payment', updated_at: agora })
    .eq('status', 'accepted_awaiting_payment')
    .lte('payment_deadline_at', agora)
    .not('payment_deadline_at', 'is', null)
    .select('id, user_id, code, policy_snapshot'))
  for (const r of semPgto || []) {
    await supabase.from('parking_capacity_blocks')
      .update({ status: 'released' }).eq('reservation_id', r.id).eq('status', 'active')
    if (r.user_id && !isPrivateParkingReservation(r) && await claim(r.user_id, 'parking_expired_payment', r.id)) {
      await notifyUser({
        userId: r.user_id, templateKey: 'parking_expired',
        title: 'Prazo de pagamento esgotado',
        body: `O prazo para pagar a vaga (${r.code}) terminou e a reserva foi liberada.`,
      })
    }
  }
}

// Conciliação diária da taxa REAL da Pagar.me (payables). Roda em DRY-RUN e só
// aplica se a flag payment_pagarme_fee_autoreconcile estiver 'true' (desligada
// por padrão — o admin liga depois de validar a prévia). Janela curta (10 dias)
// porque os payables liquidam em poucos dias; o que não casar hoje casa amanhã.
async function runPagarmeReconcile() {
  const { data } = await supabase
    .from('system_settings').select('setting_value')
    .eq('setting_key', 'payment_pagarme_fee_autoreconcile').maybeSingle()
  const apply = String(data?.setting_value || '') === 'true'
  const { reconcilePagarmeFees } = await import('./pagarmeReconcile.js')
  const r = await reconcilePagarmeFees({ days: 10, apply })
  console.log('[scheduler] pagarme-reconcile: apply=%s analisados=%d divergencias=%d atualizados=%d ajuste=%s',
    apply, r.pagamentos_analisados, r.divergencias, r.atualizados || 0, r.ajuste_total_taxa ?? '-')
}

async function tick() {
  try { await runParkingDeadlines() } catch (e) { console.error('[scheduler] parking-deadlines:', e.message) }
  // Reservas de passeio/translado NÃO PAGAS cuja data já passou → Canceladas.
  try { await cancelExpiredUnpaidBookings() } catch (e) { console.error('[scheduler] booking-date-expiry:', e.message) }
  // Aluguel: prazo do sinal vencido solta o veículo; devolução chegando ou atrasada avisa.
  try { const m = await import('./aluguel.js'); await m.encerrarVencidos() } catch (e) { console.error('[scheduler] aluguel-prazos:', e.message) }
  try { const m = await import('./avisosAluguel.js'); await m.lembrarDevolucoes({ jaFoi: claim }) } catch (e) { console.error('[scheduler] aluguel-devolucoes:', e.message) }
  try { await runServiceReminders() } catch (e) { console.error('[scheduler] service-soon:', e.message) }
  try { await runCartReminders() } catch (e) { console.error('[scheduler] cart:', e.message) }
  try { await runCartPending() } catch (e) { console.error('[scheduler] cart-pending:', e.message) }
  try { const m = await import('./mensalidadePix.js'); await m.conferirPendentes() } catch (e) { console.error('[scheduler] mensalidade-pix:', e.message) }
  try { const m = await import('./sinalConfirmado.js'); await m.garantirRepassesDaLoja() } catch (e) { console.error('[scheduler] repasse-loja:', e.message) }
  try { const m = await import('./recebimentoDireto.js'); await m.renovarContas() } catch (e) { console.error('[scheduler] mp-contas:', e.message) }
  try { const m = await import('./mensalidade.js'); await m.lembrarVencimentos({ avisar: notifyUser, zap: (x) => avisarVencimentoDoPlano(supabase, x) }) } catch (e) { console.error('[scheduler] mensalidade:', e.message) }
  try { if (fortaleza().hour >= 8) { const m = await import('./pagamentoAfiliados.js'); await m.lembrarPagamento() } } catch (e) { console.error('[scheduler] afiliados:', e.message) }
  try {
    // Aniversário uma vez ao dia, por volta das 9h (Fortaleza); o dedupe por
    // ano garante 1x mesmo se o horário casar em ticks seguidos.
    if (fortaleza().hour === 9) await runBirthdays()
  } catch (e) { console.error('[scheduler] birthday:', e.message) }
  try {
    // Conciliação Pagar.me 1x/dia (~5h Fortaleza). O tick é de hora em hora,
    // então a checagem de hora garante 1x/dia.
    if (fortaleza().hour === 5) await runPagarmeReconcile()
  } catch (e) { console.error('[scheduler] pagarme-reconcile:', e.message) }
}

export function startNotificationScheduler() {
  setTimeout(tick, 30_000)   // logo após subir
  setInterval(tick, HORA)    // e de hora em hora
  console.log('[scheduler] notificações automáticas ativas (hora em hora)')
}

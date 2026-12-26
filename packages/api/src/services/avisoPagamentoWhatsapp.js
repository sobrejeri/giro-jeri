import { createHash } from 'node:crypto'

// Contato de avisos: não altera identidade, número de login nem destinatário
// de outra agência. Reaproveita exclusivamente o vínculo particular já
// autorizado para o administrador Giro Jeri, validando conta e hash.
export async function telefoneAvisoPagamento(db, userId, { operador = false, normalizar, env = process.env } = {}) {
  if (!userId || !normalizar) return null
  const { data: u, error } = await db.from('users').select('id,user_type,is_active,phone,phone_e164')
    .eq('id', userId).eq('is_active', true).maybeSingle()
  if (error || !u) return null
  const valido = (phone) => /^55[1-9]\d9\d{8}$/.test(phone) || /^\d{8,15}$/.test(phone)
  const normal = normalizar(u.phone_e164 || u.phone)
  if (normal && valido(normal)) return normal
  if (!operador || u.user_type !== 'admin' || u.id !== env.TURIVA_COTACAO_WHATSAPP_ADMIN_ID) return null
  const contato = env.TURIVA_COTACAO_WHATSAPP_CONTATO_ID || ''
  const hash = env.TURIVA_COTACAO_WHATSAPP_CONTATO_HASH || ''
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(contato) || !/^[a-f\d]{64}$/.test(hash)) return null
  const { data: c, error: err } = await db.from('users').select('phone,phone_e164')
    .eq('id', contato).eq('is_active', true).eq('phone_verified', true).maybeSingle()
  if (err || !c) return null
  const telefone = normalizar(c.phone_e164 || c.phone)
  return /^55[1-9]\d9\d{8}$/.test(telefone) && createHash('sha256').update(telefone).digest('hex') === hash ? telefone : null
}

// Resposta do provedor confirma aceitação, não entrega ao aparelho. Sem
// repetição automática em resposta ambígua; não registra corpo, telefone,
// credenciais ou mensagens de erro que possam incluir a URL assinada.
export async function enviarTextoPagamento({ phone, message, base, instance, token, clientToken, fetchImpl = fetch }) {
  if (!phone) return { accepted: false, reason: 'sem_contato' }
  if (!instance || !token || !clientToken) return { accepted: false, reason: 'sem_configuracao' }
  try {
    const res = await fetchImpl(`${base}/instances/${instance}/token/${token}/send-text`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Client-Token': clientToken },
      body: JSON.stringify({ phone, message }), signal: AbortSignal.timeout(15000)
    })
    let payload = null
    try { payload = await res.json() } catch {}
    const id = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : null
    const messageId = id(payload?.messageId), zaapId = id(payload?.zaapId)
    const accepted = res.ok && !!(messageId || zaapId)
    return { accepted, http_status: res.status, ...(messageId ? {message_id: messageId} : {}), ...(zaapId ? {zaap_id: zaapId} : {}),
      ...(!accepted ? { reason: res.ok ? 'resposta_sem_id' : 'provedor_recusou' } : {}) }
  } catch { return { accepted: false, reason: 'falha_rede' } }
}

// Guarda o resultado na notificação interna já criada, sem gerar um segundo
// aviso na central e sem alterar status de pagamento/reserva. Somente IDs
// da reserva/destinatário/template exatos podem ser atualizados.
export async function registrarAvisoPagamento(db, { bookingId, userId, templateKey, resultado }) {
  if (!bookingId || !userId) return
  try {
    const { error } = await db.from('notifications')
      .update({ provider_response: { whatsapp: { ...resultado, checked_at: new Date().toISOString() } } })
      .eq('booking_id', bookingId).eq('user_id', userId).eq('template_key', templateKey).eq('channel','internal')
    if (error) console.warn('[whatsapp pagamento] sem registro no banco', error.code || 'erro')
  } catch { console.warn('[whatsapp pagamento] sem registro no banco') }
  console.info('[whatsapp pagamento]', bookingId, templateKey, resultado.accepted ? 'aceito' : resultado.reason, resultado.http_status || '')
}

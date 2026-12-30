// ── notify.js ──────────────────────────────────────────
// Cria notificações na central do app (tabela `notifications`) e dispara
// Web Push quando disponível (Fase 2). Fire-and-forget: nunca derruba o
// fluxo que a chamou (pagamento, aceite, etc.).
//
// Usa apenas colunas que já existem na tabela base, então funciona mesmo
// antes da migração 021 ser aplicada (a migração só habilita o "lido" e o
// push). O envio de Web Push só acontece se VAPID estiver configurado.

import { supabase } from '../supabase.js'
import { isPrivateOperatorFixture } from './homologationBookings.js'

// Textos padrão das notificações automáticas — usados como fallback caso a
// tabela notification_templates ainda não exista (migração 092 não aplicada).
export const DEFAULT_TEMPLATES = {
  welcome:       { enabled: true, title: 'Bem-vindo(a) à Turiva! 🌴', body: 'Sua conta está pronta. Explore passeios e transfers em Jericoacoara e viva momentos inesquecíveis.' },
  birthday:      { enabled: true, title: 'Feliz aniversário! 🎉',      body: 'A Turiva deseja um dia incrível! Que tal comemorar com um passeio em Jeri?' },
  cart_reminder: { enabled: true, title: 'Sua reserva está esperando 🛒', body: 'Você tem uma reserva aguardando pagamento. Conclua antes que a vaga seja liberada!' },
  cart_pending:  { enabled: true, title: 'Você deixou itens no carrinho 🛒', body: 'Volte e finalize sua solicitação em Jericoacoara — é rápido e sua reserva fica garantida!' },
  // Lembrete "o serviço está próximo" (cliente e operador). O texto real é
  // montado no código com o horário e o código da reserva.
  service_soon:  { enabled: true, title: 'Seu serviço começa em breve ⏰', body: 'Seu passeio/transfer começa em breve. Prepare-se!' },
  // Estacionamento: reserva expirada (sem aceite ou sem pagamento no prazo). O
  // texto real é montado no scheduler com o código da reserva.
  parking_expired: { enabled: true, title: 'Reserva de vaga expirada', body: 'Sua reserva de estacionamento expirou e a vaga foi liberada.' },
  parking_accepted: { enabled: true, title: 'Vaga aceita! Pague para confirmar ✅', body: 'O estacionamento aceitou sua reserva. Pague agora para garantir a vaga.' },
  parking_change: { enabled: true, title: 'Alteração de período', body: 'Há uma atualização no pedido de alteração do período da reserva.' },
  // Avisos internos do admin (estilo Hotmart) — os textos abaixo são só o
  // fallback; a mensagem real é montada com os dados do evento no código.
  admin_new_user:          { enabled: true, title: 'Novo cadastro 👤',        body: 'Um novo usuário acabou de criar conta na Turiva.' },
  admin_nova_agencia:      { enabled: true, title: 'Nova agência quer entrar 🏢', body: 'Uma agência enviou o cadastro e espera a sua análise.' },
  admin_payment_approved:  { enabled: true, title: 'Recebimento aprovado 💰', body: 'Um pagamento foi aprovado.' },
  admin_payment_rejected:  { enabled: true, title: 'Pagamento recusado ⚠️',   body: 'Uma tentativa de pagamento foi recusada.' },
  // Pedido de redefinição de senha que NÃO pôde ir por WhatsApp (sem telefone
  // ou Z-API desligada). Cai para o admin enviar o link manualmente pelo
  // painel de Usuários. O texto real é montado com o nome/identificador.
  admin_reset_request:     { enabled: true, title: 'Redefinição de senha pendente 🔐', body: 'Um usuário pediu para redefinir a senha e não há WhatsApp para enviar o link. Envie manualmente pelo painel de Usuários.' },
}

// Lê um modelo do banco; se a tabela não existir ou não houver linha, cai no
// padrão. Nunca lança.
export async function getTemplate(key) {
  try {
    const { data } = await supabase
      .from('notification_templates')
      .select('enabled, title, body')
      .eq('key', key)
      .maybeSingle()
    if (data) return data
  } catch { /* tabela ausente → fallback */ }
  return DEFAULT_TEMPLATES[key] || null
}

// Importa o sender de Web Push de forma preguiçosa e tolerante: se o módulo
// ou a dependência não existir ainda (Fase 1), vira no-op silencioso.
let _pushFn = null
let _pushTried = false
async function getPushSender() {
  if (_pushTried) return _pushFn
  _pushTried = true
  try {
    const mod = await import('./webpush.js')
    _pushFn = mod.sendPushToUser || null
  } catch {
    _pushFn = null
  }
  return _pushFn
}

async function firePush(userId, payload) {
  try {
    const send = await getPushSender()
    if (send) await send(userId, payload)
  } catch (err) {
    console.error('[notify] web push falhou (ignorado):', err.message)
  }
}

// Os vendedores da agência avisada também recebem: pedido novo vai para todos,
// o resto só para quem atende a reserva.
async function avisarVendedores(destinos, { bookingId, templateKey, title, body, regiao }) {
  try {
    const { vendedoresParaAvisar } = await import('./vendedores.js')
    const ids = await vendedoresParaAvisar(destinos, { templateKey, bookingId, regiao })
    if (!ids.length) return
    const agora = new Date().toISOString()
    const { error } = await supabase.from('notifications').insert(ids.map((user_id) => ({
      user_id, booking_id: bookingId, channel: 'internal', template_key: templateKey, title: title || 'Turiva', message_body: body, send_status: 'sent', sent_at: agora,
    })))
    if (error) throw error
    for (const id of ids) firePush(id, { title: title || 'Turiva', body, bookingId, templateKey, onlyApps: ['operador'] })
  } catch (err) {
    console.error('[notify] vendedores falhou:', err.message)
  }
}

// Notifica UM usuário (turista, em geral). `corpoVendedor`: texto para o vendedor
// da agência, quando o da agência traz algo que é só dela. `regiao`: cidade do
// pedido novo que ainda não tem reserva (cotação), para avisar quem atende lá.
export async function notifyUser({ userId, bookingId = null, regiao = null, templateKey = null, title, body, corpoVendedor = null, onlyApps = null, image = null, url = null }) {
  if (!userId || !body || isPrivateOperatorFixture(bookingId)) return
  try {
    await supabase.from('notifications').insert({
      user_id:      userId,
      booking_id:   bookingId,
      channel:      'internal',
      template_key: templateKey,
      title:        title || 'Turiva',
      message_body: body,
      send_status:  'sent',
      sent_at:      new Date().toISOString(),
    })
  } catch (err) {
    console.error('[notify] insert (user) falhou:', err.message)
  }
  firePush(userId, { title: title || 'Turiva', body, bookingId, templateKey, onlyApps, image, url })
  await avisarVendedores([userId], { bookingId, templateKey, title, body: corpoVendedor || body, regiao })
}

// Notifica TODOS os turistas (ex.: nova publicação/story). Fire-and-forget;
// push só no app do turista (onlyApps). Nunca lança.
export async function notifyTourists({ title, body, image = null, url = null, templateKey = null }) {
  if (!body) return
  try {
    const { data } = await supabase.from('users').select('id').eq('user_type', 'tourist')
    for (const u of data || []) {
      notifyUser({ userId: u.id, title, body, image, url, templateKey, onlyApps: ['turista'] })
    }
  } catch (err) {
    console.error('[notify] tourists falhou:', err.message)
  }
}

// Anti-flood: limita a 1 notificação de publicação por OPERADOR a cada 24h
// (orçamento único entre feed/posters, destaques e stories). O admin (Turiva)
// não entra no limite. Marca o último envio em system_settings. Devolve true
// quando pode notificar (e já registra). Fail-open: em erro, deixa notificar.
export async function podeNotificarPublicacao(operatorId, isAdmin) {
  if (isAdmin) return true
  if (!operatorId) return true
  const key = `op_notify_last:${operatorId}`
  try {
    const { data } = await supabase.from('system_settings')
      .select('setting_value').eq('setting_key', key).maybeSingle()
    const last = data?.setting_value ? Date.parse(data.setting_value) : 0
    if (last && Date.now() - last < 24 * 60 * 60 * 1000) return false
    await supabase.from('system_settings')
      .upsert({ setting_key: key, setting_value: new Date().toISOString() }, { onConflict: 'setting_key' })
    return true
  } catch (e) {
    console.error('[notify] gate de publicação falhou (deixa passar):', e.message)
    return true
  }
}

// Notifica só os ADMINs ativos (avisos internos: novo cadastro, recebimento
// aprovado/recusado). Respeita o toggle "ativa/desativada" do modelo no admin.
export async function notifyAdmins({ bookingId = null, templateKey = null, title, body }) {
  if (!body || isPrivateOperatorFixture(bookingId)) return
  try {
    // Se houver um modelo com este key desligado no admin, não dispara nada.
    if (templateKey) {
      const tpl = await getTemplate(templateKey)
      if (tpl && tpl.enabled === false) return
    }
    const { data } = await supabase
      .from('users')
      .select('id')
      .eq('user_type', 'admin')
      .eq('is_active', true)
    const admins = data || []
    if (!admins.length) return

    const now = new Date().toISOString()
    const rows = admins.map((a) => ({
      user_id:      a.id,
      booking_id:   bookingId,
      channel:      'internal',
      template_key: templateKey,
      title:        title || 'Turiva',
      message_body: body,
      send_status:  'sent',
      sent_at:      now,
    }))
    await supabase.from('notifications').insert(rows)
    // Push SÓ no PWA do admin — não no aparelho do mesmo usuário logado no
    // app do turista/operador.
    for (const a of admins) firePush(a.id, { title: title || 'Turiva', body, bookingId, templateKey, onlyApps: ['admin'] })
  } catch (err) {
    console.error('[notify] insert (admins) falhou:', err.message)
  }
}

// Notifica TODAS os operadores ativos + admins (ex.: nova solicitação).
export async function notifyOperatorsAndAdmin({ bookingId = null, templateKey = null, title, body, fleetBookingId = null, fleetModalSlug = null, servico = null, exceto = null }) {
  if (!body || isPrivateOperatorFixture(bookingId) || isPrivateOperatorFixture(fleetBookingId)) return
  try {
    let recipients, soEquipe = null
    if (fleetModalSlug) {
      // Cotação personalizada: nasce sem veículo, então o corte é o MODAL.
      // Sem isto ela caía no `else` abaixo e ia para TODO operador ativo —
      // a que só voa recebia pedido de translado de rua.
      const { operadoresDaCotacao } = await import('./fleet.js')
      const [ops, adminsRes] = await Promise.all([
        operadoresDaCotacao(supabase, fleetModalSlug, servico),
        supabase.from('users').select('id').eq('user_type', 'admin').eq('is_active', true),
      ])
      recipients = [...(ops || []).map((o) => ({ id: o.id })), ...(adminsRes.data || [])]
      soEquipe = new Set((adminsRes.data || []).map((a) => a.id))
    } else if (fleetBookingId) {
      // Item 17: solicitação nova → só as coops com frota compatível + admins.
      const { eligibleOperatorsForBooking } = await import('./fleet.js')
      const [ops, adminsRes] = await Promise.all([
        eligibleOperatorsForBooking(supabase, fleetBookingId),
        supabase.from('users').select('id').eq('user_type', 'admin').eq('is_active', true),
      ])
      recipients = [...(ops || []).map((o) => ({ id: o.id })), ...(adminsRes.data || [])]
      soEquipe = new Set((adminsRes.data || []).map((a) => a.id))
    } else {
      const { data } = await supabase
        .from('users')
        .select('id')
        .in('user_type', ['operator', 'admin'])
        .eq('is_active', true)
      recipients = data
    }

    // Agência com a mensalidade vencida não pode aceitar: não é avisada.
    if (recipients?.length) recipients = await (await import('./mensalidade.js')).semBloqueadas(recipients)
    if (exceto) recipients = (recipients || []).filter((r) => ![exceto].flat().includes(r.id))
    if (!recipients?.length) return

    // Corte por MUNICÍPIO (migration 106): o operador só é avisado de
    // solicitação do(s) município(s) que atende — mesma regra da fila em
    // GET /operator/bookings (divergir faria a coop receber push de um pedido
    // que não aparece na tela dela). OPT-IN ESTRITO: sem município, não recebe.
    // Admin/finance sempre recebem. Tolerante: sem a coluna region_ids (migração
    // pendente), o select falha e o corte é pulado — ninguém deixa de ser avisado.
    try {
      const alvo = fleetBookingId || bookingId
      if (alvo) {
        const { data: bk } = await supabase
          .from('bookings').select('id, region_id, service_type, service_id').eq('id', alvo).maybeSingle()
        // Municípios-alvo da reserva: normalmente só o region_id dela; se faltar
        // (legado/bug), cai nos municípios do SERVIÇO.
        let alvoMunic = bk?.region_id ? new Set([bk.region_id]) : new Set()
        if (bk && !bk.region_id) {
          const { serviceRegionIdsBatch } = await import('./fleet.js')
          const fb = await serviceRegionIdsBatch(supabase, [bk])
          alvoMunic = fb.get(bk.id) || new Set()
        }
        const { data: us, error: usErr } = await supabase
          .from('users').select('id, user_type, region_ids').in('id', recipients.map((r) => r.id))
        if (!usErr) {
          const byId = new Map((us || []).map((u) => [u.id, u]))
          recipients = recipients.filter((r) => {
            const u = byId.get(r.id)
            if (!u) return false
            if (u.user_type === 'admin' || u.user_type === 'finance') return true
            const set = new Set(u.region_ids || [])
            if (set.size === 0 || alvoMunic.size === 0) return false
            for (const m of alvoMunic) if (set.has(m)) return true
            return false
          })
        }
      }
    } catch (err) {
      console.error('[notify] filtro por município falhou (ignorado):', err.message)
    }
    if (!recipients.length) return

    // Só sobrou o admin: ele precisa saber que nenhuma agência está vendo.
    const soAdmin = soEquipe && recipients.every((r) => soEquipe.has(r.id))
    const texto = soAdmin ? `${body} Atenção: nenhuma agência foi avisada (serviço desligado por elas ou fora da região). Combine com uma delas.` : body

    const now = new Date().toISOString()
    const rows = recipients.map((r) => ({
      user_id:      r.id,
      booking_id:   bookingId,
      channel:      'internal',
      template_key: templateKey,
      title:        title || 'Turiva',
      message_body: texto,
      send_status:  'sent',
      sent_at:      now,
    }))

    await supabase.from('notifications').insert(rows)
    for (const r of recipients) firePush(r.id, { title: title || 'Turiva', body: texto, bookingId, templateKey })
    if (!soAdmin) await avisarVendedores(recipients.map((r) => r.id), { bookingId, templateKey, title, body, regiao: servico?.region_id })
  } catch (err) {
    console.error('[notify] insert (operators/admin) falhou:', err.message)
  }
}

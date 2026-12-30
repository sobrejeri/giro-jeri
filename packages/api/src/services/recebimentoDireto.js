// Sinal dividido na hora pelo Mercado Pago, em 2 partes: a cobrança nasce na conta da
// agência (ou da cooperativa) que atende e a comissão da Turiva vai para a conta da
// Turiva (`application_fee`). A taxa do Mercado Pago sai da parte da agência. Motorista,
// guia e serviço opcional recebem no embarque, fora da plataforma.
//
// Quem recebe fica gravado na tentativa ANTES da cobrança: consulta, cancelamento e
// devolução falam sempre com a mesma conta. Chave geral desligada, SQL pendente, agência
// sem conta conectada ou qualquer dúvida: a Turiva recebe e repassa, como antes.
import { createHash } from 'node:crypto'
import { supabase } from '../supabase.js'
import { empresaDoOperador } from '../lib/vinculoEmpresa.js'
import { createPixPayment, isMarketplaceConfigured, refreshOAuthToken } from './mercadoPago.js'
import { vendasSemComissao } from './lojaPedidos.js'
import { notifyAdmins, notifyUser } from './notify.js'
import { fracaoDoPix, NOTA_DIRETO } from './razaoSinal.js'
import { pctDeHoje } from './sinalConfirmado.js'

export const CHAVE_DIRETO = 'sinal_recebimento_direto'
export { NOTA_DIRETO }
const DIA = 24 * 3600e3
const SEM_SQL = ['42703', '42883', '42P01', 'PGRST202', 'PGRST204', 'PGRST205']
const semSql = (e) => SEM_SQL.includes(e?.code)
const contaDaTuriva = () => process.env.TURIVA_SINAL_REAL_RECEBEDOR_MP || ''
const contaValida = (c) => /^[1-9][0-9]{0,19}$/.test(String(c ?? ''))

/** O Admin ligou o recebimento direto? Falha na leitura = desligado. */
export async function diretoLigado(db = supabase) {
  const { data, error } = await db.from('system_settings').select('setting_value').eq('setting_key', CHAVE_DIRETO).maybeSingle()
  return !error && String(data?.setting_value) === 'true'
}

/** O SQL já foi rodado? */
export async function diretoNoBanco(db = supabase) {
  const { error } = await db.from('turiva_pix_sinal').select('recebedor_mp').limit(1)
  if (error && !semSql(error)) throw error
  return !error
}

/**
 * Conta conectada da agência, renovada quando falta pouco para vencer (vale 180 dias).
 * null = sem conta ou autorização vencida: quem chama não pode cobrar nela.
 */
export async function contaDaAgencia(operadorId, { db = supabase, folga = 15 * DIA, renovar = refreshOAuthToken } = {}) {
  if (!operadorId) return null
  const ler = async () => {
    const { data, error } = await db.from('users').select('id, is_active, mp_user_id, mp_access_token, mp_refresh_token, mp_token_expires_at').eq('id', operadorId).maybeSingle()
    if (error) throw error
    return data
  }
  let u = await ler()
  if (!u?.mp_access_token || !contaValida(u.mp_user_id)) return null
  const vence = (x) => (x.mp_token_expires_at ? Date.parse(x.mp_token_expires_at) : Infinity)
  if (vence(u) < Date.now() + folga && u.mp_refresh_token && isMarketplaceConfigured()) {
    try {
      const t = await renovar({ refreshToken: u.mp_refresh_token })
      if (!t?.access_token || (t.user_id != null && String(t.user_id) !== String(u.mp_user_id))) throw new Error('renovação sem a mesma conta')
      const novo = { mp_access_token: t.access_token, mp_refresh_token: t.refresh_token || u.mp_refresh_token,
        ...(t.public_key ? { mp_public_key: t.public_key } : {}), mp_token_expires_at: t.expires_in ? new Date(Date.now() + Number(t.expires_in) * 1000).toISOString() : null }
      // Só grava por cima da autorização que foi renovada: a agência pode ter trocado de conta agora.
      const { error } = await db.from('users').update(novo).eq('id', u.id).eq('mp_refresh_token', u.mp_refresh_token)
      if (error) throw error
      u = { ...u, ...novo }
    } catch (e) {
      console.error('[mp-direto] renovação da conta %s falhou: %s', operadorId, e?.message)
      u = await ler() || u // outra chamada pode ter renovado ao mesmo tempo
    }
  }
  return u.mp_access_token && vence(u) > Date.now() + 60_000 ? { id: u.id, conta: String(u.mp_user_id), token: u.mp_access_token, ativa: u.is_active !== false } : null
}

/** Quem poderia receber este sinal direto, com a comissão da Turiva em centavos. */
async function candidata(db, { bookingId, total, sinal }) {
  const { data: b, error } = await db.from('bookings').select('*').eq('id', bookingId).maybeSingle()
  if (error) throw error
  if (!b?.operator_id) return null
  // Um Pix só alcança uma agência: trechos de agências diferentes ficam com a Turiva.
  const { data: trechos, error: e2 } = await db.from('booking_legs').select('operator_id').eq('booking_id', bookingId)
  if (e2 && !semSql(e2)) throw e2
  if ((trechos || []).some((t) => t.operator_id && t.operator_id !== b.operator_id)) return null
  if (await empresaDoOperador(b.operator_id, db)) return null // quem recebe é a empresa
  const conta = await contaDaAgencia(b.operator_id, { db })
  if (!conta?.ativa || conta.conta === contaDaTuriva()) return null
  const semComissao = (await vendasSemComissao([b], db)).has(b.id)
  const pct = semComissao ? 0 : await pctDeHoje(db, b)
  if (pct == null || !Number.isFinite(Number(pct))) return null
  // A divisão na hora não se corrige depois: a taxa própria da agência tem de ter sido lida.
  const { data: op, error: e3 } = await db.from('users').select('platform_split_pct').eq('id', b.operator_id).single()
  if (e3) throw e3
  if (!semComissao && op.platform_split_pct != null && Number(op.platform_split_pct) !== Number(pct)) return null
  const { data: taxa } = await db.from('system_settings').select('setting_value').eq('setting_key', 'gateway_fee_pct_pix').maybeSingle()
  const turiva = Math.round(total * pct / 100)
  // A agência precisa receber algo depois da comissão e da taxa do Mercado Pago.
  return sinal - turiva - Math.ceil(sinal * fracaoDoPix(taxa?.setting_value)) >= 1 ? { ...conta, turiva, pct } : null
}

/** Decide (uma vez por tentativa) quem recebe. null = conta da Turiva. */
async function decidir(db, v, bookingId) {
  if (v.teste) return null
  let quem = null
  if (await diretoLigado(db)) {
    try { quem = await candidata(db, { bookingId, total: v.total, sinal: v.sinal }) } catch (e) { console.error('[mp-direto] decisão do recebedor:', e?.code || e?.message) }
  }
  const { data, error } = await db.rpc('turiva_pix_recebedor', { tid: v.tentativa, ...(quem ? { quem: quem.id, conta: quem.conta, turiva: quem.turiva, pct: quem.pct } : {}) })
  if (error) { if (semSql(error)) return null; throw error }
  if (!data?.conta) return null
  if (quem?.conta === data.conta) return { ...quem, turiva: Number(data.turiva) }
  // Decidido antes (a primeira cobrança não chegou a ser gravada): segue com a mesma conta.
  const conta = await contaDaAgencia(data.id, { db })
  return { id: data.id, conta: data.conta, token: conta?.conta === data.conta ? conta.token : null, turiva: Number(data.turiva) }
}

// Resposta do Mercado Pago dizendo NÃO: a cobrança não existe. Demora, queda ou excesso de
// pedidos não provam nada, e aí a próxima tentativa segue com a mesma conta e a mesma chave.
const recusou = (e) => Array.isArray(e?.causes) && e.status >= 400 && e.status < 500 && ![408, 409, 423, 429].includes(e.status)
const chaveDireta = (tentativa, conta) => createHash('sha256').update(`${tentativa}:${conta}`).digest('hex').replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, '$1-$2-4$3-a$4-$5')

/** Cria o Pix do sinal na conta certa. `dados` são os de sempre, para a conta da Turiva. */
export async function emitirSinal(db, v, bookingId, dados, { criar = createPixPayment, avisar = avisarRecusa } = {}) {
  const r = await decidir(db, v, bookingId)
  if (!r) return criar(dados)
  let motivo = 'autorização vencida'
  if (r.token) try {
    return await criar({ ...dados, sellerAccessToken: r.token, applicationFee: r.turiva / 100, sinalRecebedor: r.conta, sinalKey: chaveDireta(v.tentativa, r.conta) })
  } catch (e) {
    if (!recusou(e)) throw e
    motivo = String(e.message || e.status).slice(0, 200)
  }
  const { data, error } = await db.rpc('turiva_pix_recebedor_recusado', { tid: v.tentativa, conta: r.conta })
  if (error || data !== true) throw error || new Error('Recebedor do Pix mudou no meio da cobrança')
  const p = await criar(dados)
  avisar(db, r.id, motivo).catch((e) => console.error('[mp-direto] aviso da recusa:', e?.message))
  return p
}

// Uma vez por dia por agência: o cliente conseguiu pagar, mas ela precisa corrigir a conta.
async function avisarRecusa(db, operadorId, motivo) {
  console.error('[mp-direto] conta da agência %s recusou a cobrança: %s', operadorId, motivo)
  const { error } = await db.from('payment_events').insert({ gateway_event_id: `recebimento-recusado:${operadorId}:${new Date().toISOString().slice(0, 10)}`,
    event_name: 'sinal.conta_recusou', event_payload_json: { operator_id: operadorId, motivo }, processing_status: 'processed', processed_at: new Date().toISOString() })
  if (error) return
  const { data: u } = await db.from('users').select('full_name').eq('id', operadorId).maybeSingle()
  await notifyUser({ userId: operadorId, templateKey: 'mp_conta_recusou', title: 'Confira sua conta do Mercado Pago',
    body: 'O Mercado Pago não aceitou uma cobrança na sua conta, e a Turiva recebeu o sinal para você. Cadastre uma chave Pix no app do Mercado Pago ou conecte a conta de novo em Meu Perfil.' })
  await notifyAdmins({ templateKey: 'mp_conta_recusou', title: 'Conta do Mercado Pago recusou o sinal',
    body: `A conta de ${u?.full_name || 'uma agência'} não aceitou a cobrança. O sinal entrou na Turiva e vai aparecer em Repasses.` })
}

/**
 * Quem recebeu esta cobrança: { id, conta, token, turiva, pct, liquido } ou null (Turiva).
 * Falha na leitura sobe: tratar uma cobrança da agência como da Turiva criaria um
 * repasse em dobro.
 */
export async function recebedorDaTentativa(db, tentativa) {
  const { data, error } = await db.from('turiva_pix_sinal').select('recebedor_id, recebedor_mp, parte_turiva, parte_pct, liquido, devolvido').eq('tentativa', tentativa).maybeSingle()
  if (error) { if (semSql(error)) return null; throw error }
  if (!data?.recebedor_mp) return null
  const conta = await contaDaAgencia(data.recebedor_id, { db }).catch(() => null)
  return { id: data.recebedor_id, conta: data.recebedor_mp, token: conta?.conta === data.recebedor_mp ? conta.token : null,
    turiva: Number(data.parte_turiva || 0), pct: data.parte_pct == null ? null : Number(data.parte_pct), liquido: data.liquido == null ? null : Number(data.liquido), devolvido: Number(data.devolvido || 0) }
}

/** Há Pix aberto na conta desta agência? Trocar ou desligar a conta agora perderia o pagamento. */
export async function pixDiretoAberto(operadorId, db = supabase) {
  const { data, error } = await db.from('turiva_pix_sinal').select('vence').eq('recebedor_id', operadorId).not('recebedor_mp', 'is', null)
    .is('aprovado', null).eq('revisao', false).gt('vence', new Date().toISOString()).order('vence', { ascending: false }).limit(1)
  if (error) { if (semSql(error)) return null; throw error }
  return data?.[0]?.vence || null
}

/** O que caiu na conta da agência, em centavos, na resposta do Mercado Pago. */
export function liquidoDoPagamento(p, turiva) {
  const v = Math.round(Number(p?.transaction_details?.net_received_amount) * 100), teto = Math.round(Number(p?.transaction_amount) * 100) - turiva
  return Number.isFinite(v) && v > 0 && v <= teto ? v : null
}

/** Reservas pagas direto na conta da agência: Map(booking_id → { turiva, liquido, devolvido, mp, recebedor_id }).
 * `emRevisao` inclui o Pix pago fora do prazo, que não confirmou a reserva. */
export async function recebidosDiretos(ids, db = supabase, { emRevisao = false } = {}) {
  const mapa = new Map(), lista = [...new Set((ids || []).filter(Boolean))]
  for (let i = 0; i < lista.length; i += 100) {
    const q = db.from('turiva_pix_sinal').select('booking_id, tentativa, mp, recebedor_id, recebedor_mp, parte_turiva, liquido, devolvido')
      .not('recebedor_mp', 'is', null).in('booking_id', lista.slice(i, i + 100))
    const { data, error } = await (emRevisao ? q.or('aprovado.not.is.null,revisao.is.true') : q.not('aprovado', 'is', null))
    if (error) { if (semSql(error)) return mapa; throw error }
    for (const l of data || []) mapa.set(l.booking_id, { tentativa: l.tentativa, mp: l.mp, recebedor_id: l.recebedor_id, conta: l.recebedor_mp, turiva: Number(l.parte_turiva || 0), liquido: l.liquido == null ? null : Number(l.liquido), devolvido: Number(l.devolvido || 0) })
  }
  return mapa
}

/** De hora em hora: renova as autorizações que vencem em 15 dias, mesmo sem venda no período. */
export async function renovarContas(db = supabase) {
  if (!isMarketplaceConfigured()) return 0
  const { data, error } = await db.from('users').select('id').not('mp_refresh_token', 'is', null).lt('mp_token_expires_at', new Date(Date.now() + 15 * DIA).toISOString()).limit(20)
  if (error) throw error
  for (const u of data || []) await contaDaAgencia(u.id, { db }).catch(() => null)
  return data?.length || 0
}

// Reserva criada pelo Admin (balcão, telefone, WhatsApp) e a baixa manual do
// pagamento dela. O dinheiro entra fora da plataforma: a reserva paga segue o
// mesmo caminho das outras (despacho, financeiro, avisos), sem taxa de gateway.
import { z } from 'zod'
import { normalizeToE164 } from '../lib/phone.js'
import { donoDoServico } from './catalogoAgencia.js'
import { embarquesDoPasseio } from './embarque.js'
import { escolherEmbarque } from '../lib/embarque.js'

// O banco só conhece pix/crédito/débito como método; dinheiro e transferência
// ficam na `forma`, dentro do registro do pagamento.
export const FORMAS_MANUAIS = {
  dinheiro: null, pix: 'pix', credito: 'credit_card', debito: 'debit_card', transferencia: null,
}
const forma = z.enum(Object.keys(FORMAS_MANUAIS), { errorMap: () => ({ message: 'Escolha a forma de pagamento.' }) })
const erro = (status, mensagem) => Object.assign(new Error(mensagem), { status, publica: true })

export const reservaManualSchema = z.object({
  customer_name:  z.string({ required_error: 'Informe o nome do cliente.' }).trim().min(2, 'Informe o nome do cliente.').max(120),
  customer_phone: z.string({ required_error: 'Informe o WhatsApp do cliente.' }).trim().min(8, 'Informe o WhatsApp do cliente.').max(30),
  customer_email: z.string().trim().toLowerCase().email('E-mail inválido.').nullish().or(z.literal('')),
  service_type:   z.enum(['tour', 'transfer']),
  service_id:     z.string().uuid().nullish().or(z.literal('')),
  origin_text:    z.string().trim().max(300).nullish(),
  destination_text: z.string().trim().max(300).nullish(),
  operator_id:    z.string().uuid().nullish().or(z.literal('')),
  booking_mode:   z.enum(['private', 'shared']).default('private'),
  service_date:   z.string({ required_error: 'Informe a data do serviço.' }).regex(/^\d{4}-\d{2}-\d{2}$/, 'Informe a data do serviço.'),
  service_time:   z.string({ required_error: 'Informe o horário.' }).regex(/^([01]\d|2[0-3]):[0-5]\d/, 'Informe o horário.'),
  people_count:   z.coerce.number().int().min(1, 'Informe o número de pessoas.').max(100),
  total_amount:   z.coerce.number().positive('Informe o valor.').max(999999),
  payment_method: forma.default('dinheiro'),
  payment_status: z.enum(['paid', 'pending']).default('pending'),
  notes:          z.string().trim().max(1000).nullish(),
})

// O serviço dá o nome e a região. Trajeto que não está no catálogo fica preso ao
// cadastro de translados da região, e o nome vem de origem → destino.
async function servicoDaReserva(db, b) {
  if (b.service_type === 'tour') {
    if (!b.service_id) throw erro(400, 'Escolha o passeio.')
    const { data, error } = await db.from('tours').select('id, region_id, owner_operator_id').eq('id', b.service_id).maybeSingle()
    if (error) throw error
    if (!data) throw erro(404, 'Passeio não encontrado.')
    // Sem outro local informado, vale o do cadastro, com o ponto no mapa. Com vários, é
    // preciso dizer qual; um local de fora da lista continua valendo como foi escrito.
    const locais = await embarquesDoPasseio(data.id, db)
    if (locais.length > 1 && !b.origin_text) throw erro(400, 'Escolha o local de embarque: este passeio sai de mais de um lugar.')
    const e = escolherEmbarque(locais, b.origin_text)
    const ponto = e && (!b.origin_text || b.origin_text === e.nome) ? e : null
    return { service_id: data.id, region_id: data.region_id, dono: data.owner_operator_id || null, origem: ponto?.nome || b.origin_text || null, destino: null, lat: ponto?.lat, lon: ponto?.lon }
  }
  if (b.service_id) {
    const { data, error } = await db.from('transfer_routes')
      .select('id, origin_name, destination_name, transfers ( region_id )').eq('id', b.service_id).maybeSingle()
    if (error) throw error
    if (!data) throw erro(404, 'Rota não encontrada.')
    return { service_id: data.id, region_id: data.transfers?.region_id, dono: await donoDoServico('transfer', data.id, db), origem: b.origin_text || data.origin_name, destino: b.destination_text || data.destination_name }
  }
  if (!b.origin_text || !b.destination_text) throw erro(400, 'Escolha a rota ou informe a saída e o destino.')
  const { data, error } = await db.from('transfers').select('id, region_id').eq('is_active', true).limit(1).maybeSingle()
  if (error) throw error
  if (!data) throw erro(409, 'Cadastre um translado no Catálogo antes de criar a reserva.')
  return { service_id: data.id, region_id: data.region_id, origem: b.origin_text, destino: b.destination_text }
}

// Mesmo telefone ou e-mail = mesma pessoa: a reserva aparece na conta que ela já
// tem. Sem conta, guarda só o contato (o cadastro futuro reaproveita).
async function clienteDaReserva(db, b) {
  const fone = normalizeToE164(b.customer_phone, 'BR')
  if (!fone) throw erro(400, 'WhatsApp inválido. Informe com DDD; fora do Brasil, com + e o código do país.')
  const digitos = b.customer_phone.replace(/\D/g, '')
  const { data: porFone, error } = await db.from('users').select('id, full_name, user_type')
    .or([...new Set([`phone.eq.${fone}`, `phone.eq.${fone.slice(1)}`, `phone.eq.${digitos}`, `phone_e164.eq.${fone}`])].join(',')).limit(5)
  if (error) throw error
  const achado = (porFone || []).find((u) => u.user_type === 'tourist') || porFone?.[0]
  if (achado) return { ...achado, novo: false }
  if (b.customer_email) {
    const { data: porEmail, error: e2 } = await db.from('users').select('id, full_name, user_type').eq('email', b.customer_email).maybeSingle()
    if (e2) throw e2
    if (porEmail) return { ...porEmail, novo: false }
  }
  const { data: novo, error: e3 } = await db.from('users')
    .insert({ full_name: b.customer_name, email: b.customer_email || null, phone: fone, user_type: 'tourist' })
    .select('id, full_name').single()
  if (e3) throw e3
  return { ...novo, novo: true }
}

async function quemAtende(db, id, admin) {
  if (!id || id === admin.id) return admin.id
  const { data, error } = await db.from('users').select('id, user_type, is_active').eq('id', id).maybeSingle()
  if (error) throw error
  if (!data || data.is_active === false || !['operator', 'admin'].includes(data.user_type)) throw erro(409, 'Esta agência não está ativa. Escolha outra.')
  return data.id
}

const hojeFortaleza = () => new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10)

export async function criarReservaManual(db, { corpo, admin, aprovar, hoje = hojeFortaleza() }) {
  const b = reservaManualSchema.parse(corpo)
  // Reserva não paga com data vencida é cancelada pela varredura diária.
  if (b.payment_status !== 'paid' && b.service_date < hoje) throw erro(400, 'A data já passou. Para registrar um serviço já feito, marque como pago.')
  const servico = await servicoDaReserva(db, b)
  const operador = await quemAtende(db, b.operator_id, admin)
  if (servico.dono && servico.dono !== operador) throw erro(409, 'Este serviço é de uma agência: só ela pode atender. Escolha essa agência em "Quem vai atender".')
  const cliente = await clienteDaReserva(db, b)

  const outroNome = !cliente.novo && cliente.full_name?.trim().toLowerCase() !== b.customer_name.toLowerCase()
  const { data: reserva, error } = await db.from('bookings').insert({
    user_id: cliente.id, operator_id: operador, region_id: servico.region_id,
    service_type: b.service_type, service_id: servico.service_id,
    // Compartilhado só existe para passeio (regra do banco).
    booking_mode: b.service_type === 'tour' ? b.booking_mode : 'private',
    service_date: b.service_date, service_time: b.service_time, people_count: b.people_count,
    origin_text: servico.origem, destination_text: servico.destino, pickup_place_name: servico.origem,
    ...(servico.lat != null ? { pickup_latitude: servico.lat, pickup_longitude: servico.lon } : {}),
    special_notes: [outroNome ? `Cliente: ${b.customer_name}` : null, b.notes || null].filter(Boolean).join(' · ') || null,
    subtotal_amount: b.total_amount, total_amount: b.total_amount,
    status_commercial: 'awaiting_payment', status_operational: 'assigned',
    payment_status: 'pending', payment_model: 'full', source_channel: 'admin_manual',
  }).select('id, booking_code').single()
  if (error) throw error

  if (b.payment_status === 'paid') {
    try { await darBaixaManual(db, { reservaId: reserva.id, valor: b.total_amount, forma: b.payment_method, admin, aprovar }) }
    catch (e) {
      // Sem o pagamento a reserva ficaria "a receber" sem ninguém saber: desfaz.
      await db.from('payments').delete().eq('booking_id', reserva.id).eq('status', 'pending')
      await db.from('bookings').delete().eq('id', reserva.id).eq('status_commercial', 'awaiting_payment')
      throw e
    }
  }
  return { booking_id: reserva.id, booking_code: reserva.booking_code, paga: b.payment_status === 'paid', cliente: { nome: cliente.full_name, novo: cliente.novo } }
}

// Um pagamento manual por reserva: o identificador é único no banco, então dois
// cliques (ou dois Admins) não lançam o dinheiro duas vezes.
async function darBaixaManual(db, { reservaId, valor, forma, admin, aprovar }) {
  const { data: pagamento, error } = await db.from('payments').insert({
    booking_id: reservaId, gateway_name: 'manual', gateway_transaction_id: `manual-${reservaId}`,
    payment_method: FORMAS_MANUAIS[forma], payment_type: 'full', amount_gross: valor,
    gateway_fee_amount: 0, currency: 'BRL', status: 'pending',
    raw_response_json: { forma, registrado_por: admin.id },
  }).select().single()
  if (error?.code === '23505') {
    // Já existe: ou está pago, ou a aprovação anterior caiu no meio — retoma a mesma linha.
    const { data: anterior } = await db.from('payments').select('*').eq('gateway_transaction_id', `manual-${reservaId}`).maybeSingle()
    if (!anterior || anterior.status === 'approved') throw erro(409, 'O pagamento desta reserva já foi registrado.')
    return aprovar(anterior)
  }
  if (error?.code === '23514') throw erro(409, 'O cliente já começou a pagar esta reserva pelo site. Confira o sinal antes de dar baixa.')
  if (error) throw error
  await aprovar(pagamento)
}

export async function baixaManual(db, { corpo, admin, aprovar }) {
  const b = z.object({ booking_id: z.string().uuid(), payment_method: forma }).parse(corpo)
  const { data: reserva, error } = await db.from('bookings')
    .select('id, booking_code, source_channel, status_commercial, total_amount').eq('id', b.booking_id).maybeSingle()
  if (error) throw error
  if (!reserva) throw erro(404, 'Reserva não encontrada.')
  if (reserva.source_channel !== 'admin_manual') throw erro(409, 'A baixa manual é só para reservas criadas pelo Admin.')
  if (reserva.status_commercial === 'paid') throw erro(409, 'O pagamento desta reserva já foi registrado.')
  if (reserva.status_commercial !== 'awaiting_payment') throw erro(409, 'Esta reserva não está aguardando pagamento.')
  await darBaixaManual(db, { reservaId: reserva.id, valor: Number(reserva.total_amount), forma: b.payment_method, admin, aprovar })
  return { ok: true, booking_code: reserva.booking_code }
}

// Erros desta tela em português claro; o resto segue para o tratador geral.
export function responderErroManual(err, res, next) {
  if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors?.[0]?.message || 'Dados inválidos' })
  if (err?.publica) return res.status(err.status).json({ error: err.message })
  next(err)
}

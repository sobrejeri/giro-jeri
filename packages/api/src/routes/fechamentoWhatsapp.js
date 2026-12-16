// ── routes/fechamentoWhatsapp.js ────────────────────────
// Cotação fechada pelo WhatsApp (dono, 16/12/2026). A negociação acontece no
// WhatsApp oficial da Turiva; depois, na plataforma, registra-se:
//   valor cobrado, valor já pago pelo cliente, operador e passageiros (nome+CPF).
// A cotação vira RESERVA PAGA (sem aceite do cliente no app) e vai para o
// despacho do operador. O saldo (cobrado − pago) o motorista recebe no
// embarque; sem registrar o saldo, a reserva não pode ser concluída.
//
//   GET  /api/cotacoes-whatsapp/operadores                (admin) operadores ativos
//   POST /api/cotacoes-whatsapp/:tipo/:id/fechar          (admin|operador)
//   GET  /api/cotacoes-whatsapp/reservas/:bookingId       (admin|operador da reserva)
//   POST /api/cotacoes-whatsapp/reservas/:bookingId/saldo (admin|operador da reserva)
//
// Regras e travas ficam no banco (migração 20261216170000): esta rota valida
// a entrada, monta os textos da reserva e traduz o resultado.

import { createRegistrarPropostaEnviada } from '../services/propostaWhatsappEnviada.js'
import { createContatoPropostaWhatsapp } from '../services/contatoPropostaWhatsapp.js'
import { Router } from 'express'
import { z }      from 'zod'
import { supabase } from '../supabase.js'
import { authenticate, requireOperator } from '../middleware/auth.js'
import { notifyUser } from '../services/notify.js'

const router = Router()
router.use(authenticate, requireOperator)
router.get('/:tipo/:id/contato-proposta', createContatoPropostaWhatsapp({ db: supabase }))
router.post('/:tipo/:id/proposta-enviada', createRegistrarPropostaEnviada({ db: supabase }))
router.post('/:tipo/:id/proposta-enviada-com-taxa', createRegistrarPropostaEnviada({ db: supabase }))

/** CPF válido (dígitos verificadores). Recebe só os 11 dígitos. */
export function cpfValido(cpf) {
  const d = String(cpf || '')
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false
  const dv = (n) => {
    let soma = 0
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i)
    const r = (soma * 10) % 11
    return r === 10 ? 0 : r
  }
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10])
}

/** "1.234,56" | "1234.56" | 1234.56 → centavos (inteiro) ou null. */
export function emCentavos(valor) {
  if (typeof valor === 'number') return Number.isFinite(valor) && valor > 0 ? Math.round(valor * 100) : null
  const t = String(valor ?? '').trim().replace(/^R\$\s*/i, '')
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(t)) return null
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t)
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null
}

export const mascararCpf = (cpf) => `***.***.***-${String(cpf || '').slice(-2)}`

const fecharSchema = z.object({
  valor_cobrado: z.union([z.string(), z.number()]),
  valor_pago:    z.union([z.string(), z.number()]),
  referencia:    z.string().trim().max(40),
  meio:          z.enum(['pix_externo', 'cartao_externo_1x']),
  conferido:     z.literal(true),
  operador_id:   z.string().uuid().optional().nullable(),
  passageiros:   z.array(z.object({
    nome: z.string().trim().min(3, 'Informe o nome completo de cada passageiro.').max(160),
    cpf:  z.string().trim().max(20),
  })).min(1).max(100),
})

const MENSAGENS = {
  negado:                [403, 'Você não pode fechar esta cotação.'],
  operador_invalido:     [400, 'Escolha um operador ativo para a reserva.'],
  valores_invalidos:     [400, 'Confira os valores: o pago deve ser maior que zero e no máximo o valor cobrado.'],
  nao_encontrada:        [404, 'Cotação não encontrada.'],
  ja_respondida:         [409, 'Esta cotação já virou reserva ou foi encerrada. Atualize a lista.'],
  referencia_invalida:   [400, 'Confira o crédito e informe o EndToEnd do Pix ou o NSU do cartão.'],
  referencia_usada:      [409, 'Este comprovante já foi usado em outro pagamento.'],
  de_outro_operador:     [409, 'Esta cotação já tem proposta de outro operador. Peça ao Admin da Turiva para fechar.'],
  passageiros_invalidos: [400, 'Informe nome completo e CPF de cada passageiro (um por pessoa, sem repetir CPF).'],
}

// Textos da reserva, iguais aos do aceite no app (motorista vê para onde vai).
async function textosDaReserva(tipo, id) {
  if (tipo === 'passeio') {
    const { data: q, error } = await supabase.from('tour_quotes').select('*').eq('id', id).maybeSingle()
    if (error) throw error
    if (!q) return null
    let nomePasseio = null
    if (q.tour_id) {
      const { data: t } = await supabase.from('tours').select('name').eq('id', q.tour_id).maybeSingle()
      nomePasseio = t?.name || null
    }
    const paradas = Array.isArray(q.stops) ? q.stops.map((s) => s?.name).filter(Boolean) : []
    return {
      quote: q,
      origem: q.origin_place_name || null,
      destino: [q.origin_place_name, ...paradas].filter(Boolean).join(' → ') || nomePasseio || 'Passeio',
      observacoes: [nomePasseio ? `Passeio: ${nomePasseio}` : null, q.vehicle_type ? `Veículo: ${q.vehicle_type}` : null,
        q.special_notes, 'Fechado pelo WhatsApp da Turiva'].filter(Boolean).join(' · '),
    }
  }
  const { data: q, error } = await supabase.from('transfer_quotes').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  if (!q) return null
  return {
    quote: q,
    origem: q.origin_place_name || null,
    destino: q.destination_place_name || null,
    observacoes: [q.vehicle_type ? `Veículo: ${q.vehicle_type}` : null, q.special_notes,
      'Fechado pelo WhatsApp da Turiva'].filter(Boolean).join(' · '),
  }
}

export function referenciaExterna(meio, valor) {
  const ref = String(valor || '').trim().toUpperCase()
  if (meio === 'pix_externo') return /^E[A-Z0-9]{31}$/.test(ref) ? ref : null
  if (meio !== 'cartao_externo_1x') return null
  const m = /^(?:NSU:\s*)?(\d{6,12})$/.exec(ref)
  return m ? 'NSU:' + m[1] : null
}

const rpcAusente = (e) => e && (e.code === 'PGRST202' || e.code === '42883' || /could not find the function/i.test(e.message || ''))
const INDISPONIVEL = 'O fechamento pelo WhatsApp ainda está sendo ativado no banco. Tente novamente mais tarde.'

// ── Operadores ativos (Admin escolhe para quem vai a reserva) ──────────────
router.get('/operadores', async (req, res, next) => {
  try {
    if (req.user.user_type !== 'admin') return res.status(403).json({ error: 'Somente o Admin escolhe o operador.' })
    const { data, error } = await supabase.from('users').select('id, full_name')
      .or(`user_type.eq.operator,and(user_type.eq.admin,id.eq.${req.user.id})`)
      .eq('is_active', true).order('full_name')
    if (error) throw error
    res.json(data || [])
  } catch (err) { next(err) }
})

// ── Fechar a cotação ────────────────────────────────────────────────────────
router.post('/:tipo/:id/fechar', async (req, res, next) => {
  try {
    const { tipo, id } = req.params
    if (tipo !== 'passeio' && tipo !== 'translado') return res.status(404).json({ error: 'Cotação não encontrada.' })
    if (!z.string().uuid().safeParse(id).success) return res.status(404).json({ error: 'Cotação não encontrada.' })
    const body = fecharSchema.parse(req.body)
    const total = emCentavos(body.valor_cobrado)
    const pago  = emCentavos(body.valor_pago)
    const referencia = referenciaExterna(body.meio, body.referencia)
    if (!referencia) return res.status(400).json({ error: MENSAGENS.referencia_invalida[1] })
    if (!total || !pago || pago > total) return res.status(400).json({ error: MENSAGENS.valores_invalidos[1] })

    const passageiros = body.passageiros.map((p) => ({ nome: p.nome.replace(/\s+/g, ' ').trim(), cpf: p.cpf.replace(/\D/g, '') }))
    const invalido = passageiros.findIndex((p) => p.nome.split(' ').length < 2 || !cpfValido(p.cpf))
    if (invalido >= 0) {
      return res.status(400).json({ error: `Passageiro ${invalido + 1}: informe nome e sobrenome e um CPF válido.` })
    }
    if (new Set(passageiros.map((p) => p.cpf)).size !== passageiros.length) {
      return res.status(400).json({ error: 'Há CPF repetido na lista de passageiros.' })
    }

    const operadorId = req.user.user_type === 'admin' ? body.operador_id : req.user.id
    if (!operadorId) return res.status(400).json({ error: MENSAGENS.operador_invalido[1] })

    const textos = await textosDaReserva(tipo, id)
    if (!textos) return res.status(404).json({ error: MENSAGENS.nao_encontrada[1] })
    if (passageiros.length !== Number(textos.quote.people_count)) {
      return res.status(400).json({ error: `A cotação é para ${textos.quote.people_count} pessoa(s): informe ${textos.quote.people_count} passageiro(s).` })
    }

    const { data, error } = await supabase.rpc('turiva_fechar_cotacao_whatsapp', {
      p_ator: req.user.id, p_tipo: tipo, p_cotacao: id, p_operador: operadorId,
      p_total_centavos: total, p_pago_centavos: pago, p_referencia: referencia,
      p_passageiros: passageiros,
      p_reserva: { meio: body.meio, conferido: body.conferido, origem: textos.origem, destino: textos.destino, observacoes: textos.observacoes },
    })
    if (rpcAusente(error)) return res.status(503).json({ error: INDISPONIVEL })
    if (error?.message === 'turiva_cotacao_horario_passado') return res.status(409).json({ error: 'O horário do serviço já passou ou está indisponível. Solicite uma nova cotação.' })
    if (error) throw error
    if (data?.estado !== 'fechada') {
      const [status, msg] = MENSAGENS[data?.estado] || [409, 'Não foi possível fechar esta cotação.']
      return res.status(status).json({ error: msg, estado: data?.estado })
    }

    // Cliente vê a reserva confirmada em "Minhas reservas" (aviso no app).
    notifyUser({
      userId: data.cliente_id, templateKey: 'booking_confirmed',
      title: 'Reserva confirmada ✅',
      body: `Sua reserva ${data.booking_code} está confirmada. Acompanhe em Minhas reservas.`,
    }).catch(() => {})

    res.status(201).json({
      booking_id: data.booking_id, booking_code: data.booking_code,
      saldo_centavos: data.saldo_centavos,
    })
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors?.[0]?.message || 'Dados inválidos' })
    next(err)
  }
})

// ── Detalhes do fechamento (passageiros e saldo) ────────────────────────────
router.get('/reservas/:bookingId', async (req, res, next) => {
  try {
    const { bookingId } = req.params
    if (!z.string().uuid().safeParse(bookingId).success) return res.status(404).json({ error: 'Reserva não encontrada.' })
    const { data: b, error: eB } = await supabase.from('bookings').select('id, operator_id').eq('id', bookingId).maybeSingle()
    if (eB) throw eB
    if (!b || (req.user.user_type !== 'admin' && b.operator_id !== req.user.id)) return res.status(404).json({ error: 'Reserva não encontrada.' })
    const { data: f, error } = await supabase.from('turiva_fechamentos_whatsapp')
      .select('total_centavos, pago_centavos, saldo_centavos, referencia, passageiros, registrado_em, saldo_recebido_em')
      .eq('booking_id', bookingId).maybeSingle()
    if (error && (error.code === '42P01' || error.code === 'PGRST205')) return res.json({ fechamento: null })
    if (error) throw error
    res.set('Cache-Control', 'private, no-store')
    res.json({ fechamento: f || null })
  } catch (err) { next(err) }
})

// ── Saldo recebido no embarque ──────────────────────────────────────────────
router.post('/reservas/:bookingId/saldo', async (req, res, next) => {
  try {
    const { bookingId } = req.params
    if (!z.string().uuid().safeParse(bookingId).success) return res.status(404).json({ error: 'Reserva não encontrada.' })
    const { data, error } = await supabase.rpc('turiva_saldo_whatsapp_recebido', { p_ator: req.user.id, p_reserva: bookingId })
    if (rpcAusente(error)) return res.status(503).json({ error: INDISPONIVEL })
    if (error) throw error
    const estado = data?.estado
    if (estado === 'registrado' || estado === 'ja_registrado') return res.json({ ok: true, estado })
    const msg = {
      negado: [403, 'Somente o operador da reserva ou o Admin registra o saldo.'],
      sem_fechamento: [404, 'Esta reserva não foi fechada pelo WhatsApp.'],
      bloqueado: [409, 'A reserva não permite registrar o saldo agora.'],
    }[estado] || [409, 'Não foi possível registrar o saldo.']
    res.status(msg[0]).json({ error: msg[1] })
  } catch (err) { next(err) }
})

export default router

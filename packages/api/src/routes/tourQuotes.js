import { conferirLocal } from '../services/locaisServico.js';
import { agenciaDaLoja as agenciaLocalDaLoja } from '../services/lojaPedidos.js';
import { ARQUIVO_TESTE_PASSEIOS, filtroArquivoTeste } from '../services/arquivoTeste20261226.js';
// ── tourQuotes.js — PASSEIO PERSONALIZADO (cotação) ──────────────────────────
//
// Mesmo fluxo do translado personalizado (transfers.js → /quotes), mas para
// passeios: o cliente monta o roteiro (ponto de partida + paradas) + veículo +
// data/hora/pessoas, SEM preço, e envia. O operador precifica, o cliente aceita
// e paga, e a cotação vira uma reserva normal (service_type='tour', privativo)
// que segue o fluxo padrão (despacho, início, conclusão, pin de embarque…).
// Reaproveita o enum quote_status (migração 002) e a tabela tour_quotes (125).

import { Router } from 'express'
import { z }      from 'zod'
import { supabase } from '../supabase.js'
import { authenticate, requireOperator } from '../middleware/auth.js'
import { comPropostasEnviadas, propostaWhatsappRegistrada } from '../services/propostaWhatsappEnviada.js'
import { notifyUser, notifyOperatorsAndAdmin } from '../services/notify.js'
import { notifyOperatorsNewTourQuote, notifyClientTourQuoteReady, notifyClientQuoteReceived, notifyAgenciaPedidoLoja, notifyDonoDoServico } from '../services/whatsapp.js'
import { colunaFaltante } from '../lib/colunaFaltante.js'
import dayjs from 'dayjs'
import { avaliarPrazoCotacaoPasseio } from '../lib/tourQuoteSchedule.js'
import { reservarPedido, soltarPedido, pedidosVisiveis, donoDoPedido, soDaLoja, lojaDaCotacao } from '../services/lojaPedidos.js'
import { comSinalNasCotacoes } from '../services/sinal.js'
import { SERVICO_DESLIGADO, cotacoesDesligadas } from '../services/servicoDesligado.js'
import { podeVerCotacao } from '../lib/servicoAgencia.js'
import { cotacoesNaRegiao, REGIAO_FORA } from '../services/regionScope.js'
import { exigirQuemCote, exigirQuemFacaCotacao } from '../services/cotacaoNaCidade.js'
import { COTACAO_NO_COMPLETO, semCotacao } from '../services/mensalidade.js'
import { respondeCotacao } from '../services/catalogoAgencia.js'
import { recusaDaCotacao } from '../services/pedidoDividido.js'
import { conferirVeiculosPedidos, veiculosPedidosSchema } from '../services/veiculosSobCotacao.js'
import { cotacoesDoVendedor, registrarCotacao, soNasCidades } from '../services/vendedores.js'
import { cotacoesNaFila } from '../services/cooperativa.js'
import { naFila } from '../middleware/naFila.js'
import { guardarIndicacao, indicacaoDaCotacao } from '../services/affiliateCommission.js'
import { protegerCotacoes, ocultarContatoTexto, temContatoNaProposta, CONTATO_NA_PROPOSTA } from '../services/contatoCotacao.js'
import { embarqueDoPedido, embarquesDoPasseio } from '../services/embarque.js'

const router = Router()

// Paradas do roteiro: nome obrigatório; coordenadas opcionais. Vêm da lista do
// admin (stop_id, migração 127) ou de "Outro destino" (outro: true) — o que o
// cliente escreveu, para a cooperativa avaliar ao montar o valor.
const stopSchema = z.object({
  name:    z.string().trim().min(1).max(300),
  lat:     z.number().optional().nullable(),
  lng:     z.number().optional().nullable(),
  stop_id: z.string().uuid().optional().nullable(),
  outro:   z.boolean().optional(),
})

// Pedido válido: pelo menos um veículo OU um serviço adicional (ex.: só o
// guia, sem transporte). Nenhum dos dois não dá para cotar.
const MSG_SEM_ITEM = 'Selecione pelo menos um veículo ou um serviço adicional (ex.: guia).'
const createSchema = z.object({
  region_id:         z.string().uuid(),
  origin_place_name: z.string().min(2).max(300),
  origin_latitude:   z.number().optional().nullable(),
  origin_longitude:  z.number().optional().nullable(),
  stops:             z.array(stopSchema).max(20).optional().default([]),
  vehicle_type:      z.string().trim().max(80).optional().nullable()
    .transform((v) => (v && v.length >= 2 ? v : null)),
  // Nomes dos serviços adicionais escolhidos (o guia). Não vira coluna: o
  // texto segue nas observações; aqui serve para validar o pedido.
  services:          z.array(z.string().trim().min(1).max(80)).max(10).optional().default([]),
  service_date:      z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida (YYYY-MM-DD)'),
  service_time:      z.string().regex(/^\d{2}:\d{2}$/, 'Horário inválido (HH:MM)'),
  people_count:      z.number({ coerce: true }).int().min(1).max(200),
  special_notes:     z.string().max(2000).optional().nullable(),
  // Passeio SOB COTAÇÃO (128) de onde o pedido nasceu: a etiqueta que diz à
  // cooperativa "este é o Litoral Leste", mesmo que o cliente mude paradas.
  tour_id:           z.string().uuid().optional().nullable(),
  // Pedido feito dentro da loja de uma agência (/loja/<@>): vai só para ela.
  loja:              z.string().trim().max(81).optional().nullable(),
  // Quem indicou o cliente (link /a/<código>): vale quando o valor for aceito.
  affiliate_code:    z.string().trim().max(40).optional().nullable(),
  // Veículos e opcionais escolhidos, para conferir se fazem mesmo este passeio.
  vehicles:          veiculosPedidosSchema,
}).refine((b) => !!b.vehicle_type || b.services.length > 0, { message: MSG_SEM_ITEM, path: ['vehicle_type'] })

// Roteiro em texto (ponto de partida → paradas) para notificações e para o
// destination_text da reserva (o motorista/operador vê para onde é o passeio).
// `marcarOutro`: no aviso à cooperativa, o destino escrito pelo cliente (fora da
// lista do admin) vem marcado — é ele que pede avaliação.
function roteiroTexto(q, { marcarOutro = false } = {}) {
  const paradas = Array.isArray(q?.stops)
    ? q.stops.filter((s) => s?.name).map((s) => (marcarOutro && s.outro ? `${s.name} (outro destino)` : s.name))
    : []
  return [q?.origin_place_name, ...paradas].filter(Boolean).join(' → ')
}

// Etiqueta do passeio pré-definido em cada cotação: { tour_id, tour_name }.
// Consulta à parte e tolerante — a view do operador não tem a coluna, e sem a
// migração 128 a lista sai como sempre (sem etiqueta).
// Serviço exclusivo de agência (owner_operator_id): consulta tolerante — sem a
// migração dos serviços de agência, ninguém é dono e tudo segue como antes.
async function donosDosPasseios(tourIds) {
  if (!tourIds?.length) return new Map()
  const { data, error } = await supabase.from('tours').select('id, owner_operator_id').in('id', tourIds)
  if (error) return new Map()
  return new Map((data || []).filter((t) => t.owner_operator_id).map((t) => [t.id, t.owner_operator_id]))
}

async function comEtiquetaDoPasseio(linhas) {
  const lista = linhas || []
  const ids = lista.map((q) => q.id).filter(Boolean)
  if (!ids.length) return lista
  try {
    const { data: refs, error } = await supabase.from('tour_quotes').select('id, tour_id').in('id', ids)
    if (error) throw error
    const tourIds = [...new Set((refs || []).map((r) => r.tour_id).filter(Boolean))]
    if (!tourIds.length) return lista
    const { data: tours } = await supabase.from('tours').select('id, name, cover_image_url').in('id', tourIds)
    const passeio = new Map((tours || []).map((t) => [t.id, t]))
    const donos = await donosDosPasseios(tourIds)
    const porCotacao = new Map((refs || []).map((r) => [r.id, r.tour_id]))
    return lista.map((q) => {
      const tourId = porCotacao.get(q.id)
      return tourId ? { ...q, tour_id: tourId, tour_name: passeio.get(tourId)?.name || null, cover_image_url: passeio.get(tourId)?.cover_image_url || null, owner_operator_id: donos.get(tourId) || null } : q
    })
  } catch (e) {
    console.warn('[tour-quotes] etiqueta do passeio indisponível (128 pendente?):', e.message)
    return lista
  }
}



// ── POST /api/tour-quotes — cliente pede a cotação (SEM preço) ────────────────
router.post('/', authenticate, async (req, res, next) => {
  try {
    const body = createSchema.parse(req.body)
    // Passeio sob cotação de onde o pedido veio: busca também o prazo do
    // cadastro. A regra é validada no SERVIDOR antes do INSERT, mesmo se
    // alguém tentar enviar o POST diretamente, sem a interface.
    let passeio = null
    if (body.tour_id) {
      const { data: t, error: tourErr } = await supabase
        .from('tours')
        .select('id, name, min_advance_hours, booking_cutoff_time, service_window_start, service_window_end')
        .eq('id', body.tour_id).eq('is_active', true).maybeSingle()
      if (tourErr) throw tourErr
      if (!t) return res.status(404).json({ error: 'Passeio indisponível. Selecione novamente.' })
      const criou = (await donosDosPasseios([t.id])).get(t.id)
      if (criou && (await semCotacao(criou) || (!body.loja && !(await respondeCotacao(criou, 'tour'))))) return res.status(404).json({ error: 'Este passeio não está recebendo pedidos agora. Escolha outro.' })
      passeio = t
    }
    const prazo = avaliarPrazoCotacaoPasseio({
      date: body.service_date, time: body.service_time, tour: passeio,
    })
    if (!prazo.ok) return res.status(400).json({ error: prazo.error })

    // Passeio com local de embarque no cadastro: o pedido nasce com ele. Com vários, com o escolhido.
    const embarque = embarqueDoPedido(await embarquesDoPasseio(passeio?.id), body)

    const { loja: slugLoja, tour_id: _tourId, vehicles, affiliate_code: indicadoPor, services: _servicos, ...semEtiqueta } = body
    if(passeio){const a=slugLoja?await agenciaLocalDaLoja(slugLoja):null;await conferirLocal(supabase,'tour',passeio.id,body.region_id,a?.id);}
    if (!slugLoja) {
      await exigirQuemCote(body.region_id)
      // Veículo e opcional: alguma agência da cidade tem tudo? Senão, o cliente divide o pedido.
      const recusa = passeio && (await donosDosPasseios([passeio.id])).size ? null
        : await recusaDaCotacao(body.region_id, { service_type: 'tour', service_id: passeio?.id, vehicle_type: body.vehicle_type, special_notes: body.special_notes })
      if (recusa) return res.status(409).json(recusa)
    }
    if (passeio) await conferirVeiculosPedidos('tour', passeio.id, vehicles, { loja: slugLoja, cidade: body.region_id })
    if (!slugLoja) {
      await exigirQuemFacaCotacao(body.region_id, { service_type: 'tour', service_id: passeio?.id, vehicle_type: body.vehicle_type })
    }
    const pedido = slugLoja ? await reservarPedido('passeio', slugLoja, supabase, undefined, body.service_date, body.region_id) : null
    if (embarque) Object.assign(semEtiqueta, { origin_place_name: embarque.nome, origin_latitude: embarque.lat, origin_longitude: embarque.lon })
    const linha = { ...(pedido ? { id: pedido.id } : {}), ...semEtiqueta, user_id: req.user.id, source_channel: 'app', status: 'pending_quote' }

    let { data, error } = await supabase
      .from('tour_quotes')
      .insert(passeio ? { ...linha, tour_id: passeio.id } : linha)
      .select()
      .single()
    // Sem a migração 128 (coluna tour_id): a etiqueta vai nas observações, que
    // a cooperativa já lê — o pedido não se perde nem chega sem o passeio.
    if (error && passeio && colunaFaltante(error) === 'tour_id') {
      const obs = [`Passeio escolhido: ${passeio.name}`, linha.special_notes].filter(Boolean).join(' · ')
      ;({ data, error } = await supabase
        .from('tour_quotes').insert({ ...linha, special_notes: obs }).select().single())
    }
    if (error && pedido) await soltarPedido('passeio', pedido.id)
    if (error) throw error
    await guardarIndicacao('tour_quotes', [data.id], indicadoPor, req.user.id)
    // Pedido da loja: só a agência dona é avisada, no app e no WhatsApp.
    if (pedido) {
      const quando = `${dayjs(body.service_date).format('DD/MM')} às ${body.service_time}`
      notifyUser({ userId: pedido.agencia.id, regiao: data.region_id, templateKey: 'new_transfer_quote', title: 'Pedido na sua loja',
        body: `Cliente solicitou ${passeio ? `"${passeio.name}"` : 'um passeio sob medida'} em ${quando}. Abra para enviar o valor.` })
      notifyAgenciaPedidoLoja(supabase, pedido.agencia, { id: data.id, titulo: passeio?.name || 'Passeio sob medida', rota: roteiroTexto(data), quando, pessoas: body.people_count, veiculos: body.vehicle_type, regiao: data.region_id })
        .catch((err) => console.error('[whatsapp] pedido da loja falhou:', err.message))
      notifyClientQuoteReceived(supabase, data.user_id)
      return res.status(201).json({ ...data, da_loja: true })
    }

    notifyClientQuoteReceived(supabase, data.user_id)

    // Serviço exclusivo de uma agência: o pedido vai só para ela.
    const dono = passeio ? (await donosDosPasseios([passeio.id])).get(passeio.id) : null
    if (dono) {
      notifyUser({
        userId: dono, regiao: data.region_id, templateKey: 'new_transfer_quote', title: 'Nova cotação do seu serviço',
        body: `Cliente solicitou "${passeio.name}" em ${dayjs(body.service_date).format('DD/MM')} às ${body.service_time}. Abra para cotar.`,
      })
      notifyDonoDoServico(supabase, dono, { id: data.id, titulo: `${passeio.name} (sob cotação)`, rota: roteiroTexto(data), quando: `${dayjs(body.service_date).format('DD/MM')} às ${body.service_time}`, pessoas: body.people_count, regiao: data.region_id })
        .catch((err) => console.error('[whatsapp] cotação do passeio da agência falhou:', err.message))
      return res.status(201).json(data)
    }

    // Central do app — quem faz o meio do passeio (ou dos veículos pedidos) + admin.
    // Sem passeio nem veículo, o corte é o de rua (fleetModalSlug 'terrestre').
    const oQue = passeio ? `o passeio "${passeio.name}"` : 'um passeio personalizado'
    await notifyOperatorsAndAdmin({
      fleetModalSlug: 'terrestre',
      servico:        { service_type: 'tour', service_id: passeio?.id, vehicle_type: body.vehicle_type, special_notes: body.special_notes, region_id: data.region_id },
      templateKey:    'new_transfer_quote',
      title:          'Nova cotação de passeio',
      body:           `Cliente solicitou ${oQue}: ${ocultarContatoTexto(roteiroTexto(data, { marcarOutro: true }))} em ${dayjs(body.service_date).format('DD/MM')} às ${body.service_time}. Abra para cotar.`,
    })
    // WhatsApp pras operadores (fire-and-forget).
    notifyOperatorsNewTourQuote(supabase, { ...data, tour_name: passeio?.name || null }).catch((err) =>
      console.error('[whatsapp] cotação de passeio falhou:', err.message))

    res.status(201).json(data)
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({
      error: err.errors?.[0]?.path?.[0] === 'vehicle_type'
        ? MSG_SEM_ITEM : 'Dados inválidos',
      details: err.errors,
    })
    next(err)
  }
})

// ── GET /api/tour-quotes — cliente vê suas cotações ──────────────────────────
router.get('/', authenticate, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('tour_quotes').select('*').eq('user_id', req.user.id)
      .order('created_at', { ascending: false })
    if (error) throw error
    res.json(await comEtiquetaDoPasseio(await comSinalNasCotacoes('tour', await soDaLoja('passeio', data, req.query.loja))))
  } catch (err) { next(err) }
})

// ── GET /api/tour-quotes/pending — fila do operador ──────────────────────────
router.get('/pending', authenticate, requireOperator, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('v_tour_quotes_dashboard').select('*').not('id','in',filtroArquivoTeste(ARQUIVO_TESTE_PASSEIOS))
      .order('is_urgent', { ascending: false }).order('service_date')
    if (error) throw error
    const visiveis = (await comEtiquetaDoPasseio(await pedidosVisiveis('passeio', data, req.user))).filter((q) => podeVerCotacao(q.owner_operator_id, req.user))
    res.json(await comPropostasEnviadas(supabase, 'passeio', await protegerCotacoes(supabase, 'tour_quotes', await cotacoesNaFila(req, 'passeio', await cotacoesDoVendedor(req, 'passeio', visiveis)), req.user), { admin: req.user.user_type === 'admin' }))
  } catch (err) { next(err) }
})

// ── PATCH /api/tour-quotes/:id/quote — operador define o PREÇO ────────────────
router.patch('/:id/quote', authenticate, requireOperator, soNasCidades('passeio'), naFila('passeio'), async (req, res, next) => {
  try {
    const quoted_price = Number(req.body.quoted_price)
    const quote_notes  = req.body.quote_notes ?? req.body.operator_notes ?? null
    const propostaManual = req.body.entrega_whatsapp_manual === true
    if (propostaManual && req.user.user_type !== 'admin') {
      return res.status(403).json({ error: 'Somente o administrador pode registrar uma proposta enviada manualmente' })
    }
    if (!Number.isFinite(quoted_price) || quoted_price <= 0) return res.status(400).json({ error: 'Informe um preço válido' })
    if (req.user.user_type !== 'admin' && temContatoNaProposta(quote_notes)) return res.status(400).json({ error: CONTATO_NA_PROPOSTA })

    const { data: existing } = await supabase
      .from('tour_quotes').select('id, status, region_id').eq('id', req.params.id).maybeSingle()
    if (!existing) return res.status(404).json({ error: `Cotação ${req.params.id} não encontrada` })
    if (existing.status !== 'pending_quote') return res.status(409).json({ error: 'Esta cotação já foi respondida. Atualize a lista.' })
    {
      const [comDono] = await comEtiquetaDoPasseio([existing])
      const donoLoja = await donoDoPedido('passeio', existing.id)
      if (!donoLoja && !(await cotacoesNaRegiao(supabase, req.user, [existing]))) return res.status(403).json({ error: REGIAO_FORA })
      if (!podeVerCotacao(comDono?.owner_operator_id, req.user)) return res.status(403).json({ error: 'Este pedido é de um serviço exclusivo de outra agência.' })
      if (!podeVerCotacao(await donoDoPedido('passeio', existing.id), req.user)) return res.status(403).json({ error: 'Este pedido foi feito na loja de outra agência.' })
      if (await semCotacao(req.user) && comDono?.owner_operator_id !== req.user.id && !(await donoDoPedido('passeio', existing.id))) return res.status(403).json({ error: COTACAO_NO_COMPLETO })
      if (req.user.user_type === 'operator' && !(await donoDoPedido('passeio', existing.id)) && (await cotacoesDesligadas('passeio', [existing.id], req.user.id)).size) {
        return res.status(409).json({ error: SERVICO_DESLIGADO })
      }
    }

    if (req.user.user_type !== 'admin' && await propostaWhatsappRegistrada(supabase, 'passeio', existing.id)) {
      return res.status(409).json({ error: 'Esta cotação está em atendimento pelo WhatsApp da Turiva.' })
    }

    const { data: setting } = await supabase
      .from('system_settings').select('setting_value').eq('setting_key', 'quote_expiry_hours').maybeSingle()
    const expiryHours = parseInt(setting?.setting_value || '2')
    const expiresAt   = dayjs().add(expiryHours, 'hour').toISOString()

    const { data, error } = await supabase
      .from('tour_quotes')
      .update({ quoted_price, quote_notes, status: 'quoted', quoted_by_user_id: req.user.id, quoted_at: new Date().toISOString(), expires_at: expiresAt })
      .eq('id', req.params.id).eq('status', 'pending_quote').select('*').single()
    if (error?.message === 'turiva_cotacao_horario_passado') return res.status(409).json({ error: 'O horário do serviço já passou ou está indisponível. Solicite uma nova cotação.' })
    if (error) return res.status(500).json({ error: error.message })
    if (!data)  return res.status(409).json({ error: 'Cotação já respondida por outro operador.' })
    await registrarCotacao(req, 'passeio', data.id)

    if (!propostaManual) {
      const loja = await lojaDaCotacao(data.id)
      notifyUser({
        userId: data.user_id, templateKey: 'quote_ready', title: 'Sua cotação de passeio está pronta 💸',
        body: `Seu passeio ${roteiroTexto(data)} saiu por R$ ${quoted_price.toFixed(2)}. Abra o app para aceitar (válido por ${expiryHours}h).`,
        ...(loja ? { url: loja.caminho + '/minhas-reservas' } : {}),
      })
      notifyClientTourQuoteReady(supabase, data, loja).catch((err) =>
        console.error('[whatsapp] aviso cliente cotação de passeio falhou:', err.message))
    }

    res.json(data)
  } catch (err) { next(err) }
})

// ── POST /api/tour-quotes/:id/accept — cliente aceita → vira RESERVA ─────────
router.post('/:id/accept', authenticate, async (req, res, next) => {
  try {
    const { data: quote, error } = await supabase
      .from('tour_quotes').select('*').eq('id', req.params.id).eq('user_id', req.user.id).eq('status', 'quoted').single()
    if (error || !quote) return res.status(404).json({ error: 'Cotação não encontrada ou não disponível' })

    if (quote.expires_at && dayjs().isAfter(dayjs(quote.expires_at))) {
      await supabase.from('tour_quotes').update({ status: 'expired' }).eq('id', quote.id)
      return res.status(400).json({ error: 'Esta cotação expirou. Solicite uma nova.' })
    }

    // Não transforma uma cotação em reserva se o prazo de antecedência ou
    // cutoff venceu durante a negociação do preço. Checar antes de gravar
    // status='accepted', para não deixar cotação aceita sem reserva.
    let passeioDoAceite = null
    if (quote.tour_id) {
      const { data: t, error: eTour } = await supabase.from('tours')
        .select('id, min_advance_hours, booking_cutoff_time, service_window_start, service_window_end')
        .eq('id', quote.tour_id).eq('is_active', true).maybeSingle()
      if (eTour) throw eTour
      if (!t) return res.status(409).json({ error: 'O passeio não está mais disponível. Solicite uma nova cotação.' })
      passeioDoAceite = t
    }
    const prazo = avaliarPrazoCotacaoPasseio({
      date: quote.service_date, time: String(quote.service_time || '').slice(0, 5),
      tour: passeioDoAceite,
    })
    if (!prazo.ok) return res.status(409).json({ error: `${prazo.error} Solicite uma nova cotação para outra data.` })

    const { data: aceite, error: erroAceite } = await supabase.from('tour_quotes')
      .update({ status: 'accepted', client_responded_at: new Date().toISOString() })
      .eq('id', quote.id).eq('user_id', req.user.id).eq('status','quoted').select('id').maybeSingle()
    if (erroAceite?.message === 'turiva_cotacao_horario_passado') return res.status(409).json({ error: 'O horário do serviço já passou ou está indisponível. Solicite uma nova cotação.' })
    if (erroAceite) throw erroAceite
    if (!aceite) return res.status(409).json({ error: 'Cotação não está mais disponível.' })

    // Reserva já atribuída ao operador que cotou (preço e prestador negociados).
    const bookingCode = `GJ${Date.now().toString(36).toUpperCase().slice(-6)}`
    // Passeio sob cotação: o nome segue para a reserva (motorista e operador
    // veem qual passeio é, não só o roteiro).
    let nomePasseio = null
    if (quote.tour_id) {
      const { data: t } = await supabase.from('tours').select('name').eq('id', quote.tour_id).maybeSingle()
      nomePasseio = t?.name || null
    }
    const notes = [
      nomePasseio ? `Passeio: ${nomePasseio}` : null,
      quote.vehicle_type ? `Veículo: ${quote.vehicle_type}` : null,
      quote.special_notes,
      // O que o operador escreveu na proposta ("inclui guia") vale na reserva.
      quote.quote_notes ? `Combinado com o operador: ${quote.quote_notes}` : null,
    ].filter(Boolean).join(' · ') || null
    const baseBooking = {
      booking_code:       bookingCode,
      user_id:            req.user.id,
      region_id:          quote.region_id,
      service_type:       'tour',
      service_id:         quote.id,
      operator_id:        await donoDoPedido('passeio', quote.id) || (quote.tour_id && (await donosDosPasseios([quote.tour_id])).get(quote.tour_id)) || quote.quoted_by_user_id,
      booking_mode:       'private',
      service_date:       quote.service_date,
      service_time:       quote.service_time,
      people_count:       quote.people_count,
      origin_text:        quote.origin_place_name,
      // Só as paradas: a origem já está em origin_text, e as telas juntam os
      // dois ("Pousada → Pousada → Pedra Furada" repetia o embarque).
      destination_text:   roteiroTexto({ stops: quote.stops }) || null,
      // Coordenadas do embarque → pin de localização do motorista/turista.
      pickup_latitude:    quote.origin_latitude ?? null,
      pickup_longitude:   quote.origin_longitude ?? null,
      pickup_place_name:  quote.origin_place_name || null,
      special_notes:      notes,
      total_amount:       quote.quoted_price,
      status_commercial:  'awaiting_payment',
      status_operational: 'assigned',
      payment_status:     'pending',
      ...await indicacaoDaCotacao(quote, req.body?.affiliate_code),
    }
    let { data: booking, error: bErr } = await supabase
      .from('bookings')
      .insert({ ...baseBooking, acceptance_expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() })
      .select('id, booking_code')
      .single()
    if (bErr?.code === '42703') {
      const retry = await supabase.from('bookings').insert(baseBooking).select('id, booking_code').single()
      booking = retry.data; bErr = retry.error
    }
    if (bErr) throw bErr

    await supabase.from('tour_quotes').update({ booking_id: booking.id }).eq('id', quote.id)

    res.json({
      message:      'Cotação aceita! Prossiga para o pagamento.',
      quoted_price: quote.quoted_price,
      quote_id:     quote.id,
      booking_id:   booking.id,
      booking_code: booking.booking_code,
    })
  } catch (err) { next(err) }
})

// ── POST /api/tour-quotes/:id/reject — cliente recusa o preço ────────────────
router.post('/:id/reject', authenticate, async (req, res, next) => {
  try {
    const { rejection_reason } = req.body
    const { data, error } = await supabase
      .from('tour_quotes')
      .update({ status: 'rejected', rejection_reason, client_responded_at: new Date().toISOString() })
      .eq('id', req.params.id).eq('user_id', req.user.id).eq('status', 'quoted').select().single()
    if (error || !data) return res.status(404).json({ error: 'Cotação não encontrada' })
    res.json({ message: 'Cotação recusada.' })
  } catch (err) { next(err) }
})

// ── POST /api/tour-quotes/:id/cancel — cliente cancela (qualquer estado ativo) ─
router.post('/:id/cancel', authenticate, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('tour_quotes')
      .update({ status: 'cancelled', client_responded_at: new Date().toISOString() })
      .eq('id', req.params.id).eq('user_id', req.user.id).in('status', ['pending_quote', 'quoted', 'accepted'])
      .select('id, booking_id').single()
    if (error || !data) return res.status(404).json({ error: 'Cotação não encontrada ou já finalizada' })
    // Cancela em cascata a reserva gerada (se já criada e ainda não paga).
    if (data.booking_id) {
      await supabase.from('bookings')
        .update({ status_commercial: 'cancelled', status_operational: 'cancelled' })
        .eq('id', data.booking_id).eq('status_commercial', 'awaiting_payment')
    }
    res.json({ message: 'Solicitação cancelada.' })
  } catch (err) { next(err) }
})

export default router


import { conferirLocal } from '../services/locaisServico.js';
import { avisoMensalidade } from '../services/mensalidadePix.js'
import { bloquearCobrancaIntegral } from '../services/politicaCheckoutSinal.js'
import {instalarSinal,avisoSinal,reservarIntegral} from '../services/pixSinalPublico.js'
import { criarRotasPixPrivadoReal, diagnosticarAvisoPixNaRotaGeral } from '../services/rotasPixPrivadoReal.js'
import { criarLeituraPilotoSinalPrivado } from '../services/lerPilotoSinalPrivado.js'
import { blocksHomologationCheckout, isPrivateOperatorFixture } from '../services/homologationBookings.js'
import { Router }    from 'express'
import crypto        from 'node:crypto'
import { z }         from 'zod'
import { supabase }  from '../supabase.js'
import { authenticate, requireAdmin } from '../middleware/auth.js'
import { sendBookingConfirmation } from '../services/email.js'
import { notifyOperatorsNewBooking, notifyClientPaymentConfirmed, notifyOperatorPaymentReceived, notifyOperatorDirectSale, notifyAgenciaPedidoLoja, notifyDonoDoServico, notifyAdminPaymentApproved, notifyAdminPaymentRejected } from '../services/whatsapp.js'
import { notifyUser, notifyOperatorsAndAdmin, notifyAdmins } from '../services/notify.js'
import { calculatePrivateTour, calculateSharedTour, getDateSurcharge, validateAdvance, applyCoupon, descontoDoCupom } from '../services/priceEngine.js'
import { agenciasParadas, conferirCompra, conferirDia, cupomServe, donoDoServico, motivoDaRecusa } from '../services/catalogoAgencia.js'
import { cidadeDoPedido, exigirAgencia } from '../services/regionScope.js'
import { exigirQuemFacaCompra } from '../services/modalidades.js'
import { DIVIDIR } from '../lib/partes.js'
import { dividirCompra, separarCarrinho } from '../services/pedidoDividido.js'
import { PRIORIDADE_MIN, destinoDaReserva, empatadas, lembrarEmpate, prioridadeDoDono } from '../services/prioridadeAgencia.js'
import { calcularSubtotalVeiculosTransfer } from '../services/transferRoutePricing.js'
import { isBookingLegsEngineEnabled } from '../services/featureFlags.js'
import { sweepExpiredLegBookings } from '../services/legFlow.js'
import { pagamentoDoConcluido } from '../lib/pagamentoAfiliado.js'
import { hojeJeri } from '../services/bookingExpiry.js'
import {
  reivindicarAprovacao as claimAprovacao,
  reservarTentativa as claimTentativa,
  registrarEventoWebhook,
  statusInicialDoPagamento,
  MARCA_FALHA_MP,
} from '../services/paymentFlow.js'
import { checkTransferFleetCheckout } from '../services/transferFleetCheckoutGate.js'
import { checkQuoteOnly } from '../services/sobCotacao.js'
import { MERCADO, primeirasDaFila } from '../services/precoDeMercado.js'
import { faixaDoSinal } from '../services/sinal.js'
import { baixaManual, responderErroManual } from '../services/reservaManual.js'
import { embarqueDoPedido, embarquesDoPasseio, embarquesDosPasseios } from '../services/embarque.js'
import { algumOperadorVinculado } from '../lib/vinculoEmpresa.js'

import { MAX_STORED_PASSENGERS, enforceLegacyPassengerLimit } from '../services/bookingPassengerCount.js'

import { planScopedSharedTourAgendaInsert } from '../services/sharedTourAgendaRouting.js'

export const intentSchema = z.object({
  service_type:        z.enum(['tour', 'transfer']).optional(),
  service_id:          z.string().uuid().optional(),
  service_date_iso:    z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida (YYYY-MM-DD)').optional(),
  total_price:         z.number({ coerce: true }).positive().min(1, 'Valor mínimo R$ 1,00').optional(),
  payment_method:      z.enum(['pix', 'credit_card', 'debit_card']).default('pix'),
  existing_booking_id: z.string().uuid().optional(),
  order_group_id:      z.string().uuid().optional(),   // carrinho universal: paga o grupo todo
  booking_mode:        z.enum(['private', 'shared']).optional(),
  service_date:        z.string().optional(),
  service_time:        z.string().optional(),
  people_count:        z.number({ coerce: true }).int().min(1).max(MAX_STORED_PASSENGERS).optional(),
  region_id:           z.string().uuid().optional(),
  vehicles:            z.array(z.object({
    vehicle_id: z.string().uuid(),
    qty:        z.number({ coerce: true }).int().min(1),
    unit_price: z.number({ coerce: true }).nonnegative().optional(),
  })).optional(),
  origin_text:      z.string().max(500).optional(),
  destination_text: z.string().max(500).optional(),
  service_name:     z.string().max(300).optional(),
  cover_image_url:  z.string().url().optional().nullable().or(z.literal('')),
  coupon_code:      z.string().max(50).optional(),
  // Campos de cartão (obrigatórios condicionalmente via .refine abaixo)
  card_token:         z.string().min(1).optional(),
  // Device ID do antifraude do MP (security.js no front). Opcional: sem ele a
  // cobrança segue, só perde o sinal que ajuda a aprovar.
  // Device ID do antifraude do MP (security.js no front). É um token opaco e
  // LONGO — passa dos 200 caracteres. O limite antigo derrubava o pagamento
  // inteiro com "String must contain at most 200 character(s)", por causa de um
  // campo que é só um sinal auxiliar.
  //
  // Agora ele nunca reprova a requisição: valor ausente, vazio ou fora do
  // tamanho plausível é DESCARTADO, e a cobrança segue sem o sinal (com aviso
  // no log). Um campo opcional não pode ser motivo para ninguém deixar de pagar.
  device_id: z.preprocess(
    (v) => (typeof v === 'string' && v.length > 0 && v.length <= 4000 ? v : undefined),
    z.string().optional(),
  ),
  // Chave da TENTATIVA, gerada pelo checkout. Obrigatória para cartão (refine
  // abaixo) — o servidor nunca inventa uma: chave nova = cobrança nova no MP.
  payment_attempt_id: z.string().uuid().optional(),
  // E-mail do pagador coletado pelo Brick. Usado quando a conta não tem e-mail
  // (cadastro só por telefone é permitido) — nunca para inventar um.
  payer_email:        z.string().email().max(255).optional(),
  // Checkout Pro: a cobrança acontece na página do Mercado Pago, então o app
  // não tem token de cartão para enviar — ele pede um link. Quem decide se o
  // fluxo está ligado é o SERVIDOR (payment_card_flow); este campo só diz o que
  // o app está pedindo, e um pedido sem a configuração ligada é recusado.
  checkout_pro:       z.boolean().optional(),
  // Qual adquirente de cartão o cliente escolheu na tela. Com Mercado Pago e
  // Pagar.me oferecidos lado a lado, é ele quem decide — mas o servidor só
  // aceita um valor que esteja na lista OFERECIDA (ver gatewayDoMetodo).
  // Valor estranho não derruba a cobrança: cai no adquirente padrão.
  card_acquirer:      z.enum(['mercado_pago', 'pagarme', 'asaas']).optional(),
  installments:       z.number({ coerce: true }).int().min(1).max(12).default(1),
  payment_method_id:  z.string().min(1).optional(),
  issuer_id:          z.string().optional(),
  // Chave PÚBLICA com que o app tokenizou o cartão. Não é segredo (ela vive no
  // navegador); serve para o servidor saber em QUAL conta o token foi criado.
  // Sem isso não há como detectar a incompatibilidade que quebra o split — ver
  // a checagem em `contextoSplitOperadorUnico`.
  // Só decide se o split pode ser aplicado; sem ela o código já cai no caminho
  // seguro (cobra sem split). Descartar é melhor que reprovar a cobrança.
  mp_public_key: z.preprocess(
    (v) => (typeof v === 'string' && v.length > 0 && v.length <= 500 ? v : undefined),
    z.string().optional(),
  ),
  // CPF/CNPJ do pagador. Aceita com ou sem máscara e salva apenas números.
  // 11 dígitos (CPF) ou 14 (CNPJ). O intervalo antigo aceitava 12 e 13, que não
  // são nem um nem outro — e seguiam para o gateway virar
  // "Invalid user identification number". Os dígitos verificadores são
  // conferidos em mercadoPago.js, antes de qualquer cobrança.
  payer_doc: z.preprocess(
    (v) => (typeof v === 'string' ? v.replace(/\D/g, '') : v),
    z.string().regex(/^(\d{11}|\d{14})$/, 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos)').optional(),
  ),
  // Endereço de cobrança do cartão (Pagar.me inline). O antifraude da conta
  // exige — vira customer.address no pedido. Campos livres e curtos; ausente
  // simplesmente não adiciona o endereço.
  billing_address: z.object({
    line_1:   z.string().max(256).optional(),
    zip_code: z.string().max(16).optional(),
    city:     z.string().max(80).optional(),
    state:    z.string().max(4).optional(),
    country:  z.string().max(4).optional(),
  }).optional(),
}).superRefine(enforceLegacyPassengerLimit(200)).refine(
  (d) => d.order_group_id || d.existing_booking_id || (d.service_id && d.service_date_iso && d.total_price),
  { message: 'Dados incompletos para criar reserva' },
).refine(
  // Cartão exige token — EXCETO nos caminhos hospedados, em que o cartão é
  // digitado na página do adquirente e o app nunca vê o número. Checkout Pro
  // (Mercado Pago) e Pagar.me são os dois; exigir token deles recusaria a
  // cobrança antes de sair, com uma mensagem sobre campos que não existem
  // naquele fluxo.
  (d) => !['credit_card', 'debit_card'].includes(d.payment_method) ||
          d.checkout_pro === true || d.card_acquirer === 'pagarme' ||
          (d.card_token && d.payment_method_id && d.payer_doc && d.payment_attempt_id),
  { message: 'Dados do cartão incompletos (card_token, payment_method_id, payer_doc, payment_attempt_id)' },
)

// Solicitação de reserva (sem pagamento): subconjunto do intent, sem cartão.
const requestSchema = z.object({
  service_type:     z.enum(['tour', 'transfer']).optional(),
  service_id:       z.string().uuid(),
  service_date_iso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida (YYYY-MM-DD)'),
  total_price:      z.number({ coerce: true }).positive().min(1, 'Valor mínimo R$ 1,00'),
  booking_mode:     z.enum(['private', 'shared']).optional(),
  service_date:     z.string().optional(),
  service_time:     z.string().optional(),
  people_count:     z.number({ coerce: true }).int().min(1).max(MAX_STORED_PASSENGERS).optional(),
  region_id:        z.string().uuid().optional(),
  // Cidade escolhida no site: decide quais agências recebem o pedido.
  cidade_id:        z.string().uuid().optional().catch(undefined),
  vehicles:         z.array(z.object({
    vehicle_id: z.string().uuid(),
    qty:        z.number({ coerce: true }).int().min(1),
    unit_price: z.number({ coerce: true }).nonnegative().optional(),
  })).optional(),
  origin_text:      z.string().max(500).optional(),
  destination_text: z.string().max(500).optional(),
  // Coordenadas do embarque (passeio): viram o pin de localização do motorista.
  pickup_latitude:  z.number({ coerce: true }).optional(),
  pickup_longitude: z.number({ coerce: true }).optional(),
  pickup_place_name: z.string().max(300).optional(),
  service_name:     z.string().max(300).optional(),
  cover_image_url:  z.string().url().optional().nullable().or(z.literal('')),
  coupon_code:      z.string().max(50).optional(),
  // Link direto de operador (/c/<slug>): o servidor resolve o slug e a
  // reserva nasce atribuída (sem fila, sem aceite). NUNCA aceitar operator_id
  // cru do cliente — só o slug, validado aqui.
  partner_slug:     z.string().max(80).optional(),
  // Compra feita dentro da loja de uma agência (/loja/<@>): só ela atende.
  loja:             z.string().max(81).optional(),
  // Lojinha do operador: prioridade temporária (janela de 45s) — a reserva
  // segue o fluxo normal de aceite, mas fica exclusiva desse operador por
  // alguns segundos. Só o id do operador (validado como uuid); não é venda direta.
  preferred_operator_id: z.string().uuid().optional(),
  // Programa de afiliados (/a/<código> ou código digitado): o servidor resolve
  // o código e grava bookings.affiliate_id — NUNCA aceita o id cru. A comissão
  // só nasce quando a reserva é paga (onPaymentApproved).
  affiliate_code:   z.string().max(24).optional(),
}).superRefine(enforceLegacyPassengerLimit(200))

// Carrinho universal: array de itens, cada um no formato do requestSchema.
const cartRequestSchema = z.object({
  items: z.array(requestSchema).min(1, 'Carrinho vazio').max(20, 'Muitos itens no carrinho'),
  partner_slug: z.string().max(80).optional(),
  loja:         z.string().max(81).optional(),
  affiliate_code: z.string().max(24).optional(),
})

// Pagou dentro da loja de uma agência: o gateway devolve o cliente para a
// MESMA loja. Só o endereço, sempre no nosso domínio.
const raizDaLoja = (slug) => (typeof slug === 'string' && /^@?[a-z0-9][a-z0-9._-]{0,79}$/i.test(slug) ? `/loja/${slug}` : '')

const router = Router()

// O app envia null em campos vazios vindos do banco (ex.: origin_text de um
// passeio). Os campos .optional() do Zod aceitam undefined, mas não null —
// então convertemos null → undefined no corpo antes de validar.
function nullToUndefined(obj) {
  if (!obj || typeof obj !== 'object') return obj
  const out = {}
  for (const [k, v] of Object.entries(obj)) out[k] = v === null ? undefined : v
  return out
}

// Insere as linhas de booking_vehicles com snapshot de nome/capacidade do
// veículo (colunas NOT NULL na tabela) e propaga erro em vez de engolir.
// Pedido feito na loja da agência: só ela é avisada, no app e no WhatsApp da loja.
function avisarPedidoDaLoja(agencia, reservas) {
  const b = reservas[0]
  if (!b) return
  const varios = reservas.length > 1
  const tipo = varios ? `Pedido com ${reservas.length} serviços` : b.service_type === 'transfer' ? 'Translado' : 'Passeio'
  const rota = varios ? null : [b.origin_text, b.destination_text].filter(Boolean).join(' → ')
  const quando = `${fmtDateBR(b.service_date)}${b.service_time ? ` às ${String(b.service_time).slice(0, 5)}` : ''}`
  notifyUser({ userId: agencia.id, bookingId: b.id, templateKey: 'new_booking', title: 'Pedido na sua loja 🛍',
    body: `${tipo}${rota ? ` · ${rota}` : ''} para ${quando} (${b.booking_code}). Aceite para o cliente poder pagar.` })
  notifyAgenciaPedidoLoja(supabase, agencia, { reservas })
    .catch((err) => console.error('[whatsapp] pedido da loja falhou:', err.message))
}

// Nenhuma agência da cidade tem todos os veículos: a tela mostra as partes, com o valor de
// cada uma, e o cliente confirma antes de qualquer reserva existir. `partidos`: [[posição, partes]].
async function responderDivisao(res, partidos, itens, userId, cidadeDe) {
  const divisao = await Promise.all(partidos.map(async ([item, partes]) => ({ item, partes: await Promise.all(partes.map(async (p) => {
    const { total, autoritativo } = await computeChargedTotal({ data: { ...itens[item], ...p, coupon_code: undefined }, userId, cidade: cidadeDe(itens[item]) })
    return { ...p, valor: autoritativo ? total : null }
  })) })))
  return res.status(409).json({ error: 'Nenhuma agência desta cidade tem todos os veículos deste pedido. Faça um pedido para cada veículo.', cliente: true, codigo: DIVIDIR, divisao })
}

// Serviço criado por uma agência ou vendido pelo valor dela (`menor`), comprado no site
// oficial: ela sabe primeiro. No empate de menor valor, todas elas (`donos`).
function avisarDonoDoServico(donos, reservas, exclusivo, menor = false) {
  const b = reservas[0]
  if (!b) return
  const varios = reservas.length > 1
  const titulo = varios ? `Pedido com ${reservas.length} serviços` : b.service_type === 'transfer' ? 'Translado' : 'Passeio'
  const rota = varios ? null : [b.origin_text, b.destination_text].filter(Boolean).join(' → ')
  const quando = `${fmtDateBR(b.service_date)}${b.service_time ? ` às ${String(b.service_time).slice(0, 5)}` : ''}`
  const empate = donos.length > 1
  for (const userId of donos) notifyUser({ userId, bookingId: b.id, templateKey: 'new_booking', title: menor ? 'Você tem o menor valor 🧡' : 'Pediram o seu serviço 🧡',
    body: `${titulo}${rota ? ` · ${rota}` : ''} para ${quando} (${b.booking_code}). ${exclusivo ? 'Só você recebeu: aceite para o cliente poder pagar.' : empate ? 'Outra agência tem o mesmo valor: quem aceitar primeiro atende.' : `Você tem ${PRIORIDADE_MIN} minutos para aceitar antes das outras agências.`}` })
  notifyAdmins({ bookingId: b.id, templateKey: 'new_booking', title: menor ? 'Pedido para a agência de menor valor' : 'Solicitação de serviço de agência',
    body: `${titulo}${rota ? ` · ${rota}` : ''} para ${quando} (${b.booking_code}). ${exclusivo ? 'Só a agência que criou atende.' : empate ? `As ${donos.length} agências de menor valor têm ${PRIORIDADE_MIN} minutos de prioridade.` : `A agência ${menor ? 'de menor valor' : 'que criou'} tem ${PRIORIDADE_MIN} minutos de prioridade.`}` })
  for (const dono of donos) notifyDonoDoServico(supabase, dono, { reservas, minutos: exclusivo ? null : PRIORIDADE_MIN, menor, empate })
    .catch((err) => console.error('[whatsapp] pedido do serviço próprio falhou:', err.message))
}
// Passaram os 15 minutos sem aceite: as outras agências ficam sabendo.
export async function avisarPedidoAberto(b, reservas = [b]) {
  const exceto = b.preferred_operator_id ? [b.preferred_operator_id] : (await empatadas([b])).get(b.id) || []
  for (const r of reservas) {
    const rota = [r.origin_text, r.destination_text].filter(Boolean).join(' → ')
    await notifyOperatorsAndAdmin({
      bookingId: r.id, fleetBookingId: r.id, templateKey: 'new_booking', title: 'Nova solicitação disponível', exceto,
      body: `${r.service_type === 'transfer' ? 'Translado' : 'Passeio'}${rota ? ` · ${rota}` : ''} para ${fmtDateBR(r.service_date)}. Abra para aceitar.`,
    })
  }
  await notifyOperatorsNewBooking(supabase, b, { exceto, reservas })
}

async function insertBookingVehicles(bookingId, vehicles) {
  const ids = vehicles.map((v) => v.vehicle_id)
  const { data: vehicleRows = [], error: vErr } = await supabase
    .from('vehicles')
    .select('id, name, seat_capacity')
    .in('id', ids)
  if (vErr) throw vErr
  const byId = new Map(vehicleRows.map((v) => [v.id, v]))

  const rows = vehicles.map((v) => {
    const vehicle = byId.get(v.vehicle_id)
    const quantity = v.qty || 1
    const unitPrice = v.unit_price || 0
    return {
      booking_id:                bookingId,
      vehicle_id:                v.vehicle_id,
      vehicle_name_snapshot:     vehicle?.name || 'Veículo',
      vehicle_capacity_snapshot: vehicle?.seat_capacity || 1,
      quantity,
      unit_price:                unitPrice,
      total_price:               unitPrice * quantity,
    }
  })
  const { error } = await supabase.from('booking_vehicles').insert(rows)
  if (error) throw error
}

// Taxas do Mercado Pago por método (Brasil). São o que a plataforma ASSUME
// para lançar o custo no financeiro — a cobrança real é a do extrato, e a
// negociada de cada conta pode ser menor.
//
// O PIX estava sendo lançado a 3,5%: o insert gravava taxa ZERO para tudo que
// não fosse cartão, e o razão caía num fallback de 3,5% pensado para linhas
// antigas. Numa cobrança real de R$ 5,75 o Mercado Pago tirou R$ 0,06 (1,04%) e
// a plataforma lançou R$ 0,20 — mais de três vezes o custo verdadeiro, para
// baixo no lucro e em toda conferência de caixa.
const TAXA_MP = {
  pix:         0.0099,   // 0,99%
  debit_card:  0.0150,   // 1,50%
  credit_card: 0.0498,   // 4,98% à vista
}
const taxaDoMetodo = (metodo) => TAXA_MP[metodo] ?? 0.035

async function getPaymentSettings() {
  const { data = [] } = await supabase
    .from('system_settings')
    .select('setting_key, setting_value')
    .like('setting_key', 'payment_%')
  return Object.fromEntries(data.map((s) => [s.setting_key, s.setting_value]))
}

// Recalcula o valor autoritativo da reserva (alta temporada / feriado / cupom)
// a partir do serviço, data e veículos. O cliente nunca define o valor cobrado.
//
// `autoritativo` diz se o motor de preço REALMENTE rodou. Antes, todo caminho
// que não conseguia calcular caía em `Number(total_price)` — o valor que veio
// do navegador — e isso era explorável: `region_id` é opcional no schema, mas
// o recálculo exige ele. Bastava omitir `region_id` (ou mandar `vehicles: []`,
// ou um `service_id` que não casa com nenhuma rota) para que nenhum cálculo
// rodasse e a cobrança saísse pelo valor escolhido pelo cliente — o mínimo do
// schema é R$ 1,00. Agora o valor não-calculado NUNCA vira cobrança: quem
// chama recusa a requisição.
// `agencia`: compra feita na loja dela; vale o preço que ela definiu. No site oficial, o
// menor valor entre as agências (MERCADO) que atendem na `cidade` do pedido.
// `cupom`: { lojaId, minimoSobre } — ver applyCoupon. Cupom recusado também não
// vira cobrança, mas devolve o `motivo` para o cliente ler.
async function computeChargedTotal({ data, userId, cupom = {}, agencia, cidade }) {
  agencia ||= MERCADO
  const {
    service_type, service_id, booking_mode, service_date_iso,
    people_count, region_id, vehicles = [], coupon_code, total_price,
  } = data
  let chargedTotal      = Number(total_price)
  let couponId          = null
  let discountAmount    = 0
  // Itemização: subtotal (antes de data/cupom) e acréscimo de data (alta
  // temporada OU feriado). Guardados nas reservas p/ o Dashboard somar as taxas.
  let subtotal          = Number(total_price)
  let seasonAdditional  = 0
  let autoritativo      = false
  let motivo            = null
  try {
    if (service_type === 'tour' && service_id && region_id && service_date_iso) {
      let r = null
      if (booking_mode === 'shared') {
        r = await calculateSharedTour({
          regionId: region_id, cidade, tourId: service_id, serviceDate: service_date_iso,
          peopleCount: Number(people_count) || 1, couponCode: coupon_code, userId, cupom, agencia,
        })
      } else {
        const vlist = (vehicles || []).map((v) => ({ vehicleId: v.vehicle_id, quantity: v.qty || 1 }))
        if (vlist.length) {
          r = await calculatePrivateTour({
            regionId: region_id, cidade, tourId: service_id, serviceDate: service_date_iso,
            vehicles: vlist, couponCode: coupon_code, userId, cupom, agencia,
          })
        }
      }
      if (r && typeof r.totalAmount === 'number') {
        // Arredonda: o motor devolve o total de contas com percentual (alta
        // temporada, feriado), e `5 * 1.15` dá 5.749999999999999 em JavaScript.
        // Os outros caminhos deste mesmo bloco já arredondavam; este não, e era
        // por aqui que o passeio chegava ao gateway com casas demais.
        chargedTotal     = Math.round(Number(r.totalAmount) * 100) / 100
        couponId         = r.couponId || null
        discountAmount   = Number(r.discountAmount) || 0
        seasonAdditional = Number(r.seasonAdditional) || 0
        subtotal         = Number(r.subtotalAmount) || chargedTotal
        autoritativo     = true
      }
    } else if (service_type === 'transfer' && service_id && region_id && service_date_iso) {
      // O total autoritativo do transfer é a SOMA dos preços de cada veículo
      // na rota, não default_price × quantidade. A validação também recusa um
      // veículo fora da matriz da rota. Em caso de erro, NUNCA confiar no
      // total_price enviado pelo navegador.
      const { subtotal: baseSubtotal } = await calcularSubtotalVeiculosTransfer(supabase, {
        routeId: service_id, regionId: region_id,
        vehicles: (vehicles || []).map((v) => ({ vehicleId: v.vehicle_id, quantity: v.qty })),
        agencia,
      })
      const dono = await donoDoServico('transfer', service_id)
      const surcharge = await getDateSurcharge(region_id, service_date_iso, baseSubtotal, dono)
      subtotal         = baseSubtotal
      seasonAdditional = surcharge
      chargedTotal     = Math.round((baseSubtotal + surcharge) * 100) / 100
      if (coupon_code) {
        const c = await applyCoupon(coupon_code, userId, region_id, 'transfer', chargedTotal, dono, cupom)
        couponId       = c.couponId || null
        discountAmount = Number(c.discount) || 0
        chargedTotal   = Math.round((chargedTotal - discountAmount) * 100) / 100
      }
      autoritativo = true
    }
  } catch (e) {
    // Falha no motor de preço NÃO pode virar "cobra o que o cliente mandou".
    // Sem preço confiável não há cobrança: autoritativo fica false e quem
    // chama recusa. A mensagem interna fica só no log.
    if (e?.cupom) motivo = e.message
    else console.error('[payments] recálculo de preço falhou:', e.message)
    autoritativo     = false
    couponId         = null
    discountAmount   = 0
  }
  return { total: chargedTotal, couponId, discountAmount, subtotal, seasonAdditional, autoritativo, motivo }
}

// Credenciais Mercado Pago do operador (com refresh automático se o token
// estiver expirando). Retorna { token, publicKey, platformPct } ou null quando
// o operador não conectou a conta dela.
export async function getOperatorMp(operatorId) {
  if (!operatorId) return null
  const { data: op } = await supabase
    .from('users')
    .select('mp_access_token, mp_refresh_token, mp_token_expires_at, mp_public_key, platform_split_pct')
    .eq('id', operatorId)
    .single()
  if (!op?.mp_access_token) return null

  let token     = op.mp_access_token
  let publicKey = op.mp_public_key
  const expMs   = op.mp_token_expires_at ? new Date(op.mp_token_expires_at).getTime() : 0
  if (expMs && expMs < Date.now() + 60 * 1000 && op.mp_refresh_token) {
    try {
      const { refreshOAuthToken } = await import('../services/mercadoPago.js')
      const tok = await refreshOAuthToken({ refreshToken: op.mp_refresh_token })
      token     = tok.access_token || token
      publicKey = tok.public_key   || publicKey
      await supabase.from('users').update({
        mp_access_token:     tok.access_token  || op.mp_access_token,
        mp_refresh_token:    tok.refresh_token || op.mp_refresh_token,
        mp_public_key:       tok.public_key    || op.mp_public_key,
        mp_token_expires_at: tok.expires_in ? new Date(Date.now() + Number(tok.expires_in) * 1000).toISOString() : null,
      }).eq('id', operatorId)
    } catch (e) {
      console.error('[split] refresh de token MP falhou:', e.message)
    }
  }
  return { token, publicKey, platformPct: op.platform_split_pct }
}

// Contexto de split de um pagamento: token do operador + comissão da
// plataforma (application_fee). Null quando não há split (cai na plataforma).
// Plataforma recebe 100%? (migration 079) Quando sim, NENHUM pagamento leva
// split: o valor inteiro cai na conta da plataforma e a comissão do operador e
// o pagamento do executor viram repasses manuais.
//
// Decisão do dono depois de descobrir que split multi-recebedor só funciona com
// PIX — e voo de R$ 7.600 precisa de cartão parcelado.
//
// Fail-CLOSED de propósito: erro ao ler a configuração assume `true`, ou seja,
// sem split. Errar para o lado de "o dinheiro fica com a plataforma" é
// recuperável com um repasse; errar para o outro manda dinheiro para a conta de
// terceiro e não tem volta.
// ── Onde o cartão é digitado ─────────────────────────────────────────────────
// LIGADO POR PADRÃO. A chave ausente significa Checkout Pro, não Bricks: o
// caminho de digitar o cartão no nosso site vinha sendo recusado por risco
// (cc_rejected_high_risk) de forma sistemática, então o padrão seguro é o que
// funciona. Só um 'bricks' EXPLÍCITO no banco volta ao caminho antigo.
//
// A mesma regra vale no app (CheckoutPayment.jsx). Se os dois discordarem, o
// cliente vê um formulário de cartão que o servidor recusa, ou um botão de
// redirecionamento que não leva a lugar nenhum.
export function cartaoNoCheckoutPro(cfg) {
  return String(cfg?.payment_card_flow || 'checkout_pro') !== 'bricks'
}

export function plataformaRecebeTudo(cfg) {
  const v = cfg?.payment_platform_receives_all
  if (v === undefined || v === null || v === '') return true
  return String(v) !== 'false'
}

// Split de UM operador: dois recebedores, e por isso FUNCIONA COM CARTÃO
// (`application_fee`). O que a 079 desligou foi o caso de vários recebedores
// (`disbursements`), que é PIX-only — não este.
//
// Quatro condições, todas obrigatórias:
//
//   1. a chave `payment_split_single_operator` está ligada;
//   2. a reserva tem UM operador (o que aceitou);
//   3. o modal NÃO tem executor fixo. Este é o mais importante: um split de
//      dois recebedores só alcança quem ACEITOU. Se o serviço é executado por
//      outro (o aéreo, sempre a mesma empresa), dividir no ato pagaria o
//      intermediário e deixaria quem voou sem nada — e sem volta;
//   4. o operador tem conta conectada no Mercado Pago.
//
// Falhando qualquer uma, devolve null e o valor cai inteiro na plataforma, que
// repassa na mão. Fail-closed: errar para "fica com a plataforma" se corrige
// com um repasse; errar para o outro lado manda dinheiro para conta de
// terceiro e não tem como desfazer.
// Modal de cada reserva, com o percentual da plataforma. Devolve null se
// QUALQUER uma não puder ser resolvida — e isso é decisivo: sem saber o modal,
// não se sabe se há executor fixo, e dividir às cegas manda dinheiro para a
// conta errada sem volta.
async function modaisDasReservas(bookings) {
  const { modalDaReserva } = await import('../services/payouts.js')
  const out = []
  for (const b of bookings) {
    if (!b?.service_id) return null            // reserva podada → não dá para verificar
    const slug = await modalDaReserva(b)
    if (!slug) return null                     // serviço sem modal → não dá para verificar
    const { data: modal } = await supabase
      .from('service_modals')
      .select('executor_operator_id, platform_commission_pct')
      .eq('slug', slug).maybeSingle()
    if (!modal) return null
    out.push({ booking: b, ...modal })
  }
  return out
}

// Split de operador ÚNICO: dois recebedores, e por isso FUNCIONA COM CARTÃO
// (`application_fee`). O que a 079 desligou foi o caso de vários recebedores
// (`disbursements`), que é PIX-only — não este.
//
// Vale para uma reserva sozinha E para um COMBO aceito inteiro pelo mesmo
// operador: nos dois casos o dinheiro vai para um só lugar, então continua
// sendo dois recebedores. Combo repartido entre operadores diferentes é que
// fica fora.
//
// Condições, todas obrigatórias:
//   1. a chave `payment_split_single_operator` está ligada;
//   2. há um operador, o mesmo em todas as reservas do pagamento;
//   3. TODOS os modais envolvidos foram identificados;
//   4. nenhum deles tem executor fixo diferente de quem aceitou. Este é o
//      ponto mais importante: um split de dois recebedores só alcança quem
//      ACEITOU. Num combo com voo, dividir pagaria o intermediário e deixaria
//      quem voou sem nada — e não tem como desfazer.
//
// Falhando qualquer uma, devolve null e o valor cai inteiro na plataforma, que
// repassa na mão. Fail-closed: errar para "fica com a plataforma" se corrige
// com um repasse; errar para o outro lado é irreversível.
// `metodo` decide a taxa que a plataforma absorve. O padrão é o cartão à vista
// — a maior — porque quem não informa o método (a tela que só pergunta a chave
// pública) deve receber a resposta mais conservadora.

// Split do Pagar.me para UMA reserva/grupo, usando a MESMA regra de percentual
// do Mercado Pago. Devolve { split } ou { erro } — nunca "segue sem dividir".
//
// Fail-closed de propósito: cobrar sem split deixa o valor inteiro na conta da
// plataforma e o acerto vira repasse manual. Isso até funciona, mas some do
// radar — e some DEPOIS de o cliente já ter pago, que é quando ninguém está
// olhando. Melhor recusar antes da cobrança, com mensagem, do que descobrir na
// conciliação do mês.
async function splitDoPagarme(bookings, cfg) {
  // Split no ato DESLIGADO (padrão do sistema) → a plataforma recebe 100% e o
  // operador é pago pela tela de Repasses, DEPOIS da conclusão do serviço. É o
  // MESMO flag master que governa o Mercado Pago (contextoSplitOperadorUnico):
  // sem este check, o cartão do Pagar.me dividiria no ato mesmo com o split
  // desligado — e o dinheiro sairia para o operador antes da conclusão.
  if (String(cfg?.payment_split_single_operator ?? 'false') !== 'true') {
    return { erro: 'split no ato desligado — repasse manual pela plataforma' }
  }
  const { montarSplit } = await import('../payments/pagarmeSplit.js')

  const lista = (bookings || []).filter(Boolean)
  const ops = [...new Set(lista.map((b) => b.operator_id).filter(Boolean))]
  if (ops.length !== 1 || lista.some((b) => !b.operator_id)) {
    return { erro: 'reserva sem operador único — não dá para dividir' }
  }
  const operatorId = ops[0]

  const recebedorPlataforma = String(cfg?.payment_pagarme_platform_recipient_id || '').trim()
  if (!recebedorPlataforma) {
    return { erro: 'recebedor da PLATAFORMA não configurado em Configurações → Pagamentos' }
  }

  // Operador vinculado a uma empresa nunca recebe no ato: a comissão vai para
  // a EMPRESA, pela tela de Repasses.
  if (await algumOperadorVinculado([operatorId])) {
    return { erro: 'operador vinculado a empresa — repasse manual pela plataforma' }
  }
  const { data: op, error } = await supabase.from('users')
    .select('gateway_recipient_id, platform_split_pct').eq('id', operatorId).maybeSingle()
  if (error) throw error
  const recebedorOperador = String(op?.gateway_recipient_id || '').trim()
  if (!recebedorOperador) {
    return { erro: `operador ${operatorId} não tem recebedor cadastrado no gateway` }
  }

  // Mesma regra do MP: média ponderada pelo valor, operador > modal > geral.
  const modais = await modaisDasReservas(lista)
  const pct = modais
    ? mediaPonderadaDoPercentual(modais, op?.platform_split_pct, cfg)
    : ((op?.platform_split_pct != null ? Number(op.platform_split_pct) : Number(cfg?.payment_split_admin_pct)) || 0)

  const split = montarSplit({ pctPlataforma: pct, recebedorPlataforma, recebedorOperador })
  if (!split) return { erro: `percentual inválido para split (${pct}%)` }
  return { split, pct, operatorId }
}

// Percentual da plataforma, PONDERADO pelo valor de cada reserva.
//
// Extraído de contextoSplitOperadorUnico para o Pagar.me usar a MESMA regra:
// duas cópias divergiriam, e divergir aqui significa dividir dinheiro de dois
// jeitos diferentes dependendo de qual adquirente atendeu o cliente.
//
// A ordem é a mesma de `pctDaPlataforma`: acordo com o OPERADOR → percentual do
// MODAL → percentual geral do admin. Um combo pode juntar modais com percentuais
// diferentes (terrestre 20%, aquático 15%), e o resultado precisa representar
// a soma das partes — por isso a média é ponderada pelo valor, não simples.
export function mediaPonderadaDoPercentual(modais, pctDoOperador, cfg) {
  if (pctDoOperador != null) return Number(pctDoOperador) || 0
  const geral = Number(cfg?.payment_split_admin_pct) || 0
  let somaValor = 0
  let somaPeso  = 0
  for (const m of modais) {
    const v   = Number(m.booking.total_amount) || 0
    const pct = m.platform_commission_pct != null ? Number(m.platform_commission_pct) : geral
    somaValor += v
    somaPeso  += v * pct
  }
  return somaValor > 0 ? somaPeso / somaValor : geral
}

// Tolerante à migração 129 ainda não rodada (ver lib/vinculoEmpresa.js): sem a
// coluna ninguém está vinculado e a cobrança segue como sempre foi.
const hasCompanyLinkedOperator = algumOperadorVinculado

async function contextoSplitOperadorUnico(bookings, chargedTotal, cfg, metodo = 'credit_card') {
  if (String(cfg?.payment_split_single_operator ?? 'false') !== 'true') return null

  const lista = (bookings || []).filter(Boolean)
  if (lista.length === 0) return null
  const ops = [...new Set(lista.map((b) => b.operator_id).filter(Boolean))]
  if (ops.length !== 1 || lista.some((b) => !b.operator_id)) return null
  const operatorId = ops[0]

  if (await hasCompanyLinkedOperator([operatorId])) return null

  const modais = await modaisDasReservas(lista)
  if (!modais) {
    console.warn('[split] modal não identificado em alguma reserva — mantendo manual')
    return null
  }
  for (const m of modais) {
    if (m.executor_operator_id && m.executor_operator_id !== operatorId) {
      console.warn('[split] modal com executor fixo no pagamento — mantendo manual')
      return null
    }
  }

  const opMp = await getOperatorMp(operatorId)
  if (!opMp) return null

  // Percentual da plataforma PONDERADO pelo valor de cada reserva. Um combo
  // pode juntar modais com percentuais diferentes (terrestre 20%, aquático
  // 15%), e um único application_fee precisa representar a soma das partes.
  // Aplicado sobre o COBRADO, não sobre a soma dos totais: cupom e acréscimo
  // de data mudam o que entrou, e a divisão tem que fechar com isso.
  const pct = mediaPonderadaDoPercentual(modais, opMp.platformPct, cfg)

  // ── A PLATAFORMA ABSORVE A TAXA DO GATEWAY ────────────────────────────────
  //
  // No split, a cobrança nasce na conta do OPERADOR, e o Mercado Pago desconta
  // a taxa dele de quem recebeu — ou seja, do operador. Cobrando a comissão
  // cheia da plataforma, a conta não fecha:
  //
  //     R$ 5,00 recebidos − R$ 4,85 (97%) − R$ 0,25 (taxa) = −R$ 0,10
  //
  // O MP recusa a venda inteira, e a mensagem fala do VALOR, não da comissão.
  //
  // A saída não é baixar a comissão: é a plataforma deixar a taxa NA CONTA do
  // operador, tirando menos para si. Em vez de `comissão = 97%`, tira
  // `97% − taxa`. O operador recebe a fatia dele LIMPA, do valor cheio, e quem
  // paga o gateway é a plataforma — que é o que o dono quer, e o que já
  // acontece hoje no modelo manual.
  //
  //     comissão da plataforma = total × (pctPlataforma − taxa%)
  //     operador recebe        = total × pctOperador, líquido
  //
  // Com R$ 5,00 a 97% e cartão a 4,98%: a plataforma tira R$ 4,60 em vez de
  // R$ 4,85, o MP tira R$ 0,25, e o operador fica com R$ 0,15 — exatamente os
  // 3%. A plataforma abriu mão de R$ 0,25, que é a taxa. Mesma conta do modelo
  // manual, onde ela também paga o gateway.
  // A conta é feita PELO ALVO, não por percentual: primeiro o que o operador
  // tem de receber limpo, depois a taxa, e a comissão é o que sobra. Derivar da
  // subtração de dois percentuais arredondados deixava o operador um centavo
  // abaixo do combinado em alguns valores — pouco, mas sistemático, e é a conta
  // que ele confere.
  const taxaMP        = Math.round(chargedTotal * taxaDoMetodo(metodo) * 100) / 100
  const liquidoOp     = Math.round(chargedTotal * ((100 - pct) / 100) * 100) / 100
  const brutoOp       = Math.round((liquidoOp + taxaMP) * 100) / 100
  const applicationFee = Math.round((chargedTotal - brutoOp) * 100) / 100

  // Comissão negativa (a taxa come a comissão inteira) ou maior que o cobrado:
  // nos dois casos o split não representa o combinado — manual.
  if (!(applicationFee > 0) || applicationFee >= chargedTotal) {
    console.warn(
      '[split] comissão de %s%% menos a taxa (R$ %s) não fecha em R$ %s — mantendo manual',
      pct, taxaMP, chargedTotal,
    )
    return null
  }
  // `collectorId` é o mp_user_id do operador — o que identifica a conta dele
  // como RECEBEDORA quando a cobrança nasce na plataforma (disbursements).
  const { data: opUser } = await supabase.from('users')
    .select('mp_user_id').eq('id', operatorId).maybeSingle()

  return {
    sellerAccessToken: opMp.token, applicationFee, operatorId,
    publicKey: opMp.publicKey, collectorId: opUser?.mp_user_id || null,
  }
}

async function getSplitContext(booking, chargedTotal, cfg, metodo = 'credit_card') {
  // Sem a 079 ligada, o comportamento antigo: split para todo operador
  // conectado, pelo percentual dele.
  if (!plataformaRecebeTudo(cfg)) {
    if (await hasCompanyLinkedOperator([booking?.operator_id])) return null
    const opMp = await getOperatorMp(booking?.operator_id)
    if (!opMp) return null
    const pct = (opMp.platformPct != null ? Number(opMp.platformPct) : Number(cfg?.payment_split_admin_pct)) || 0
    const applicationFee = Math.round(chargedTotal * (pct / 100) * 100) / 100
    return { sellerAccessToken: opMp.token, applicationFee, operatorId: booking?.operator_id, publicKey: opMp.publicKey }
  }
  return contextoSplitOperadorUnico([booking], chargedTotal, cfg, metodo)
}

// =============================================================================
// MOTOR DE PERNAS (Etapa 2, Onda A) — split nativo N-recebedores, atrás da
// flag booking_legs_engine_enabled. Escopo: só itens por veículo (privativo +
// transfer de rota) — únicos que geram booking_legs hoje.
// =============================================================================

// Soma o leg_price das pernas ACEITAS por operador. Map<operatorId, valor>.
async function getAcceptedLegRecipients(bookingId) {
  const { data: legs, error } = await supabase
    .from('booking_legs')
    .select('operator_id, leg_price')
    .eq('booking_id', bookingId)
    .eq('status_leg', 'accepted')
  if (error) throw error
  const byOperator = new Map()
  for (const l of legs || []) {
    if (!l.operator_id) continue
    byOperator.set(l.operator_id, (byOperator.get(l.operator_id) || 0) + Number(l.leg_price))
  }
  return byOperator
}

// Distribui `totalCents` (inteiro) entre N recebedores proporcionalmente a
// `weights`, somando EXATAMENTE ao total (método do maior resto). Trabalha em
// centavos inteiros para não acumular drift de float, e garante o invariante
// que o split nativo do MP exige: Σ(amounts) === transaction_amount.
function allocateCents(totalCents, weights) {
  const n = weights.length
  if (n === 0) return []
  let sum = weights.reduce((a, b) => a + b, 0)
  let w   = weights
  if (sum <= 0) { w = weights.map(() => 1); sum = n } // pesos degenerados → igual
  const raw   = w.map((x) => (totalCents * x) / sum)
  const cents = raw.map((x) => Math.floor(x))
  const rest  = totalCents - cents.reduce((a, b) => a + b, 0) // centavos a distribuir (0..n-1)
  const order = raw
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac) // maiores restos primeiro
  for (let k = 0; k < rest; k++) cents[order[k % n].i] += 1
  return cents
}

// Contexto de split "consciente de pernas": se o pedido não tem pernas (Onda B
// ainda não implementada — compartilhado/cotação) ou tem pernas mas só 1
// operador aceitou, retorna o MESMO formato de getSplitContext (caminho de
// 1 recebedor intacto, sem chamada diferente ao MP). Só quando há 2+
// operadores distintas entre as pernas aceitas é que monta o split nativo
// com `disbursements` (N recebedores em 1 pagamento).
async function getSplitContextForBooking(booking, chargedTotal, cfg) {
  if (plataformaRecebeTudo(cfg)) return null
  const byOperator = await getAcceptedLegRecipients(booking.id)

  if (byOperator.size === 0) {
    // Sem pernas aceitas registradas (pedido sem booking_legs, ou pernas sem
    // operator_id) — cai no caminho legado por bookings.operator_id.
    const legacy = await getSplitContext(booking, chargedTotal, cfg)
    return legacy ? { ...legacy, mode: 'single' } : null
  }

  if (byOperator.size === 1) {
    const [operatorId] = [...byOperator.keys()]
    const legacy = await getSplitContext({ ...booking, operator_id: operatorId }, chargedTotal, cfg)
    return legacy ? { ...legacy, mode: 'single' } : null
  }

  if (await hasCompanyLinkedOperator([...byOperator.keys()])) {
    const error = new Error('Esta reserva tem vários operadores e inclui uma empresa com repasse manual. Entre em contato com a Turiva para concluir o pagamento.')
    error.status = 422
    throw error
  }

  // N recebedores — todas os operadores precisam ter conta MP conectada
  // (pré-requisito do desenho, migration 036/OAuth). Sem token/mp_user_id de
  // alguma delas, aborta com erro claro em vez de cobrar sem repassar.
  // Particiona o TOTAL COBRADO (chargedTotal) — não a soma dos leg_price —
  // proporcionalmente ao leg_price de cada operador, em centavos inteiros e
  // somando exato ao total. Assim Σ(disbursements.amount) == transaction_amount
  // (invariante do split nativo do MP) mesmo com surcharge de data/feriado
  // embutida no total e sem drift de arredondamento entre recebedores.
  const entries    = [...byOperator.entries()]                       // [operatorId, sliceReais]
  const totalCents = Math.round(Number(chargedTotal) * 100)
  const weights    = entries.map(([, slice]) => Math.round(Number(slice) * 100))
  const shareCents = allocateCents(totalCents, weights)

  const recipients = []
  let totalApplicationFeeCents = 0
  for (let idx = 0; idx < entries.length; idx++) {
    const [operatorId] = entries[idx]
    const opMp = await getOperatorMp(operatorId)
    if (!opMp?.token) {
      throw new Error(`Operador ${operatorId} sem conta Mercado Pago conectada — split multi-operador exige todas as pernas aceitas conectadas.`)
    }
    const { data: op } = await supabase.from('users').select('mp_user_id').eq('id', operatorId).single()
    if (!op?.mp_user_id) {
      throw new Error(`Operador ${operatorId} sem mp_user_id (reconecte a conta Mercado Pago) — split multi-operador bloqueado.`)
    }
    const pct      = (opMp.platformPct != null ? Number(opMp.platformPct) : Number(cfg?.payment_split_admin_pct)) || 0
    const amtCents = shareCents[idx]
    // Comissão da plataforma sobre a fatia da perna, nunca maior que a fatia.
    const feeCents = Math.min(amtCents, Math.round(amtCents * (pct / 100)))
    totalApplicationFeeCents += feeCents
    recipients.push({
      operatorId,
      collectorId:        op.mp_user_id,
      amount:              amtCents / 100,
      applicationFee:      feeCents / 100,
      externalReference:  `${booking.id}:${operatorId}`,
    })
  }

  return { mode: 'multi', recipients, totalApplicationFee: totalApplicationFeeCents / 100 }
}

// Split do GRUPO (carrinho universal): agrega as pernas aceitas de TODAS as
// reservas do grupo por operador. Opção 2 (segura): resolve só o caminho de
// recebedor ÚNICO (1 coop) ou sem split (motor OFF/compartilhado); 2+ coops
// devolve mode:'multi' para o chamador BLOQUEAR — split multi-coop de grupo
// fica para depois de validar o split nativo do MP em staging.
async function getSplitContextForGroup(bookings, combinedTotal, cfg) {
  // Com a 079 ligada, o único split permitido é o de operador único — inclusive
  // quando o pagamento é de um COMBO aceito inteiro pelo mesmo operador: ainda
  // são dois recebedores, então funciona no cartão.
  if (plataformaRecebeTudo(cfg)) {
    const ctx = await contextoSplitOperadorUnico(bookings, combinedTotal, cfg)
    return ctx ? { ...ctx, mode: 'single' } : { mode: 'single' }
  }
  const byOperator = new Map()
  for (const b of bookings) {
    const m = await getAcceptedLegRecipients(b.id)
    for (const [op, val] of m) byOperator.set(op, (byOperator.get(op) || 0) + val)
  }
  if (byOperator.size === 0) {
    // Sem pernas (motor OFF — reserva inteira): se TODAS as reservas do grupo
    // estão com a MESMO operador (combo aceito ou venda direta por link),
    // o pagamento único cai na conta dela, como no fluxo de reserva única.
    const ops = [...new Set(bookings.map((b) => b.operator_id).filter(Boolean))]
    if (ops.length === 1 && bookings.every((b) => b.operator_id)) {
      // Reservas REAIS, não `{ operator_id }`: sem `service_id` não dá para
      // saber o modal, e sem o modal não dá para saber se há executor fixo.
      const legacy = await contextoSplitOperadorUnico(bookings, combinedTotal, cfg)
        || await getSplitContext({ operator_id: ops[0] }, combinedTotal, cfg)
      return legacy ? { ...legacy, mode: 'single' } : { mode: 'single' }
    }
    if (ops.length > 1) return { mode: 'multi' } // coops diferentes → bloqueia (Opção 2)
    return { mode: 'single' }                    // nenhuma coop definida → plataforma
  }
  if (byOperator.size === 1) {
    const [operatorId] = [...byOperator.keys()]
    const legacy = await contextoSplitOperadorUnico(
      bookings.map((b) => ({ ...b, operator_id: operatorId })), combinedTotal, cfg,
    ) || await getSplitContext({ operator_id: operatorId }, combinedTotal, cfg)
    return legacy ? { ...legacy, mode: 'single' } : { mode: 'single' }
  }
  return { mode: 'multi' }                                       // bloqueado no chamador (Opção 2)
}

// ── Cutoff de solicitação (R6) ─────────────────────────────────────────
// Passeios/transfers podem ter horário limite para reserva no MESMO dia
// (tours.booking_cutoff_time / transfers.booking_cutoff_time). Passou do
// horário → só a partir do dia seguinte. O frontend já bloqueia o calendário;
// esta é a defesa real no servidor. America/Fortaleza é UTC-3 o ano todo.
function fortalezaNowParts() {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Fortaleza',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date()).reduce((acc, x) => { acc[x.type] = x.value; return acc }, {})
  return { todayIso: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) }
}

// ── Gravação do pagamento, à prova de coluna faltando ──────────────────────
//
// O cartão é cobrado no Mercado Pago ANTES desta linha existir — não há como
// inverter a ordem, porque só a resposta do gateway traz o id da transação, a
// bandeira e as parcelas. Isso torna esta inserção o ponto mais perigoso do
// fluxo: se ela falhar, o dinheiro saiu e a plataforma não tem registro nenhum.
//
// Foi o que aconteceu. A migration 024 não tinha sido rodada, o PostgREST
// recusou o INSERT com PGRST204 ("Could not find the 'card_brand' column"), o
// request estourou — e a cobrança ficou órfã: cliente cobrado, reserva sem
// pagamento, nada no painel.
//
// Agora, quando o banco não tem uma coluna, tiramos EXATAMENTE a coluna que
// ele reclamou (o erro traz o nome) e tentamos de novo. Perder a bandeira do
// cartão é um arranhão; perder o rastro do dinheiro, não. As colunas removidas
// voltam no log, para completar a linha à mão depois de rodar a migration.
//
// Só tira coluna por causa de "coluna inexistente". Qualquer outro erro sobe
// como sempre — mascarar um CHECK ou um FK aqui seria pior que o problema.
// Erro de validação que diz ONDE, não só o quê. "String must contain at most
// 200 character(s)" sozinho, na tela do cliente e no log, não permite descobrir
// qual campo reprovou — foi exatamente o que escondeu o limite do device_id.
function mensagemDeValidacao(erro) {
  const primeiro = erro?.errors?.[0]
  if (!primeiro) return 'Dados inválidos'
  const campo = (primeiro.path || []).join('.')
  return campo ? `${campo}: ${primeiro.message}` : primeiro.message
}

const COLUNA_AUSENTE = new Set(['PGRST204', '42703'])
const nomeDaColunaNoErro = (msg = '') =>
  (msg.match(/'([^']+)' column/) || msg.match(/column "([^"]+)"/) || [])[1] || null

// ── Tentativa de pagamento e claim de aprovação ──────────────────────────────
// A regra mora em services/paymentFlow.js, testada com um banco dublê que
// simula violação de UNIQUE e a corrida entre webhook e polling. Aqui só entra
// o cliente real do Supabase e o relógio.
const reservarTentativa   = (args)      => claimTentativa(supabase, { ...args, agoraMs: Date.now() })
const reivindicarAprovacao = (paymentId) => claimAprovacao(supabase, paymentId, new Date().toISOString())

// Marca a tentativa quando a chamada ao Mercado Pago LANÇA (rede, 5xx, timeout
// do SDK). Sem esta marca, o próximo envio veria a tentativa como "em voo" e
// esperaria 90 segundos por um processo que já morreu — com o cliente parado na
// tela. Com ela, o retry retoma na hora, e retomar é seguro porque vai com a
// MESMA chave de idempotência: se o MP criou, devolve a primeira cobrança.
async function comChamadaMarcada(tentativaReservadaId, chamar) {
  try {
    return await chamar()
  } catch (err) {
    if (tentativaReservadaId) {
      try {
        // Não use .catch() direto no builder do Supabase.
        await supabase.from('payments')
          .update({ status_detail: MARCA_FALHA_MP })
          .eq('id', tentativaReservadaId)
          .is('gateway_transaction_id', null)
      } catch (e) {
        console.error('[pagamento] não deu para marcar a falha da chamada: %s', e?.message)
      }
    }
    throw err
  }
}

// A tentativa já virou cobrança no Mercado Pago. Em vez de cobrar de novo,
// pergunta o estado oficial, atualiza o que temos e responde ao app.
async function reconciliarTentativa(payment) {
  const { getMpPaymentStatus, mapRejectionKey } = await import('../services/mercadoPago.js')
  const opMp = await getOperatorMp(payment.bookings?.operator_id)
  let oficial = null
  try {
    oficial = await getMpPaymentStatus(payment.gateway_transaction_id, opMp?.token)
  } catch (e) {
    console.error('[pagamento] consulta ao MP na reconciliação falhou: %s', e?.message)
  }

  if (oficial === 'approved' || oficial?.status === 'approved') {
    await onPaymentApproved(payment)
    return { success: true, reconciliado: true, status: 'approved', payment_id: payment.id,
      booking_id: payment.booking_id, gateway_transaction_id: payment.gateway_transaction_id }
  }
  const st = typeof oficial === 'string' ? oficial : oficial?.status
  if (st === 'rejected' || st === 'cancelled') {
    await supabase.from('payments').update({ status: 'failed' }).eq('id', payment.id)
    const detalhe = typeof oficial === 'object' ? oficial?.status_detail : payment.status_detail
    // Mesma forma da resposta de recusa do /intent — o app já sabe lê-la.
    return { status: 'rejected', payment_id: payment.id, booking_id: payment.booking_id,
      booking_code: payment.bookings?.booking_code, amount: payment.amount_gross,
      error_code: detalhe || null, message_key: mapRejectionKey(detalhe) }
  }
  // Ainda indefinido: o app segue pelo /status, sem uma segunda cobrança.
  return { success: true, reconciliado: true, status: st || 'pending', payment_id: payment.id,
    booking_id: payment.booking_id, gateway_transaction_id: payment.gateway_transaction_id }
}

// Versão Pagar.me da reconciliação: a tentativa já virou pedido, então em vez de
// cobrar de novo consulta o estado real no gateway e devolve ao app o desfecho —
// aprovado, recusado ou ainda pendente. `consultarPedido` nunca lança.
async function reconciliarTentativaPagarme(payment, apiKey) {
  const { consultarPedido, estadoDoPedido } = await import('../payments/pagarmeCheckout.js')
  const pedidoId = payment.gateway_transaction_id || payment.raw_response_json?.pedido_id || null
  let estado = 'pending'
  if (pedidoId) {
    const pedido = await consultarPedido(apiKey, pedidoId)
    if (pedido) estado = estadoDoPedido(pedido)
  }
  if (estado === 'approved') {
    await onPaymentApproved(payment)
    return { success: true, reconciliado: true, status: 'approved',
      payment_id: payment.id, booking_id: payment.booking_id,
      booking_code: payment.bookings?.booking_code, amount: payment.amount_gross }
  }
  if (estado === 'failed') {
    await supabase.from('payments').update({ status: 'failed' }).eq('id', payment.id)
    return { status: 'rejected', payment_id: payment.id, booking_id: payment.booking_id,
      booking_code: payment.bookings?.booking_code, amount: payment.amount_gross,
      message_key: 'payment.rejected.generic', error_code: payment.status_detail || null }
  }
  // Indefinido: o app segue pelo /status, sem segunda cobrança.
  return { success: true, reconciliado: true, status: 'in_process',
    payment_id: payment.id, booking_id: payment.booking_id,
    booking_code: payment.bookings?.booking_code, amount: payment.amount_gross }
}

// Estados comerciais em que a reserva AINDA PODE SER PAGA.
//
// `payment_failed` anda junto com `awaiting_payment`: nos dois o dinheiro não
// entrou. Tratá-lo como estado final criou um beco sem saída — cartão recusado
// e a API respondendo 409 "esta reserva não está aguardando pagamento", sem
// nenhum caminho de volta. Recusa é convite a tentar de novo, não fim de linha.
const PODE_PAGAR = ['awaiting_payment', 'payment_failed']

// ── Qual adquirente cobra CADA método ────────────────────────────────────────
//
// PIX e cartão podem viver em adquirentes diferentes. Não é preferência de
// arquitetura: o PIX aprova no Mercado Pago e o cartão é recusado por risco lá,
// de forma sistemática — inclusive com a cobrança nascendo na conta da
// plataforma, sem split. Prender os dois à mesma chave significaria mover o PIX
// que funciona junto com o cartão que não funciona.
//
// `payment_gateway` continua sendo o padrão. As chaves por método só existem
// para quem precisa separar, e um valor vazio cai no padrão — instalação que
// nunca abriu essa tela segue exatamente como estava.
export function gatewayDoMetodo(cfg, metodo, escolhaDoCliente) {
  const padrao = cfg?.payment_gateway || 'manual'
  const especifico = ['credit_card', 'debit_card'].includes(metodo)
    ? cfg?.payment_gateway_card
    : cfg?.payment_gateway_pix
  const base = String(especifico || '').trim() || padrao

  // ── Quando o CLIENTE escolhe o adquirente ──────────────────────────────
  // Com mais de um adquirente de cartão oferecido na tela, quem escolhe é o
  // comprador — "Mercado Pago" e "cartão" viraram dois botões diferentes.
  //
  // Mas a escolha dele é um PEDIDO, não uma ordem: só vale se aquele
  // adquirente estiver de fato na lista oferecida. Sem essa validação, um
  // cliente (ou um app desatualizado) mandaria qualquer string e cobraria por
  // um caminho que o admin desligou — a mesma regra que já vale para
  // `checkout_pro`, onde quem manda é o servidor.
  if (!['credit_card', 'debit_card'].includes(metodo)) return base
  const pedido = String(escolhaDoCliente || '').trim()
  if (!pedido) return base
  return acquirersDeCartao(cfg).includes(pedido) ? pedido : base
}

// Adquirentes de cartão OFERECIDOS ao cliente, na ordem em que aparecem.
//
// `payment_card_acquirers` é uma lista ('mercado_pago,pagarme') porque o
// cartão deixou de ter um dono único: o Mercado Pago aprova quem tem conta lá
// e recusa o resto por risco; o Pagar.me atende quem não tem conta nenhuma —
// inclusive o turista estrangeiro, que não tem conta no MP nem faz PIX. Manter
// os dois cobre públicos que um só não cobre.
//
// VAZIA cai no comportamento antigo (um adquirente só, o de
// `payment_gateway_card`/`payment_gateway`): instalação que nunca abriu essa
// tela segue idêntica, e é isso que torna a mudança segura de publicar.
export const ACQUIRERS_CARTAO = ['mercado_pago', 'pagarme', 'asaas']

export function acquirersDeCartao(cfg) {
  const lista = String(cfg?.payment_card_acquirers || '')
    .split(',').map((s) => s.trim()).filter(Boolean)
    // Filtra o desconhecido em vez de confiar: um valor com erro de digitação
    // gravado no banco viraria um botão que não cobra por lugar nenhum.
    .filter((g) => ACQUIRERS_CARTAO.includes(g))
  const unicos = [...new Set(lista)]
  if (unicos.length) return unicos
  const legado = String(cfg?.payment_gateway_card || '').trim() || cfg?.payment_gateway || 'manual'
  return ACQUIRERS_CARTAO.includes(legado) ? [legado] : []
}

// A chave do Pagar.me tem campo PRÓPRIO.
//
// `payment_gateway_api_key` é a chave do gateway PADRÃO — que hoje é o Mercado
// Pago. Ler dali para chamar o Pagar.me mandaria o access token do MP no
// Authorization deles: falha de autenticação, com mensagem que não diz nada
// sobre a causa. Só serve de reserva quando o Pagar.me É o gateway padrão, aí
// aquele campo é mesmo a chave dele.
export function chaveDoPagarme(cfg) {
  return String(
    cfg?.payment_pagarme_api_key
    || process.env.PAGARME_API_KEY
    || (String(cfg?.payment_gateway || '') === 'pagarme' ? cfg?.payment_gateway_api_key : '')
    || ''
  ).trim()
}

// ── Desfecho de uma cobrança no Pagar.me ─────────────────────────────────────
//
// UM lugar só, usado pelo polling de /status e pelo webhook — pelo mesmo motivo
// que resolveStatusReserva existe no app: duas cópias da mesma regra divergem, e
// aqui divergir significa confirmar uma reserva que não foi paga, ou deixar
// paga como pendente.
//
// O ESTADO VEM DA API, nunca do corpo do evento. É a regra que já vale para o
// Mercado Pago, e ela resolve de uma vez o problema de webhook forjado: o pior
// que um POST falso consegue é nos fazer consultar o pedido de verdade.
//
// Devolve null quando NÃO FOI POSSÍVEL PERGUNTAR (sem chave, rede fora, pedido
// inexistente). Quem chama trata isso como "ainda não sei" — nunca como recusa.
async function desfechoPagarme(payment) {
  const cfg = await getPaymentSettings().catch(() => ({}))
  const apiKey = chaveDoPagarme(cfg)
  if (!apiKey) {
    console.error('[pagarme] sem API Key para consultar o pagamento %s', payment.id)
    return null
  }
  const { consultarPedido, buscarPedidoPorCodigo, estadoDoPedido } =
    await import('../payments/pagarmeCheckout.js')

  // O id do pedido fica no rastro que o /intent gravou. Faltando ele (linha
  // antiga, ou a gravação falhou depois de criar o pedido), a busca por `code`
  // — o id da reserva — é a rede de segurança: sem ela, um pagamento aprovado
  // ficaria pendente para sempre por causa de uma coluna não gravada.
  const pedidoId = payment.raw_response_json?.pedido_id
  const pedido = pedidoId
    ? await consultarPedido(apiKey, pedidoId)
    : await buscarPedidoPorCodigo(apiKey, payment.booking_id)
  if (!pedido) return null

  return { pedido, estado: estadoDoPedido(pedido) }
}

// Consulta e APLICA o desfecho. Devolve o estado aplicado, ou null se não deu
// para saber.
async function aplicarDesfechoPagarme(payment) {
  const r = await desfechoPagarme(payment)
  if (!r) return null
  const { pedido, estado } = r

  // Liga a cobrança à nossa linha, uma vez só. `.is(null)` é o que impede o
  // webhook e o polling — que rodam ao mesmo tempo — de ligarem a mesma linha
  // duas vezes e aplicarem o desfecho em dobro: dois lançamentos no razão,
  // duas comissões, dois e-mails.
  if (!payment.gateway_transaction_id && pedido?.id) {
    const { data: ligadas, error: erroLiga } = await supabase.from('payments')
      .update({ gateway_transaction_id: String(pedido.id) })
      .eq('id', payment.id).is('gateway_transaction_id', null)
      .select('id')
    if (erroLiga || !(ligadas || []).length) {
      console.warn('[pagarme] pedido %s não pôde ser ligado à linha %s (%s)',
        pedido.id, payment.id, erroLiga?.code || 'já ligada')
      return 'pending'
    }
    payment.gateway_transaction_id = String(pedido.id)
  }

  if (estado === 'approved') {
    await onPaymentApproved(payment)
    return 'approved'
  }
  if (estado === 'failed') {
    await supabase.from('payments').update({ status: 'failed' }).eq('id', payment.id)
    // Só rebaixa quem ainda estava esperando pagar. Uma recusa que chega depois
    // de outra tentativa ter passado não pode desfazer a reserva — isso já
    // aconteceu em produção, com o dinheiro debitado no cartão.
    await supabase.from('bookings')
      .update({ status_commercial: 'payment_failed', payment_status: 'failed' })
      .eq('id', payment.booking_id)
      .in('status_commercial', PODE_PAGAR)
    return 'failed'
  }
  return 'pending'
}

// ── Quem é o PRINCIPAL da cobrança ───────────────────────────────────────────
//
// Hoje só existe UM modo para cartão: 'application_fee'. A cobrança nasce na
// conta do OPERADOR, com o token dele, e a plataforma retém a comissão — o que
// significa que quem o antifraude avalia é a conta DELE.
//
// TENTAMOS o outro caminho ('disbursements': cobrança na conta da plataforma,
// que distribui a fatia do operador) justamente para tirar a conta nova do
// operador da linha de frente do risco. O Mercado Pago respondeu, em produção,
// sobre POST /v1/payments:
//
//     "The name of the following parameters is wrong : [disbursements]"
//
// O parâmetro NÃO existe nesse endpoint. Não é falta de habilitação, não é
// permissão: o campo não é aceito. Deixar a opção disponível seria oferecer uma
// configuração que quebra 100% dos pagamentos com cartão.
//
// O caminho que resta para tirar o operador do risco é NÃO dividir no ato:
// desligar `payment_split_single_operator`, cobrar tudo na conta da plataforma
// e repassar pela tela de Repasses. Sem parâmetro novo, sem API nova.
export function modoDeSplit() {
  return 'application_fee'
}

async function inserirPagamento(row, tentativaReservadaId = null) {
  let tentativa = { ...row }
  const camposPerdidos = []
  // Uma transação do gateway = UMA linha. `upsert` com onConflict roda
  // INSERT ... ON CONFLICT DO UPDATE num comando só: se a mesma transação
  // chegar duas vezes (retentativa do cliente, cobrança que o MP repetiu,
  // webhook e polling ao mesmo tempo), a segunda ATUALIZA em vez de estourar
  // a unicidade. SELECT-e-depois-INSERT não serviria: entre os dois há corrida.
  //
  // Sem id de gateway (manual, PIX sem retorno) segue INSERT: a coluna é nula
  // e nulo não conflita com nulo no Postgres — todo upsert viraria uma linha
  // nova de qualquer forma.
  const temIdDoGateway = !!row.gateway_transaction_id
  // A tentativa já reservou a linha: o resultado do Mercado Pago é gravado
  // NELA. Um insert/upsert novo competiria pela UNIQUE de payment_attempt_id.
  const gravar = (linha) => {
    if (tentativaReservadaId) {
      return supabase.from('payments').update(linha).eq('id', tentativaReservadaId).select().single()
    }
    return temIdDoGateway
      ? supabase.from('payments').upsert(linha, { onConflict: 'gateway_transaction_id' }).select().single()
      : supabase.from('payments').insert(linha).select().single()
  }

  // No máximo uma volta por campo removível — nunca um laço aberto.
  for (let i = 0; i <= Object.keys(row).length; i++) {
    const { data, error } = await gravar(tentativa)
    if (!error) return { payment: data, error: null, camposPerdidos }
    if (!COLUNA_AUSENTE.has(error.code)) return { payment: null, error, camposPerdidos }

    const coluna = nomeDaColunaNoErro(error.message)
    // Sem saber QUAL coluna, ou se ela é obrigatória para o registro fazer
    // sentido, é melhor falhar alto do que gravar uma linha capenga.
    if (!coluna || !(coluna in tentativa) || CAMPOS_ESSENCIAIS.has(coluna)) {
      return { payment: null, error, camposPerdidos }
    }
    delete tentativa[coluna]
    camposPerdidos.push(coluna)
  }
  return { payment: null, error: { message: 'não foi possível gravar o pagamento' }, camposPerdidos }
}

// Sem estes campos a linha não serve para conciliar dinheiro: é melhor o erro
// aparecer do que existir um pagamento que ninguém consegue cruzar com o extrato.
const CAMPOS_ESSENCIAIS = new Set([
  'booking_id', 'amount_gross', 'status', 'payment_method',
  'gateway_name', 'gateway_transaction_id',
])

async function checkBookingCutoff({ service_type, service_id, service_date_iso }) {
  if (!service_id || !service_date_iso) return null
  const { todayIso, minutes: nowMin } = fortalezaNowParts()
  // Só restringe o próprio dia; datas futuras estão sempre liberadas.
  if (service_date_iso !== todayIso) return null

  let cutoff = null
  if (service_type === 'tour') {
    const { data } = await supabase.from('tours')
      .select('booking_cutoff_time').eq('id', service_id).maybeSingle()
    cutoff = data?.booking_cutoff_time || null
  } else if (service_type === 'transfer') {
    // service_id é um transfer_route; o cutoff mora no transfer pai.
    const { data } = await supabase.from('transfer_routes')
      .select('transfers ( booking_cutoff_time )').eq('id', service_id).maybeSingle()
    cutoff = data?.transfers?.booking_cutoff_time || null
  }
  if (!cutoff) return null

  const cutoffMin = Number(String(cutoff).slice(0, 2)) * 60 + Number(String(cutoff).slice(3, 5))
  if (nowMin >= cutoffMin) {
    const label = `${String(cutoff).slice(0, 2)}h${String(cutoff).slice(3, 5)}`
    return `Este serviço só aceita solicitações até ${label} para o mesmo dia. Escolha a partir de amanhã.`
  }
  return null
}

// Janela de operação do serviço (migration 069): o horário escolhido precisa
// estar entre service_window_start e service_window_end. Nulo = sem restrição.
// Validado no SERVIDOR porque regra só na tela é contornável chamando a API.
async function checkServiceWindow({ service_type, service_id, service_time }) {
  if (!service_id || !service_time) return null

  let win = null
  if (service_type === 'tour') {
    const { data, error } = await supabase.from('tours')
      .select('service_window_start, service_window_end').eq('id', service_id).maybeSingle()
    if (error?.code === '42703') return null   // migration 069 pendente
    win = data
  } else if (service_type === 'transfer') {
    // service_id é um transfer_route; a janela mora no transfer pai.
    const { data, error } = await supabase.from('transfer_routes')
      .select('transfers ( service_window_start, service_window_end )').eq('id', service_id).maybeSingle()
    if (error?.code === '42703') return null
    win = data?.transfers
  }
  if (!win?.service_window_start && !win?.service_window_end) return null

  const toMin = (t) => Number(String(t).slice(0, 2)) * 60 + Number(String(t).slice(3, 5))
  const hhmm  = (t) => `${String(t).slice(0, 2)}h${String(t).slice(3, 5)}`
  const alvo  = toMin(service_time)

  if (win.service_window_start && alvo < toMin(win.service_window_start)) {
    return `Este serviço começa a partir das ${hhmm(win.service_window_start)}. Escolha um horário dentro do período de operação.`
  }
  if (win.service_window_end && alvo > toMin(win.service_window_end)) {
    return `Este serviço só opera até as ${hhmm(win.service_window_end)}. Escolha um horário dentro do período de operação.`
  }
  return null
}

// Prévia privada somente de leitura. Não usa nenhuma API do gateway.
// Exceção de um Pix privado; fechada por padrão e não passa no fluxo legado.
const pilotoPixPrivadoReal = criarRotasPixPrivadoReal({ db: supabase })
router.post('/sinal-piloto-real/notificacao', pilotoPixPrivadoReal.notificacao)
router.post('/sinal-piloto-real/:id', authenticate, pilotoPixPrivadoReal.emitir)
router.post('/sinal-piloto-real/:id/conferir', authenticate, pilotoPixPrivadoReal.conferir)
router.get('/sinal-piloto-real/:id/despacho-previa', authenticate, pilotoPixPrivadoReal.previaDespacho)
router.get('/sinal-piloto-real/:id/codigo', authenticate, pilotoPixPrivadoReal.recuperar)
router.get('/sinal-piloto-real/:id', authenticate, pilotoPixPrivadoReal.estado)

router.get('/booking/:id/sinal-piloto-privado', authenticate, criarLeituraPilotoSinalPrivado({
  ligado: (id) => process.env.TURIVA_SINAL_PILOTO_PRIVADO_LEITURA === 'true' && isPrivateOperatorFixture(id),
  consultar: async (id, ator) => {
    const {data,error}=await supabase.rpc('ler_escopo_sinal_piloto',{p_booking_id:id,p_ator_id:ator});
    if(error) throw error;
    return data;
  },
}));

// ── POST /api/payments/intent ───────────────────────────
instalarSinal(router,authenticate,supabase,async()=>{
 const cfg=await getPaymentSettings()
 return cfg.payment_gateway_env==='production'&&gatewayDoMetodo(cfg,'pix')==='mercado_pago'&&
  !!(process.env.MERCADO_PAGO_ACCESS_TOKEN||process.env.MP_ACCESS_TOKEN)&&/^[1-9][0-9]*$/.test(process.env.TURIVA_SINAL_REAL_RECEBEDOR_MP||'')
})
router.post('/intent', authenticate, bloquearCobrancaIntegral, async (req, res, next) => {
  try {
    const parsed = intentSchema.safeParse(nullToUndefined(req.body))
    if (!parsed.success) {
      return res.status(400).json({ error: mensagemDeValidacao(parsed.error) })
    }

    const {
      service_type, service_id, booking_mode,
      service_date, service_date_iso, service_time,
      people_count, region_id, vehicles = [],
      origin_text, destination_text,
      total_price, payment_method = 'pix',
      service_name, cover_image_url,
      coupon_code, existing_booking_id, order_group_id,
      card_token, installments = 1, payment_method_id, issuer_id, payer_doc, device_id,
      payment_attempt_id, payer_email, checkout_pro, card_acquirer,
      mp_public_key, billing_address,
    } = parsed.data

    const isGroup = !!order_group_id

    // R6: reserva nova (não repagamento nem grupo) respeita o cutoff do serviço.
    // Grupo já validou cutoff/antecedência na criação (cart-request).
    if (!existing_booking_id && !isGroup) {
      const cotacaoErr = await checkQuoteOnly({ service_type, service_id, agencia: MERCADO, regiao: region_id })
      if (cotacaoErr) return res.status(400).json({ error: cotacaoErr })
      const cutoffErr = await checkBookingCutoff({ service_type, service_id, service_date_iso })
      if (cutoffErr) return res.status(400).json({ error: cutoffErr })
      const windowErr = await checkServiceWindow({ service_type, service_id, service_time })
      if (windowErr) return res.status(400).json({ error: windowErr })
      // Cobrança direta (sem reserva) não passa pela agência: item dela não entra.
      await conferirCompra([parsed.data])
    }

    // ── Total autoritativo: o SERVIDOR é a fonte de verdade do valor cobrado.
    //    Reserva nova → recalcula (alta temporada/feriado). Reserva já existente
    //    (pagamento pós-aceite) → usa o total já gravado no banco. Grupo → soma
    //    dos totais já gravados das reservas do grupo (definido abaixo). ───────
    // Reserva existente e grupo recebem o total do BANCO logo abaixo (linhas
    // do `existing` / `payable`); aqui o valor inicial é descartado.
    let chargedTotal = 0
    if (!existing_booking_id && !isGroup) {
      const calc = await computeChargedTotal({ data: parsed.data, userId: req.user.id })
      if (!calc.autoritativo) {
        console.error('[payments] preço não autoritativo — cobrança recusada',
          { service_type, service_id, tem_region: !!region_id, veiculos: (parsed.data.vehicles || []).length })
        return res.status(422).json({
          error: 'Não foi possível calcular o valor desta reserva. Refaça a seleção e tente novamente.',
        })
      }
      chargedTotal = calc.total
    }

    // ── 1. Lê configurações do gateway ─────────────────
    const cfg     = await getPaymentSettings()
    // ── Gateway POR MÉTODO ───────────────────────────────────────────────
    // O PIX funciona no Mercado Pago e vai ficar lá. O cartão precisa sair:
    // nove hipóteses testadas, todas descartadas, e a recusa por risco
    // (cc_rejected_high_risk) persiste até com a cobrança nascendo na conta da
    // plataforma, sem split — comprovado pelo collector_id 1068684688.
    //
    // Uma chave só (`payment_gateway`) obrigava os dois métodos ao mesmo
    // adquirente. Agora cada um tem o seu, e `payment_gateway` segue como o
    // padrão de quem não foi configurado — nada muda para quem não mexer.
    //
    // E com MAIS DE UM adquirente de cartão oferecido, quem escolhe é o
    // cliente na tela — validado contra a lista, nunca aceito de olhos
    // fechados.
    const gateway = gatewayDoMetodo(cfg, payment_method, card_acquirer)
    console.log('[intent] método=%s gateway=%s (pedido=%s) env=%s',
      payment_method, gateway, card_acquirer || '—', cfg.payment_gateway_env)

    let booking, bookingCode, groupBookings = null

    if (isGroup) {
      // ── Carrinho universal: paga TODAS as reservas do grupo de uma vez ──
      const { data: all } = await supabase
        .from('bookings')
        .select('*')
        .eq('order_group_id', order_group_id)
        .eq('user_id', req.user.id)
      if (!all || all.length === 0) {
        return res.status(404).json({ error: 'Grupo não encontrado nesta conta.' })
      }
      if (blocksHomologationCheckout(all)) {
        return res.status(409).json({ error: 'Este grupo contém uma reserva de homologação e não pode ser cobrado.' })
      }
      // Só cobra as reservas aguardando pagamento; ignora canceladas/pagas.
      // Inclui a que teve pagamento recusado — senão o combo inteiro trava
      // depois de uma recusa num único item.
      const payable = all.filter((b) => PODE_PAGAR.includes(b.status_commercial))
      if (payable.length === 0) {
        return res.status(409).json({
          error: 'Nenhuma reserva do grupo está pronta para pagamento. Aguarde o aceite dos operadores.',
        })
      }
      // Motor de pernas ligado: cada reserva precisa ter TODAS as pernas (não
      // canceladas) aceitas antes de entrar no pagamento do grupo.
      if (await isBookingLegsEngineEnabled()) {
        for (const b of payable) {
          const { data: legs } = await supabase
            .from('booking_legs').select('status_leg').eq('booking_id', b.id)
          if (legs && legs.length > 0) {
            const relevant = legs.filter((l) => l.status_leg !== 'cancelled')
            const allAccepted = relevant.length > 0 && relevant.every((l) => l.status_leg === 'accepted')
            if (!allAccepted) {
              return res.status(409).json({
                error: `A reserva ${b.booking_code} ainda tem veículo(s) aguardando aceite. Aguarde o combo fechar ou pague por reserva.`,
              })
            }
          }
        }
      }
      groupBookings = payable
      chargedTotal  = payable.reduce((s, b) => s + Number(b.total_amount || 0), 0)
      booking       = payable[0]            // âncora (payments.booking_id é NOT NULL)
      bookingCode   = booking.booking_code
    } else if (existing_booking_id) {
      // ── Reutiliza reserva existente ────────────────────
      const { data: existing } = await supabase
        .from('bookings')
        .select('*')
        .eq('id', existing_booking_id)
        .eq('user_id', req.user.id)
        .maybeSingle()

      // Mensagens específicas: ajudam a entender o que está acontecendo.
      if (!existing) {
        return res.status(404).json({
          error: 'Reserva não encontrada nesta conta. Entre com a mesma conta que fez a reserva.',
        })
      }
      if (existing.shared_tour_agenda_only === true || blocksHomologationCheckout([existing])) {
        return res.status(409).json({ error: 'Reserva de homologação não pode ser cobrada.' })
      }
      if (!PODE_PAGAR.includes(existing.status_commercial)) {
        const s = existing.status_commercial
        const msg =
          s === 'awaiting_acceptance' ? 'Esta reserva ainda não foi aceita por um operador. Aguarde o aceite para pagar.' :
          s === 'paid'                ? 'Esta reserva já foi paga.' :
          s === 'cancelled'           ? 'Esta reserva foi cancelada.' :
          s === 'expired'             ? 'O prazo de pagamento desta reserva venceu. Faça uma nova solicitação.' :
                                        'Esta reserva não pode ser paga agora. Fale com a gente pelo WhatsApp.'
        return res.status(409).json({ error: msg })
      }
      // Data do serviço já passou (reserva vencida) → não pode mais pagar: cancela
      // na hora e avisa. Evita pagar um passeio cuja data já ficou no passado.
      if (existing.service_date && existing.service_date < hojeJeri()) {
        await supabase.from('bookings')
          .update({ status_commercial: 'cancelled', status_operational: 'cancelled' })
          .eq('id', existing.id).in('status_commercial', PODE_PAGAR)
        return res.status(409).json({ error: 'A data desta reserva já passou — ela foi cancelada. Faça uma nova solicitação.' })
      }

      booking     = existing
      bookingCode = existing.booking_code
      // Pagamento de reserva já solicitada/aceita: o valor cobrado é o do banco.
      if(!await reservarIntegral(supabase,existing,req.user.id))return res.status(409).json({error:'Esta reserva tem pagamento por sinal. Retome o Pix em Minhas Reservas.'})
      chargedTotal = Number(existing.total_amount)

      // ── Motor de pernas (Onda A) — pay-after-all na API ─────────────────
      // A trava do banco (enforce_pay_after_all_legs) já bloqueia isso a
      // nível de UPDATE de bookings; aqui é só a mensagem amigável ANTES de
      // gerar cobrança no gateway (evita criar PIX/cartão que nunca vai poder
      // confirmar a reserva).
      if (await isBookingLegsEngineEnabled()) {
        const { data: legs, error: legsErr } = await supabase
          .from('booking_legs')
          .select('status_leg')
          .eq('booking_id', booking.id)
        if (!legsErr && legs && legs.length > 0) {
          const relevant = legs.filter((l) => l.status_leg !== 'cancelled')
          const allAccepted = relevant.length > 0 && relevant.every((l) => l.status_leg === 'accepted')
          if (!allAccepted) {
            return res.status(409).json({
              error: 'Ainda há perna(s) deste pedido aguardando aceite de operador. Aguarde o combo fechar ou pague só o que já foi aceito (checkout parcial).',
            })
          }
        }
      }
    } else {
      // ── 2. Gera código da reserva ──────────────────────
      bookingCode = `GJ${Date.now().toString(36).toUpperCase().slice(-6)}`

      // ── 3. Cria a reserva ──────────────────────────────
      const { data: newBooking, error: bErr } = await supabase
        .from('bookings')
        .insert({
          booking_code:        bookingCode,
          user_id:             req.user.id,
          region_id:           region_id || null,
          service_type,
          service_id,
          booking_mode:        booking_mode || 'private',
          service_date:        service_date_iso,
          service_time:        service_time || null,
          people_count:        Number(people_count) || 1,
          origin_text:         origin_text || null,
          destination_text:    destination_text || null,
          total_amount:        chargedTotal,
          status_commercial:   'awaiting_payment',
          status_operational:  'new',
          payment_status:      'pending',
        })
        .select()
        .single()

      if (bErr) throw bErr
      booking = newBooking

      // ── 4. Insere veículos da reserva ──────────────────
      if (vehicles.length > 0) {
        await insertBookingVehicles(booking.id, vehicles)
      }
    }

    // A transfer with a managed hold may not reach ANY gateway until its
    // payment validity is guaranteed not to outlast the fleet reservation.
    // This covers both a retry of an existing booking and group checkout.
    if (existing_booking_id || isGroup) {
      const blocked = await checkTransferFleetCheckout(supabase, groupBookings || [booking], req.user.id)
      if (blocked) return res.status(blocked.status).json(blocked.body)
    }

    // ── 5. Processa pagamento conforme gateway ─────────
    let gatewayTransactionId = null
    let expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString()
    let pixCode   = null
    let qrBase64  = null

    // Campos extras preenchidos apenas em pagamentos com cartão
    let cardResult         = null // resultado completo de createCardPayment
    // Id da linha que a tentativa reservou. Quando existe, o resultado do MP é
    // gravado NELA — um insert novo competiria pela mesma UNIQUE e transformaria
    // uma cobrança bem-sucedida em erro.
    let tentativaReservadaId = null
    let cardPaymentStatus  = null // status final a reportar na response
    let cardStatusDetail   = null
    let cardInstallments   = Number(installments) || 1
    let cardInstFeeAmount  = null

    // Juros do parcelamento repassado ao cliente — só cartão de CRÉDITO em 2x+.
    // 1x, PIX e débito ficam sem acréscimo. O total cobrado passa a incluir o
    // juros (WYSIWYG: bate com o que o cliente viu no checkout). Split está
    // desligado, então o acréscimo entra no total normalmente — reavaliar a
    // divisão quando o split for ligado.
    if (payment_method === 'credit_card' && cardInstallments >= 2) {
      const { totalComJuros, tabelaDeParcelas } = await import('../services/parcelas.js')
      const r = totalComJuros(chargedTotal, cardInstallments, tabelaDeParcelas(cfg?.payment_installment_fees))
      cardInstFeeAmount = r.acrescimo
      chargedTotal      = r.total
    }
    let cardLastFour       = null
    let cardBrand          = null
    let cardHolderName     = null
    let cardGatewayFeePct  = null
    let cardThreeDs        = null // desafio 3DS do emissor (débito)
    // Fora do bloco de propósito: o `split` é calculado lá dentro, mas a linha
    // de `payments` é montada aqui fora — e é nela que o split precisa ficar
    // registrado, senão o repasse manual paga de novo o que o gateway pagou.
    let splitAplicado      = null

    if (gateway === 'test') {
      const { createPaymentIntent: testIntent } = await import('../payments/test.js')
      const d = await testIntent({ amount: chargedTotal, description: service_name || `Reserva ${bookingCode}` })
      gatewayTransactionId = d.transaction_id
      expiresAt            = d.expires_at
      pixCode              = d.pix_code
      qrBase64             = d.qr_base64
    } else if (gateway === 'mercado_pago') {
      const isCard = ['credit_card', 'debit_card'].includes(payment_method)

      // Split automático: se o operador atribuído está conectado ao Mercado
      // Pago, o pagamento cai NA conta dela e a comissão da plataforma vira
      // application_fee. Sem conexão → cai na conta da plataforma (sem split).
      // Motor de pernas (Onda A) ligado: quando o pedido tem 2+ operadores
      // com pernas aceitas, monta split nativo N-recebedores; com 1 (ou sem
      // pernas), cai no MESMO caminho de sempre (mode:'single').
      // `let`, não `const`: a checagem da chave do cartão logo abaixo pode
      // anular o split, e anular é o caminho seguro.
      let split = isGroup
        ? await getSplitContextForGroup(groupBookings, chargedTotal, cfg)
        : (await isBookingLegsEngineEnabled())
          ? await getSplitContextForBooking(booking, chargedTotal, cfg)
          : await getSplitContext(booking, chargedTotal, cfg, payment_method)
      // `mode:'multi'` é o split de N recebedores (motor de pernas), que tem
      // repasse próprio — aqui só interessa o de operador único.
      if (split?.operatorId && split.mode !== 'multi') splitAplicado = split

      // Opção 2: pagamento único de GRUPO só para recebedor único (1 coop) ou
      // sem split. Grupo multi-operador fica bloqueado até validar o split
      // nativo do MP — o cliente paga por reserva nesse caso.
      if (isGroup && split?.mode === 'multi') {
        return res.status(422).json({
          error: 'Este grupo tem operadores diferentes entre as reservas. O pagamento único multi-operador ainda não é suportado — pague cada reserva separadamente.',
        })
      }

      if (isCard) {
        // Split multi-recebedor (N operadores) via cartão ainda não
        // implementado nesta Onda — o mecanismo de `disbursements` do MP foi
        // validado aqui só para PIX. Bloqueia com mensagem clara em vez de
        // cobrar sem conseguir repassar corretamente. Ver Riscos/Objeções.
        if (split?.mode === 'multi') {
          return res.status(422).json({
            error: 'Este pedido tem operadores diferentes por perna. Pagamento com cartão para pedidos multi-operador ainda não é suportado — pague via PIX.',
          })
        }

        // ── Token do cartão x conta que vai cobrar ────────
        // O cartão é tokenizado com a chave PÚBLICA de uma aplicação e cobrado
        // com o access token de outra. Se as duas não forem a mesma, o Mercado
        // Pago recusa o token — com uma mensagem que não explica nada.
        //
        // O app só busca a chave do operador quando a reserva JÁ EXISTE. Numa
        // reserva criada e paga no mesmo passo — o link direto do operador
        // (/c/<slug>), que nasce atribuída — ele tokeniza com a chave da
        // PLATAFORMA e o split cobraria na conta do operador. Cartão recusado,
        // sem explicação, e só em produção.
        //
        // Então: cartão só é dividido quando a chave que tokenizou é a mesma do
        // operador que vai receber. Não batendo, cai no modelo manual — o
        // dinheiro fica com a plataforma e o repasse é lançado. Fail-closed: a
        // venda acontece, e o acerto se resolve depois.
        // A regra é de IGUALDADE COMPROVADA, não de diferença detectada: só
        // divide quando dá para afirmar que as duas chaves são a mesma. Se
        // faltar qualquer um dos lados — o app não informou, ou o operador está
        // conectado sem `mp_public_key` gravada — não há como verificar, e não
        // verificar é motivo suficiente para não dividir.
        // ── Checkout Pro: devolve um LINK, não uma cobrança ───────────────
        // A cobrança acontece na página do Mercado Pago. Aqui só criamos a
        // preferência e a linha em `payments` que vai receber o resultado — o
        // pagamento em si nasce lá, e chega até nós pelo webhook.
        if (checkout_pro) {
          if (!cartaoNoCheckoutPro(cfg)) {
            const e = new Error('O checkout de cartão do Mercado Pago não está ativo.')
            e.status = 409
            throw e
          }

          // ── Antes de criar QUALQUER coisa: esta reserva já foi paga? ────
          // No Bricks a proteção contra cobrança dupla era a reserva da
          // tentativa (UNIQUE de payment_attempt_id). Aqui não existe cobrança
          // nossa para reservar — o pagamento nasce lá — então a proteção tem
          // de ser esta: nunca abrir um checkout novo para uma reserva que já
          // tem pagamento aprovado, nem para uma que tem um checkout aberto
          // agora. Sem isto, cada toque no botão é uma cobrança de verdade a
          // mais, e o cliente paga duas vezes.
          const { data: jaExiste } = await supabase.from('payments')
            .select('id, status, raw_response_json, created_at, gateway_transaction_id')
            .eq('booking_id', booking.id)
            .in('status', ['approved', 'pending'])
            .order('created_at', { ascending: false })
            .limit(5)

          // Antes de decidir: alguma pendente já foi paga LÁ e nós ainda não
          // sabemos? Esta é a janela perigosa — o cliente pagou, o webhook não
          // chegou, nossa linha segue 'pending', e sem esta checagem abriríamos
          // um checkout novo para uma reserva que já tem dinheiro dentro.
          const pendentes = (jaExiste || []).filter((p) => p.status === 'pending')
          if (pendentes.length) {
            const { buscarPagamentoPorReferencia } = await import('../services/mercadoPago.js')
            // Aqui interessa SÓ aprovação: a pergunta é "já pagaram esta
            // reserva?", para não abrir um segundo checkout. Uma recusa não
            // impede nada e não deve ser atribuída a linha nenhuma — por isso
            // `desdeISO: null`, que faz a busca devolver apenas o aprovado.
            const achado = await buscarPagamentoPorReferencia(
              booking.id, split?.sellerAccessToken, undefined, { desdeISO: null })
            if (achado?.status === 'approved') {
              console.warn('[checkout-pro] reserva %s já paga no gateway (%s) — conciliando em vez de abrir checkout',
                booking.id, achado.id)
              // A linha certa é a que ainda não tem cobrança ligada; `.is(null)`
              // impede que webhook e esta chamada liguem a mesma duas vezes.
              const alvo = pendentes.find((p) => !p.gateway_transaction_id) || pendentes[0]
              const { data: ligadas } = await supabase.from('payments')
                .update({ gateway_transaction_id: String(achado.id) })
                .eq('id', alvo.id).is('gateway_transaction_id', null).select('id')
              if ((ligadas || []).length) {
                const { data: completo } = await supabase.from('payments')
                  .select('*, bookings(*)').eq('id', alvo.id).maybeSingle()
                if (completo) await onPaymentApproved(completo)
              }
              return res.json({
                success: true, status: 'approved', ja_pago: true,
                payment_id: alvo.id, booking_id: booking.id, booking_code: bookingCode,
                amount: chargedTotal,
                user_message: 'Esta reserva já está paga. Confira em Minhas Reservas.',
              })
            }
          }

          const aprovado = (jaExiste || []).find((p) => p.status === 'approved')
          if (aprovado) {
            console.warn('[checkout-pro] reserva %s já tem pagamento aprovado — nenhum checkout novo', booking.id)
            return res.json({
              success: true, status: 'approved', ja_pago: true,
              payment_id: aprovado.id, booking_id: booking.id, booking_code: bookingCode,
              amount: chargedTotal,
              user_message: 'Esta reserva já está paga. Confira em Minhas Reservas.',
            })
          }

          // Checkout aberto há pouco: devolve o MESMO link, não um novo. Duas
          // preferências para a mesma reserva são dois caminhos de pagamento
          // abertos ao mesmo tempo — e o cliente pode concluir os dois.
          const REUSO_MS = 20 * 60 * 1000
          const emAberto = (jaExiste || []).find((p) =>
            p.status === 'pending'
            && p.raw_response_json?.checkout_pro
            && p.raw_response_json?.redirect_url
            && (Date.now() - new Date(p.created_at).getTime()) < REUSO_MS)
          if (emAberto) {
            console.log('[checkout-pro] reaproveitando preferência de %s para a reserva %s',
              emAberto.id, booking.id)
            return res.json({
              success: true, status: 'redirect',
              redirect_url: emAberto.raw_response_json.redirect_url,
              preference_id: emAberto.raw_response_json.preference_id || null,
              payment_id: emAberto.id, booking_id: booking.id,
              booking_code: bookingCode, amount: chargedTotal,
            })
          }

          const { criarPreferenciaCheckoutPro } = await import('../services/mercadoPago.js')
          const usuario = await supabase.from('users')
            .select('email, full_name, phone').eq('id', req.user.id).single()

          // A linha nasce ANTES da preferência, e SEM gateway_transaction_id: o
          // id do pagamento só existe depois que o cliente paga lá. Precisa vir
          // primeiro porque o link de retorno carrega o id DELA — é assim que a
          // tela de processamento sabe o que consultar quando o cliente volta.
          // O webhook liga as duas pontas pelo external_reference (id da reserva).
          const { payment: linha, error: erroLinha } = await inserirPagamento({
            booking_id:         booking.id,
            ...(isGroup ? { order_group_id } : {}),
            gateway_name:       gateway,
            payment_method,
            payment_type:       'full',
            amount_gross:       chargedTotal,
            gateway_fee_amount: Math.round(chargedTotal * taxaDoMetodo(payment_method) * 100) / 100,
            gateway_fee_pct:    taxaDoMetodo(payment_method),
            currency:           'BRL',
            status:             'pending',
            ...(payment_attempt_id ? { payment_attempt_id } : {}),
            ...(splitAplicado ? {
              split_operator_id:     splitAplicado.operatorId,
              split_application_fee: splitAplicado.applicationFee,
            } : {}),
          })
          if (erroLinha) throw erroLinha

          // Sem esta base o cliente paga e não volta para lugar nenhum: o
          // Mercado Pago fica sem back_url e ele encalha na tela deles. O
          // webhook ainda confirma a reserva, mas o cliente não sabe disso.
          const base = String(process.env.TURISTA_URL || '').replace(/\/+$/, '')
          if (!base) console.error('[checkout-pro] TURISTA_URL não configurada — cliente ficará sem link de volta')
          const pref = await criarPreferenciaCheckoutPro({
            amount:          chargedTotal,
            description:     service_name || `Reserva ${bookingCode}`,
            externalRef:     booking.id,
            bookingId:       booking.id,
            payerEmail:      usuario.data?.email || payer_email,
            payerName:       usuario.data?.full_name,
            payerDoc:        payer_doc ? String(payer_doc).replace(/\D/g, '') : undefined,
            payerPhone:      usuario.data?.phone,
            maxInstallments: Number(cfg.payment_max_installments) || 12,
            // Restringir a quem tem conta no Mercado Pago: o comprador logado
            // aprova, o convidado é recusado por risco. LIGADO por padrão —
            // oferecer cartão a quem vai ser recusado é pior que não oferecer.
            // Configurável porque a troca não é de graça: ver a nota em
            // criarPreferenciaCheckoutPro. Só um 'false' explícito desliga.
            somenteComConta: String(cfg.payment_mp_wallet_only ?? 'true') !== 'false',
            backUrl:         base ? `${base}${raizDaLoja(req.body?.loja)}/checkout/processando?p=${linha.id}` : undefined,
            sellerAccessToken: split?.sellerAccessToken,
            applicationFee:    split?.applicationFee,
            item: {
              id: String(service_id || booking.id),
              title: service_name || `Reserva ${bookingCode}`,
              description: service_name || `Reserva ${bookingCode}`,
            },
          })

          // Guarda a preferência na linha: é o rastro que liga a nossa linha ao
          // checkout que o cliente abriu, antes de existir id de pagamento.
          // O LINK vai junto: é ele que permite devolver o mesmo checkout em vez
          // de abrir um segundo. Sem guardá-lo, o reuso acima nunca acontece.
          await supabase.from('payments')
            .update({ raw_response_json: {
              checkout_pro: true,
              preference_id: pref.preference_id,
              redirect_url:  pref.redirect_url,
            } })
            .eq('id', linha.id)

          console.log('[checkout-pro] preferência %s criada para reserva %s split=%s',
            pref.preference_id, booking.id, split ? 'sim' : 'não')

          return res.json({
            success:      true,
            status:       'redirect',
            redirect_url: pref.redirect_url,
            preference_id: pref.preference_id,
            payment_id:   linha.id,
            booking_id:   booking.id,
            booking_code: bookingCode,
            amount:       chargedTotal,
          })
        }

        // ── O token do cartão pertence à conta que vai cobrar? ────────────
        // Um token de cartão é criado com a chave PÚBLICA de uma conta e só
        // vale para o access token DAQUELA conta. Cruzar as duas faz o Mercado
        // Pago recusar — com uma mensagem genérica que não diz que o problema
        // é esse.
        //
        // O caso ao contrário do `mesmaConta` abaixo: aqui NÃO haverá split (o
        // valor cai na plataforma), mas o app tokenizou na conta do operador.
        // Acontece quando o split é desligado no admin e a tela do checkout já
        // estava aberta: ela pegou a chave do operador antes da mudança e
        // continua usando. Sem esta checagem, a cobrança sai fadada a falhar e
        // o cliente leva "recusado por segurança" por um problema de cache.
        if (!split && mp_public_key && booking?.operator_id) {
          const { data: opChave } = await supabase
            .from('users').select('mp_public_key').eq('id', booking.operator_id).maybeSingle()
          if (opChave?.mp_public_key && opChave.mp_public_key === mp_public_key) {
            console.warn('[split] token do cartão é da conta do operador, mas a cobrança sai na plataforma — reserva %s', booking.id)
            const e = new Error(
              'A tela de pagamento está desatualizada. Recarregue a página e tente de novo — ' +
              'nenhuma cobrança foi feita.',
            )
            e.status = 409
            throw e
          }
        }

        // No modo `disbursements` esta verificação não se aplica: o token é da
        // PLATAFORMA de propósito, e comparar com a chave do operador acusaria
        // um descasamento que não existe — derrubando o split logo no modo que
        // veio para consertar o problema.
        if (split) {
          const mesmaConta = !!split.publicKey && !!mp_public_key && split.publicKey === mp_public_key
          if (!mesmaConta) {
            console.warn(
              '[split] não dá para afirmar que o cartão foi tokenizado na conta do operador ' +
              '(operador=%s app=%s) — cobrando sem split, reserva %s',
              split.publicKey ? 'com chave' : 'SEM chave',
              mp_public_key ? 'informou' : 'NÃO informou',
              booking.id,
            )
            split = null
          }
        }

        // ── Reserva da TENTATIVA, antes de falar com o Mercado Pago ──────
        // A linha em `payments` nasce aqui, sem gateway_transaction_id, e o
        // UNIQUE parcial de payment_attempt_id decide quem ficou com ela. Um
        // SELECT antes do create não bastaria: duas requisições simultâneas
        // leriam "não existe" antes de qualquer uma escrever.
        const reserva = await reservarTentativa({
          attemptId:     payment_attempt_id,
          bookingId:     booking.id,
          orderGroupId:  isGroup ? order_group_id : null,
          amount:        chargedTotal,
          paymentMethod: payment_method,
          gateway,
        })

        if (reserva.modo === 'existente') {
          // Esta tentativa JÁ virou cobrança. Não se cobra de novo: consulta o
          // estado oficial e devolve o que o Mercado Pago diz.
          return res.json(await reconciliarTentativa(reserva.payment))
        }
        if (reserva.modo === 'em_voo') {
          // Outra requisição está falando com o MP agora, com esta mesma chave.
          // 202 em vez de uma segunda chamada: o app volta pelo /status.
          return res.status(202).json({
            success: true, status: 'processing',
            payment_id: reserva.paymentId, booking_id: booking.id,
            booking_code: bookingCode, amount: chargedTotal,
            user_message: 'Estamos confirmando seu pagamento. Aguarde alguns instantes.',
          })
        }
        if (reserva.modo !== 'indisponivel') tentativaReservadaId = reserva.paymentId

        // ── Cartão: sem fallback fake — erro propaga ──────
        const { createCardPayment, mapRejectionKey } = await import('../services/mercadoPago.js')
        const userInfo = await supabase.from('users').select('email, full_name, phone, created_at').eq('id', req.user.id).single()

        // Um modo só para cartão — ver modoDeSplit(): o Mercado Pago recusa
        // `disbursements` em POST /v1/payments ("The name of the following
        // parameters is wrong"). Para tirar a conta do operador do risco, o
        // caminho é desligar o split e repassar depois.
        const criarCobranca = (dados) => createCardPayment({
          ...dados,
          sellerAccessToken: split?.sellerAccessToken,
          applicationFee:    split?.applicationFee,
        })

        cardResult = await comChamadaMarcada(tentativaReservadaId, () => criarCobranca({
          amount:          chargedTotal,
          description:     service_name || `Reserva ${bookingCode}`,
          installments:    cardInstallments,
          paymentMethodId: payment_method_id,
          cardToken:       card_token,
          issuerId:        issuer_id,
          payerEmail:      userInfo.data?.email || payer_email,
          // Nome REAL do pagador. O Mercado Pago usa esses dados no antifraude;
          // nome inventado derruba a aprovação em vez de ajudar.
          payerName:       userInfo.data?.full_name,
          // O antifraude do Mercado Pago pontua o CONTEXTO da compra, não só o
          // cartão. Telefone e há quanto tempo a pessoa é cliente pesam contra
          // a leitura de "conta nova, comprador desconhecido" — que é o padrão
          // de cc_rejected_high_risk. Campo ausente é omitido, nunca inventado.
          payerPhone:            userInfo.data?.phone,
          payerRegistrationDate: userInfo.data?.created_at,
          // O QUE está sendo comprado. Sem isto a cobrança chega sem nada que
          // a explique, e compra sem contexto é lida como risco.
          item: {
            id:          String(service_id || booking.id),
            title:       service_name || `Reserva ${bookingCode}`,
            description: service_name || `Reserva ${bookingCode}`,
            quantity:    1,
            unit_price:  chargedTotal,
          },
          payerDoc:        payer_doc ? String(payer_doc).replace(/\D/g, '') : undefined,
          externalRef:     booking.id,
          // Uma chave por TENTATIVA, não por reserva: reenvio da mesma
          // tentativa (timeout, toque duplo) não cobra duas vezes, e uma
          // tentativa nova — cartão corrigido — é de fato uma cobrança nova.
          // Com a chave fixa por reserva, o MP repetia a cobrança recusada
          // anterior sem tocar no cartão novo.
          //
          // O identificador da tentativa é um HASH do token, nunca o token: a
          // chave viaja em cabeçalho e aparece em log, e credencial de
          // pagamento não deve estar em nenhum dos dois. O hash é estável para
          // a mesma tentativa e diferente para outra, que é tudo que a
          // idempotência precisa.
          // A chave é a TENTATIVA que o checkout gerou — não algo derivado do
          // token. Um token novo (o Brick gera um a cada envio) daria uma chave
          // nova, e chave nova é cobrança nova para o Mercado Pago: era assim
          // que o retry de um timeout virava a segunda cobrança.
          idempotencyKey:  payment_attempt_id,
          deviceId:        device_id || undefined,
          // O split NÃO entra aqui: quem decide entre application_fee (cobra na
          // conta do operador) e disbursements (cobra na da plataforma) é
          // `criarCobranca`, logo acima. Repetir os campos aqui faria os dois
          // caminhos parecerem iguais quando o ponto é justamente serem
          // diferentes.
          // Débito no Brasil exige autenticação do emissor. Ver mercadoPago.js.
          // 3-D Secure em CRÉDITO também, não só em débito.
          //
          // No débito é obrigatório: sem ele o Mercado Pago recusa. No crédito
          // não é exigido — mas é o mecanismo que o MP documenta para reverter
          // justamente o cc_rejected_high_risk: quando o EMISSOR autentica o
          // portador, a responsabilidade pela fraude passa para ele, e o risco
          // deixa de ser motivo para recusar.
          //
          // 'optional' (ver mercadoPago.js) é o que torna isso barato: o desafio
          // só aparece quando o emissor pede. Quem já seria aprovado não vê
          // tela nenhuma; quem seria recusado por risco ganha uma chance.
          threeDSecure:      true,
        }))

        gatewayTransactionId = cardResult.mp_id
        cardPaymentStatus    = cardResult.status
        cardStatusDetail     = cardResult.status_detail
        cardInstallments     = cardResult.installments || cardInstallments
        cardInstFeeAmount    = cardResult.installment_fee_amount
        cardLastFour         = cardResult.card_last_four
        cardBrand            = cardResult.card_brand
        cardHolderName       = cardResult.card_holder_name
        cardThreeDs          = cardResult.three_ds

        // Motivo da recusa no log do servidor. Sem isto, uma recusa só deixava
        // rastro na tela do cliente e a causa real ficava invisível para quem
        // opera. Nada sensível: id da cobrança, status e motivo do MP.
        // `cc_rejected_high_risk` costuma ser antifraude — e a causa mais comum
        // em teste é pagador e recebedor serem a MESMA pessoa (o dono da conta
        // pagando com o próprio cartão).
        console[cardPaymentStatus === 'rejected' ? 'warn' : 'log'](
          '[payments] cartão booking=%s mp_id=%s status=%s detail=%s split=%s',
          booking.id, gatewayTransactionId, cardPaymentStatus,
          cardStatusDetail || '-', split ? 'sim' : 'não',
        )
        if (!device_id) {
          console.warn('[payments] cobrança booking=%s SEM device id — o antifraude do MP ' +
            'recusa mais sem esse sinal (security.js não carregou no navegador?)', booking.id)
        }

        // Taxa real por método: cartão à vista 4.98%, débito 1.50%
        if (payment_method === 'debit_card') {
          cardGatewayFeePct = 0.0150
        } else {
          cardGatewayFeePct = 0.0498
        }
      } else {
        // ── PIX ───────────────────────────────────────────
        const { createPixPayment, createPixPaymentSplit, buildDisbursements } = await import('../services/mercadoPago.js')
        const userInfo = await supabase.from('users').select('full_name, email').eq('id', req.user.id).single()
        let pixData
        try {
          if (split?.mode === 'multi') {
            // Split nativo N-recebedores: 1 pagamento com `disbursements` — um
            // por operador com perna aceita. Ver Riscos/Objeções (a validar
            // em staging com app marketplace com Split habilitado).
            pixData = await createPixPaymentSplit({
              amount:       chargedTotal,
              description:  service_name || `Reserva ${bookingCode}`,
              payerEmail:   userInfo.data?.email || payer_email,
              payerName:    userInfo.data?.full_name,
              externalRef:  booking.id,
              disbursements: buildDisbursements(split.recipients),
            })
          } else {
            pixData = await createPixPayment({
              amount:      chargedTotal,
              description: service_name || `Reserva ${bookingCode}`,
              payerEmail:  userInfo.data?.email || payer_email,
              payerName:   userInfo.data?.full_name,
              // IMPORTANTE: para PIX não envie payerDoc/entityType/entity_type.
              // O erro do Brick "entityType only receives individual or association"
              // costuma aparecer quando o front/backend manda CPF/CNPJ/fisica/juridica
              // como entityType. PIX funciona só com email/nome do pagador.
              externalRef: booking.id,
              sellerAccessToken: split?.sellerAccessToken,
              applicationFee:    split?.applicationFee,
            })
          }
        } catch (mpErr) {
          console.error('[intent] PIX falhou:', mpErr.message)
          return res.status(422).json({
            error: `Não foi possível gerar o PIX: ${mpErr.message}. Confirme que o PIX está ativado na conta do Mercado Pago que vai receber.`,
          })
        }
        console.log('[intent] PIX: status=%s detail=%s exp=%s split=%s qr=%s',
          pixData.status, pixData.status_detail, pixData.expires_at, !!split, !!pixData.qr_base64)

        if (pixData.status === 'pending' && (pixData.pix_code || pixData.qr_base64)) {
          gatewayTransactionId = pixData.mp_id
          expiresAt            = pixData.expires_at || expiresAt
          pixCode              = pixData.pix_code
          qrBase64             = pixData.qr_base64
        } else {
          // PIX recusado ou sem QR → mostra o MOTIVO real do Mercado Pago.
          return res.status(422).json({
            error: `Não foi possível gerar o PIX (status: ${pixData.status}${pixData.status_detail ? ` · ${pixData.status_detail}` : ''}). Confirme que o PIX está ativado na conta do Mercado Pago que vai receber.`,
          })
        }
      }
    }
    // ── Cartão no Pagar.me ───────────────────────────────────────────────
    // Mesmo desenho do Checkout Pro: criamos o pedido, devolvemos um LINK, e a
    // cobrança nasce na página deles. A linha em `payments` nasce sem
    // gateway_transaction_id — o id da cobrança só existe depois — e é ligada
    // depois pelo `code` do pedido, que é o id da reserva.
    //
    // SEM SPLIT, de propósito. O split foi o que colocou a conta nova do
    // operador como recebedora principal e disparou a avaliação de risco no
    // Mercado Pago. Aqui a plataforma é a lojista e o repasse ao operador sai
    // pela tela de Repasses — que já lança sozinha quando não houve split.
    // A expressão vai inline: `isCard` só é declarado mais abaixo (com `const`,
    // portanto em zona morta aqui) e o de cima vive dentro do bloco do Mercado
    // Pago. Usá-lo aqui seria ReferenceError em produção — e `node --check` não
    // pega isso, porque a sintaxe está correta.
    if (gateway === 'pagarme' && ['credit_card', 'debit_card'].includes(payment_method)) {
      const { criarCheckoutCartao } = await import('../payments/pagarmeCheckout.js')

      // A chave ANTES de qualquer escrita. Sem ela a chamada falharia depois de
      // a linha em `payments` já existir — sobrando uma cobrança pendente que
      // nunca vai ter desfecho, e um cliente vendo erro sem entender por quê.
      const chavePagarme = chaveDoPagarme(cfg)
      if (!chavePagarme) {
        console.error('[pagarme] escolhido para a reserva %s mas não há API Key configurada', booking.id)
        const e = new Error('O pagamento com cartão está temporariamente indisponível. Use PIX, ou tente pelo Mercado Pago.')
        e.status = 503
        e.cliente = true   // texto escrito para o turista ler
        throw e
      }

      const usuario = await supabase.from('users')
        .select('email, full_name, phone').eq('id', req.user.id).single()

      const base = String(process.env.TURISTA_URL || '').replace(/\/+$/, '')
      if (!base) console.error('[pagarme] TURISTA_URL não configurada — cliente ficará sem link de volta')

      // ── Idempotência do cartão INLINE (mesma proteção do Mercado Pago) ──────
      // Reserva a tentativa ANTES de cobrar. Retry com a MESMA chave NÃO gera
      // segunda cobrança: se já virou pedido, reconcilia e devolve o estado real
      // ("já pago"); se está em voo, 202 e o app acompanha pelo /status. Só o
      // cartão inline entra aqui — o checkout hospedado segue insert direto.
      if (card_token && payment_attempt_id) {
        const reserva = await reservarTentativa({
          attemptId:     payment_attempt_id,
          bookingId:     booking.id,
          orderGroupId:  isGroup ? order_group_id : null,
          amount:        chargedTotal,
          paymentMethod: payment_method,
          gateway:       'pagarme',
        })
        if (reserva.modo === 'existente') {
          return res.json(await reconciliarTentativaPagarme(reserva.payment, chavePagarme))
        }
        if (reserva.modo === 'em_voo') {
          return res.status(202).json({
            success: true, status: 'processing',
            payment_id: reserva.paymentId, booking_id: booking.id,
            booking_code: bookingCode, amount: chargedTotal,
            user_message: 'Estamos confirmando seu pagamento. Aguarde alguns instantes.',
          })
        }
        if (reserva.modo !== 'indisponivel') tentativaReservadaId = reserva.paymentId
      }

      // A linha ANTES do pedido, pelo mesmo motivo do Checkout Pro: o link de
      // retorno carrega o id DELA, e é assim que a tela de processamento sabe
      // o que consultar quando o cliente volta. Com tentativa reservada (inline),
      // isto ATUALIZA a linha reservada em vez de inserir outra.
      const { payment: linha, error: erroLinha } = await inserirPagamento({
        booking_id:         booking.id,
        ...(isGroup ? { order_group_id } : {}),
        gateway_name:       'pagarme',
        payment_method,
        payment_type:       'full',
        amount_gross:       chargedTotal,
        gateway_fee_amount: Math.round(chargedTotal * taxaDoMetodo(payment_method) * 100) / 100,
        gateway_fee_pct:    taxaDoMetodo(payment_method),
        currency:           'BRL',
        status:             'pending',
        ...(payment_attempt_id ? { payment_attempt_id } : {}),
      }, tentativaReservadaId)
      if (erroLinha) throw erroLinha

      // Split ANTES de chamar o gateway. Quando NÃO dá para dividir (cooperativa
      // ainda não atribuída, ou sem recebedor cadastrado no gateway), a
      // plataforma cobra o valor INTEIRO na conta dela e faz o repasse à
      // cooperativa MANUALMENTE — decisão de negócio: concluir a venda vale mais
      // que recusar o cartão. Só a falta da API Key (barrada acima) impede a
      // cobrança; o resto vira cobrança sem split.
      const divisao = await splitDoPagarme(isGroup ? groupBookings : [booking], cfg)
      let splitCobranca = null
      let repasseManual = false
      if (divisao.erro) {
        repasseManual = true
        console.warn('[pagarme] sem split (%s) — cobrança inteira na plataforma, repasse manual · reserva %s',
          divisao.erro, booking.id)
      } else {
        splitCobranca = divisao.split
        console.log('[pagarme] split %s%% plataforma / %s%% operador na reserva %s',
          divisao.split[0].amount, divisao.split[1].amount, booking.id)
      }

      // ── Cartão INLINE (token) × checkout hospedado (redirect) ───────────────
      // Com um token do navegador a cobrança é DIRETA e síncrona — não depende
      // do produto "checkout" hospedado, que a conta pode não ter habilitado.
      // Sem token, segue o fluxo hospedado (redirect) de sempre, logo abaixo.
      if (card_token) {
        const { criarCobrancaCartao } = await import('../payments/pagarmeCheckout.js')
        const cobranca = await comChamadaMarcada(tentativaReservadaId, () => criarCobrancaCartao({
          apiKey:          chavePagarme,
          split:           splitCobranca,
          amount:          chargedTotal,
          description:     service_name || `Reserva ${bookingCode}`,
          bookingId:       booking.id,
          clienteNome:     usuario.data?.full_name,
          clienteEmail:    usuario.data?.email || payer_email,
          clienteDoc:      payer_doc,
          clienteTelefone: usuario.data?.phone,
          cardToken:       card_token,
          parcelas:        installments,
          billing:         billing_address,
          item: { id: service_id || booking.id, title: service_name || `Reserva ${bookingCode}` },
        }))

        // Grava o pedido na linha (pedido_id vira o gateway_transaction_id, que
        // o /status usa para consultar o desfecho no caso raro de pendência).
        await supabase.from('payments').update({
          gateway_transaction_id: cobranca.pedido_id,
          card_last_four:         cobranca.ultimos4,
          card_brand:             cobranca.bandeira,
          installments:           cobranca.parcelas,
          // Registra QUEM já foi pago pelo split — senão a tela de Repasses paga
          // o operador de NOVO (o gateway já pagou). Mesma regra do Mercado Pago.
          // null quando não houve split (repasse manual, aí o Repasses paga).
          split_operator_id:      splitCobranca ? divisao.operatorId : null,
          raw_response_json:      { pagarme: true, inline: true, pedido_id: cobranca.pedido_id, repasse_manual: repasseManual },
        }).eq('id', linha.id)

        if (cobranca.estado === 'approved') {
          // Mesma aprovação canônica do webhook/polling (idempotente): ledger,
          // notificações e promoção da reserva num lugar só.
          await onPaymentApproved({ id: linha.id, booking_id: booking.id, ...(isGroup ? { order_group_id } : {}) })
          console.log('[pagarme] cartão inline APROVADO · reserva %s pedido %s (repasse_manual=%s)',
            booking.id, cobranca.pedido_id, repasseManual)
          return res.json({
            success: true, status: 'approved',
            payment_id: linha.id, booking_id: booking.id, booking_code: bookingCode,
            amount: chargedTotal, installments: cobranca.parcelas,
            card_last_four: cobranca.ultimos4, card_brand: cobranca.bandeira,
          })
        }

        if (cobranca.estado === 'failed') {
          await supabase.from('payments')
            .update({ status: 'failed', status_detail: (cobranca.motivo || '').slice(0, 300) || null })
            .eq('id', linha.id)
          console.warn('[pagarme] cartão inline RECUSADO · reserva %s: %s', booking.id, cobranca.motivo)
          avisarAdminRecusa({ bookingId: booking.id, code: bookingCode, valor: brl(chargedTotal), motivo: 'Cartão' })
          return res.json({
            success: false, status: 'rejected',
            payment_id: linha.id, booking_id: booking.id,
            message_key: 'payment.rejected.generic',
            error_code: (cobranca.motivo || 'card_declined').slice(0, 200),
          })
        }

        // Pendente (raro em auth_and_capture): a tela de processamento consulta.
        console.log('[pagarme] cartão inline PENDENTE · reserva %s pedido %s', booking.id, cobranca.pedido_id)
        return res.json({
          success: true, status: 'in_process',
          payment_id: linha.id, booking_id: booking.id, booking_code: bookingCode, amount: chargedTotal,
        })
      }

      if (splitCobranca) {
        const { error: splitError } = await supabase.from('payments')
          .update({ split_operator_id: divisao.operatorId })
          .eq('id', linha.id)
        if (splitError) throw splitError
      }

      const checkout = await criarCheckoutCartao({
        apiKey:          chavePagarme,
        split:           splitCobranca,
        amount:          chargedTotal,
        description:     service_name || `Reserva ${bookingCode}`,
        bookingId:       booking.id,
        retornoUrl:      base ? `${base}${raizDaLoja(req.body?.loja)}/checkout/processando?p=${linha.id}` : undefined,
        clienteNome:     usuario.data?.full_name,
        clienteEmail:    usuario.data?.email || payer_email,
        clienteDoc:      payer_doc,
        clienteTelefone: usuario.data?.phone,
        maxParcelas:     Number(cfg.payment_max_installments) || 12,
        item: { id: service_id || booking.id, title: service_name || `Reserva ${bookingCode}` },
      })

      await supabase.from('payments')
        .update({ raw_response_json: { pagarme: true, pedido_id: checkout.pedido_id,
          redirect_url: checkout.redirect_url, repasse_manual: repasseManual } })
        .eq('id', linha.id)

      console.log('[pagarme] pedido %s criado para a reserva %s (repasse_manual=%s)',
        checkout.pedido_id, booking.id, repasseManual)

      return res.json({
        success: true, status: 'redirect',
        redirect_url: checkout.redirect_url,
        payment_id: linha.id, booking_id: booking.id,
        booking_code: bookingCode, amount: chargedTotal,
      })
    }

    // ── Adquirente escolhido mas sem adapter ─────────────────────────────
    // Silenciar aqui seria o pior desfecho: o pagamento seguiria como
    // 'manual', a reserva ficaria aguardando confirmação humana, e ninguém
    // saberia que o gateway configurado nunca foi chamado. O cliente acharia
    // que pagou.
    // O Pagar.me CONTINUA na lista de propósito. O adapter dele cobre cartão, e
    // o cartão já retornou lá em cima — chegar aqui com 'pagarme' significa
    // PIX apontado para ele, que não existe. Deixar passar viraria pagamento
    // manual: reserva esperando confirmação humana, cliente achando que pagou.
    if (['asaas', 'pagarme'].includes(gateway)) {
      console.error('[intent] gateway %s escolhido para %s mas o adapter não existe — reserva %s',
        gateway, payment_method, booking.id)
      const e = new Error(
        `O meio de pagamento selecionado ainda não está disponível. ` +
        `Use PIX, ou fale com o suporte.`)
      e.status = 503
      e.cliente = true   // texto escrito para o turista ler
      throw e
    }

    // Gateway efetivo: se o MP (ou outro) não devolveu transação, o pagamento
    // é apresentado como manual — então grava 'manual' para o botão de
    // simulação/confirmação funcionar coerentemente.
    const effectiveGateway = gatewayTransactionId ? gateway : 'manual'

    // ── 6. Registra pagamento ──────────────────────────
    // Status inicial difere: PIX/manual ficam 'pending'; cartão já tem status
    // definitivo (approved/rejected/in_process) neste mesmo request.
    const isCard = ['credit_card', 'debit_card'].includes(payment_method)
    // Nunca 'approved': quem promove a linha é reivindicarAprovacao(), e ele só
    // executa os efeitos se ENCONTRAR a linha ainda não aprovada. Ver
    // statusInicialDoPagamento() em services/paymentFlow.js.
    const initialPaymentStatus = isCard ? statusInicialDoPagamento(cardPaymentStatus) : 'pending'

    const paymentInsertRow = {
      booking_id:             booking.id,          // âncora do grupo (NOT NULL)
      ...(isGroup ? { order_group_id } : {}),
      gateway_name:           effectiveGateway,
      gateway_transaction_id: gatewayTransactionId,
      ...(isCard ? {
        payment_attempt_id: payment_attempt_id,
        ...(cardStatusDetail ? { status_detail: cardStatusDetail } : {}),
        ...(cardResult?.collector_id ? { collector_id: String(cardResult.collector_id) } : {}),
      } : {}),
      payment_method,
      payment_type:           'full',
      amount_gross:           chargedTotal,
      // Antes: taxa ZERO para tudo que não fosse cartão. PIX tem custo (~0,99%)
      // e lançá-lo como zero fazia o razão cair no fallback de 3,5% depois.
      gateway_fee_amount:     Math.round(chargedTotal * (cardGatewayFeePct || taxaDoMetodo(payment_method)) * 100) / 100,
      currency:               'BRL',
      status:                 initialPaymentStatus,
      expires_at:             expiresAt,
      // raw response para cartão (inclui dados completos do MP)
      ...(isCard && cardResult ? { raw_response_json: cardResult.raw } : {}),
      // colunas de cartão (nullable em PIX/manual)
      ...(isCard ? {
        installments:           cardInstallments,
        installment_fee_amount: cardInstFeeAmount,
        card_last_four:         cardLastFour,
        card_brand:             cardBrand,
        card_holder_name:       cardHolderName,
        gateway_fee_pct:        cardGatewayFeePct,
      } : {}),
      // Fora do bloco de cartão: o PIX também tem taxa, e gravá-la aqui é o que
      // impede o razão de chutar 3,5% mais tarde.
      ...(isCard ? {} : { gateway_fee_pct: taxaDoMetodo(payment_method) }),
      // Houve split? Registrar é o que impede `gerarRepasses` de lançar a
      // comissão de novo — o gateway já depositou a parte do operador nesta
      // cobrança, e o repasse manual seria pagamento em dobro (migration 087).
      ...(splitAplicado ? {
        split_operator_id:     splitAplicado.operatorId,
        split_application_fee: splitAplicado.applicationFee,
      } : {}),
    }

    const { payment, error: pErr, camposPerdidos } = await inserirPagamento(paymentInsertRow, tentativaReservadaId)
    if (pErr) {
      // A cobrança pode já existir no gateway. Nunca deixe o erro de gravação
      // virar "pagamento recusado": quem decide isso é o Mercado Pago.
      console.error('[payments] falha ao gravar pagamento booking=%s tx=%s code=%s msg=%s',
        booking.id, gatewayTransactionId || '(sem id)', pErr.code, pErr.message)
      if (gatewayTransactionId) {
        const e = new Error(
          'Não foi possível concluir a confirmação do pagamento. Estamos verificando o status da transação — ' +
          'confira em Minhas Reservas antes de tentar de novo.',
        )
        e.status = 502
        e.cliente = true   // texto escrito para o turista ler
        e.gatewayTransactionId = gatewayTransactionId
        throw e
      }
      throw pErr
    }
    if (camposPerdidos.length) {
      console.error(
        '[payments] reserva %s gravada SEM as colunas %s (migration pendente). ' +
        'Cobrança no gateway: %s. Rode as migrations e complete a linha à mão.',
        booking.id, camposPerdidos.join(', '), gatewayTransactionId || '(sem id)',
      )
    }

    // ── Pós-inserção: ação imediata para cartão ────────
    if (isCard && cardPaymentStatus === 'approved') {
      // approved: dispara onPaymentApproved dentro do mesmo request
      await onPaymentApproved(payment)
    } else if (isCard && cardPaymentStatus === 'rejected') {
      // rejected: booking permanece awaiting_payment (não altera status_commercial)
      // O status 'failed' já foi gravado em payments acima
      avisarAdminRecusa({ bookingId: booking.id, code: bookingCode, valor: brl(chargedTotal), motivo: 'Cartão' })
    }
    // in_process / pending: polling existente cuida via GET /:id/status

    const manual    = gateway === 'manual' || !gatewayTransactionId
    const test_mode = gateway === 'test'

    // ── Resposta final ─────────────────────────────────
    // Cartão rejected → HTTP 200 com status: 'rejected' (nunca 402)
    if (isCard && cardPaymentStatus === 'rejected') {
      const { mapRejectionKey } = await import('../services/mercadoPago.js')
      return res.json({
        booking_id:   booking.id,
        booking_code: bookingCode,
        payment_id:   payment.id,
        amount:       chargedTotal,
        status:       'rejected',
        error_code:   cardStatusDetail,
        message_key:  mapRejectionKey(cardStatusDetail),
      })
    }

    // Desafio 3DS pendente: o pagamento existe e está 'pending', mas só sai do
    // lugar depois que o cliente autenticar no banco dele. Precisa de um status
    // PRÓPRIO — sem ele o app via 'pending', não casava com 'approved' nem com
    // 'in_process', e caía no galho de recusa: o cliente levava "pagamento
    // recusado" num pagamento que nem tinha sido tentado ainda.
    if (isCard && cardThreeDs?.url) {
      return res.json({
        booking_id:      booking.id,
        booking_code:    bookingCode,
        payment_id:      payment.id,
        amount:          chargedTotal,
        status:          'challenge',
        challenge_url:   cardThreeDs.url,
        challenge_creq:  cardThreeDs.creq,
        payment_method,
      })
    }

    res.json({
      booking_id:   booking.id,
      booking_code: bookingCode,
      order_group_id: isGroup ? order_group_id : null,
      group_count:  isGroup ? groupBookings.length : null,
      payment_id:   payment.id,
      amount:       chargedTotal,
      expires_at:   payment.expires_at,
      status:       isCard ? (cardPaymentStatus || 'pending') : 'pending',
      // gateway-generated PIX (null when manual or card)
      pix_code:     pixCode,
      qr_base64:    qrBase64,
      test_mode,
      // campos extras de cartão (null em PIX/manual)
      installments:      isCard ? cardInstallments : null,
      card_last_four:    isCard ? cardLastFour : null,
      card_brand:        isCard ? cardBrand : null,
      // manual payment: show platform's PIX/bank info
      manual_mode:      manual,
      pix_key_type:     manual ? (cfg.payment_admin_pix_key_type || null) : null,
      pix_key:          manual ? (cfg.payment_admin_pix_key      || null) : null,
      bank_name:        manual ? (cfg.payment_admin_bank_name    || null) : null,
      bank_agency:      manual ? (cfg.payment_admin_bank_agency  || null) : null,
      bank_account:     manual ? (cfg.payment_admin_bank_account || null) : null,
      bank_account_type:manual ? (cfg.payment_admin_bank_account_type || null) : null,
    })
  } catch (err) { next(err) }
})

// ── POST /api/payments/request ─────────────────────────
// Cria a reserva SEM pagamento (fluxo solicitar → aceitar → pagar). A reserva
// nasce em 'awaiting_acceptance' e os operadores são notificadas para aceitar.
// O pagamento acontece depois, via POST /intent com existing_booking_id.
// ── POST /api/payments/validate-coupon ──────────────────
// Valida um cupom ANTES da solicitação, para o app mostrar o desconto na
// hora (Resumo e Carrinho). A aplicação autoritativa continua no servidor
// na criação da reserva — isto aqui é só feedback.
// ── GET /api/payments/diagnostico-cartao ───────────────
// Por que o cartão é recusado e o PIX não.
//
// Existe porque a recusa por risco (cc_rejected_high_risk) é a mesma mensagem
// para causas completamente diferentes: cartão do cliente, comportamento
// suspeito, OU a conta recebedora simplesmente não habilitada para cartão. Sem
// perguntar ao Mercado Pago, os três casos são indistinguíveis daqui — e a
// diferença decide se há algo a corrigir no código ou no cadastro.
//
// Compara PLATAFORMA e OPERADOR lado a lado: se o PIX aparece ativo nos dois e
// o crédito só na plataforma, a resposta está na conta do operador.
router.get('/diagnostico-cartao', authenticate, requireAdmin, async (req, res, next) => {
  try {
    const { diagnosticoDaConta } = await import('../services/mercadoPago.js')
    const { operator_id } = req.query

    const saida = { plataforma: await diagnosticoDaConta(null) }

    if (operator_id) {
      const opMp = await getOperatorMp(operator_id)
      if (!opMp?.token) {
        saida.operador = { erro: 'Operador não conectado ao Mercado Pago (sem access token).' }
      } else {
        saida.operador = await diagnosticoDaConta(opMp.token)
        saida.operador.public_key_gravada = !!opMp.publicKey
        saida.operador.split_pct = opMp.platformPct
      }
    }

    // ── O que está VALENDO agora ──────────────────────────────────────
    // Três vezes num único dia uma configuração foi alterada no admin e a
    // cobrança saiu pelo caminho antigo — sem nada na tela dizendo qual modo
    // estava ativo. O teste era feito, o resultado interpretado, e só o
    // collector_id no banco revelava depois que o modo nem tinha entrado.
    //
    // Aqui o servidor responde o que ELE está usando, lido da mesma função que
    // decide na hora de cobrar. Não é o que o admin mostra marcado: é o que
    // vale.
    const cfgAtual = await getPaymentSettings().catch(() => ({}))
    saida.configuracao = {
      onde_o_cartao_e_digitado: cartaoNoCheckoutPro(cfgAtual) ? 'checkout_pro (página do Mercado Pago)' : 'bricks (dentro do site)',
      // Com o split ligado quem cobra é o OPERADOR — e é a conta dele que o
      // antifraude avalia. Desligado, a cobrança sai na plataforma e o repasse
      // vai pela tela de Repasses. É a única alavanca que existe aqui: o
      // Mercado Pago não aceita `disbursements` em cartão.
      quem_cobra:               String(cfgAtual?.payment_split_single_operator ?? 'false') === 'true'
        ? 'operador (split no ato) — a conta DELE é a avaliada pelo antifraude'
        : 'plataforma (sem split) — repasse ao operador pela tela de Repasses',
      split_no_ato_ligado:      String(cfgAtual?.payment_split_single_operator ?? 'false') === 'true',
      // Divide o resultado de um teste em dois: recusa com o comprador LOGADO
      // é problema de conta ou de cartão; recusa como CONVIDADO com isto
      // desligado é o risco conhecido. Sem saber qual modo valia, os dois casos
      // viram "cc_rejected_high_risk" e a conclusão sai errada.
      cartao_so_com_conta_mp:   String(cfgAtual?.payment_mp_wallet_only ?? 'true') !== 'false',
      // Quais botões de cartão o checkout mostra, lido da MESMA função que
      // roteia a cobrança — e não da lista crua do banco, que pode incluir um
      // adquirente sem credencial.
      adquirentes_de_cartao:    acquirersDeCartao(cfgAtual),
      pagarme_com_chave:        !!chaveDoPagarme(cfgAtual),
    }

    // A leitura pronta, para não depender de interpretar a lista bruta.
    const op = saida.operador
    if (op?.resumo) {
      saida.conclusao = op.resumo.credito_ativo > 0
        ? 'A conta do operador aceita cartão de crédito. A recusa vem de risco ou do cartão, não de habilitação.'
        : 'A conta do operador NÃO tem cartão de crédito ativo. É isto que precisa ser resolvido no cadastro do Mercado Pago dela — nenhuma mudança de código aprova a cobrança.'
    }

    res.json(saida)
  } catch (err) { next(err) }
})

router.post('/validate-coupon', authenticate, async (req, res, next) => {
  try {
    const { coupon_code, service_type, region_id, subtotal, itens, loja } = req.body || {}
    if (!coupon_code || typeof coupon_code !== 'string') {
      return res.status(400).json({ error: 'Informe o código do cupom' })
    }
    // Dentro da loja de uma agência: é o que libera o cupom "só na loja".
    const lojaId = loja ? (await (await import('../services/lojaPedidos.js')).agenciaDaLoja(loja))?.id || null : null
    let sub = Number(subtotal) || 0, dono = null, tipo = service_type || null, servem = null, minimoSobre = null
    // Vindo os itens, o desconto sai só dos que o cupom atende — a mesma conta
    // que o pedido faz: porcentagem em cada um; valor fixo uma vez, no mais caro.
    const { data: cupom } = Array.isArray(itens) && itens.length
      ? await supabase.from('coupons').select('*').ilike('code', coupon_code.trim()).maybeSingle() : {}
    if (cupom) {
      dono = cupom.owner_operator_id || null
      servem = []
      for (const i of itens.slice(0, 30)) {
        const t = ['tour', 'transfer'].includes(i?.tipo) ? i.tipo : service_type
        if (cupomServe(cupom, await donoDoServico(t, i?.id), lojaId)) servem.push({ tipo: t, valor: Number(i.subtotal) || 0 })
      }
      if (!servem.some((i) => i.valor > 0)) return res.status(400).json({ error: motivoDaRecusa(cupom, lojaId, true) })
      const doTipo = servem.filter((i) => !cupom.applicable_service_type || cupom.applicable_service_type === i.tipo)
      if (doTipo.length) servem = doTipo
      tipo = servem[0].tipo
      const valores = servem.map((i) => i.valor)
      minimoSobre = Math.round(valores.reduce((a, v) => a + v, 0) * 100) / 100
      sub = cupom.discount_type === 'percentage' ? minimoSobre : Math.max(...valores)
    }
    let { discount, couponId } = await applyCoupon(
      coupon_code.trim(), req.user.id, region_id || null, tipo, sub, dono, { lojaId, minimoSobre },
    )
    if (cupom?.discount_type === 'percentage') discount = Math.round(servem.reduce((a, i) => a + descontoDoCupom(cupom, i.valor), 0) * 100) / 100
    const { data: c } = await supabase
      .from('coupons')
      .select('code, title, discount_type, discount_value, applicable_service_type')
      .eq('id', couponId)
      .single()
    res.json({ valid: true, discount, coupon: c })
  } catch (err) {
    if (err?.status) return res.status(err.status).json({ error: err.message })
    next(err)
  }
})

router.post('/request', authenticate, async (req, res, next) => {
  try {
    const parsed = requestSchema.safeParse(nullToUndefined(req.body))
    if (!parsed.success) {
      return res.status(400).json({ error: mensagemDeValidacao(parsed.error) })
    }

    const {
      service_type, service_id, booking_mode,
      service_date_iso, service_time, people_count,
      vehicles = [], origin_text, destination_text, partner_slug,
      pickup_latitude, pickup_longitude, pickup_place_name,
      preferred_operator_id,
    } = parsed.data

    // Antecedência mínima. Vale para PASSEIO e para TRANSLADO: a regra do
    // passeio (tours.min_advance_hours) existia no cadastro desde a 049 e não
    // era conferida em lugar nenhum — o admin preenchia e não acontecia nada.
    // Passeio sem regra própria segue sem mínimo, freado só pelo cutoff.
    if (service_date_iso) {
      await validateAdvance(service_type, service_date_iso, service_time || '00:00', { serviceId: service_id })
    }

    // Sob cotação (128): não se reserva pelo valor fixo, a não ser na loja da agência
    // que definiu o preço dela ou, no site oficial, quando alguma da cidade definiu.
    const vendeNaLoja = parsed.data.loja ? (await (await import('../services/lojaPedidos.js')).agenciaDaLoja(parsed.data.loja))?.id : null
    if(service_id&&['tour','transfer'].includes(service_type)&&parsed.data.cidade_id)await conferirLocal(supabase,service_type,service_id,parsed.data.cidade_id,vendeNaLoja);
    const cidade = await cidadeDoPedido(supabase, parsed.data, { lojaId: vendeNaLoja, paradas: agenciasParadas })
    const cotacaoErr = await checkQuoteOnly({ service_type, service_id, agencia: vendeNaLoja || (parsed.data.loja ? null : MERCADO), regiao: parsed.data.loja ? null : cidade })
    if (cotacaoErr) return res.status(400).json({ error: cotacaoErr })

    // R6: respeita o horário limite de solicitação do serviço.
    const cutoffErr = await checkBookingCutoff({ service_type, service_id, service_date_iso })
    if (cutoffErr) return res.status(400).json({ error: cutoffErr })
    const windowErr = await checkServiceWindow({ service_type, service_id, service_time })
    if (windowErr) return res.status(400).json({ error: windowErr })

    // Link direto de operador: resolve o slug no SERVIDOR. Reserva nasce
    // atribuída (operator_id) e pronta para pagar — mesmo estado que o aceite
    // produz (awaiting_payment + assigned). Slug inválido/inativo → fluxo normal.
    const { parceiroDaVenda } = await import('./partner.js')
    const compraNaLoja = parsed.data.loja ? await import('../services/lojaPedidos.js') : null
    let partner = compraNaLoja ? await compraNaLoja.agenciaDaCompra(parsed.data.loja, [{ ...parsed.data, region_id: cidade }])
      : partner_slug ? await parceiroDaVenda(partner_slug) : null
    const donos = await conferirCompra([parsed.data], partner?.id, supabase, { oficial: !compraNaLoja })
    // Serviço criado por outra agência não entra na venda pelo link: é de quem criou.
    const criador = donos.get(service_id) || null
    if (!partner && !criador) {
      await exigirAgencia(supabase, cidade, agenciasParadas)
      await exigirQuemFacaCompra([{ service_type, service_id, cidade }], agenciasParadas)
    }
    if (criador && partner && criador !== partner.id) partner = null
    const dono = partner ? null : criador, exclusivo = !!dono && donos.exclusivos.has(dono)
    await conferirDia(partner?.id || dono, service_date_iso)
    // Loja da agência: mesma regra do site oficial (a agência aceita, depois o
    // cliente paga). O pedido já nasce no nome dela, então nenhuma outra o vê.
    const pernas = (compraNaLoja || exclusivo) ? await isBookingLegsEngineEnabled() : false
    const aguardaAceite = !!compraNaLoja && !pernas
    // Quem criou o serviço tem 15 min; a preferência do cliente por um operador
    // (perfil dele) segue com a janela de 45 s, se não for venda por link.
    // No serviço da Turiva que mais de uma agência vende, os 15 min são de quem tem o
    // menor valor (das que atendem no dia). No empate, de todas elas.
    const primeiras = partner || dono ? [] : await primeirasDaFila(parsed.data, cidade)
    const prioridade = exclusivo ? null : dono || primeiras.length ? prioridadeDoDono(dono || primeiras)
      : (!partner_slug && !parsed.data.loja && preferred_operator_id)
        ? { preferred_operator_id, priority_until: new Date(Date.now() + 45_000).toISOString() }
        : null

    // Afiliado: resolve o código no servidor; autoindicação é ignorada em
    // silêncio (o cliente comprando por si não gera comissão pra si mesmo).
    const { resolveAffiliate } = await import('./affiliate.js')
    const aff = parsed.data.affiliate_code ? await resolveAffiliate(parsed.data.affiliate_code) : null
    const affiliateId = aff && aff.id !== req.user.id ? aff.id : null

    const { total: chargedTotal, couponId, discountAmount, subtotal, seasonAdditional, autoritativo, motivo } =
      await computeChargedTotal({ data: parsed.data, userId: req.user.id, cupom: { lojaId: compraNaLoja ? partner.id : null }, agencia: compraNaLoja ? partner.id : null, cidade })
    if (motivo) return res.status(400).json({ error: `${motivo}. Tire o cupom para continuar.` })
    // Sem preço calculado pelo servidor não há cobrança. Mensagem genérica:
    // o motivo interno fica no log, não na resposta.
    if (!autoritativo) {
      console.error('[payments] preço não autoritativo — cobrança recusada',
        { service_type: parsed.data.service_type, service_id: parsed.data.service_id,
          tem_region: !!parsed.data.region_id, veiculos: (parsed.data.vehicles || []).length })
      return res.status(422).json({
        error: 'Não foi possível calcular o valor desta reserva. Refaça a seleção e tente novamente.',
      })
    }
    // O maior sinal que o cliente viu: a agência que aceitar não passa dele.
    const sinal = partner ? null : await faixaDoSinal({ service_type, service_id, cidade, dono: criador, veiculos: vehicles.map((v) => v.vehicle_id) })
    const partes = partner || criador ? null : await dividirCompra(parsed.data, cidade)
    if (partes) return await responderDivisao(res, [[0, partes]], [parsed.data], req.user.id, () => cidade)

    // Local de embarque do cadastro tem prioridade sobre o que o cliente mandou. Com mais
    // de um, vale o que ele escolheu entre os cadastrados.
    const mp = service_type === 'tour' ? embarqueDoPedido(await embarquesDoPasseio(service_id), req.body) : null
    const bookingCode = `GJ${Date.now().toString(36).toUpperCase().slice(-6)}`
    const baseBooking = {
      booking_code:       bookingCode,
      user_id:            req.user.id,
      region_id:          cidade,
      service_type,
      service_id,
      booking_mode:       booking_mode || 'private',
      service_date:       service_date_iso,
      service_time:       service_time || null,
      people_count:       Number(people_count) || 1,
      origin_text:        mp?.nome || origin_text || null,
      destination_text:   destination_text || null,
      pickup_latitude:    mp ? mp.lat : (pickup_latitude ?? null),
      pickup_longitude:   mp ? mp.lon : (pickup_longitude ?? null),
      pickup_place_name:  mp?.nome || pickup_place_name || null,
      subtotal_amount:          subtotal,
      season_additional_amount: seasonAdditional,
      total_amount:       chargedTotal,
      ...(couponId ? { coupon_id: couponId, discount_amount: discountAmount } : {}),
      ...(affiliateId ? { affiliate_id: affiliateId, source_channel: 'affiliate_link' } : {}),
      ...(sinal ? { sinal_bps: Math.round(sinal.max * 100) } : {}),
      ...destinoDaReserva({ parceiro: partner, aceite: aguardaAceite, dono, exclusivo, pernas }),
      payment_status:     'pending',
    }
    if (!preferred_operator_id && !compraNaLoja && !criador) {
      Object.assign(baseBooking, await planScopedSharedTourAgendaInsert(supabase, baseBooking, vehicles))
    }
    // 24h para algum operador aceitar; depois passa só pro admin. Se a
    // migration 037 ainda não rodou (coluna ausente = 42703), reusa o insert
    // sem o campo pra não bloquear novas solicitações. A prioridade da lojinha
    // (migration 102) segue o mesmo padrão tolerante: se a coluna faltar, o
    // pedido nasce normal (sem janela) em vez de falhar.
    let { data: booking, error: bErr } = await supabase
      .from('bookings')
      .insert({
        ...baseBooking,
        ...(prioridade || {}),
        acceptance_expires_at: aguardaAceite ? null : new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      })
      .select()
      .single()
    if (bErr?.code === '42703') {
      console.warn('[payments/request] coluna ausente (037/102?) — reinserindo sem os campos extras.')
      const retry = await supabase.from('bookings').insert(baseBooking).select().single()
      booking = retry.data; bErr = retry.error
    }
    if (bErr) throw bErr
    if (primeiras.length > 1) lembrarEmpate([booking.id], primeiras)

    if (compraNaLoja) await compraNaLoja.marcarReservasDaLoja([booking], partner.id)
    if (vehicles.length > 0) {
      await insertBookingVehicles(booking.id, vehicles)
    }

    // Registra o uso do cupom (limites total/por usuário contam sobre isto)
    if (couponId) {
      await supabase.from('coupon_redemptions').insert({
        coupon_id:               couponId,
        user_id:                 req.user.id,
        booking_id:              booking.id,
        discount_applied_amount: discountAmount,
      })
    }

    const isTransfer = service_type === 'transfer'
    const rota = [origin_text, destination_text].filter(Boolean).join(' → ')

    if (baseBooking.shared_tour_agenda_only === true) {
      // Private rehearsal: the dashboard can poll its scoped test queue; do not send messages.
    } else if (aguardaAceite) {
      avisarPedidoDaLoja(partner, [booking])
    } else if (partner) {
      // Venda direta: só o operador dona do link é avisada — nada de fila.
      notifyUser({
        userId:      partner.id,
        bookingId:   booking.id,
        templateKey: 'new_booking',
        title:       'Venda direta pelo seu link 🎉',
        body:        `${isTransfer ? 'Translado' : 'Passeio'}${rota ? ` · ${rota}` : ''} para ${fmtDateBR(booking.service_date)} (${bookingCode}). O cliente já pode pagar.`,
      })
      // ...e no WhatsApp do operador também. A central do app avisava; o
      // telefone não. Fire-and-forget: WhatsApp nunca derruba a criação da venda.
      notifyOperatorDirectSale(supabase, booking, partner.id).catch((err) =>
        console.error('[whatsapp] aviso de venda direta falhou:', err.message))
    } else if (dono || primeiras.length) {
      avisarDonoDoServico(dono ? [dono] : primeiras, [booking], exclusivo, !dono)
    } else {
      // Notifica os operadores da nova solicitação (ANTES do pagamento) —
      // elas aceitam e só então o cliente paga.
      notifyOperatorsNewBooking(supabase, booking).catch((err) =>
        console.error('[whatsapp] notificação de operadores falhou:', err.message))
      notifyOperatorsAndAdmin({
        bookingId:   booking.id,
        fleetBookingId: booking.id,
        templateKey: 'new_booking',
        title:       'Nova solicitação disponível',
        body:        `${isTransfer ? 'Translado' : 'Passeio'}${rota ? ` · ${rota}` : ''} para ${fmtDateBR(booking.service_date)}. Abra para aceitar.`,
      })
    }

    res.json({
      booking_id:        booking.id,
      booking_code:      bookingCode,
      amount:            chargedTotal,
      status_commercial: booking.status_commercial,
      partner_name:      partner?.full_name || null,
    })
  } catch (err) { next(err) }
})

// ── POST /api/payments/cart-request ────────────────────
// Carrinho universal (N reservas, 1 pagamento). Cria TODAS as reservas do
// carrinho de uma vez, compartilhando o mesmo `order_group_id`. Valida cada
// item ANTES de inserir qualquer um — se um falhar, nada é criado (evita grupo
// meia-boca). O pagamento único do grupo vem depois (fase B).
router.post('/cart-request', authenticate, async (req, res, next) => {
  try {
    const body = req.body && Array.isArray(req.body.items)
      ? { ...nullToUndefined(req.body), items: req.body.items.map(nullToUndefined) }
      : req.body
    const parsed = cartRequestSchema.safeParse(body)
    if (!parsed.success) {
      return res.status(400).json({ error: mensagemDeValidacao(parsed.error) })
    }
    const { items, partner_slug, affiliate_code } = parsed.data

    // O carrinho tem um único cupom. Não aceite códigos diferentes enviados
    // diretamente à API: a compra mínima e a alocação seriam de outro cupom.
    const codigos = new Set(items.map((it) => it.coupon_code?.trim().toUpperCase()).filter(Boolean))
    if (codigos.size > 1) return res.status(400).json({ error: 'Use apenas um cupom por carrinho.' })

    // Link direto de operador: o grupo INTEIRO nasce atribuído e pronto
    // para pagar (sem fila, sem aceite) — mesmo estado do combo aceito.
    const { parceiroDaVenda } = await import('./partner.js')
    const compraNaLoja = parsed.data.loja ? await import('../services/lojaPedidos.js') : null
    const lojaId = (await compraNaLoja?.agenciaDaLoja(parsed.data.loja))?.id
    await Promise.all(items.filter(it=>it.service_id&&['tour','transfer'].includes(it.service_type)&&it.cidade_id).map(it=>conferirLocal(supabase,it.service_type,it.service_id,it.cidade_id,lojaId)));
    const cidades = new Map(await Promise.all(items.map(async (it) => [it, await cidadeDoPedido(supabase, it, { lojaId, paradas: agenciasParadas })])))
    const partner = compraNaLoja ? await compraNaLoja.agenciaDaCompra(parsed.data.loja, items.map((it) => ({ ...it, region_id: cidades.get(it) })))
      : partner_slug ? await parceiroDaVenda(partner_slug) : null
    const donos = await conferirCompra(items, partner?.id, supabase, { oficial: !compraNaLoja })
    // Para quem cada item vai. Pelo link de um operador, o serviço criado por
    // outra agência continua sendo de quem criou.
    const rumoDe = (it) => {
      const criador = donos.get(it.service_id) || null
      if (partner && (!criador || criador === partner.id)) return { parceiro: partner, dono: null, exclusivo: false }
      return { parceiro: null, dono: criador, exclusivo: !!criador && donos.exclusivos.has(criador) }
    }
    if (!partner) {
      const daFila = items.filter((it) => !donos.get(it.service_id))
      await exigirAgencia(supabase, daFila.map((it) => cidades.get(it)), agenciasParadas)
      await exigirQuemFacaCompra(daFila.map((it) => ({ service_type: it.service_type, service_id: it.service_id, cidade: cidades.get(it) })), agenciasParadas)
    }
    const dias = new Map(items.map((it) => { const r = rumoDe(it), quem = r.parceiro?.id || r.dono; return [`${quem}|${it.service_date_iso}`, [quem, it.service_date_iso]] }))
    for (const [quem, dia] of dias.values()) await conferirDia(quem, dia)
    // Serviço da Turiva que mais de uma agência vende: vai primeiro para quem tem o menor
    // valor (no empate, para todas elas).
    const lideres = new Map(partner ? [] : await Promise.all(items.map(async (it) => [it, donos.get(it.service_id) ? [] : await primeirasDaFila(it, cidades.get(it))])))
    // Loja da agência: mesma regra do site oficial (a agência aceita, depois o
    // cliente paga). O pedido já nasce no nome dela, então nenhuma outra o vê.
    const pernas = (compraNaLoja || donos.exclusivos.size) ? await isBookingLegsEngineEnabled() : false
    const aguardaAceite = !!compraNaLoja && !pernas

    // Afiliado: o grupo inteiro leva a indicação (anti-autoindicação).
    const { resolveAffiliate } = await import('./affiliate.js')
    const aff = affiliate_code ? await resolveAffiliate(affiliate_code) : null
    const affiliateId = aff && aff.id !== req.user.id ? aff.id : null

    // Cupom no carrinho: a porcentagem vale para cada serviço que ele atende; o
    // valor FIXO desconta uma vez só, no mais caro. A compra mínima olha a soma.
    // Misto: o que o cupom não atende segue sem desconto.
    const cartCouponCode = items.find((it) => it.coupon_code)?.coupon_code || null
    const cupom = { lojaId: compraNaLoja ? partner.id : null }
    let comCupom = null // null = sem cupom no banco: quem recusa é o motor de preço
    if (cartCouponCode) {
      const { data: cRow } = await supabase
        .from('coupons').select('*').ilike('code', cartCouponCode).maybeSingle()
      if (cRow) {
        comCupom = new Set(items.flatMap((it, i) => (it.coupon_code && cupomServe(cRow, donos.get(it.service_id), cupom.lojaId)
          && (!cRow.applicable_service_type || cRow.applicable_service_type === it.service_type) ? [i] : [])))
        if (!comCupom.size) return res.status(400).json({ error: `${motivoDaRecusa(cRow, cupom.lojaId, true)}. Tire o cupom para continuar.` })
        const fixo = cRow.discount_type !== 'percentage'
        if (comCupom.size > 1 && (fixo || Number(cRow.min_order_amount) > 0)) {
          const bases = await Promise.all([...comCupom].map(async (i) => [i, await computeChargedTotal({ data: { ...items[i], coupon_code: undefined }, userId: req.user.id, agencia: cupom.lojaId, cidade: cidades.get(items[i]) })]))
          if (bases.some(([, r]) => !r.autoritativo)) return res.status(422).json({ error: 'Não foi possível calcular o valor de um item. Refaça a seleção.' })
          const precos = bases.map(([i, r]) => [i, r.total])
          cupom.minimoSobre = Math.round(precos.reduce((a, [, v]) => a + v, 0) * 100) / 100
          if (fixo) comCupom = new Set([precos.reduce((a, b) => (b[1] > a[1] ? b : a))[0]])
        }
      }
    }

    // 1) Valida TODOS os itens (antecedência, cutoff, total autoritativo) antes
    //    de criar qualquer reserva. Falha → índice + motivo, nada é inserido.
    const prepared = []
    for (let i = 0; i < items.length; i++) {
      const it = items[i]
      try {
        if (it.service_date_iso) {
          await validateAdvance(it.service_type, it.service_date_iso, it.service_time || '00:00', { serviceId: it.service_id })
        }
        const cotacaoErr = await checkQuoteOnly({ service_type: it.service_type, service_id: it.service_id, agencia: cupom.lojaId || (parsed.data.loja ? null : MERCADO), regiao: cupom.lojaId ? null : cidades.get(it) })
        if (cotacaoErr) throw { status: 400, message: cotacaoErr }
        const cutoffErr = await checkBookingCutoff({
          service_type: it.service_type, service_id: it.service_id, service_date_iso: it.service_date_iso,
        })
        if (cutoffErr) throw { status: 400, message: cutoffErr }
        const windowErr = await checkServiceWindow({
          service_type: it.service_type, service_id: it.service_id, service_time: it.service_time,
        })
        if (windowErr) throw { status: 400, message: windowErr }
        const itemData = comCupom && !comCupom.has(i) ? { ...it, coupon_code: undefined } : it
        const { total: chargedTotal, couponId, discountAmount, subtotal, seasonAdditional, autoritativo, motivo } =
          await computeChargedTotal({ data: itemData, userId: req.user.id, cupom, agencia: cupom.lojaId, cidade: cidades.get(it) })
        if (motivo) throw { status: 400, message: `${motivo}. Tire o cupom para continuar.` }
        if (!autoritativo) {
          console.error('[payments] preço não autoritativo no carrinho — item recusado',
            { service_type: it.service_type, service_id: it.service_id, tem_region: !!it.region_id })
          throw { status: 422, message: 'Não foi possível calcular o valor deste item. Refaça a seleção.' }
        }
        prepared.push({ it, chargedTotal, couponId, discountAmount, subtotal, seasonAdditional })
      } catch (err) {
        return res.status(err?.status || 400).json({
          error: err?.message || 'Item inválido no carrinho', item_index: i, service_id: it.service_id,
        })
      }
    }

    const partidos = partner ? [] : (await Promise.all(items.map(async (it, i) => [i, donos.get(it.service_id) ? null : await dividirCompra(it, cidades.get(it))]))).filter(([, partes]) => partes)
    if (partidos.length) return await responderDivisao(res, partidos, items, req.user.id, (it) => cidades.get(it))

    // Serviços "não combináveis" (ex.: aéreo) saem do grupo compartilhado: cada
    // um ganha um order_group_id PRÓPRIO, para ser solicitado/cobrado à parte e
    // passar pelo split de operador único. Resolve por item via o modal
    // (categorias.modal → service_modals.is_standalone). Tolerante à coluna/linha
    // ausente: sem ela, nada é isolado (comportamento atual).
    const standaloneByIndex = await (async () => {
      try {
        const { modalDaReserva } = await import('../services/payouts.js')
        const modais = await Promise.all(prepared.map(({ it }) =>
          modalDaReserva({ service_id: it.service_id, service_type: it.service_type }).catch(() => null)))
        const slugs = [...new Set(modais.filter(Boolean))]
        if (!slugs.length) return prepared.map(() => false)
        const { data: smRows, error } = await supabase
          .from('service_modals').select('slug, is_standalone').in('slug', slugs)
        if (error) return prepared.map(() => false)   // coluna is_standalone ausente → não isola
        const flag = new Map((smRows || []).map((r) => [r.slug, r.is_standalone === true]))
        return modais.map((m) => (m ? flag.get(m) === true : false))
      } catch { return prepared.map(() => false) }
    })()

    // 2) Cria as N reservas. Itens combináveis compartilham UM order_group_id
    //    (insert em lote = atômico); cada standalone recebe o seu. booking_code
    //    único por item.
    // Local de embarque do cadastro: o passeio que tem um nasce com ele, ignorando
    // o que o cliente mandou. Com mais de um, vale o que ele escolheu entre eles.
    const locais = await embarquesDosPasseios(prepared.filter((p) => p.it.service_type === 'tour').map((p) => p.it.service_id))
    const embarques = new Map(prepared.filter((p) => p.it.service_type === 'tour').map(({ it }) => [it, embarqueDoPedido(locais.get(it.service_id), it, it.service_name)]))
    const orderGroupId = crypto.randomUUID()
    // O aceite e o pagamento são do pedido inteiro. O que cada agência criou, ou vende
    // pelo menor valor, vira um pedido próprio, para ir a ela sem prender o resto. O
    // resto também se separa quando nenhuma agência faz tudo: junto, ninguém o receberia.
    const grupos = new Map(), separado = new Map()
    const soltos = partner ? [] : prepared.filter(({ it }, i) => !standaloneByIndex[i] && !rumoDe(it).dono && !lideres.get(it)?.length).map(({ it }) => it)
    for (const [n, parte] of (await separarCarrinho(soltos, cidades)).entries()) {
      const grupo = n ? crypto.randomUUID() : orderGroupId
      for (const i of parte) separado.set(soltos[i], grupo)
    }
    const grupoDe = (it) => {
      const dono = rumoDe(it).dono || [...(lideres.get(it) || [])].sort().join()
      if (!dono) return separado.get(it) || orderGroupId
      if (!grupos.has(dono)) grupos.set(dono, crypto.randomUUID())
      return grupos.get(dono)
    }
    // O maior sinal que o cliente viu em cada item: a agência que aceitar não passa dele.
    const sinais = partner ? [] : await Promise.all(prepared.map(({ it }) => faixaDoSinal({ service_type: it.service_type, service_id: it.service_id, cidade: cidades.get(it), dono: donos.get(it.service_id) || null, veiculos: (it.vehicles || []).map((v) => v.vehicle_id) })))
    const comSinal = sinais.some(Boolean)
    const now = Date.now()
    const acceptanceExpiresAt = new Date(now + 24 * 60 * 60 * 1000).toISOString()
    const rows = prepared.map(({ it, chargedTotal, couponId, discountAmount, subtotal, seasonAdditional }, i) => ({
      booking_code:       `GJ${(now + i).toString(36).toUpperCase().slice(-6)}`,
      user_id:            req.user.id,
      order_group_id:     standaloneByIndex[i] ? crypto.randomUUID() : grupoDe(it),
      region_id:          cidades.get(it),
      service_type:       it.service_type,
      service_id:         it.service_id,
      booking_mode:       it.booking_mode || 'private',
      service_date:       it.service_date_iso,
      service_time:       it.service_time || null,
      people_count:       Number(it.people_count) || 1,
      origin_text:        embarques.get(it)?.nome || it.origin_text || null,
      destination_text:   it.destination_text || null,
      pickup_latitude:    embarques.get(it) ? embarques.get(it).lat : (it.pickup_latitude ?? null),
      pickup_longitude:   embarques.get(it) ? embarques.get(it).lon : (it.pickup_longitude ?? null),
      pickup_place_name:  embarques.get(it)?.nome || it.pickup_place_name || null,
      subtotal_amount:          subtotal,
      season_additional_amount: seasonAdditional,
      total_amount:       chargedTotal,
      // Sempre presente: a gravação é em lote, e um item com e outro sem o campo
      // gravaria nulo no que não tem desconto (o banco recusa o carrinho inteiro).
      coupon_id: couponId || null, discount_amount: couponId ? discountAmount : 0,
      ...(affiliateId ? { affiliate_id: affiliateId, source_channel: 'affiliate_link' } : {}),
      ...(comSinal ? { sinal_bps: sinais[i] ? Math.round(sinais[i].max * 100) : null } : {}),
      ...destinoDaReserva({ ...rumoDe(it), aceite: aguardaAceite, pernas }),
      payment_status:     'pending',
    }))
    // Casa cada linha ao item de origem por booking_code (a ordem do RETURNING
    // não é garantida pelo SQL — não confiar no índice do array).
    const bySrc     = new Map(rows.map((r, i) => [r.booking_code, prepared[i].it]))
    const prepByCode = new Map(rows.map((r, i) => [r.booking_code, prepared[i]]))

    // Prioridade por item: 15 min para quem criou o serviço, ou os 45 s da
    // preferência do cliente quando NÃO é venda direta por link. Fica só na 1ª tentativa; os retries (colunas ausentes)
    // usam as linhas-base, sem os campos novos.
    const priorityFor = (bookingCode) => {
      const it = prepByCode.get(bookingCode)?.it
      const { dono, exclusivo } = rumoDe(it)
      if (dono) return exclusivo ? {} : prioridadeDoDono(dono, now)
      if (lideres.get(it)?.length) return prioridadeDoDono(lideres.get(it), now)
      return (!partner && it?.preferred_operator_id)
        ? { preferred_operator_id: it.preferred_operator_id, priority_until: new Date(now + 45_000).toISOString() }
        : {}
    }
    let { data: bookings, error: bErr } = await supabase
      .from('bookings')
      .insert(rows.map((r) => ({ ...r, ...priorityFor(r.booking_code), acceptance_expires_at: aguardaAceite ? null : acceptanceExpiresAt })))
      .select()
    if (bErr?.code === '42703') {
      // Coluna nova ausente. Tenta sem acceptance_expires_at (037); se ainda
      // faltar, sem order_group_id (050) — degrada para reservas avulsas.
      const retry1 = await supabase.from('bookings').insert(rows).select()
      bookings = retry1.data; bErr = retry1.error
      if (bErr?.code === '42703') {
        console.warn('[cart-request] coluna order_group_id ausente — rodar migration 050.')
        const noGroup = rows.map(({ order_group_id, ...r }) => r)
        const retry2 = await supabase.from('bookings').insert(noGroup).select()
        bookings = retry2.data; bErr = retry2.error
      }
    }
    if (bErr) throw bErr
    for (const b of bookings) if (lideres.get(bySrc.get(b.booking_code))?.length > 1) lembrarEmpate([b.id], lideres.get(bySrc.get(b.booking_code)))

    if (compraNaLoja) await compraNaLoja.marcarReservasDaLoja(bookings, partner.id)

    // 3) Veículos + notificações por reserva (best-effort; não bloqueiam a
    //    resposta nem derrubam o grupo já criado).
    //    Os veículos do carrinho INTEIRO entram antes do primeiro aviso: só é
    //    avisado quem trabalha com todos eles.
    const porDono = new Map(), abertas = []
    for (const b of bookings) {
      const vehicles = bySrc.get(b.booking_code)?.vehicles || []
      if (vehicles.length > 0) {
        await insertBookingVehicles(b.id, vehicles).catch((err) =>
          console.error('[cart-request] veículos falharam:', err.message))
      }
    }
    for (const b of bookings) {
      const src = bySrc.get(b.booking_code)
      // Registra o uso do cupom desta reserva (limites contam sobre isto)
      const prep = prepByCode.get(b.booking_code)
      if (prep?.couponId) {
        await supabase.from('coupon_redemptions').insert({
          coupon_id:               prep.couponId,
          user_id:                 req.user.id,
          booking_id:              b.id,
          discount_applied_amount: prep.discountAmount,
        }).then(({ error }) => {
          if (error) console.error('[cart-request] redemption falhou:', error.message)
        })
      }
      const rumo = rumoDe(src)
      if (rumo.parceiro) continue // venda direta: sem fila; um aviso único abaixo
      const primeiras = rumo.dono ? [rumo.dono] : lideres.get(src) || []
      if (primeiras.length) { // quem criou, ou tem o menor valor, sabe primeiro; um aviso por pedido
        const chave = [...primeiras].sort().join()
        if (!porDono.has(chave)) porDono.set(chave, { primeiras, reservas: [], exclusivo: rumo.exclusivo, menor: !rumo.dono })
        porDono.get(chave).reservas.push(b)
        continue
      }
      abertas.push(b)
      const isTransfer = b.service_type === 'transfer'
      const rota = [b.origin_text, b.destination_text].filter(Boolean).join(' → ')
      notifyOperatorsAndAdmin({
        bookingId:   b.id,
        fleetBookingId: b.id,
        templateKey: 'new_booking',
        title:       'Nova solicitação disponível',
        body:        `${isTransfer ? 'Translado' : 'Passeio'}${rota ? ` · ${rota}` : ''} para ${fmtDateBR(b.service_date)}. Abra para aceitar.`,
      })
    }

    // Um WhatsApp por pedido, com todos os serviços dele.
    const porPedido = new Map()
    for (const b of abertas) porPedido.set(b.order_group_id, [...(porPedido.get(b.order_group_id) || []), b])
    for (const reservas of porPedido.values()) notifyOperatorsNewBooking(supabase, reservas[0], { reservas }).catch((err) =>
      console.error('[whatsapp] notificação de operadores falhou:', err.message))
    for (const { primeiras, reservas, exclusivo, menor } of porDono.values()) avisarDonoDoServico(primeiras, reservas, exclusivo, menor)
    const daVenda = partner ? bookings.filter((b) => b.operator_id === partner.id && rumoDe(bySrc.get(b.booking_code)).parceiro) : []
    if (aguardaAceite) avisarPedidoDaLoja(partner, bookings)
    else if (daVenda.length) {
      notifyUser({
        userId:      partner.id,
        bookingId:   daVenda[0].id,
        templateKey: 'new_booking',
        title:       'Venda direta pelo seu link 🎉',
        body:        `Pedido com ${daVenda.length} serviço(s) pelo seu link. O cliente já pode pagar tudo junto.`,
      })
      // WhatsApp do operador também (um aviso pelo pedido, usando o 1º serviço
      // como resumo). Fire-and-forget.
      notifyOperatorDirectSale(supabase, daVenda[0], partner.id).catch((err) =>
        console.error('[whatsapp] aviso de venda direta (carrinho) falhou:', err.message))
    }

    res.json({
      // Um carrinho pode virar mais de um pedido; a tela acompanha cada reserva.
      order_group_id: bookings[0]?.order_group_id || orderGroupId,
      partner_name:   partner?.full_name || null,
      bookings: bookings.map((b) => ({
        booking_id: b.id, booking_code: b.booking_code, order_group_id: b.order_group_id || null,
        service_id: b.service_id, amount: b.total_amount, item: prepared.indexOf(prepByCode.get(b.booking_code)),
        status_commercial: b.status_commercial,
      })),
    })
  } catch (err) { next(err) }
})

// ── POST /api/bookings/:id/checkout-accepted ───────────
// Motor de pernas (Etapa 2, Onda A) — checkout parcial (R3): cancela
// ATOMICAMENTE as pernas ainda `awaiting_acceptance` e deixa o pedido pronto
// para pagar só o que já foi aceito. Nunca há reembolso — só se cobra o que
// já está aceito (o total é recalculado para a soma das pernas aceitas).
router.post('/booking/:id/checkout-accepted', authenticate, async (req, res, next) => {
  if (isPrivateOperatorFixture(req.params.id)) return res.status(409).json({ error: 'Reserva de homologação não pode ser cobrada.' })
  try {
    if (!(await isBookingLegsEngineEnabled())) {
      return res.status(404).json({ error: 'Motor de pernas não habilitado' })
    }

    const { data: booking, error: bErr } = await supabase
      .from('bookings')
      .select('id, user_id, booking_code, status_commercial, payment_deadline_at')
      .eq('id', req.params.id)
      .maybeSingle()
    if (bErr) throw bErr
    if (!booking) return res.status(404).json({ error: 'Reserva não encontrada' })
    // Prazo de pagamento vencido → a reserva será cancelada pela varredura;
    // recusa o checkout com mensagem clara em vez de deixar pagar fora do prazo.
    if (booking.payment_deadline_at && new Date(booking.payment_deadline_at) < new Date()) {
      await sweepExpiredLegBookings().catch(() => {})
      return res.status(409).json({ error: 'Prazo de pagamento expirado — o veículo ficou indisponível. Faça uma nova solicitação.' })
    }
    // Checkout é ação do CLIENTE (R3): só o turista dono do pedido ou um admin.
    // Bloqueia operadores/coop e turistas de pedidos alheios — senão qualquer
    // operador poderia cancelar as pernas pendentes e reescrever o total de
    // uma reserva que não é dele.
    const isOwnerTourist = req.user.user_type === 'tourist' && booking.user_id === req.user.id
    const isAdmin        = req.user.user_type === 'admin'
    if (!isOwnerTourist && !isAdmin) {
      return res.status(403).json({ error: 'Sem permissão' })
    }
    if (!['awaiting_acceptance', 'awaiting_payment'].includes(booking.status_commercial)) {
      return res.status(409).json({ error: `Reserva não está aguardando aceite/pagamento (status: ${booking.status_commercial})` })
    }

    // Cancelamento atômico: só afeta pernas AINDA pendentes no momento exato
    // do UPDATE — uma coop que aceite no mesmo instante "vence" a corrida
    // porque a guarda WHERE status_leg='awaiting_acceptance' não vai mais
    // encontrar a linha dela (já virou 'accepted').
    const { data: cancelledLegs, error: cancelErr } = await supabase
      .from('booking_legs')
      .update({ status_leg: 'cancelled' })
      .eq('booking_id', booking.id)
      .eq('status_leg', 'awaiting_acceptance')
      .select('id, vehicle_name_snapshot, leg_price')
    if (cancelErr) throw cancelErr

    const { data: remainingLegs, error: legsErr } = await supabase
      .from('booking_legs')
      .select('id, status_leg, leg_price')
      .eq('booking_id', booking.id)
    if (legsErr) throw legsErr

    const accepted = (remainingLegs || []).filter((l) => l.status_leg === 'accepted')
    if (accepted.length === 0) {
      return res.status(400).json({ error: 'Nenhuma perna foi aceita ainda — não há o que pagar. Aguarde um operador aceitar.' })
    }

    const dynamicTotal = Math.round(accepted.reduce((s, l) => s + Number(l.leg_price), 0) * 100) / 100

    // Ajusta o total autoritativo do pedido para a soma do que sobrou aceito e
    // avança para awaiting_payment. A migration 043 corrigiu
    // booking_all_legs_accepted() para IGNORAR pernas canceladas, então o
    // trigger enforce_pay_after_all_legs não bloqueia mais o checkout parcial.
    // O try/catch abaixo permanece apenas como defesa (nunca devolver 500 cru).
    let advancedToPayment = booking.status_commercial === 'awaiting_payment'
    if (!advancedToPayment) {
      try {
        const { data: updRows, error: upErr } = await supabase
          .from('bookings')
          .update({ total_amount: dynamicTotal, status_commercial: 'awaiting_payment' })
          .eq('id', booking.id)
          .eq('status_commercial', 'awaiting_acceptance')
          .select('id')
        if (upErr) throw upErr
        advancedToPayment = (updRows?.length || 0) > 0
      } catch (err) {
        console.error('[checkout-accepted] avanço para awaiting_payment bloqueado (ver booking_all_legs_accepted) booking=%s err=%s',
          booking.id, err.message)
        // Ainda assim já cancelamos as pernas pendentes e recalculamos o total —
        // atualiza só o total_amount, sem trocar o status_commercial.
        await supabase.from('bookings').update({ total_amount: dynamicTotal }).eq('id', booking.id)
      }
    } else {
      // Já estava awaiting_payment (combo tinha fechado 100% antes deste
      // checkout parcial) — sincroniza o total defensivamente.
      await supabase.from('bookings').update({ total_amount: dynamicTotal }).eq('id', booking.id)
    }

    res.json({
      ok:                true,
      booking_id:        booking.id,
      booking_code:      booking.booking_code,
      cancelled_legs:    cancelledLegs || [],
      accepted_legs:     accepted.length,
      dynamic_total:     dynamicTotal,
      ready_to_pay:      advancedToPayment,
      ...(advancedToPayment ? {} : {
        warning: 'Pernas pendentes canceladas e total recalculado, mas o pedido não foi liberado para pagamento. Tente novamente; se persistir, acione o suporte.',
      }),
    })
  } catch (err) { next(err) }
})

// ── GET /api/payments/booking/:id/checkout-key ─────────
// Devolve a public_key do Mercado Pago do operador atribuído à reserva, para
// o checkout tokenizar o cartão NA conta dela (split). Sem operador conectado
// → null (o app usa a chave da plataforma, sem split).
router.get('/booking/:id/checkout-key', authenticate, async (req, res, next) => {
  try {
    const { data: booking } = await supabase
      .from('bookings')
      .select('id, user_id, operator_id')
      .eq('id', req.params.id)
      .single()
    if (!booking) return res.status(404).json({ error: 'Reserva não encontrada' })
    if (req.user.user_type === 'tourist' && booking.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Sem permissão' })
    }
    // A chave do operador SÓ pode ser usada quando a cobrança vai mesmo sair na
    // conta dele. O cartão é tokenizado com a chave pública de uma aplicação e
    // cobrado com o access token de outra — se as duas não forem a mesma, o
    // Mercado Pago recusa o token e o pagamento falha, com uma mensagem que não
    // explica nada.
    //
    // Devolver a chave "porque o operador tem uma" era exatamente esse erro:
    // desde a 079 o valor cai na plataforma por padrão, e o split de operador
    // único (087) tem condições próprias. Aqui perguntamos à MESMA função que
    // decide o split de verdade, em vez de adivinhar.
    let publicKey = null
    if (booking.operator_id) {
      const cfg = await getPaymentSettings().catch(() => ({}))
      const { data: completa } = await supabase
        .from('bookings')
        .select('id, operator_id, service_id, service_type, total_amount, order_group_id')
        .eq('id', booking.id).maybeSingle()
      const ctx = completa
        ? await getSplitContext(completa, Number(completa.total_amount) || 0, cfg)
        : null
      // No modo `disbursements` a cobrança nasce na conta da PLATAFORMA, então
      // o cartão tem de ser tokenizado com a chave pública DELA. Devolver a do
      // operador aqui geraria um token de uma conta e uma cobrança de outra —
      // recusa garantida, com mensagem que não explica nada.
      if (ctx?.sellerAccessToken) {
        const { data: op } = await supabase
          .from('users').select('mp_public_key').eq('id', booking.operator_id).maybeSingle()
        publicKey = op?.mp_public_key || null
      }
    }
    res.json({ public_key: publicKey, split: !!publicKey })
  } catch (err) { next(err) }
})

// ── GET /api/payments/:id/status ───────────────────────
// Polling: retorna status do pagamento
// Quem pode consultar/mexer nesta cobrança: o turista dono da reserva (ou de
// alguma reserva do grupo), o operador atribuído, ou admin.
//
// Esta rota NÃO é só leitura: ela aprova pagamento de teste e EXPIRA cobrança
// e reserva. Sem dono verificado, qualquer usuário autenticado podia expirar a
// cobrança pendente de outra pessoa — e ainda ler `raw_response_json`, que é a
// resposta crua do gateway.
async function podeVerPagamento(req, payment) {
  const u = req.user
  if (u.user_type === 'admin' || u.user_type === 'finance') return true
  if (u.user_type === 'operator' && payment.bookings?.operator_id === u.id) return true

  if (payment.order_group_id) {
    // Basta ser dono de uma reserva do grupo — o pagamento é do grupo inteiro.
    const { data: minha } = await supabase
      .from('bookings').select('id')
      .eq('order_group_id', payment.order_group_id)
      .eq('user_id', u.id)
      .limit(1).maybeSingle()
    if (minha) return true
  }
  if (payment.booking_id) {
    const { data: dona } = await supabase
      .from('bookings').select('id')
      .eq('id', payment.booking_id).eq('user_id', u.id)
      .maybeSingle()
    if (dona) return true
  }
  return false
}

router.get('/:id/status', authenticate, async (req, res, next) => {
  try {
    const { data: payment } = await supabase
      .from('payments')
      // `raw_response_json` entra aqui porque é onde mora o id do pedido do
      // Pagar.me — sem ele o polling não teria o que consultar.
      .select('id, status, booking_id, order_group_id, gateway_name, gateway_transaction_id, raw_response_json, created_at, expires_at, amount_gross, gateway_fee_pct, gateway_fee_amount, bookings(booking_code, status_commercial, operator_id, user_id)')
      .eq('id', req.params.id)
      .single()

    if (!payment) return res.status(404).json({ error: 'Pagamento não encontrado' })

    // 404 (e não 403) de propósito: quem não é dono não deve nem confirmar que
    // este id existe.
    if (!(await podeVerPagamento(req, payment))) {
      console.warn('[status] acesso negado ao pagamento %s por usuário %s', payment.id, req.user.id)
      return res.status(404).json({ error: 'Pagamento não encontrado' })
    }

    // Gateway de teste: aprova na primeira consulta de status
    if (payment.status === 'pending' && payment.gateway_name === 'test') {
      await onPaymentApproved(payment)
      return res.json({ status: 'approved', booking_id: payment.booking_id, booking_code: payment.bookings?.booking_code })
    }

    // Verifica se expirou
    if (payment.status === 'pending' && payment.expires_at && new Date(payment.expires_at) < new Date()) {
      await supabase.from('payments').update({ status: 'expired' }).eq('id', payment.id)
      // ATENÇÃO ao valor: o enum `status_commercial` é
      //   draft · awaiting_acceptance · awaiting_payment · paid ·
      //   payment_failed · cancelled · refunded
      // 'expired' NÃO existe nele (001:32 + 035). Gravá-lo fazia o Postgres
      // recusar o UPDATE com erro de enum — e o retorno nunca era lido, então
      // o pagamento virava 'expired' e a RESERVA ficava em 'awaiting_payment'
      // para sempre, calada. Uma trava que parecia existir e não existia.
      //
      // `payment_failed` é o estado certo: o prazo acabou, ninguém pagou, e o
      // cliente pode tentar de novo. `payments.payment_status` tem 'expired' de
      // verdade no enum dele, então ali o valor continua exato.
      const expirouReserva = { status_commercial: 'payment_failed', payment_status: 'expired' }
      const { error: erroExpiracao } = payment.order_group_id
        // Grupo: expira só as reservas ainda aguardando pagamento (não toca
        // canceladas/pagas). Evita grupo "meio-expirado".
        ? await supabase.from('bookings').update(expirouReserva)
            .eq('order_group_id', payment.order_group_id)
            .in('status_commercial', PODE_PAGAR)
        : await supabase.from('bookings').update(expirouReserva)
            .eq('id', payment.booking_id)
            .in('status_commercial', PODE_PAGAR)
      if (erroExpiracao) {
        console.error('[status] expiração da reserva %s falhou: %s',
          payment.booking_id, erroExpiracao.message)
      }
      return res.json({ status: 'expired', booking_id: payment.booking_id })
    }

    // ── Checkout Pro: a linha ainda não sabe o id da cobrança ────────────
    // Ela nasce SEM gateway_transaction_id — o pagamento é criado na página do
    // Mercado Pago. Sem esta resolução, a consulta abaixo nunca roda (ela exige
    // o id) e o cliente fica preso em "confirmando seu pagamento" para sempre,
    // dependendo só do webhook chegar.
    //
    // Aqui perguntamos ao gateway pelo external_reference, que é o id da
    // reserva, e ligamos as duas pontas. `.is(null)` garante que o webhook
    // chegando ao mesmo tempo não ligue a mesma linha duas vezes.
    if (payment.status === 'pending' && payment.gateway_name === 'mercado_pago' && !payment.gateway_transaction_id) {
      try {
        const { buscarPagamentoPorReferencia } = await import('../services/mercadoPago.js')
        const opMp = await getOperatorMp(payment.bookings?.operator_id)
        // O corte por data é o que separa ESTA tentativa das anteriores. Sem
        // ele, uma recusa de ontem é atribuída à linha de hoje — foi assim que
        // uma reserva já paga foi rebaixada.
        const achado = await buscarPagamentoPorReferencia(
          payment.booking_id, opMp?.token, undefined, { desdeISO: payment.created_at })
        if (achado?.id) {
          const { data: ligadas, error: erroLiga } = await supabase.from('payments')
            .update({ gateway_transaction_id: String(achado.id) })
            .eq('id', payment.id).is('gateway_transaction_id', null)
            .select('id')

          // Não conseguiu ligar = esta cobrança já é de outra linha (a UNIQUE
          // barrou) ou o webhook ligou primeiro. Aplicar o desfecho aqui
          // aprovaria a MESMA cobrança duas vezes — dois lançamentos no razão,
          // duas comissões, dois e-mails. Devolve 'pending' e deixa a linha
          // certa resolver.
          if (erroLiga || !(ligadas || []).length) {
            console.warn('[status] cobrança %s não pôde ser ligada à linha %s (%s)',
              achado.id, payment.id, erroLiga?.code || 'já ligada')
            return res.json({ status: 'pending', booking_id: payment.booking_id,
              booking_code: payment.bookings?.booking_code })
          }

          payment.gateway_transaction_id = String(achado.id)
          console.log('[status] pagamento %s ligado à reserva %s pelo external_reference',
            achado.id, payment.booking_id)

          if (achado.status === 'approved') {
            await onPaymentApproved(payment)
            return res.json({ status: 'approved', booking_id: payment.booking_id, booking_code: payment.bookings?.booking_code })
          }
          // Recusa: agora pode ser aplicada, porque a busca foi limitada a
          // cobranças criadas DEPOIS desta linha — não há como atribuir a ela
          // uma recusa de outra tentativa. Sem isto o cliente recusado ficava
          // preso em "confirmando seu pagamento" até a tela desistir, porque o
          // link "Voltar para <vendedor>" do Mercado Pago não traz o desfecho.
          //
          // A RESERVA só é rebaixada se ainda estiver esperando pagar; um
          // pagamento que passou depois não pode ser desfeito por isso.
          if (['rejected', 'cancelled'].includes(achado.status)) {
            await supabase.from('payments')
              .update({ status: 'failed', status_detail: achado.status_detail || null })
              .eq('id', payment.id)
            await supabase.from('bookings')
              .update({ status_commercial: 'payment_failed', payment_status: 'failed' })
              .eq('id', payment.booking_id)
              .in('status_commercial', ['awaiting_payment', 'payment_failed'])
            const { mapRejectionKey } = await import('../services/mercadoPago.js')
            return res.json({
              status: 'rejected', status_detail: achado.status_detail || null,
              message_key: mapRejectionKey(achado.status_detail),
              booking_id: payment.booking_id,
            })
          }

          console.log('[status] cobrança %s achada por referência não está aprovada (%s)',
            achado.id, achado.status)
        }
      } catch (err) {
        console.error('[status] resolução por external_reference falhou: %s', err.message)
      }
    }

    // ── Pagar.me: mesma situação do Checkout Pro ─────────────────────────
    // A linha também nasce sem id de cobrança (o cartão é digitado na página
    // deles). Sem esta consulta, a tela de processamento giraria para sempre e
    // a confirmação dependeria só do webhook chegar — que é exatamente a
    // aposta que já falhou uma vez aqui.
    if (payment.status === 'pending' && payment.gateway_name === 'pagarme') {
      try {
        const estado = await aplicarDesfechoPagarme(payment)
        if (estado === 'approved') {
          return res.json({ status: 'approved', booking_id: payment.booking_id,
            booking_code: payment.bookings?.booking_code })
        }
        if (estado === 'failed') {
          return res.json({ status: 'rejected', booking_id: payment.booking_id,
            booking_code: payment.bookings?.booking_code })
        }
      } catch (err) {
        // Não decide nada no escuro: erro aqui vira 'pending' e a próxima
        // consulta tenta de novo.
        console.error('[status] consulta ao Pagar.me falhou: %s', err.message)
      }
    }

    // Se MP ativo e pendente, consulta gateway em tempo real
    if (payment.status === 'pending' && payment.gateway_name === 'mercado_pago' && payment.gateway_transaction_id && !payment.gateway_transaction_id.startsWith('TEST-')) {
      try {
        const { getMpPaymentStatus } = await import('../services/mercadoPago.js')
        // Pagamento com split vive na conta do operador → consulta com o token dela.
        const opMp = await getOperatorMp(payment.bookings?.operator_id)
        const mpStatus = await getMpPaymentStatus(payment.gateway_transaction_id, opMp?.token)
        if (mpStatus === 'approved') {
          await onPaymentApproved(payment)
          return res.json({ status: 'approved', booking_id: payment.booking_id, booking_code: payment.bookings?.booking_code })
        }
      } catch { /* ignora erros de rede no polling */ }
    }

    res.json({
      status:       payment.status,
      booking_id:   payment.booking_id,
      booking_code: payment.bookings?.booking_code,
    })
  } catch (err) { next(err) }
})

// ── Verificação de assinatura do Mercado Pago ─────────
// Header x-signature: "ts=...,v1=<hmac>". Manifest:
//   id:[data.id];request-id:[x-request-id];ts:[ts];
// Em desenvolvimento, aceita sem secret pra facilitar testes locais. Em
// produção, BLOQUEIA quando secret ausente — sem isso, qualquer um poderia
// mandar um POST /webhook forjado aprovando pagamentos.
async function verifyMpSignature(req, event) {
  // Duas fontes, e a ordem importa: a variável de ambiente do Render é a
  // canônica; o campo "Webhook Secret" do painel entra como reserva.
  //
  // Sem essa reserva havia uma armadilha cara: o admin TEM o campo, diz que
  // "as chaves são armazenadas no banco", e a API nunca lia esse valor —
  // preenchê-lo não fazia nada. Em produção, sem a env var, o webhook rejeita
  // TODOS os eventos: pagamento aprovado no Mercado Pago e reserva que não
  // confirma sozinha, em silêncio.
  let secret = process.env.MERCADO_PAGO_WEBHOOK_SECRET
  if (!secret) {
    try {
      const cfg = await getPaymentSettings()
      secret = cfg?.payment_gateway_webhook_secret || null
      if (secret) console.warn('[webhook] usando o secret do painel (MERCADO_PAGO_WEBHOOK_SECRET ausente)')
    } catch (e) {
      console.error('[webhook] falha ao ler o secret do painel:', e.message)
    }
  }
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      console.error('[webhook] MERCADO_PAGO_WEBHOOK_SECRET ausente em produção — REJEITANDO evento')
      return false
    }
    console.warn('[webhook] MERCADO_PAGO_WEBHOOK_SECRET ausente — assinatura NÃO verificada (dev)')
    return true
  }
  const sig = req.headers['x-signature']
  if (!sig) { console.warn('[webhook] sem header x-signature'); return false }

  const parts = Object.fromEntries(
    sig.split(',').map((p) => p.trim().split('=').map((s) => s.trim()))
  )
  if (!parts.ts || !parts.v1) { console.warn('[webhook] x-signature malformado:', sig); return false }

  const requestId = req.headers['x-request-id'] || ''

  // O data.id usado no manifesto pode vir da query (?data.id=...) ou do corpo,
  // e o simulador às vezes difere do id do topo. Testa todos os candidatos.
  const candidates = [...new Set(
    [req.query['data.id'], event?.data?.id, event?.id]
      .filter((v) => v !== undefined && v !== null)
      .map((v) => String(v).toLowerCase())
  )]

  for (const id of candidates) {
    const manifest = `id:${id};request-id:${requestId};ts:${parts.ts};`
    const expected = crypto.createHmac('sha256', secret).update(manifest).digest('hex')
    try {
      if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1))) return true
    } catch { /* tamanhos diferentes — tenta próximo candidato */ }
  }

  console.warn('[webhook] assinatura não confere — ts=%s req-id=%s candidatos=%j v1=%s',
    parts.ts, requestId, candidates, parts.v1)
  return false
}

// ── POST /api/payments/webhook ─────────────────────────
// Recebe eventos do Mercado Pago.
// O body chega como Buffer bruto (express.raw no index.js) para
// permitir a verificação de assinatura — parseia aqui.
router.post('/webhook', async (req, res, next) => {
  try {
    let event = req.body
    if (Buffer.isBuffer(event)) {
      try { event = JSON.parse(event.toString('utf8')) }
      catch { return res.status(400).json({ error: 'JSON inválido' }) }
    }

    const eventType = event.type || event.action || 'unknown'
    // MP manda data.id no body e também na query string da URL
    const gatewayId = (req.query['data.id'] || event.data?.id)?.toString()

    diagnosticarAvisoPixNaRotaGeral(req, event)

    if (!(await verifyMpSignature(req, event))) {
      console.warn('[webhook] assinatura inválida — evento descartado')
      return res.status(401).json({ error: 'Assinatura inválida' })
    }

    if(gatewayId&&await avisoSinal(supabase,gatewayId))return res.json({ok:true})
    if (gatewayId && await avisoMensalidade(gatewayId)) return res.json({ ok: true })
    if (process.env.TURIVA_PARKING_PRIVATE_PIX === 'true' && gatewayId) {
      const [{ isPrivatePixCommercialNotice }, { getMpPaymentCompleto }] = await Promise.all([
        import('../services/parking/pilotPixAccess.js'), import('../services/mercadoPago.js'),
      ])
      if (await isPrivatePixCommercialNotice({ db: supabase, paymentId: gatewayId, lookup: getMpPaymentCompleto })) {
        return res.json({ ok: true })
      }
    }

    // Busca o pagamento pelo gatewayId para associar o evento
    let paymentForEvent = null
    if (gatewayId) {
      const { data: p } = await supabase
        .from('payments')
        .select('*, bookings(*)')
        .eq('gateway_transaction_id', gatewayId)
        .single()
      paymentForEvent = p
    }

    // ── Idempotência de verdade ──────────────────────────────────────────
    // A UNIQUE original de payment_events era (payment_id, event_name,
    // received_at). Com received_at no meio ela NUNCA colide: cada reentrega
    // chega num instante diferente e entra como evento novo. Ou seja, o evento
    // repetido do Mercado Pago seguia adiante e reexecutava os efeitos.
    //
    // Agora a identidade é o id do evento no gateway, com UNIQUE parcial
    // (migration 088). E o evento é gravado SEMPRE, inclusive antes de existir
    // pagamento local — ver abaixo.
    const gatewayEventId = event.id == null
      ? `${eventType}:${gatewayId || 'unknown'}`
      : String(event.id)

    const decisao = await registrarEventoWebhook(supabase, {
      gatewayEventId,
      eventName: eventType,
      payload:   event,
      paymentId: paymentForEvent?.id || null,
    })
    if (!decisao.processar) {
      return res.status(200).json({ ok: true, duplicate: true })
    }

    // ── O aviso chegou antes do nosso INSERT ─────────────────────────────
    // A janela existe: o MP dispara a notificação no mesmo instante em que cria
    // a cobrança. Antes, sem pagamento local, respondíamos 200 — para o MP,
    // entregue e resolvido; para nós, perdido. Agora o evento já está gravado
    // (payment_id nulo) e tentamos ligá-lo pelo id da transação.
    if (!paymentForEvent && gatewayId) {
      const { data: p2 } = await supabase
        .from('payments').select('*, bookings(*)')
        .eq('gateway_transaction_id', gatewayId).maybeSingle()
      if (p2) paymentForEvent = p2
    }

    // ── Checkout Pro: o id do pagamento nasce LÁ ──────────────────────────
    // No Bricks nós criamos a cobrança e guardamos o id na hora. No Checkout
    // Pro só criamos a preferência — o pagamento nasce na página do Mercado
    // Pago, e a primeira vez que ficamos sabendo o id dele é agora. Sem esta
    // resolução, TODO pagamento por Checkout Pro ficaria pendente para sempre.
    //
    // O elo é o `external_reference` da cobrança oficial, que é o id da reserva.
    if (!paymentForEvent && gatewayId) {
      let oficial = null
      try {
        const { getMpPaymentCompleto } = await import('../services/mercadoPago.js')
        oficial = await getMpPaymentCompleto(gatewayId)
      } catch (err) {
        console.error('[webhook] consulta para resolver external_reference falhou: %s', err.message)
      }
      const reservaId = oficial?.external_reference
      // ── Estacionamento: external_reference "parking:<id>" ──────────────────
      // Cobrança de VAGA, não de booking. Trata isolado e encerra aqui, sem
      // tocar no fluxo de bookings abaixo. Com SPLIT, a cobrança nasce na conta
      // do operador e a plataforma não a enxerga com o token dela: nesse caso
      // casamos pelo id guardado em parking_payments e reconsultamos com o
      // token do operador.
      if(String(reservaId||'').startsWith('turiva-sinal:'))return res.status(503).json({ok:false})
      let parkId = null
      let parkOficial = oficial
      if (reservaId && String(reservaId).startsWith('parking:')) {
        parkId = String(reservaId).slice('parking:'.length)
      } else if (!reservaId) {
        const { data: pp } = await supabase.from('parking_payments')
          .select('reservation_id, raw_response').eq('external_ref', gatewayId).maybeSingle()
        if (pp) {
          parkId = pp.reservation_id
          const opId = pp.raw_response?.split_operator_id
          if (opId) {
            try {
              const mp = await getOperatorMp(opId)
              // Import próprio: o de cima só vale dentro do try dele.
              const { getMpPaymentCompleto: consultar } = await import('../services/mercadoPago.js')
              if (mp?.token) parkOficial = await consultar(gatewayId, mp.token)
            } catch (e) { console.error('[webhook] parking split lookup falhou: %s', e.message) }
          }
        }
      }
      if (parkId) {
        if (parkOficial?.status === 'approved') {
          try {
            const { confirmarPixAprovado } = await import('../services/parking/pix.js')
            await confirmarPixAprovado(parkId)
            console.log('[webhook] Pix de estacionamento %s confirmado (reserva %s)', gatewayId, parkId)
          } catch (err) {
            console.error('[webhook] falha ao confirmar Pix de estacionamento: %s', err.message)
          }
        }
        return res.status(200).json({ ok: true, parking: true })
      }
      if (reservaId) {
        // A linha mais recente daquela reserva que ainda não tem cobrança
        // ligada. `.is(null)` no UPDATE garante que duas entregas simultâneas
        // não liguem a mesma linha duas vezes.
        const { data: candidata } = await supabase
          .from('payments').select('*, bookings(*)')
          .eq('booking_id', reservaId)
          .is('gateway_transaction_id', null)
          .order('created_at', { ascending: false })
          .limit(1).maybeSingle()
        if (candidata) {
          const { data: ligadas, error: erroLiga } = await supabase.from('payments')
            .update({ gateway_transaction_id: gatewayId })
            .eq('id', candidata.id).is('gateway_transaction_id', null)
            .select('id')
          // Só segue com a linha que ELE conseguiu ligar. Falhando (UNIQUE, ou
          // outro caminho ligou primeiro), paymentForEvent fica nulo e o evento
          // é guardado como pendente — melhor que aprovar em duplicidade.
          if (!erroLiga && (ligadas || []).length) {
            paymentForEvent = { ...candidata, gateway_transaction_id: gatewayId }
            console.log('[webhook] pagamento %s ligado à reserva %s pelo external_reference', gatewayId, reservaId)
          }
        }
      }
    }

    if (paymentForEvent) {
      await supabase.from('payment_events').update({ payment_id: paymentForEvent.id })
        .eq('gateway_event_id', gatewayEventId).is('payment_id', null)
    }
    if (!paymentForEvent) {
      console.warn('[webhook] pagamento local ainda não existe para mp=%s — evento guardado como pendente', gatewayId)
      return res.status(200).json({ ok: true, pending: true })
    }

    if ((eventType === 'payment' || eventType === 'payment.updated') && paymentForEvent) {
      // ── O status vem do Mercado Pago, NÃO do corpo do evento ──────────────
      // A notificação do MP carrega apenas o id do recurso ({"data":{"id":...}}) —
      // não existe `data.status`. Ler o status do payload deixava `mpStatus`
      // indefinido e NENHUM pagamento era confirmado por webhook: só era
      // confirmado quem ficasse com a tela de "processando" aberta, porque lá o
      // app consulta /status de 4 em 4 segundos. Quem pagava o PIX no app do
      // banco e fechava o Turiva pagava e ficava sem reserva até expirar.
      // Só consulta o MP para cobrança que realmente vive lá. Pagamento de
      // teste (gateway 'test'/'manual', ou id "TEST-") não existe no MP: a
      // consulta falharia, cairia no 503 e o MP reenviaria o evento em laço.
      const noMercadoPago = paymentForEvent.gateway_name === 'mercado_pago'
        && paymentForEvent.gateway_transaction_id
        && !String(paymentForEvent.gateway_transaction_id).startsWith('TEST-')
      if (!noMercadoPago) {
        console.warn('[webhook] evento para pagamento fora do MP (gateway=%s) — ignorado',
          paymentForEvent.gateway_name)
        return res.status(200).json({ ok: true, ignorado: true })
      }

      let mpStatus = null
      try {
        const { getMpPaymentStatus } = await import('../services/mercadoPago.js')
        // Com split, o pagamento vive na conta do operador — consulta com o
        // token dela, como já faz o polling.
        const opMp = await getOperatorMp(paymentForEvent.bookings?.operator_id)
        mpStatus = await getMpPaymentStatus(paymentForEvent.gateway_transaction_id, opMp?.token)
      } catch (err) {
        console.error('[webhook] consulta ao MP falhou payment=%s: %s',
          paymentForEvent.id, err.message)
      }

      if (!mpStatus) {
        // Sem status confiável, não decide nada. Responder com erro faz o MP
        // reenviar o evento — melhor uma retentativa do que marcar a reserva
        // errada (paga sem dinheiro, ou falha sobre pagamento aprovado).
        console.warn('[webhook] status indeterminado payment=%s — pedindo retentativa', paymentForEvent.id)
        return res.status(503).json({ error: 'Status indeterminado, reenvie' })
      }

      // Sem o `&& status !== 'approved'`: esse if em JavaScript não protege
      // nada — webhook e polling leem 'pending' os dois antes de qualquer um
      // escrever. Quem decide é o claim atômico dentro de onPaymentApproved.
      if (mpStatus === 'approved') {
        await onPaymentApproved(paymentForEvent)
      } else if (['rejected', 'cancelled'].includes(mpStatus)) {
        await supabase.from('payments').update({ status: 'failed' }).eq('id', paymentForEvent.id)
        // Só rebaixa quem ainda estava esperando pagar. Uma recusa que chega
        // depois de outra tentativa ter passado não pode desfazer a reserva —
        // aconteceu em produção, com o dinheiro já debitado no cartão.
        await supabase.from('bookings')
          .update({ status_commercial: 'payment_failed', payment_status: 'failed' })
          .eq('id', paymentForEvent.booking_id)
          .in('status_commercial', ['awaiting_payment', 'payment_failed'])
        // Aviso interno pro admin (cobre recusas assíncronas, ex.: Pix/webhook).
        if (mpStatus === 'rejected') {
          avisarAdminRecusa({
            bookingId: paymentForEvent.booking_id,
            valor:     brl(paymentForEvent.amount_gross),
          })
        }
      }

      // Só agora o evento está concluído. Marcar antes faria uma queda no meio
      // parecer sucesso, e a reentrega do MP — que é a segunda chance — seria
      // descartada como duplicata.
      await supabase.from('payment_events')
        .update({ processing_status: 'processed', processed_at: new Date().toISOString() })
        .eq('gateway_event_id', gatewayEventId)
    }

    res.status(200).json({ ok: true })
  } catch (err) { next(err) }
})

// ── POST /api/payments/webhook/pagarme ────────────────
//
// ROTA SEPARADA de propósito. O /webhook acima verifica a assinatura do
// Mercado Pago (HMAC com o secret deles) e responde 401 a tudo que não bate —
// um evento do Pagar.me entregue lá seria descartado como forjado, e o
// pagamento ficaria pendente sem nada indicando o motivo.
//
// NÃO CONFIA NO CORPO. Do evento sai apenas um identificador; o estado vem de
// uma consulta à API do Pagar.me com a nossa chave, como já é feito com o
// Mercado Pago. Consequência boa: um POST forjado não aprova nada — o máximo
// que consegue é nos fazer consultar um pedido de verdade.
//
// O body chega como Buffer: o express.raw do index.js está montado no prefixo
// /api/payments/webhook, que cobre esta rota também.
router.post('/webhook/pagarme', async (req, res, next) => {
  try {
    let event = req.body
    if (Buffer.isBuffer(event)) {
      try { event = JSON.parse(event.toString('utf8')) }
      catch { return res.status(400).json({ error: 'JSON inválido' }) }
    }

    const tipo = event?.type || 'unknown'
    const dados = event?.data || {}
    // O evento pode ser do PEDIDO (order.*) ou da COBRANÇA (charge.*). No
    // segundo caso o pedido vem aninhado. Pegar os dois evita depender de qual
    // deles o Pagar.me manda primeiro.
    const pedidoId = dados.id && String(dados.id).startsWith('or_')
      ? String(dados.id)
      : (dados.order?.id ? String(dados.order.id) : null)
    // `code` é o id da RESERVA — foi assim que o pedido foi criado.
    const codigo = dados.code || dados.order?.code || null

    if (typeof codigo === 'string' && /^TURIVA-CARD-PILOT-[A-Z0-9]{12,36}$/.test(codigo)) {
      return res.status(200).end()
    }

    console.log('[pagarme-webhook] tipo=%s pedido=%s code=%s', tipo, pedidoId || '—', codigo || '—')

    // ── Acha a nossa linha ────────────────────────────────────────────────
    // Duas portas: o id do pedido (gravado no rastro ou já ligado) e o código
    // da reserva. A segunda existe porque o primeiro evento costuma chegar
    // antes de qualquer id nosso estar ligado.
    let linha = null
    if (pedidoId) {
      const { data } = await supabase.from('payments')
        .select('*').eq('gateway_transaction_id', pedidoId).maybeSingle()
      linha = data || null
    }
    if (!linha && (codigo || pedidoId)) {
      const { data } = await supabase.from('payments')
        .select('*')
        .eq('gateway_name', 'pagarme')
        .eq(codigo ? 'booking_id' : 'gateway_transaction_id', codigo || pedidoId)
        .order('created_at', { ascending: false })
        .limit(1)
      linha = (data || [])[0] || null
    }

    if (!linha) {
      // 200, não erro: o Pagar.me reentrega em laço quem responde 5xx, e um
      // evento de pedido que não é nosso nunca vai virar linha nenhuma.
      console.warn('[pagarme-webhook] nenhum pagamento local para pedido=%s code=%s', pedidoId, codigo)
      return res.status(200).json({ ok: true, pending: true })
    }

    // ── Idempotência ──────────────────────────────────────────────────────
    // Mesma trava do Mercado Pago: a identidade é o id do evento no gateway,
    // com UNIQUE parcial (migration 088). Reentrega não reexecuta os efeitos.
    const gatewayEventId = `pagarme:${event?.id || `${tipo}:${pedidoId || codigo}`}`
    const decisao = await registrarEventoWebhook(supabase, {
      gatewayEventId, eventName: tipo, payload: event, paymentId: linha.id,
    })
    if (!decisao.processar) return res.status(200).json({ ok: true, duplicate: true })

    const estado = await aplicarDesfechoPagarme(linha)
    if (estado === null) {
      // Não conseguimos perguntar. 503 faz o Pagar.me reenviar — melhor uma
      // retentativa do que gravar um desfecho adivinhado.
      console.warn('[pagarme-webhook] estado indeterminado para %s — pedindo retentativa', linha.id)
      return res.status(503).json({ error: 'Status indeterminado, reenvie' })
    }

    // Só agora o evento está concluído. Marcar antes faria uma queda no meio
    // parecer sucesso, e a reentrega — que é a segunda chance — seria
    // descartada como duplicata.
    await supabase.from('payment_events')
      .update({ processing_status: 'processed', processed_at: new Date().toISOString() })
      .eq('gateway_event_id', gatewayEventId)

    res.status(200).json({ ok: true, estado })
  } catch (err) { next(err) }
})

// ── POST /api/payments/:id/simulate ───────────────────
// Confirma pagamento automaticamente (somente gateway manual/sem chave PIX)
router.post('/:id/simulate', authenticate, async (req, res, next) => {
  try {
    const { data: payment } = await supabase
      .from('payments')
      .select('*, bookings(user_id, booking_code, status_commercial)')
      .eq('id', req.params.id)
      .single()

    if (!payment) return res.status(404).json({ error: 'Pagamento não encontrado' })

    if (isPrivateOperatorFixture(payment.booking_id)) return res.status(409).json({ error: 'Reserva de homologação não aceita pagamento.' })

    // Só funciona quando gateway é manual (sem integração real)
    if (payment.gateway_name !== 'manual') {
      return res.status(403).json({ error: 'Simulação disponível apenas no modo manual' })
    }
    // Com um meio de pagamento de verdade ligado, "simular" seria o cliente
    // confirmar a própria reserva sem pagar.
    const cfg = (await getPaymentSettings()) || {}
    const ligado = [cfg.payment_gateway, cfg.payment_gateway_pix, cfg.payment_gateway_card].some((g) => g && g !== 'manual')
    if (ligado || String(payment.gateway_transaction_id || '').startsWith('manual-')) {
      return res.status(403).json({ error: 'Simulação disponível apenas no modo manual' })
    }

    // O pagamento deve pertencer ao usuário logado
    if (payment.bookings?.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Acesso negado' })
    }

    if (payment.status === 'approved') {
      return res.json({ ok: true, already: true })
    }

    await onPaymentApproved(payment)
    res.json({ ok: true, booking_code: payment.bookings?.booking_code })
  } catch (err) { next(err) }
})

// ── POST /api/payments/manual-confirm ─────────────────
// Admin confirma pagamento manualmente (dinheiro/transferência)
router.post('/manual-confirm', authenticate, async (req, res, next) => {
  try {
    // Só o Admin: aceitar operador aqui deixava qualquer agência marcar qualquer
    // reserva como paga sem o dinheiro ter entrado.
    if (req.user.user_type !== 'admin') return res.status(403).json({ error: 'Acesso negado' })
    if (isPrivateOperatorFixture(req.body?.booking_id)) return res.status(409).json({ error: 'Reserva de homologação não aceita pagamento manual.' })
    res.json(await baixaManual(supabase, { corpo: req.body, admin: req.user, aprovar: onPaymentApproved }))
  } catch (err) { responderErroManual(err, res, next) }
})

// ── Motor de pernas (Etapa 2, Onda A) — contabilidade por perna ─────────
// Registra 1 par de lançamentos (commission_platform/payout_operator) em
// financial_ledger + 1 linha em commissions POR PERNA aceita, cada uma com
// leg_id/operator_id (migration 042). Sem isso, /operator/financial não
// consegue separar receita entre operadores diferentes no mesmo pedido —
// risco já registrado no design (seção 10). NÃO mexe nos lançamentos de nível
// pedido (booking_gross/gateway_fee/booking_net, leg_id NULL).
async function recordLegAccounting(booking, payment) {
  if (!booking?.id) return
  if (!(await isBookingLegsEngineEnabled())) return

  const { data: legs, error } = await supabase
    .from('booking_legs')
    .select('id, operator_id, leg_price')
    .eq('booking_id', booking.id)
    .eq('status_leg', 'accepted')
  if (error) throw error
  if (!legs || legs.length === 0) return

  const cfg = await getPaymentSettings()
  const effectiveDate = new Date().toISOString().slice(0, 10)
  const ledgerRows = []
  const commissionRows = []

  for (const leg of legs) {
    if (!leg.operator_id) continue
    const opMp = await getOperatorMp(leg.operator_id)
    const pct = (opMp?.platformPct != null ? Number(opMp.platformPct) : Number(cfg?.payment_split_admin_pct)) || 0
    const commission = Math.round(Number(leg.leg_price) * (pct / 100) * 100) / 100
    const payout = Math.round((Number(leg.leg_price) - commission) * 100) / 100

    ledgerRows.push(
      { booking_id: booking.id, payment_id: payment.id, leg_id: leg.id, entry_type: 'commission_platform', description: `Comissão plataforma — perna ${leg.id} (${booking.booking_code})`, amount: commission, direction: 'outflow', financial_status: 'pending', effective_date: effectiveDate },
      { booking_id: booking.id, payment_id: payment.id, leg_id: leg.id, entry_type: 'payout_operator',     description: `Repasse operador — perna ${leg.id} (${booking.booking_code})`,  amount: payout,     direction: 'outflow', financial_status: 'pending', effective_date: effectiveDate },
    )
    commissionRows.push({
      booking_id:         booking.id,
      leg_id:             leg.id,
      operator_id:        leg.operator_id,
      commission_model:   'percentage',
      commission_percent: pct,
      commission_amount:  commission,
      platform_amount:    commission,
      operator_amount:    payout,
      payout_status:      'pending',
    })
  }

  // Upsert idempotente contra os índices únicos da migration 046: uma corrida
  // webhook+polling (ou um retry após falha parcial) NÃO duplica lançamentos.
  if (ledgerRows.length > 0) {
    const { error: lErr } = await supabase
      .from('financial_ledger')
      .upsert(ledgerRows, { onConflict: 'leg_id,entry_type', ignoreDuplicates: true })
    if (lErr) throw new Error(`ledger por perna: ${lErr.message}`)
  }
  if (commissionRows.length > 0) {
    const { error: cErr } = await supabase
      .from('commissions')
      .upsert(commissionRows, { onConflict: 'leg_id', ignoreDuplicates: true })
    if (cErr) throw new Error(`commissions por perna: ${cErr.message}`)
  }
}

// Comissão da plataforma + repasse ao operador NO NÍVEL DO PEDIDO — usado
// quando o motor de pernas está DESLIGADO (fluxo atual). Sem isso, o ledger
// nunca recebe commission_platform/payout_operator e o Dashboard do admin mostra
// "Comissão plataforma" e "Repasses" zerados. Retorna as linhas para entrarem no
// MESMO insert protegido por ledger_created (idempotente por pagamento). Vazio
// quando o motor de pernas está ligado (aí quem lança é recordLegAccounting, por
// perna, evitando contagem dobrada).
async function orderCommissionRows(booking, payment, effectiveDate, cfg) {
  if (!booking?.id) return []
  if (await isBookingLegsEngineEnabled()) return []
  const total = Number(booking.total_amount || 0)
  if (!(total > 0)) return []

  // MESMO resolvedor do repasse (services/payouts.js). Antes cada lado tinha o
  // seu, e eles se ignoravam: o razão nunca olhava o modal, o repasse nunca
  // olhava o acordo com o operador. Duas verdades sobre o mesmo dinheiro.
  const { pctDaPlataforma, modalDaReserva } = await import('../services/payouts.js')
  const slug = await modalDaReserva(booking).catch(() => null)
  let modal = null
  if (slug) {
    const { data } = await supabase
      .from('service_modals').select('platform_commission_pct').eq('slug', slug).maybeSingle()
    modal = data || null
  }
  const pct = await pctDaPlataforma(booking, modal, Number(cfg?.payment_split_admin_pct) || 0)
  const commission = Math.round(total * (pct / 100) * 100) / 100
  const payout     = Math.round((total - commission) * 100) / 100
  return [
    { booking_id: booking.id, payment_id: payment.id, entry_type: 'commission_platform', description: `Comissão plataforma — ${booking.booking_code}`, amount: commission, direction: 'outflow', financial_status: 'pending', effective_date: effectiveDate },
    { booking_id: booking.id, payment_id: payment.id, entry_type: 'payout_operator',     description: `Repasse operador — ${booking.booking_code}`,  amount: payout,     direction: 'outflow', financial_status: 'pending', effective_date: effectiveDate },
  ]
}

// ── Helpers ────────────────────────────────────────────
// Exportada para a conciliação (services/paymentReconcile.js) reaproveitar
// EXATAMENTE o mesmo caminho de aprovação do webhook e do polling — inclusive a
// reserva atômica do ledger. Duplicar essa lógica seria criar uma segunda
// verdade sobre quando uma reserva vira paga.
// Taxa REAL do gateway para registrar no razão, em vez da estimativa de tabela.
// MP: lê `fee_details` da cobrança (síncrono). Pagar.me: a taxa real só existe
// nos recebíveis (payables), que são assíncronos — então aqui devolve null e a
// correção vem depois, pela reconciliação de payables. Best-effort: qualquer
// falha devolve null e o chamador mantém a estimativa.
async function taxaRealGateway({ gateway_name, gateway_transaction_id, operator_id }) {
  try {
    if (gateway_name === 'mercado_pago' && gateway_transaction_id) {
      const { getMpPaymentFee } = await import('../services/mercadoPago.js')
      const opMp = await getOperatorMp(operator_id)
      const r = await getMpPaymentFee(gateway_transaction_id, opMp?.token)
      return r?.fee_amount ?? null
    }
  } catch (e) {
    console.error('[ledger] taxa real do gateway falhou (usa estimativa):', e?.message)
  }
  return null
}

// Escolhe a taxa a lançar: real (se plausível: 0 < real < bruto), senão o valor
// já gravado no pagamento (estimativa), senão o cálculo por % de fallback.
function escolherTaxa({ real, gravada, bruto, feePct }) {
  if (real != null && real > 0 && real < bruto) return Math.round(real * 100) / 100
  if (gravada > 0) return Number(gravada)
  return Math.round(bruto * feePct * 100) / 100
}

export async function onPaymentApproved(payment) {
  // Carrinho universal: pagamento de GRUPO segue por caminho próprio, que
  // aplica a aprovação a TODAS as reservas do grupo. O caminho de reserva
  // única abaixo permanece intacto.
  if (payment.order_group_id) return onGroupPaymentApproved(payment)

  // Transição ATÔMICA pendente → aprovado. Só quem encontra a linha ainda não
  // aprovada leva o UPDATE; qualquer chamada seguinte (webhook repetido,
  // polling ao mesmo tempo, retentativa) recebe zero linhas e sabe que os
  // efeitos de UMA vez só — e-mail, notificação — já foram disparados.
  // O dinheiro já tinha guarda própria (ledger_created, repasses); faltava a
  // dos avisos, que chegavam duplicados ao cliente.
  const primeiraAprovacao = await reivindicarAprovacao(payment.id)
  if (!primeiraAprovacao) {
    console.log('[payments] pagamento %s já estava aprovado — efeitos de aviso não repetidos', payment.id)
  }

  // Carrega a reserva COMPLETA antes de atualizar (precisa saber se a
  // operador já aceitou).
  //
  // Antes isto era `payment.bookings || (busca)`, confiando no join de quem
  // chamou — e o polling de /status seleciona só três colunas da reserva
  // (booking_code, status_commercial, operator_id). Como um objeto parcial é
  // "verdadeiro" em JavaScript, a busca de reserva NUNCA acontecia e o resto da
  // função trabalhava sem `user_id`, `service_type`, `service_id` e as demais
  // que ela usa: orçamento de translado não virava "pago", a notificação ao
  // cliente ficava sem destinatário e a comissão do afiliado saía de uma
  // reserva pela metade. E o polling é justamente o caminho por onde as
  // aprovações passam hoje.
  const { data: booking } = await supabase
    .from('bookings').select('*').eq('id', payment.booking_id).maybeSingle()

  // Pago → vai DIRETO para a fila de Despacho (aba Despacho), tanto no fluxo
  // novo (aceitar→pagar, reserva fica 'assigned') quanto no antigo (paga
  // primeiro, sem operador). Assim ela sai de "Minhas corridas" e o operador
  // só preenche motorista/veículo quando for despachar de fato — sem o modal
  // abrir antes da hora. Não rebaixa estados já à frente (en_route/in_progress/
  // completed), que não deveriam chegar aqui, mas ficam protegidos.
  const bookingUpdate = { status_commercial: 'paid', payment_status: 'approved' }
  if (!booking?.operator_id || ['new', 'assigned'].includes(booking?.status_operational)) {
    bookingUpdate.status_operational = 'awaiting_dispatch'
  }
  // Cancelada e reembolsada NÃO voltam a ser pagas. O caminho de GRUPO já
  // filtrava assim; este, de reserva única, promovia qualquer estado —
  // inclusive uma reserva que o cliente cancelou. Dinheiro que chega para uma
  // reserva cancelada é um problema de gente, não de código: não silencia.
  const { data: promovidas } = await supabase.from('bookings')
    .update(bookingUpdate)
    .eq('id', payment.booking_id)
    .not('status_commercial', 'in', '("cancelled","refunded")')
    .select('id')
  if (!(promovidas || []).length) {
    console.error(
      '[pagamento] APROVAÇÃO EM RESERVA NÃO PROMOVÍVEL booking=%s status=%s payment=%s — ' +
      'dinheiro recebido sem reserva ativa, precisa de conferência manual',
      payment.booking_id, booking?.status_commercial, payment.id)
  }

  // If this booking came from a custom transfer quote, mark the quote as paid.
  // Não use .catch() direto no builder do Supabase.
  if (booking?.service_type === 'transfer' && booking?.service_id) {
    try {
      await supabase.from('transfer_quotes')
        .update({ status: 'paid' })
        .eq('id', booking.service_id)
        .eq('status', 'accepted')
    } catch {
      // no-op if service_id is a route id (not a quote)
    }
  }

  // ── Lança no ledger UMA vez, com reserva atômica ──────────────────────────
  // Antes isto era ler `ledger_created` e depois inserir. Ler e escrever em duas
  // idas ao banco NÃO impede a corrida que o próprio comentário descrevia:
  // webhook e polling podiam ler `false` ao mesmo tempo, os dois inserirem e a
  // receita aparecer DOBRADA no financeiro. Era raro só porque o webhook nunca
  // aprovava nada (ele lia um status que o Mercado Pago não manda); com o
  // webhook consertado, a corrida passou a ser alcançável.
  //
  // Agora a marca é feita por UPDATE condicional: no Postgres, só uma das
  // chamadas concorrentes encontra `ledger_created = false` e leva a linha. Se
  // a inserção falhar depois, a marca é DEVOLVIDA — senão o pagamento ficaria
  // marcado como lançado sem nenhum lançamento existir.
  const { data: freshPayment } = await supabase
    .from('payments')
    .update({ ledger_created: true })
    .eq('id', payment.id)
    .eq('ledger_created', false)
    .select('ledger_created, amount_gross, gateway_fee_pct, gateway_fee_amount, gateway_name, gateway_transaction_id')
    .maybeSingle()

  if (freshPayment) {
    const amount     = freshPayment?.amount_gross ?? payment.amount_gross
    const feePct     = freshPayment?.gateway_fee_pct ?? 0.035
    // Taxa REAL do gateway (MP via fee_details); cai na estimativa se não vier.
    const realFee    = await taxaRealGateway({
      gateway_name:           freshPayment.gateway_name,
      gateway_transaction_id: freshPayment.gateway_transaction_id,
      operator_id:            booking?.operator_id,
    })
    // Pagamento manual (dinheiro, Pix na conta) não passa pelo gateway: sem taxa.
    const gatewayFee = freshPayment.gateway_name === 'manual' ? 0
      : escolherTaxa({ real: realFee, gravada: freshPayment?.gateway_fee_amount, bruto: amount, feePct })
    // Persiste a taxa real no pagamento (conciliação com o extrato do gateway).
    if (realFee != null && gatewayFee !== Number(freshPayment?.gateway_fee_amount)) {
      await supabase.from('payments')
        .update({ gateway_fee_amount: gatewayFee, gateway_fee_pct: amount > 0 ? Math.round((gatewayFee / amount) * 10000) / 10000 : null })
        .eq('id', payment.id)
        .then(({ error }) => { if (error) console.error('[ledger] gravar taxa real falhou:', error.message) })
    }
    // Data efetiva do recebimento — o gráfico de faturamento agrupa por ela
    const effectiveDate = new Date().toISOString().slice(0, 10)
    const cfg = await getPaymentSettings()
    const commissionRows = await orderCommissionRows(booking, payment, effectiveDate, cfg)

    const { error: ledgerErr } = await supabase.from('financial_ledger').insert([
      { booking_id: payment.booking_id, payment_id: payment.id, entry_type: 'booking_gross', description: `Receita bruta — ${booking?.booking_code}`,  amount,                direction: 'inflow',  financial_status: 'pending', effective_date: effectiveDate },
      { booking_id: payment.booking_id, payment_id: payment.id, entry_type: 'gateway_fee',   description: `Taxa gateway — ${booking?.booking_code}`,    amount: gatewayFee,    direction: 'outflow', financial_status: 'pending', effective_date: effectiveDate },
      { booking_id: payment.booking_id, payment_id: payment.id, entry_type: 'booking_net',   description: `Receita líquida — ${booking?.booking_code}`, amount: amount - gatewayFee, direction: 'inflow',  financial_status: 'pending', effective_date: effectiveDate },
      ...commissionRows,
    ])

    if (ledgerErr) {
      // Devolve a marca: sem isso o pagamento ficaria "lançado" sem lançamento
      // nenhum, e a receita sumiria do financeiro para sempre.
      console.error('[ledger] falha ao lançar receita:', ledgerErr.message)
      await supabase.from('payments').update({ ledger_created: false }).eq('id', payment.id)
    }
  }

  // REPASSES a pagar (migration 080). Fica FORA do gate `ledger_created`: os
  // dois são idempotentes por conta própria, e o repasse precisa existir mesmo
  // que o razão já tivesse sido lançado numa tentativa anterior.
  // Best-effort — o cliente já pagou e a reserva tem de ser confirmada de
  // qualquer forma; o que se perde é a linha do repasse, que dá para lançar
  // depois pelo admin.
  try {
    const { gerarRepasses } = await import('../services/payouts.js')

    // `payment.amount` NÃO EXISTE. A coluna é `amount_gross` (migration 001).
    // `Number(undefined) || 0` dava 0, `repartirReserva` recusa total zero, e
    // `gerarRepasses` saía com "nada a repassar" — em silêncio, porque o retorno
    // é best-effort e ninguém lia. Resultado: NENHUM repasse foi criado desde
    // sempre. `booking_payouts` vazia, "Meus recebimentos" do operador zerado e
    // a tela de repasses do admin vazia em todas as abas.
    //
    // O razão nunca sofreu disso porque usa `booking.total_amount`. Por isso o
    // painel mostrava "Repasses efetuados R$ 0,17" e a tabela de repasses não
    // tinha uma linha sequer: dois caminhos, um certo e um quebrado.
    //
    // Fallback para o total da reserva: se o pagamento vier sem valor por
    // qualquer motivo, é melhor repassar pelo valor da reserva do que não
    // registrar a dívida. Zero continua sendo recusado lá dentro.
    const valorPago = Number(payment.amount_gross ?? booking?.total_amount) || 0
    if (!(valorPago > 0)) {
      console.error('[payouts] reserva %s sem valor para repartir (payment=%s)', booking?.id, payment?.id)
    }
    await gerarRepasses(booking, valorPago)
  } catch (e) {
    console.error('[payouts] não foi possível gerar os repasses:', e?.message)
  }

  // Contabilidade por perna (Etapa 2, Onda A) — só roda quando o motor está
  // ligado E o pedido tem pernas aceitas. Fora do gate ledger_created e
  // idempotente (upsert, migration 046): se falhar aqui, a próxima aprovação/
  // polling reprocessa sem duplicar. Best-effort: nunca derruba a aprovação.
  await recordLegAccounting(booking, payment).catch((err) =>
    console.error('[ledger] contabilidade por perna falhou booking=%s err=%s', payment.booking_id, err.message))

  // Comissão de afiliado — só quando a reserva foi INDICADA e está paga.
  // Idempotente (índice único booking+affiliate, migration 055); best-effort.
  await recordAffiliateCommission(booking).catch((err) =>
    console.error('[afiliado] comissão falhou booking=%s err=%s', payment.booking_id, err.message))

  // E-mail de confirmação — nunca pode quebrar o fluxo de pagamento
  if (primeiraAprovacao) {
    sendConfirmationEmail(booking).catch((err) =>
      console.error('[email] confirmação de reserva falhou:', err.message))

    // Central no app: confirma para o turista e avisa quem precisa.
    if (booking) notifyBookingPaid(booking, payment)
  }
}

// Notificações de "pagamento confirmado" de UMA reserva (app + WhatsApp).
// Extraído para ser reusado pelo pagamento único de grupo (carrinho universal).
// Formata valor em reais para os avisos (estilo "R$ 350,00").
function brl(v) {
  const n = Number(v)
  if (!Number.isFinite(n)) return null
  return `R$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

// Rótulo amigável do meio de pagamento a partir do que o gateway devolve.
function labelMetodo(payment) {
  const m = String(payment?.payment_method || payment?.method || '').toLowerCase()
  if (m.includes('pix')) return 'Pix'
  if (m.includes('card') || m.includes('cart') || m.includes('credit')) return 'Cartão'
  if (m.includes('boleto')) return 'Boleto'
  return null
}

// Aviso interno pro admin: uma tentativa de pagamento foi recusada (Hotmart).
// Fire-and-forget; aceita valor/código/motivo soltos porque as recusas
// acontecem em vários pontos, nem sempre com o booking carregado.
function avisarAdminRecusa({ bookingId = null, code = null, valor = null, motivo = null } = {}) {
  const linha1 = valor ? `Pagamento recusado — ${valor}` : 'Pagamento recusado'
  const detalhe = [code, motivo].filter(Boolean).join(' · ')
  notifyAdmins({
    bookingId,
    templateKey: 'admin_payment_rejected',
    title:       'Pagamento recusado ⚠️',
    body:        detalhe ? `${linha1} · ${detalhe}` : linha1,
  }).catch(() => {})
  // WhatsApp pro admin: mesmo evento, com cliente/operador/serviço (no-op se
  // Z-API off). Busca a reserva pelo bookingId para enriquecer a mensagem.
  notifyAdminPaymentRejected(supabase, { bookingId, code, valor, motivo }).catch((err) =>
    console.error('[whatsapp] aviso admin recusa falhou:', err.message))
}

// Com `payment.sinal` ({ sinal, saldo, total } em centavos) o cliente pagou só a
// entrada: os textos dizem quanto falta e onde pagar. Saldo zero = a loja pede o
// valor completo, e nada fica para o embarque.
export function notifyBookingPaid(booking, payment = null) {
  if (!booking || isPrivateOperatorFixture(booking.id)) return
  const sinal = payment?.sinal || null
  // Aluguel tem os próprios textos: retirada, documentos, termo e devolução.
  if (booking.service_type === 'rental') {
    notifyAdminPaymentApproved(supabase, { booking, payment }).catch((err) => console.error('[whatsapp] aviso admin pagamento falhou:', err.message))
    import('../services/avisosAluguel.js').then((m) => m.avisarAluguelPago(booking, sinal, { whatsappCliente: payment?.whatsappCliente })).catch((err) => console.error('[aluguel] avisos do pagamento falharam:', err.message))
    return
  }
  const parcial = sinal?.saldo > 0
  const saldo = parcial ? brl(sinal.saldo / 100) : null

  // Pontos de fidelidade (item 9): 1 ponto por R$ 1 pago. Idempotente.
  // No sinal, o resto só é pago no embarque: os pontos entram na conclusão.
  if (!sinal) import('../services/loyalty.js')
    .then((m) => m.creditarPontosReserva(booking))
    .catch(() => {})
  const isTransfer = booking.service_type === 'transfer'
  const tipo  = isTransfer ? 'translado' : 'passeio'
  const rota  = [booking.origin_text, booking.destination_text].filter(Boolean).join(' → ')

  // Aviso interno pro admin: recebimento aprovado (estilo Hotmart).
  {
    const valor  = brl(payment?.amount_gross ?? booking.total_amount)
    const metodo = labelMetodo(payment)
    const partes = [parcial ? 'Sinal recebido' : 'Recebimento aprovado']
    if (valor)  partes.push(valor)
    const linha1 = partes.join(' — ')
    const detalhe = [metodo, booking.booking_code, parcial ? `saldo de ${saldo} no embarque` : sinal && 'valor completo'].filter(Boolean).join(' · ')
    notifyAdmins({
      bookingId:   booking.id,
      templateKey: 'admin_payment_approved',
      title:       parcial ? 'Sinal recebido 💰' : 'Recebimento aprovado 💰',
      body:        detalhe ? `${linha1} · ${detalhe}` : linha1,
    }).catch(() => {})
    // WhatsApp pro admin: valor, cliente, operador que aceitou e serviço
    // (no-op se Z-API off). Em combo dispara uma por serviço.
    notifyAdminPaymentApproved(supabase, { booking, payment }).catch((err) =>
      console.error('[whatsapp] aviso admin pagamento falhou:', err.message))
  }

  const avisoClienteInterno = notifyUser({
    userId:      booking.user_id,
    bookingId:   booking.id,
    templateKey: 'payment_confirmed',
    title:       sinal ? 'Reserva confirmada ✅' : 'Pagamento confirmado ✅',
    body:        parcial
      ? `Recebemos o sinal do seu ${tipo} (${booking.booking_code}). O saldo de ${saldo} você paga no embarque.`
      : sinal
      ? `Recebemos o valor completo do seu ${tipo} (${booking.booking_code}). Nada a pagar no embarque.`
      : booking.operator_id
      ? `Recebemos o pagamento do seu ${tipo} (${booking.booking_code}). O operador já vai cuidar de tudo! 🎉`
      : `Recebemos o pagamento do seu ${tipo} (${booking.booking_code}). Agora é só aguardar um operador aceitar.`,
  })

  // WhatsApp pro cliente: pagamento confirmado (segurança de que deu certo).
  if (payment?.whatsappCliente !== false) avisoClienteInterno.then(() => notifyClientPaymentConfirmed(supabase, booking, sinal)).catch((err) =>
    console.error('[whatsapp] aviso cliente pagamento falhou:', err.message))

  if (booking.operator_id) {
    // Fluxo novo: o operador que aceitou é avisada de que o pagamento entrou.
    const avisoOperadorInterno = notifyUser({
      userId:      booking.operator_id,
      bookingId:   booking.id,
      templateKey: 'payment_received',
      title:       sinal ? 'Reserva confirmada 💰' : 'Pagamento recebido 💰',
      body:        sinal
        ? `O cliente pagou o ${parcial ? 'sinal' : 'valor completo'} do ${tipo} ${booking.booking_code}. Preencha o despacho${parcial ? ` e receba ${saldo} no embarque` : '. Nada a receber no embarque'}.${sinal.repasse > 0 ? (sinal.direto ? ` Já caíram ${brl(sinal.repasse / 100)} na conta do Mercado Pago da agência.` : sinal.semComissao ? ` Venda da sua loja, sem comissão: a Turiva te passa ${brl(sinal.repasse / 100)}${parcial ? ' do sinal' : ''}.` : ` Sua parte do sinal: ${brl(sinal.repasse / 100)}, repassada pela Turiva depois do serviço.`) : ''}`
        : `O cliente pagou o ${tipo} ${booking.booking_code}. Pode confirmar e seguir com o atendimento.`,
      // O que a Turiva repassa é assunto da agência.
      corpoVendedor: sinal?.repasse > 0
        ? `O cliente pagou o ${parcial ? 'sinal' : 'valor completo'} do ${tipo} ${booking.booking_code}. Preencha o despacho${parcial ? ` e receba ${saldo} no embarque` : '. Nada a receber no embarque'}.` : null,
    })
    // WhatsApp pra coop: cliente pagou, hora de confirmar/despachar.
    avisoOperadorInterno.then(() => notifyOperatorPaymentReceived(supabase, booking, sinal)).catch((err) =>
      console.error('[whatsapp] aviso coop pagamento falhou:', err.message))
  } else {
    // Fluxo antigo: a reserva paga fica disponível para os operadores.
    notifyOperatorsNewBooking(supabase, booking).catch((err) =>
      console.error('[whatsapp] notificação de operadores falhou:', err.message))
    notifyOperatorsAndAdmin({
      bookingId:   booking.id,
      fleetBookingId: booking.id,
      templateKey: 'new_booking',
      title:       'Nova solicitação disponível',
      body:        `${isTransfer ? 'Translado' : 'Passeio'}${rota ? ` · ${rota}` : ''} para ${fmtDateBR(booking.service_date)}. Abra para aceitar.`,
    })
  }
}

// Aprovação de pagamento de GRUPO (carrinho universal): aplica a aprovação a
// TODAS as reservas do grupo. Idempotente — webhook+polling/retry não duplicam
// status nem lançamentos. Espelha o caminho de reserva única, rateando a taxa
// de gateway por reserva pelo total de cada uma.
async function onGroupPaymentApproved(payment) {
  // Mesma trava do caminho de reserva única: só quem ENCONTRA a linha ainda não
  // aprovada dispara os avisos. Antes o UPDATE era incondicional, e webhook +
  // polling ao mesmo tempo mandavam e-mail e notificação em dobro para CADA
  // reserva do carrinho. O dinheiro já tinha guarda própria (ledger_created).
  const primeiraAprovacao = await reivindicarAprovacao(payment.id)
  if (!primeiraAprovacao) {
    console.log('[payments] grupo %s já estava aprovado — avisos não repetidos', payment.id)
  }

  const { data: bookings } = await supabase
    .from('bookings').select('*').eq('order_group_id', payment.order_group_id)
  // Só processa o que foi efetivamente cobrado: reservas que estavam prontas
  // para pagar (awaiting_payment) ou já pagas (idempotência do webhook+polling).
  // Itens ainda em aceite (awaiting_acceptance) NÃO entram — não foram cobrados,
  // então não podem virar 'paid' aqui.
  // `payment_failed` PRECISA entrar: é o estado de quem teve uma tentativa
  // recusada e pagou na seguinte. Fora daqui, o dinheiro entrava e a reserva
  // ficava sem virar 'paid' — pago e não confirmado, o pior dos dois mundos.
  const list = (bookings || []).filter((b) => [...PODE_PAGAR, 'paid'].includes(b.status_commercial))
  if (list.length === 0) return

  // 1) Marca cada reserva do grupo como paga (idempotente).
  for (const b of list) {
    const upd = { status_commercial: 'paid', payment_status: 'approved' }
    // Pago → fila de Despacho direto (ver onPaymentApproved). Não rebaixa
    // estados já à frente.
    if (!b.operator_id || ['new', 'assigned'].includes(b.status_operational)) {
      upd.status_operational = 'awaiting_dispatch'
    }
    await supabase.from('bookings').update(upd).eq('id', b.id)
    if (b.service_type === 'transfer' && b.service_id) {
      try {
        await supabase.from('transfer_quotes').update({ status: 'paid' })
          .eq('id', b.service_id).eq('status', 'accepted')
      } catch { /* service_id é rota, não cotação */ }
    }
  }

  // 2) Receita no ledger — uma vez por pagamento (gate ledger_created),
  //    rateando a taxa de gateway entre as reservas pelo total de cada uma.
  // Mesma reserva atômica do caminho de reserva única: UPDATE condicional em
  // vez de ler-depois-escrever. Aqui o estrago seria maior — o grupo lança a
  // receita de VÁRIAS reservas de uma vez, então a duplicação sairia
  // multiplicada.
  const { data: fresh } = await supabase.from('payments')
    .update({ ledger_created: true })
    .eq('id', payment.id)
    .eq('ledger_created', false)
    .select('ledger_created, amount_gross, gateway_fee_pct, gateway_fee_amount, gateway_name, gateway_transaction_id')
    .maybeSingle()

  if (fresh) {
    const combined = Number(fresh?.amount_gross ?? payment.amount_gross) || 0
    const feePct   = fresh?.gateway_fee_pct ?? 0.035
    // Taxa REAL do gateway para o grupo inteiro (MP via fee_details).
    const realFeeGrupo = await taxaRealGateway({
      gateway_name:           fresh.gateway_name,
      gateway_transaction_id: fresh.gateway_transaction_id,
      operator_id:            list[0]?.operator_id,
    })
    const totalFee = escolherTaxa({ real: realFeeGrupo, gravada: fresh?.gateway_fee_amount, bruto: combined, feePct })
    if (realFeeGrupo != null && totalFee !== Number(fresh?.gateway_fee_amount)) {
      await supabase.from('payments')
        .update({ gateway_fee_amount: totalFee, gateway_fee_pct: combined > 0 ? Math.round((totalFee / combined) * 10000) / 10000 : null })
        .eq('id', payment.id)
        .then(({ error }) => { if (error) console.error('[ledger] grupo: gravar taxa real falhou:', error.message) })
    }
    const effectiveDate = new Date().toISOString().slice(0, 10)
    const sumTotals = list.reduce((s, b) => s + Number(b.total_amount || 0), 0) || combined
    const cfg = await getPaymentSettings()

    const rows = []
    let feeAllocated = 0
    for (let i = 0; i < list.length; i++) {
      const b   = list[i]
      const amt = Number(b.total_amount || 0)
      // A última reserva absorve o resto da taxa p/ fechar exatamente em totalFee.
      const fee = i === list.length - 1
        ? Math.round((totalFee - feeAllocated) * 100) / 100
        : Math.round(totalFee * (sumTotals ? amt / sumTotals : 0) * 100) / 100
      feeAllocated = Math.round((feeAllocated + fee) * 100) / 100
      const commissionRows = await orderCommissionRows(b, payment, effectiveDate, cfg)
      rows.push(
        { booking_id: b.id, payment_id: payment.id, entry_type: 'booking_gross', description: `Receita bruta — ${b.booking_code}`,  amount: amt,                              direction: 'inflow',  financial_status: 'pending', effective_date: effectiveDate },
        { booking_id: b.id, payment_id: payment.id, entry_type: 'gateway_fee',   description: `Taxa gateway — ${b.booking_code}`,    amount: fee,                              direction: 'outflow', financial_status: 'pending', effective_date: effectiveDate },
        { booking_id: b.id, payment_id: payment.id, entry_type: 'booking_net',   description: `Receita líquida — ${b.booking_code}`, amount: Math.round((amt - fee) * 100) / 100, direction: 'inflow',  financial_status: 'pending', effective_date: effectiveDate },
        ...commissionRows,
      )
    }
    const { error: ledgerErr } = await supabase.from('financial_ledger').insert(rows)
    if (ledgerErr) {
      // Devolve a marca para a próxima aprovação tentar de novo.
      console.error('[ledger] grupo: falha ao lançar receita:', ledgerErr.message)
      await supabase.from('payments').update({ ledger_created: false }).eq('id', payment.id)
    }
  }

  // O carrinho usa um pagamento para várias reservas. Leia o split da
  // cobrança original, inclusive para as reservas que não são sua âncora.
  try {
    if (await hasCompanyLinkedOperator(list.map(b => b.operator_id))) {
      const { data: settledPayment, error } = await supabase.from('payments')
        .select('split_operator_id').eq('id', payment.id).single()
      if (error) throw error
      if (!settledPayment.split_operator_id) {
        const { gerarRepasses } = await import('../services/payouts.js')
        for (const b of list) {
          if (await hasCompanyLinkedOperator([b.operator_id])) {
            await gerarRepasses(b, Number(b.total_amount))
          }
        }
      }
    }
  } catch (error) {
    console.error('[payouts] repasse de empresa no grupo falhou:', error.message)
  }

  // 3) Contabilidade por perna + e-mail + notificações — por reserva.
  for (const b of list) {
    await recordLegAccounting(b, payment).catch((err) =>
      console.error('[ledger] contabilidade por perna (grupo) falhou booking=%s err=%s', b.id, err.message))
    await recordAffiliateCommission(b).catch((err) =>
      console.error('[afiliado] comissão (grupo) falhou booking=%s err=%s', b.id, err.message))
    if (primeiraAprovacao) {
      sendConfirmationEmail(b).catch((err) =>
        console.error('[email] confirmação (grupo) falhou:', err.message))
      notifyBookingPaid(b, payment)
    }
  }
}

// ── Comissão do programa de afiliados ───────────────────
// Gerada quando a reserva indicada é paga. % vem de system_settings
// (affiliate_commission_percent, padrão 5). O PIX sai nos dias 5 e 20, só de
// serviço concluído (lib/pagamentoAfiliado.js) — o admin marca como pago na tela
// Afiliados; payout_due_date é só a previsão pela data do serviço. Idempotente: índice único (booking_id, affiliate_id) faz o
// INSERT duplicado (webhook + polling) falhar com 23505, engolido em silêncio.
export async function recordAffiliateCommission(booking) {
  if (!booking?.affiliate_id) return
  // Trava anti-autoindicação (defesa em profundidade — a criação já ignora)
  if (booking.affiliate_id === booking.user_id) return
  // A comissão do afiliado sai da comissão da Turiva. Na loja própria do plano
  // Completo a Turiva não cobra nada, então não há o que dividir.
  const { vendasSemComissao } = await import('../services/lojaPedidos.js')
  if ((await vendasSemComissao([booking])).has(booking.id)) return

  const { data: st } = await supabase
    .from('system_settings').select('setting_value')
    .eq('setting_key', 'affiliate_commission_percent').maybeSingle()
  const pct = Number(st?.setting_value ?? 5)
  if (!(pct > 0)) return

  const total  = Number(booking.total_amount || 0)
  const amount = Math.round(total * pct) / 100 // total × pct% com 2 casas
  if (!(amount > 0)) return

  const { error } = await supabase.from('commissions').insert({
    booking_id:         booking.id,
    affiliate_id:       booking.affiliate_id,
    commission_model:   'percentage',
    commission_percent: pct,
    commission_amount:  amount,
    platform_amount:    Math.round((total - amount) * 100) / 100,
    operator_amount:    0,
    payout_status:      'pending',
    payout_due_date:    pagamentoDoConcluido([hojeJeri(), String(booking.service_date || '').slice(0, 10)].sort()[1]),
  })
  if (error) {
    if (error.code === '23505') return // já lançada (webhook+polling) — ok
    throw error
  }

  const fmtBRL = (v) => `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
  notifyUser({
    userId:      booking.affiliate_id,
    bookingId:   booking.id,
    templateKey: 'affiliate_commission',
    title:       'Você ganhou uma comissão! 🤑',
    body:        `Uma reserva indicada por você foi paga (${booking.booking_code}). Sua comissão de ${fmtBRL(amount)} é paga via PIX nos dias 5 e 20, depois que o serviço for concluído.`,
  })

  // WhatsApp automático pro afiliado — mesmo evento (pagamento aprovado).
  const { notifyAffiliateCommission } = await import('../services/whatsapp.js')
  notifyAffiliateCommission(supabase, { affiliateId: booking.affiliate_id, booking, amount })
    .catch((err) => console.error('[whatsapp] aviso de comissão falhou:', err.message))
}

function fmtDateBR(iso) {
  if (!iso) return 'a definir'
  const [y, m, d] = String(iso).slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

export async function sendConfirmationEmail(booking) {
  if (!booking?.user_id || isPrivateOperatorFixture(booking.id)) return

  const { data: user } = await supabase
    .from('users')
    .select('full_name, email')
    .eq('id', booking.user_id)
    .single()
  if (!user?.email) return

  let serviceName = null
  if (booking.service_type === 'tour' && booking.service_id) {
    const { data: tour } = await supabase
      .from('tours').select('name').eq('id', booking.service_id).maybeSingle()
    serviceName = tour?.name || 'Passeio'
  } else if (booking.service_type === 'transfer') {
    serviceName = [booking.origin_text, booking.destination_text]
      .filter(Boolean).join(' → ') || 'Transfer'
  }

  await sendBookingConfirmation({
    to:          user.email,
    name:        user.full_name?.split(' ')[0],
    bookingCode: booking.booking_code,
    serviceName,
    serviceDate: booking.service_date,
    serviceTime: booking.service_time,
    peopleCount: booking.people_count,
    totalAmount: booking.total_amount,
  })
}

export default router

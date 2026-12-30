import { MercadoPagoConfig, Payment, PaymentRefund } from 'mercadopago'
import { checkPilotPixReceiver } from './parking/pilotPixReceiver.js'

const accessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN || process.env.MP_ACCESS_TOKEN || ''
const testMode    = !accessToken || accessToken.startsWith('TEST-')

// Um config NOVO por chamada. O SDK guarda as opções da chamada dentro do config:
// com um só para todos, a chave de idempotência do último sinal ficava valendo
// para o Pix seguinte, e o Mercado Pago devolvia a cobrança de outro cliente.
const configMp = (token = accessToken) => new MercadoPagoConfig({ accessToken: token, options: { timeout: 10000 } })

// ── Marketplace OAuth (split de pagamentos) ───────────
// Credenciais do aplicativo marketplace (criado pelo lojista no painel MP).
const OAUTH_CLIENT_ID     = process.env.MP_CLIENT_ID || process.env.MP_MARKETPLACE_CLIENT_ID || ''
const OAUTH_CLIENT_SECRET = process.env.MP_CLIENT_SECRET || process.env.MP_MARKETPLACE_CLIENT_SECRET || ''

export function verificarRecebedorPixPiloto() {
  return checkPilotPixReceiver({ token: accessToken, expectedCollector: process.env.TURIVA_PILOT_PIX_COLLECTOR_ID })
}

export function isMarketplaceConfigured() {
  return !!(OAUTH_CLIENT_ID && OAUTH_CLIENT_SECRET)
}

// Cria um cliente de pagamento. Com sellerAccessToken, opera NA conta da
// operador (split); sem ele, usa o token da plataforma.
function paymentClientFor(sellerAccessToken) {
  if (sellerAccessToken) {
    return new Payment(configMp(sellerAccessToken))
  }
  return accessToken ? new Payment(configMp()) : null
}

// Valor em reais no formato que o Mercado Pago aceita.
//
// O gateway recusa com "Invalid value for transaction_amount" qualquer coisa
// que não seja um número positivo com no máximo 2 casas. E é fácil chegar aqui
// com lixo de ponto flutuante: acréscimo de temporada é percentual, e
// `5 * 1.15` dá 5.749999999999999 em JavaScript. Na tela isso aparece como
// "R$ 5,75" — o cliente vê um valor válido e o pagamento é recusado com uma
// mensagem que não diz nada.
//
// Trava na FRONTEIRA de propósito: é o último ponto por onde todo pagamento
// passa. Corrigir só na origem deixaria o próximo caminho novo desprotegido.
function valorParaMP(v, campo = 'transaction_amount') {
  const n = Math.round(Number(v) * 100) / 100
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`Valor inválido para ${campo}: ${v}`)
  }
  return n
}

// Formata uma data no padrão que o Mercado Pago espera em date_of_expiration:
// ISO 8601 com offset (ex.: 2026-06-24T21:45:00.000+00:00). O MP pode recusar o
// formato UTC com "Z".
function mpDate(d) {
  const pad = (n) => String(n).padStart(2, '0')
  const off  = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const oh   = pad(Math.floor(Math.abs(off) / 60))
  const om   = pad(Math.abs(off) % 60)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
         `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.000${sign}${oh}:${om}`
}

export async function createPixPayment({ sinalKey, sinalVence, sinalRecebedor, amount, description, payerEmail, payerName, payerDoc, externalRef, sellerAccessToken, applicationFee }) {
  const client = paymentClientFor(sellerAccessToken)
  // Sem token nenhum (nem da plataforma, nem do operador) = configuração
  // ausente. Erro claro em vez de um PIX falso que só "expira".
  if (!client) throw new Error('Mercado Pago não configurado: falta o Access Token (MP_ACCESS_TOKEN) no servidor.')
  if (!payerEmail) throw semEmailDoComprador()

  // Render expõe RENDER_EXTERNAL_URL automaticamente; API_BASE_URL como fallback manual
  const apiBase = process.env.RENDER_EXTERNAL_URL || process.env.API_BASE_URL || ''
  const notificationUrl = apiBase ? `${apiBase}/api/payments/webhook` : undefined

  const body = {
    transaction_amount: valorParaMP(amount),
    description,
    payment_method_id:  'pix',
    external_reference: String(externalRef),
    // Validade explícita do QR (30 min) — não depende do padrão do MP.
    date_of_expiration: mpDate(sinalVence?new Date(sinalVence):new Date(Date.now() + 30 * 60 * 1000)),
    ...(notificationUrl ? { notification_url: notificationUrl } : {}),
    payer: {
      email: payerEmail,
      ...nomeDoPagador(payerName),
      // Identificação do pagador (o Payment Brick envia o CPF/CNPJ no PIX)
      ...identificacaoDoPagador(payerDoc),
    },
  }
  // Split: comissão da plataforma quando o pagamento cai na conta do operador
  if (sellerAccessToken && applicationFee > 0) {
    // A comissão também passa pela trava: `application_fee` com casas demais é
    // recusado pelo mesmo motivo, e ela nasce de um percentual.
    body.application_fee = valorParaMP(applicationFee, 'application_fee')
  }

  const response = await client.create(sinalKey?{body,requestOptions:{idempotencyKey:sinalKey}}:{body})
  if(sinalKey&&(response.live_mode!==true||String(response.collector_id)!==String(sinalRecebedor||process.env.TURIVA_SINAL_REAL_RECEBEDOR_MP)||response.external_reference!==String(externalRef)||Math.round(Number(response.transaction_amount)*100)!==Math.round(amount*100)))throw Error('Divergência na emissão do Pix')

  return {
    mp_id:         String(response.id),
    status:        response.status,
    status_detail: response.status_detail || null,
    pix_code:      response.point_of_interaction?.transaction_data?.qr_code,
    qr_base64:     response.point_of_interaction?.transaction_data?.qr_code_base64,
    expires_at:    response.date_of_expiration,
  }
}

// ── Snapshot do pagamento, seguro para guardar ───────────────────────────────
// `raw_response_json` fica no banco para sempre e é lido no painel. A resposta
// CRUA do Mercado Pago carrega o CPF completo do portador e do pagador — dado
// que não precisamos guardar para conciliar nada. Aqui fica só o que serve para
// cruzar com o extrato: quem recebeu, quanto, quando, e quanto o gateway
// cobrou. Nunca token, nunca CVV, nunca número de cartão, nunca CPF.
export function sanitizedPaymentResult(response) {
  return {
    payment_id:         response?.id == null ? null : String(response.id),
    status:             response?.status || null,
    status_detail:      response?.status_detail || null,
    payment_method_id:  response?.payment_method_id || null,
    payment_type_id:    response?.payment_type_id || null,
    collector_id:       response?.collector_id == null ? null : String(response.collector_id),
    transaction_amount: response?.transaction_amount == null ? null : Number(response.transaction_amount),
    installments:       response?.installments == null ? null : Number(response.installments),
    external_reference: response?.external_reference == null ? null : String(response.external_reference),
    card_last_four:     response?.card?.last_four_digits || null,
    // Conciliação: quando aprovou, quanto o MP cobrou de taxa e quanto sobrou
    // líquido. Sem isto a taxa real só existia no extrato deles.
    date_approved:      response?.date_approved || null,
    fee_amount: Array.isArray(response?.fee_details)
      ? Math.round(response.fee_details.reduce((soma, f) => soma + (Number(f?.amount) || 0), 0) * 100) / 100
      : null,
    net_received_amount: response?.transaction_details?.net_received_amount == null
      ? null : Number(response.transaction_details.net_received_amount),
  }
}

// O Mercado Pago exige o e-mail REAL do pagador. Identidade fictícia derruba a
// aprovação e cega o antifraude — e ainda grava no banco um comprador que não
// existe. Quando a conta não tem e-mail o problema é do cadastro, não do
// servidor: 422 dizendo o que corrigir, em vez de um 500 que faz o cliente
// repetir a tentativa para sempre.
function semEmailDoComprador() {
  const err = new Error('Sua conta está sem e-mail cadastrado, e o Mercado Pago exige o e-mail do pagador. Adicione um e-mail no seu perfil e tente de novo.')
  err.status = 422
  return err
}

// ── Documento do pagador ─────────────────────────────────────────────────────
// CPF e CNPJ têm dígitos verificadores. Conferir aqui é o que transforma
// "Invalid user identification number" — a mensagem crua do gateway, que não
// diz ao cliente o que fazer — num erro que aponta o campo errado ANTES de
// tentar cobrar.
function documentoValido(digitos) {
  const d = String(digitos || '').replace(/\D/g, '')
  if (/^(\d)\1+$/.test(d)) return false          // 111.111.111-11 e afins passam na conta

  if (d.length === 11) {
    const dv = (ate) => {
      let soma = 0
      for (let i = 0; i < ate; i++) soma += Number(d[i]) * (ate + 1 - i)
      const r = (soma * 10) % 11
      return r === 10 ? 0 : r
    }
    return dv(9) === Number(d[9]) && dv(10) === Number(d[10])
  }

  if (d.length === 14) {
    const dv = (ate) => {
      const pesos = ate === 12 ? [5,4,3,2,9,8,7,6,5,4,3,2] : [6,5,4,3,2,9,8,7,6,5,4,3,2]
      let soma = 0
      for (let i = 0; i < ate; i++) soma += Number(d[i]) * pesos[i]
      const r = soma % 11
      return r < 2 ? 0 : 11 - r
    }
    return dv(12) === Number(d[12]) && dv(13) === Number(d[13])
  }

  return false   // 12 ou 13 dígitos não são nem CPF nem CNPJ
}

// O bloco `identification` como o Mercado Pago espera. Devolve {} quando não há
// documento: mandar `{ type: 'CPF', number: undefined }` é o que produzia
// "Invalid user identification number" — o campo ia vazio, não ausente.
function identificacaoDoPagador(payerDoc, { obrigatorio = false } = {}) {
  const d = String(payerDoc || '').replace(/\D/g, '')
  if (!d) {
    if (obrigatorio) throw documentoInvalido('O CPF do titular é obrigatório para pagar com cartão.')
    return {}
  }
  if (!documentoValido(d)) {
    throw documentoInvalido(d.length === 14
      ? 'O CNPJ informado não é válido. Confira os números e tente de novo.'
      : 'O CPF informado não é válido. Confira os números e tente de novo.')
  }
  return { identification: { type: d.length === 14 ? 'CNPJ' : 'CPF', number: d } }
}

function documentoInvalido(mensagem) {
  const err = new Error(mensagem)
  err.status = 422
  return err
}

// Telefone do pagador no formato do Mercado Pago (DDD e número separados).
// Devolve null quando não dá para afirmar que é um telefone brasileiro válido —
// mandar lixo é pior que não mandar: o antifraude lê como dado inconsistente.
function telefoneDoPagador(phone) {
  let d = String(phone || '').replace(/\D/g, '')
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2)   // tira o código do país
  if (d.length < 10 || d.length > 11) return null           // DDD + 8 ou 9 dígitos
  return { area_code: d.slice(0, 2), number: d.slice(2) }
}

// Nome do pagador como o Mercado Pago espera, sem inventar ninguém: só manda o
// que existe de verdade.
function nomeDoPagador(payerName) {
  const partes = String(payerName || '').trim().split(/\s+/).filter(Boolean)
  return {
    ...(partes[0] ? { first_name: partes[0] } : {}),
    ...(partes.length > 1 ? { last_name: partes.slice(1).join(' ') } : {}),
  }
}

// =============================================================================
// MOTOR DE PERNAS (Etapa 2, Onda A) — split nativo N-recebedores
// =============================================================================
// "Split de pagamentos" do Mercado Pago Brasil: 1 pagamento com N
// `disbursements`, cada um com collector_id (mp_user_id da coop) + amount +
// application_fee (comissão da plataforma sobre a fatia daquela perna).
// DIFERENTE do split de 1 recebedor acima (sellerAccessToken + application_fee
// simples, que cria o pagamento NA conta da coop): aqui o pagamento é criado
// com o token da PLATAFORMA, que distribui para várias contas ao mesmo tempo.
// Requer a aplicação marketplace com "Split de pagamentos" habilitado no
// painel do MP — NÃO validado em produção/sandbox real neste ambiente (sem
// acesso a uma conta MP com o recurso ativo). Ver Riscos/Objeções do handoff.
export function buildDisbursements(recipients) {
  return recipients.map((r) => ({
    amount:              Math.round(r.amount * 100) / 100,
    collector_id:        Number(r.collectorId),
    ...(r.applicationFee > 0 ? { application_fee: Math.round(r.applicationFee * 100) / 100 } : {}),
    external_reference:  r.externalReference,
  }))
}

// ⚠️ NÃO FUNCIONA. Mesmo endpoint (POST /v1/payments) e mesmo parâmetro que o
// Mercado Pago recusou em produção com cartão:
//
//     "The name of the following parameters is wrong : [disbursements]"
//
// Foi escrito para o motor de pernas (multi-recebedor) e nunca chegou a ser
// exercitado — está atrás de uma flag desligada. Fica documentado aqui para
// que ninguém ligue a flag esperando que funcione: o campo não é aceito.
export async function createPixPaymentSplit({ amount, description, payerEmail, payerName, payerDoc, externalRef, disbursements }) {
  if (!accessToken) throw new Error('Mercado Pago não configurado: falta o Access Token da plataforma (MP_ACCESS_TOKEN) para o split multi-recebedor.')
  if (!disbursements?.length) throw new Error('Split multi-recebedor exige ao menos 1 disbursement.')
  if (!payerEmail) throw semEmailDoComprador()

  const client = new Payment(configMp())
  const apiBase = process.env.RENDER_EXTERNAL_URL || process.env.API_BASE_URL || ''
  const notificationUrl = apiBase ? `${apiBase}/api/payments/webhook` : undefined

  const body = {
    transaction_amount: valorParaMP(amount),
    description,
    payment_method_id:  'pix',
    external_reference: String(externalRef),
    date_of_expiration: mpDate(new Date(Date.now() + 30 * 60 * 1000)),
    ...(notificationUrl ? { notification_url: notificationUrl } : {}),
    payer: {
      email: payerEmail,
      ...nomeDoPagador(payerName),
      ...identificacaoDoPagador(payerDoc),
    },
    disbursements,
  }

  const response = await client.create({ body })

  return {
    mp_id:         String(response.id),
    status:        response.status,
    status_detail: response.status_detail || null,
    pix_code:      response.point_of_interaction?.transaction_data?.qr_code,
    qr_base64:     response.point_of_interaction?.transaction_data?.qr_code_base64,
    expires_at:    response.date_of_expiration,
  }
}

// ── Mapa de recusas → chave i18n ──────────────────────
const REJECTION_MAP = {
  cc_rejected_insufficient_amount:    'payment.rejected.insufficient_amount',
  cc_rejected_bad_filled_security_code: 'payment.rejected.bad_cvv',
  cc_rejected_bad_filled_date:        'payment.rejected.bad_date',
  cc_rejected_bad_filled_card_number: 'payment.rejected.bad_number',
  cc_rejected_high_risk:              'payment.rejected.high_risk',
  cc_rejected_call_for_authorize:     'payment.rejected.call_authorize',
  cc_rejected_card_disabled:          'payment.rejected.card_disabled',
  cc_rejected_duplicated_payment:     'payment.rejected.duplicated',
}

export function mapRejectionKey(statusDetail) {
  return REJECTION_MAP[statusDetail] || 'payment.rejected.generic'
}

// ── Pagamento com cartão de crédito ou débito ─────────
export async function createCardPayment({
  amount,
  description,
  installments = 1,
  paymentMethodId,
  cardToken,
  issuerId,
  payerEmail,
  payerName,
  payerDoc,
  payerPhone,
  payerRegistrationDate,
  item,
  // Injetável para o teste exercitar o CORPO enviado ao Mercado Pago sem rede.
  paymentClient,
  externalRef,
  idempotencyKey,
  deviceId,
  sellerAccessToken,
  applicationFee,
  threeDSecure = false,
}) {
  // Com split, opera na conta do operador; sem split, na conta da plataforma.
  // Sem fallback fake para cartão — erro propaga para o caller.
  const client = paymentClient || paymentClientFor(sellerAccessToken)
  if (!client) throw new Error('Mercado Pago não configurado (access token ausente)')
  // Sem chave de idempotência não se cobra. Inventar uma aqui destrói a única
  // proteção que existe contra cobrança dupla: chave nova = compra nova para o
  // Mercado Pago, e o retry de um timeout vira uma segunda cobrança real.
  if (!idempotencyKey) throw new Error('payment_attempt_id ausente; pagamento não criado.')
  if (!payerEmail) throw semEmailDoComprador()

  const body = {
    transaction_amount: valorParaMP(amount),
    description,
    installments:       Number(installments) || 1,
    payment_method_id:  paymentMethodId,
    token:              cardToken,
    statement_descriptor: 'TURIVA',
    external_reference: externalRef,
    payer: {
      email:          payerEmail,
      ...nomeDoPagador(payerName),
      // Era o único caminho que mandava `identification` SEMPRE e SEMPRE como
      // CPF: sem documento ia `number: undefined`, e um CNPJ de 14 dígitos ia
      // rotulado como CPF. Os dois casos o Mercado Pago recusa com
      // "Invalid user identification number".
      ...identificacaoDoPagador(payerDoc, { obrigatorio: true }),
    },
  }

  // ── additional_info: o que o antifraude realmente lê ────────────────────
  // O Mercado Pago documenta este bloco como um dos que mais pesam na
  // aprovação de cartão. Sem ele a cobrança chega "nua": um valor, um cartão e
  // nada que explique O QUE está sendo comprado nem QUEM é o comprador — e
  // compra sem contexto, de vendedor novo, é lida como risco. É uma das causas
  // documentadas de cc_rejected_high_risk.
  //
  // Tudo aqui é dado REAL do pedido e do cadastro. Campo que não existe é
  // OMITIDO: mandar telefone ou nome inventado piora, não melhora.
  const telefone = telefoneDoPagador(payerPhone)
  const pagadorInfo = {
    ...nomeDoPagador(payerName),
    ...(telefone ? { phone: telefone } : {}),
    // Há quanto tempo é cliente. Conta nova comprando alto é o padrão de
    // fraude; conta antiga é o contrário — e o MP só sabe se contarmos.
    ...(payerRegistrationDate ? { registration_date: payerRegistrationDate } : {}),
  }
  if (item || Object.keys(pagadorInfo).length) {
    body.additional_info = {
      ...(item ? { items: [{
        id:          String(item.id),
        title:       String(item.title || '').slice(0, 256),
        description: String(item.description || item.title || '').slice(0, 256),
        category_id: 'travels',
        quantity:    Number(item.quantity) || 1,
        unit_price:  valorParaMP(item.unit_price ?? amount, 'unit_price'),
      }] } : {}),
      ...(Object.keys(pagadorInfo).length ? { payer: pagadorInfo } : {}),
    }
  }

  // issuer_id é opcional — não enviar quando undefined para evitar rejeição MP
  if (issuerId) body.issuer_id = String(issuerId)

  // 3-D Secure. No Brasil o Mercado Pago EXIGE autenticação do emissor para
  // cartão de DÉBITO: sem isto o pagamento é recusado, e era por isso que a
  // opção de débito não funcionava.
  //
  // 'optional' e não 'mandatory' de propósito: o desafio só aparece quando o
  // emissor pede. Obrigar todo mundo a passar pela tela do banco derruba
  // conversão sem necessidade.
  //
  // Ligado também no CRÉDITO: ali o 3DS não é exigido, mas é o mecanismo que o
  // Mercado Pago documenta para reverter recusa por risco (cc_rejected_high_risk).
  // Autenticado pelo emissor, a responsabilidade pela fraude passa para ele — e
  // o risco deixa de ser motivo para recusar.
  if (threeDSecure) body.three_d_secure_mode = 'optional'

  // Split: comissão da plataforma quando o pagamento cai na conta do operador
  if (sellerAccessToken && applicationFee > 0) {
    // A comissão também passa pela trava: `application_fee` com casas demais é
    // recusado pelo mesmo motivo, e ela nasce de um percentual.
    body.application_fee = valorParaMP(applicationFee, 'application_fee')
  }

  const response = await client.create({
    body,
    // X-Idempotency-Key protege contra COBRAR DUAS VEZES quando a mesma
    // tentativa é reenviada (timeout de rede, cliente tocando de novo).
    //
    // Ela NÃO pode ser a reserva: a chave é por TENTATIVA. Com booking.id, o
    // cliente cujo cartão foi recusado tentava de novo e o Mercado Pago
    // devolvia a MESMA cobrança recusada, sem nem tocar no cartão novo — e a
    // gravação estourava a unicidade de gateway_transaction_id, jogando o erro
    // do banco na cara do cliente. Quem chama manda uma chave por tentativa
    // (o token do cartão serve: é de uso único).
    requestOptions: {
      idempotencyKey,
      // X-Meli-Session-Id: identifica o APARELHO para o antifraude. O Mercado
      // Pago documenta este sinal como um dos que mais pesam na aprovação —
      // sem ele, compra legítima de aparelho desconhecido vira risco e volta
      // como cc_rejected_high_risk. O SDK envia o header a partir daqui.
      ...(deviceId ? { meliSessionId: String(deviceId) } : {}),
    },
  })

  // Extrai juro de parcelamento da lista de fees retornada pelo MP
  return respostaDoCartao(response, installments)
}

// A forma do resultado de um cartão, usada pelos DOIS caminhos de cobrança
// (application_fee e disbursements). Duas cópias divergiriam, e o que a rota lê
// daqui alimenta a linha de `payments` — divergência aqui vira dado errado no
// banco.
function respostaDoCartao(response, installments) {
  const financingFee = (response.fees || [])
    .filter((f) => f.fee_id === 'FINANCING_FEE' || (f.type && /juros|interest|financing/i.test(f.type)))
    .reduce((acc, f) => acc + (Number(f.value) || 0), 0)

  return {
    mp_id:                  String(response.id),
    status:                 response.status,
    status_detail:          response.status_detail || null,
    installments:           response.installments || installments,
    installment_amount:     response.transaction_details?.installment_amount ?? null,
    installment_fee_amount: financingFee > 0 ? financingFee : null,
    card_last_four:         response.card?.last_four_digits ?? null,
    card_brand:             response.payment_method_id ?? null,
    card_holder_name:       response.card?.cardholder?.name ?? null,
    // Desafio do emissor: quando existe, o pagamento NÃO está resolvido — o
    // cliente precisa autenticar no banco dele e só depois o status muda.
    // Devolver null quando não há é o caso comum (crédito, e débito que o
    // emissor liberou sem desafio).
    three_ds:               response.three_ds_info?.external_resource_url
      ? {
          url:  response.three_ds_info.external_resource_url,
          creq: response.three_ds_info.creq || null,
        }
      : null,
    // Quem recebeu de fato. Com split é a conta do operador; sem split, a da
    // plataforma. É o que permite conferir se o split saiu como esperado.
    collector_id:           response.collector_id == null ? null : String(response.collector_id),
    raw:                    sanitizedPaymentResult(response),
  }
}

// Acha a cobrança pelo external_reference (o id da reserva).
//
// No Checkout Pro o pagamento nasce na página do Mercado Pago, e o id dele só
// chega até nós pelo webhook. Se o webhook atrasa, falha ou é rejeitado, a
// reserva ficaria pendente para sempre e o cliente encalharia na tela de
// "confirmando". Esta busca é a saída independente: a tela de status pergunta
// direto ao gateway, sem depender de ninguém avisar.
export async function buscarPagamentoPorReferencia(externalRef, sellerAccessToken, paymentClient, opcoes = {}) {
  const client = paymentClient || paymentClientFor(sellerAccessToken)
  if (!client) return null
  try {
    const r = await client.search({
      options: { external_reference: String(externalRef), sort: 'date_created', criteria: 'desc', limit: 10 },
    })
    let achados = r?.results || []
    if (!achados.length) return null

    // `desdeISO` é o corte que separa "esta tentativa" de "as anteriores".
    //
    // Uma reserva pode ter várias tentativas ao longo de dias, e a busca traz
    // TODAS. Sem o corte, uma recusa de ontem era atribuída à linha de hoje —
    // foi exatamente isso que derrubou uma reserva já paga. Com ele, só entram
    // cobranças criadas a partir do nascimento da linha que estamos resolvendo.
    // Pediram o corte e não deu para calculá-lo? Então NÃO dá para dizer a que
    // tentativa a cobrança pertence. Só a aprovação passa — ela é segura em
    // qualquer tentativa da mesma reserva; a recusa não.
    if ('desdeISO' in opcoes && !Number.isFinite(new Date(opcoes.desdeISO || '').getTime())) {
      console.warn('[mp] busca por referência sem data de corte — só aprovação será considerada')
      return achados.find((p) => p.status === 'approved') || null
    }

    if (opcoes.desdeISO) {
      const corte = new Date(opcoes.desdeISO).getTime() - 60_000   // 1 min de folga p/ relógios
      achados = achados.filter((p) => {
        const t = new Date(p.date_created || 0).getTime()
        return Number.isFinite(t) && t >= corte
      })
      if (!achados.length) return null
    }

    // Aprovado tem prioridade sobre tentativa recusada anterior: o cliente pode
    // ter errado o cartão e acertado na segunda, e a reserva vale pela que deu
    // certo. Sem isso, uma recusa antiga esconderia o pagamento que passou.
    return achados.find((p) => p.status === 'approved') || achados[0]
  } catch (err) {
    console.error('[mp] busca por external_reference=%s falhou: %s', externalRef, err?.message)
    return null
  }
}

// A cobrança COMPLETA, não só o status. O webhook do Checkout Pro precisa do
// `external_reference` para descobrir a qual reserva o pagamento pertence — o
// id dele nasce na página do Mercado Pago e chega aqui sem contexto nenhum.
export async function getMpPaymentCompleto(mpId, sellerAccessToken) {
  const client = paymentClientFor(sellerAccessToken)
  if (!client) return null
  try {
    return await client.get({ id: mpId })
  } catch (err) {
    console.error('[mp] consulta completa do pagamento %s falhou: %s', mpId, err?.message)
    return null
  }
}

// Encerra um Pix que passou do prazo sem pagamento. Devolve o estado final: se o
// cliente pagou no último segundo, o Mercado Pago recusa e vem 'approved'.
export async function cancelarPagamentoMp(mpId, sellerAccessToken) {
  const client = paymentClientFor(sellerAccessToken)
  if (!client) return null
  try { await client.cancel({ id: mpId }) } catch (err) { console.error('[mp] cancelamento do Pix vencido falhou:', err?.message) }
  return getMpPaymentCompleto(mpId, sellerAccessToken)
}

// Devolve ao cliente, tudo ou uma parte. No sinal dividido, a cobrança é da conta da
// agência, e o Mercado Pago tira de cada conta a parte dela. Mesma chave = mesma devolução.
export async function devolverPagamentoMp(mpId, { valor = null, sellerAccessToken, chave }) {
  const token = sellerAccessToken || accessToken
  if (!token) throw new Error('Mercado Pago não configurado')
  const refund = new PaymentRefund(configMp(token)), requestOptions = { idempotencyKey: chave }
  return valor == null ? refund.total({ payment_id: mpId, requestOptions }) : refund.create({ payment_id: mpId, body: { amount: valorParaMP(valor, 'amount') }, requestOptions })
}

export async function getMpPaymentStatus(mpId, sellerAccessToken) {
  // Uma cobrança só existe para a conta que a criou. Consultar com o token
  // ERRADO devolve "não encontrado", e quem chama não distingue isso de "ainda
  // pendente" — o pagamento fica pendente para sempre.
  //
  // Foi exatamente o que aconteceu: PIX aprovado no Mercado Pago, reserva
  // parada em `awaiting_payment`. A conciliação usava o token do operador
  // sempre que a reserva tinha um operador conectado, mesmo quando a cobrança
  // tinha sido feita na conta da PLATAFORMA (sem split).
  //
  // Então tenta o token informado e, se ele não achar, tenta o da plataforma.
  // Duas contas, duas tentativas — e é barato: só acontece quando a primeira
  // falha. Nunca devolve palpite: sem resposta de nenhuma das duas, devolve
  // null e quem chamou deixa o pagamento como está.
  const tentativas = sellerAccessToken ? [sellerAccessToken, null] : [null]

  let ultimoErro = null
  for (const token of tentativas) {
    const client = paymentClientFor(token)
    if (!client) continue
    try {
      const r = await client.get({ id: mpId })
      if (r?.status) return r.status
    } catch (err) {
      ultimoErro = err
    }
  }
  if (ultimoErro) throw ultimoErro
  return null
}

// Taxa REAL cobrada pelo Mercado Pago numa cobrança (soma de `fee_details`),
// para o razão registrar o custo exato em vez da estimativa de tabela. Devolve
// { fee_amount, net } ou null (cobrança não encontrada / sem detalhe de taxa).
// Nunca lança — conciliação é best-effort e cai na estimativa se falhar.
export async function getMpPaymentFee(mpId, sellerAccessToken) {
  const tentativas = sellerAccessToken ? [sellerAccessToken, null] : [null]
  for (const token of tentativas) {
    const client = paymentClientFor(token)
    if (!client) continue
    try {
      const r = await client.get({ id: mpId })
      if (!r?.status) continue
      const fee = Array.isArray(r.fee_details)
        ? Math.round(r.fee_details.reduce((s, f) => s + (Number(f?.amount) || 0), 0) * 100) / 100
        : null
      if (fee == null) return null
      const net = r.transaction_details?.net_received_amount == null
        ? null : Number(r.transaction_details.net_received_amount)
      return { fee_amount: fee, net }
    } catch { /* tenta a próxima conta */ }
  }
  return null
}

// Auditoria: a cobrança COMPLETA no Mercado Pago, não só o status.
// `getMpPaymentStatus` devolve uma string — suficiente para decidir o fluxo,
// inútil para descobrir POR QUE uma cobrança foi recusada. Aqui vem o
// status_detail, o meio de pagamento, as parcelas e a comissão aplicada.
// Nada sensível: o MP nunca devolve número completo nem CVV.
export async function getMpPaymentAudit(mpId, sellerAccessToken) {
  const tentativas = sellerAccessToken ? [sellerAccessToken, null] : [null]
  let ultimoErro = null
  for (const token of tentativas) {
    const client = paymentClientFor(token)
    if (!client) continue
    try {
      const r = await client.get({ id: mpId })
      if (!r?.status) continue
      return {
        conta_consultada:    token ? 'operador' : 'plataforma',
        payment_id:          String(r.id),
        status:              r.status,
        status_detail:       r.status_detail,
        payment_method_id:   r.payment_method_id,
        payment_type_id:     r.payment_type_id,
        installments:        r.installments,
        transaction_amount:  r.transaction_amount,
        application_fee:     r.application_fee ?? null,
        external_reference:  r.external_reference,
        date_created:        r.date_created,
        date_approved:       r.date_approved,
        // E-mail do pagador só como domínio — o suficiente para comparar com a
        // conta recebedora sem despejar dado pessoal no relatório.
        payer_email_dominio: r.payer?.email ? String(r.payer.email).split('@')[1] : null,
        collector_id:        r.collector_id ?? null,
        payer_id:            r.payer?.id ?? null,
        card_last_four:      r.card?.last_four_digits ?? null,
        live_mode:           r.live_mode ?? null,
      }
    } catch (err) { ultimoErro = err }
  }
  if (ultimoErro) throw ultimoErro
  return null
}

// ── Checkout Pro: a cobrança acontece na página do Mercado Pago ──────────────
//
// No Checkout API (Bricks) o cartão é digitado no NOSSO site e nós criamos a
// cobrança. O Mercado Pago avalia o risco de uma transação num site que ele não
// controla, de um vendedor sem histórico de cartão — e recusa por risco
// (cc_rejected_high_risk) mesmo com tudo que ele documenta sendo enviado.
//
// No Checkout Pro o comprador vai para a página DELES. Muda quem está avaliando
// o quê: o MP faz o próprio fingerprint do aparelho, e se o comprador tiver
// conta (a maioria tem) ele entra logado, com histórico e cartões salvos. O
// antifraude passa a avaliar uma PESSOA conhecida, não um cartão anônimo.
//
// Mesma conta, mesmo contrato, mesmo split. O que muda é onde o cartão é
// digitado — e o PIX continua no fluxo próprio, que já funciona.
export async function criarPreferenciaCheckoutPro({
  amount, description, externalRef, bookingId,
  payerEmail, payerName, payerDoc, payerPhone,
  maxInstallments, backUrl, sellerAccessToken, applicationFee, item,
  somenteComConta = false,
}) {
  const token = sellerAccessToken || accessToken
  if (!token) throw new Error('Mercado Pago não configurado: falta o Access Token.')
  if (!payerEmail) throw semEmailDoComprador()

  const apiBase = process.env.RENDER_EXTERNAL_URL || process.env.API_BASE_URL || ''
  const notificationUrl = apiBase ? `${apiBase}/api/payments/webhook` : undefined
  const telefone = telefoneDoPagador(payerPhone)

  const body = {
    items: [{
      id:          String(item?.id || bookingId),
      title:       String(item?.title || description || 'Reserva').slice(0, 256),
      description: String(item?.description || item?.title || description || 'Reserva').slice(0, 256),
      category_id: 'travels',
      quantity:    1,
      currency_id: 'BRL',
      unit_price:  valorParaMP(amount),
    }],
    payer: {
      email: payerEmail,
      ...nomeDoPagador(payerName),
      ...identificacaoDoPagador(payerDoc),
      ...(telefone ? { phone: { area_code: telefone.area_code, number: telefone.number } } : {}),
    },
    // Quem paga volta para a tela de processamento, que consulta o status. Não
    // confiamos no retorno para confirmar nada: quem confirma é o webhook e o
    // polling, como no fluxo atual. O back_url só traz o cliente de volta.
    ...(backUrl ? {
      back_urls: { success: backUrl, pending: backUrl, failure: backUrl },
      auto_return: 'approved',
    } : {}),
    external_reference: String(externalRef),
    ...(notificationUrl ? { notification_url: notificationUrl } : {}),
    statement_descriptor: 'TURIVA',
    // `purpose: 'wallet_purchase'` restringe o checkout a quem TEM conta no
    // Mercado Pago e está logado. Sem ele, qualquer um paga como convidado.
    //
    // A escolha não é óbvia, e por isso é configurável. O que sabemos por teste:
    // com o comprador LOGADO a cobrança aprova; como CONVIDADO é recusada por
    // risco (operações 176622831007 e 176632829177, mesma reserva, mesmo dia).
    // O Mercado Pago compensa a falta de histórico da conta recebedora com o
    // histórico do comprador — quando ele existe.
    //
    // Restringir troca "recusa na cara do cliente" por "esse cliente não usa
    // cartão". É melhor, mas não é de graça: quem não tem conta fica só com o
    // PIX. Só vale porque o PIX funciona e está na mesma tela — se não
    // estivesse, isto seria fechar a porta.
    ...(somenteComConta ? { purpose: 'wallet_purchase' } : {}),
    payment_methods: {
      // PIX e boleto ficam de fora: o PIX tem fluxo próprio no app, que já
      // funciona, e boleto não é oferecido. Aqui é o caminho do CARTÃO.
      excluded_payment_types: [{ id: 'ticket' }, { id: 'bank_transfer' }, { id: 'atm' }],
      installments: Number(maxInstallments) || 12,
    },
    // Comissão da plataforma quando a cobrança cai na conta do operador. No
    // Checkout Pro o campo chama `marketplace_fee`, não `application_fee`.
    ...(sellerAccessToken && applicationFee > 0
      ? { marketplace_fee: valorParaMP(applicationFee, 'marketplace_fee') } : {}),
  }

  const r = await fetch('https://api.mercadopago.com/checkout/preferences', {
    method:  'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
  })
  const resposta = await r.json().catch(() => null)
  if (!r.ok) {
    const err = new Error(resposta?.message || `Mercado Pago recusou a preferência (${r.status})`)
    err.status = r.status >= 400 && r.status < 500 ? 422 : 502
    throw err
  }

  // sandbox_init_point só existe com credencial de teste; em produção é o
  // init_point. Preferir o que combina com o token evita mandar o cliente para
  // um checkout que não corresponde à cobrança.
  const sandbox = String(token).startsWith('TEST-')
  return {
    preference_id: String(resposta.id),
    redirect_url:  (sandbox ? resposta.sandbox_init_point : resposta.init_point) || resposta.init_point,
  }
}

// ── Diagnóstico: o que ESTA conta pode aceitar ───────────────────────────────
//
// PIX aprovando e cartão sempre recusando não é coincidência estatística: são
// habilitações diferentes na conta do Mercado Pago. PIX costuma valer assim que
// a conta existe; receber cartão exige verificação de identidade e liberação —
// e enquanto ela não sai, a cobrança volta como recusa genérica de risco, sem
// dizer que o problema é de cadastro.
//
// Em vez de inferir isso de fora, pergunta: quem é a conta e o que ela aceita.
async function mpGet(caminho, token) {
  const r = await fetch(`https://api.mercadopago.com${caminho}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const corpo = await r.json().catch(() => null)
  if (!r.ok) {
    const err = new Error(corpo?.message || `Mercado Pago respondeu ${r.status}`)
    err.status = r.status
    throw err
  }
  return corpo
}

export async function diagnosticoDaConta(sellerAccessToken) {
  const token = sellerAccessToken || accessToken
  if (!token) return { erro: 'Sem access token para consultar.' }

  // Token de sandbox e de produção têm prefixos diferentes. Vale conferir: um
  // token TEST- em produção explica sozinho um monte de comportamento estranho.
  const resultado = { ambiente: token.startsWith('TEST-') ? 'sandbox' : 'production' }

  try {
    const eu = await mpGet('/users/me', token)
    resultado.conta = {
      id:        eu?.id == null ? null : String(eu.id),
      apelido:   eu?.nickname || null,
      site:      eu?.site_id || null,
      tipo:      eu?.user_type || null,
      // `tags` costuma trazer marcas como 'normal', 'test_user', restrições de
      // conta. É onde aparece se a conta está limitada.
      tags:      Array.isArray(eu?.tags) ? eu.tags : [],
      status:    eu?.status || null,
    }
  } catch (err) {
    resultado.conta = { erro: err.message, http: err.status || null }
  }

  try {
    const metodos = await mpGet('/v1/payment_methods', token)
    const porTipo = {}
    for (const m of Array.isArray(metodos) ? metodos : []) {
      const tipo = m?.payment_type_id || 'desconhecido'
      ;(porTipo[tipo] ||= []).push({ id: m.id, nome: m.name, status: m.status })
    }
    resultado.metodos = porTipo
    // A resposta do que interessa, sem precisar ler a lista inteira.
    const ativos = (lista) => (lista || []).filter((m) => m.status === 'active').length
    resultado.resumo = {
      credito_ativo: ativos(porTipo.credit_card),
      debito_ativo:  ativos(porTipo.debit_card),
      pix_ativo:     ativos(porTipo.bank_transfer),
    }
  } catch (err) {
    resultado.metodos = { erro: err.message, http: err.status || null }
  }

  return resultado
}

// ── OAuth: autorização e troca de código ──────────────
export function buildOAuthAuthorizeUrl({ redirectUri, state }) {
  const params = new URLSearchParams({
    client_id:     OAUTH_CLIENT_ID,
    response_type: 'code',
    platform_id:   'mp',
    redirect_uri:  redirectUri,
    ...(state ? { state } : {}),
  })
  return `https://auth.mercadopago.com.br/authorization?${params.toString()}`
}

async function oauthToken(payload) {
  const res = await fetch('https://api.mercadopago.com/oauth/token', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body:    JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.message || data.error || `Mercado Pago OAuth erro ${res.status}`)
  return data // { access_token, refresh_token, user_id, public_key, expires_in, live_mode, ... }
}

export function exchangeOAuthCode({ code, redirectUri }) {
  return oauthToken({
    client_id:     OAUTH_CLIENT_ID,
    client_secret: OAUTH_CLIENT_SECRET,
    grant_type:    'authorization_code',
    code,
    redirect_uri:  redirectUri,
  })
}

export function refreshOAuthToken({ refreshToken }) {
  return oauthToken({
    client_id:     OAUTH_CLIENT_ID,
    client_secret: OAUTH_CLIENT_SECRET,
    grant_type:    'refresh_token',
    refresh_token: refreshToken,
  })
}

// Modo teste: gera um PIX fictício para desenvolvimento
function createFakePix({ amount, description, externalRef }) {
  const fakeCode = `00020126580014BR.GOV.BCB.PIX0136${externalRef || 'test'}520400005303986540${String(amount.toFixed(2)).padStart(6,'0')}5802BR5906TURIVA6009JERICOACOA62290525TURIVA${Date.now()}6304ABCD`
  return {
    mp_id:      `TEST-${Date.now()}`,
    status:     'pending',
    pix_code:   fakeCode,
    qr_base64:  null,
    expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    test_mode:  true,
  }
}

export { testMode }

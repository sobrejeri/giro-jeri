import { raizDoApp, lojaAtual } from './lojaAtual.js'
import { aceitaCotacao, lembrarAgencia, lojaAberta, temporadaPropria, passeioDaLoja, passeiosDaLoja, rotasDaLoja, trocarMarca, veiculosDaLoja, vendePasseio } from './lojaAberta.js'
import { getAffiliate } from './affiliate.js'
import i18n from '../i18n/index.js'

const BASE = import.meta.env.VITE_API_URL || ''

const STORAGE = {
  token:   'giro_token',
  refresh: 'giro_refresh',
  user:    'giro_user',
}

function getToken()   { return localStorage.getItem(STORAGE.token) }
function getRefresh() { return localStorage.getItem(STORAGE.refresh) }

// Retorna 'ok' | 'invalid' | 'network'. 'network' (servidor lento/cold start
// do Render, rede instável) NÃO desloga — evita o loop de login.
async function tryRefresh() {
  const refreshToken = getRefresh()
  if (!refreshToken) return 'invalid'
  try {
    const res = await fetch(`${BASE}/api/auth/refresh`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ refresh_token: refreshToken }),
    })
    if (res.status === 401) return 'invalid'
    if (!res.ok)            return 'network'
    const data = await res.json().catch(() => null)
    if (!data?.token)       return 'network'
    localStorage.setItem(STORAGE.token,   data.token)
    localStorage.setItem(STORAGE.refresh, data.refresh_token)
    if (data.user) localStorage.setItem(STORAGE.user, JSON.stringify(data.user))
    return 'ok'
  } catch {
    return 'network'
  }
}

// Melhor-esforço: remove a inscrição de push DESTE aparelho quando a sessão cai
// (expiração). sendBeacon sobrevive ao redirect e a rota é pública (o token já
// expirou aqui). Sem isso, o servidor seguiria mandando push com a sessão morta.
async function beaconUnsubscribePush() {
  try {
    if (!('serviceWorker' in navigator) || !navigator.sendBeacon) return
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = reg && (await reg.pushManager.getSubscription())
    if (sub?.endpoint) {
      navigator.sendBeacon(
        `${BASE}/api/notifications/push-unsubscribe`,
        new Blob([JSON.stringify({ endpoint: sub.endpoint })], { type: 'application/json' }),
      )
    }
  } catch { /* ignore */ }
}

async function clearSession() {
  await beaconUnsubscribePush()
  Object.values(STORAGE).forEach((k) => localStorage.removeItem(k))
  // Preserva o destino atual em ?next= para voltar após o login (sessão que
  // caiu no meio do uso). window.location não carrega state do React Router,
  // então usamos query param — o Login lê como fallback.
  const base = raizDoApp() // na loja da agência, o login vencido continua NA LOJA
  const full = window.location.pathname + window.location.search
  // Remove o basename pra o next ser relativo (o navigate do Router espera
  // caminho sem o base; senão duplicaria /giro-jeri/giro-jeri/...).
  const rel  = full.startsWith(base) ? '/' + full.slice(base.length) : full
  const isLoginPage = window.location.pathname.endsWith('/login')
  const next = isLoginPage ? '' : `?next=${encodeURIComponent(rel)}`
  window.location.href = `${base}login${next}`
}

// Renova ANTES de expirar (janela de 60s) — evita o 401 "esperado" na
// primeira chamada após tempo parado e a corrida de refreshes paralelos.
function tokenExpiringSoon() {
  const t = getToken()
  if (!t) return false
  try {
    const payload = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return payload.exp ? payload.exp * 1000 - Date.now() < 60_000 : false
  } catch { return false }
}

let refreshInFlight = null
function refreshOnce() {
  if (!refreshInFlight) {
    refreshInFlight = tryRefresh().finally(() => { refreshInFlight = null })
  }
  return refreshInFlight
}

// Dentro da loja de uma agência, os pedidos vão só para ela e as listas trazem
// só o que é com ela. Quem diz a loja é sempre o endereço.
const daLoja = () => (lojaAtual() ? '?loja=' + encodeURIComponent(lojaAtual()) : '')
// Listas: na loja vêm também os serviços que a agência criou.
const comLoja = (params) => (lojaAtual() ? { ...params, loja: lojaAtual() } : params)
// Cidade escolhida no topo do site: diz ao servidor quais agências atendem.
let cidadeEscolhida = (() => { try { return JSON.parse(localStorage.getItem('giro_region'))?.id || null } catch { return null } })()
export const usarCidade = (id) => { cidadeEscolhida = id || null }
const comCidade = (item) => (cidadeEscolhida ? { ...item, cidade_id: cidadeEscolhida } : item)
// No site oficial, o preço do passeio é o menor entre as agências da cidade.
const precoDaCidade = () => (!lojaAtual() && cidadeEscolhida ? '?region_id=' + cidadeEscolhida : '')
const naLoja = (body) => (lojaAtual() ? { ...body, loja: lojaAtual() } : body)
// Cotação na loja só sai com a exclusividade garantida no servidor; sem ela, o
// pedido iria para a fila de todas as agências.
// Veículos sem valor de um serviço. Servidor que ainda não tem a lista: nenhum.
const semValorDe = (servico, regionId) => request(`${servico}/vehicles/cotacao?${new URLSearchParams(comLoja(regionId ? { region_id: regionId } : {}))}`)
  .then(veiculosDaLoja, (e) => { if (e.status === 404) return []; throw e })
const cotarNaLoja = async (caminho, body) => {
  if (lojaAberta() && !aceitaCotacao()) throw new Error('Esta loja trabalha com valores fixos. Escolha um serviço da lista ou fale com a agência pelo WhatsApp.')
  if (lojaAberta() && !lojaAberta().pedidosNoApp) throw new Error(`Peça esta cotação pelo WhatsApp: ${lojaAberta().nome} responde por lá.`)
  return request(caminho, { method: 'POST', body: naLoja({ ...body, ...indicacao() }) })
}
// Quem indicou o cliente vai no pedido e de novo no aceite do valor.
const indicacao = () => { const code = getAffiliate()?.code; return code ? { affiliate_code: code } : {} }
// Avaliações, na loja, são só as da própria agência.
const daAgencia = (params) => (lojaAberta() ? { ...params, operator_id: lojaAberta().id } : params)

async function request(path, options = {}, isRetry = false) {
  if (!isRetry && tokenExpiringSoon()) await refreshOnce()
  const token = getToken()
  let res
  try {
    res = await fetch(`${BASE}${path}`, {
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...options,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    })
  } catch {
    // fetch() só lança por falha de REDE (offline/servidor inalcançável), nunca
    // por status HTTP. Mensagem clara e traduzida, para o cliente saber que é a
    // conexão dele — não um erro da plataforma.
    throw new Error(
      navigator.onLine === false ? i18n.t('errors.offline') : i18n.t('errors.connectionFailed'),
    )
  }

  if (res.status === 401) {
    // Endpoints de autenticação: 401 = credenciais inválidas, NÃO sessão
    // expirada. Não tenta refresh nem limpa sessão — deixa o erro cair no
    // throw abaixo e chegar ao formulário com a mensagem do servidor
    // ("Credenciais incorretas"). Sem isto, o login retornava null e a tela
    // travava sem mostrar o motivo.
    const isAuthEndpoint =
      path.startsWith('/api/auth/login') ||
      path.startsWith('/api/auth/register') ||
      path.startsWith('/api/auth/refresh') ||
      path.startsWith('/api/auth/otp') ||
      path.startsWith('/api/auth/forgot-password') ||
      path.startsWith('/api/auth/reset-password') ||
      path.startsWith('/api/auth/reset-info')
    if (!isAuthEndpoint) {
      if (!isRetry) {
        const r = await refreshOnce()
        if (r === 'ok') return request(path, options, true)
        // Servidor lento/instável: não desloga — evita o loop de login.
        if (r === 'network') throw new Error('Conexão instável. Tente novamente em instantes.')
      }
      clearSession()
      return null
    }
    // Endpoint de auth: segue para o parse do corpo e o throw com a mensagem.
  }

  if (res.status === 204) return null
  if (res.ok && options.responseType === 'fluxo') return res // resposta que chega aos poucos (assistente)

  // Resposta que não é JSON é FALHA DE SERVIDOR, não dado.
  //
  // Antes isto virava `{}` silenciosamente. Quando o Render está acordando ou
  // reiniciando, ele devolve uma página HTML de erro com status 200 — e o `{}`
  // seguia como se fosse a lista de passeios. Na home, `toursData?.tours ||
  // toursData || []` deixava o `{}` passar (objeto vazio é "verdadeiro"), o
  // `.filter` estourava e, sem barreira de erro, a TELA INTEIRA ficava branca.
  // Lançar aqui faz o React Query tratar como erro e a tela mostrar o estado
  // de erro, que é o que ela já sabe fazer.
  let data
  try {
    data = await res.json()
  } catch {
    if (!res.ok) {
      const err = new Error(`Erro ${res.status}`)
      err.status = res.status
      throw err
    }
    const err = new Error('O servidor respondeu num formato inesperado. Tente de novo em instantes.')
    err.status = res.status
    err.naoEhJson = true
    throw err
  }

  if (!res.ok) {
    const err = new Error(data.error || `Erro ${res.status}`)
    err.status  = res.status
    err.payload = data // ex.: verification_required traz signup_token/channels
    // O servidor marca assim o texto que foi escrito para o usuário ler. Sem
    // a marca, a tela não sabe se `message` é uma frase útil em português ou
    // um genérico (ou, pior, a mensagem crua do gateway em inglês) — e a saída
    // segura acaba sendo descartar tudo, inclusive o que ajudaria.
    err.cliente = data.cliente === true
    throw err
  }
  return data
}

export const api = {
  // Assistente turivabrasil (site oficial)
  getAssistente: () => request('/api/assistente'),
  perguntarAssistente: (body, signal) => request('/api/assistente', { method: 'POST', body, signal, responseType: 'fluxo' }),
  taxaConfig:()=>request('/api/taxa-jeri/config'),
  taxaMe:()=>request('/api/taxa-jeri/me'),
  taxaWhatsAppRequest:()=>request('/api/taxa-jeri/me/whatsapp/request',{method:'POST'}),
  taxaWhatsAppVerify:code=>request('/api/taxa-jeri/me/whatsapp/verify',{method:'POST',body:{code}}),
  taxaPedidos:()=>request('/api/taxa-jeri/pedidos'),
  taxaSubmit:body=>request('/api/taxa-jeri/pedidos',{method:'POST',body}),
  taxaDocumento:(id,kind)=>request('/api/taxa-jeri/documentos/'+encodeURIComponent(id)+'/'+encodeURIComponent(kind)),
  taxaBuscar:(doc,signal)=>request('/api/taxa-consulta',{method:'POST',body:doc,signal}),
  taxaBuscarPdf:(body,signal)=>request('/api/taxa-consulta/pdf',{method:'POST',body,signal}),
  estadoPixPrivado: (id) => request(`/api/payments/sinal-piloto-real/${encodeURIComponent(id)}`),
  conferirPixPrivado: (id) => request(`/api/payments/sinal-piloto-real/${encodeURIComponent(id)}/conferir`, {method:'POST',body:{}}),
  codigoPixPrivado: (id) => request(`/api/payments/sinal-piloto-real/${encodeURIComponent(id)}/codigo`),
  emitirPixPrivado: (id, cpf) => request(`/api/payments/sinal-piloto-real/${encodeURIComponent(id)}`, {method:'POST',body:{cpf}}),
  privateTransferPixPreview: id => request('/api/private-transfer-pix/'+encodeURIComponent(id)),
  privateTransferPixIssue: id => request('/api/private-transfer-pix/'+encodeURIComponent(id)+'/issue', {method:'POST',body:{}}),
  privateTransferPixCheck: id => request('/api/private-transfer-pix/'+encodeURIComponent(id)+'/check', {method:'POST',body:{}}),
  // Auth
  login:          (body) => request('/api/auth/login',           { method: 'POST', body }),
  register:       (body) => request('/api/auth/register',        { method: 'POST', body }),
  // Entrada só com WhatsApp (sem senha): pede o código e confirma.
  whatsappStart:  (body) => request('/api/auth/whatsapp/start',  { method: 'POST', body }),
  whatsappVerify: (body) => request('/api/auth/whatsapp/verify', { method: 'POST', body }),
  whatsappDocumento: (body) => request('/api/auth/whatsapp/documento', { method: 'POST', body }),
  otpRequest:     (body) => request('/api/auth/otp/request',      { method: 'POST', body }),
  otpVerify:      (body) => request('/api/auth/otp/verify',       { method: 'POST', body }),
  forgotPassword: (body) => request('/api/auth/forgot-password', { method: 'POST', body }),
  resetPassword:  (body) => request('/api/auth/reset-password',  { method: 'POST', body }),
  resetInfo:      (token) => request('/api/auth/reset-info',     { method: 'POST', body: { token } }),
  me:            ()     => request('/api/auth/me'),
  updateProfile: (body) => request('/api/auth/me',           { method: 'PATCH', body }),
  getLoyalty:    ()          => request('/api/auth/me/loyalty'),
  getConversations:   ()          => request('/api/bookings/conversations'),
  getBookingMessages: (id)        => request(`/api/bookings/${id}/messages`),
  sendBookingMessage: (id, body)  => request(`/api/bookings/${id}/messages`, { method: 'POST', body: { body } }),
  deleteBookingMessage: (id, msgId) => request(`/api/bookings/${id}/messages/${msgId}`, { method: 'DELETE' }),
  deleteConversation: (id) => request(`/api/bookings/${id}/conversation`, { method: 'DELETE' }),
  uploadPhoto:   (photoData) => request('/api/auth/me/photo', { method: 'POST',  body: { photo_data: photoData } }),
  whatsappStatus: ()    => request('/api/auth/me/whatsapp-status'),
  verifyWhatsapp: ()    => request('/api/auth/me/verify-whatsapp', { method: 'POST', body: {} }),
  checkWhatsapp:  (phone) => request('/api/auth/check-whatsapp', { method: 'POST', body: { phone } }),
  uploadCover:   (photoData) => request('/api/auth/me/cover', { method: 'POST',  body: { photo_data: photoData } }),
  logout:        ()     => request('/api/auth/logout', { method: 'POST' }),

  // Configurações públicas (banner da home etc.)
  // Banner e Instagram da loja são os da agência; o resto da configuração vale igual.
  getPublicSettings: () => request('/api/settings/public').then((s) => (!lojaAberta() || !s ? s : { ...s,
    ...(lojaAberta().capa ? { home_banner_image_url: lojaAberta().capa } : {}),
    home_banner_title: trocarMarca(s.home_banner_title), home_banner_subtitle: trocarMarca(s.home_banner_subtitle),
    instagram_url: lojaAberta().instagram ? 'https://instagram.com/' + lojaAberta().instagram : null })),

  // Operadores parceiras (vitrine na home) — público
  // As outras agências não aparecem na loja de uma delas.
  getPartners: () => (lojaAberta() ? Promise.resolve([]) : request('/api/operator/partners')),

  // Avaliações REAIS por operador (reputação) — públicas + criação autenticada
  getCoopReviews:        (params = {}) => request(`/api/reviews?${new URLSearchParams(daAgencia(params))}`),
  getCoopReviewsSummary: ()            => request('/api/reviews/summary').then((r) => (lojaAberta() && Array.isArray(r) ? r.filter((c) => c.operator_id === lojaAberta().id) : r)),
  getMyCoopReviews:      ()            => request('/api/reviews/mine'),
  createCoopReview:      (body)        => request('/api/reviews', { method: 'POST', body }),

  // Feed de eventos / promoções da vila
  getGuideDestinations: () => request('/api/guide-destinations'),
  getGuideResources: slug => request('/api/guide-resources/' + encodeURIComponent(slug)),
  getGuideItineraryTours: slugs => request('/api/guide-resources/itinerary/tours?' + new URLSearchParams({ stops: slugs.join(',') })),
  getGuideContent: (destination='') => request('/api/guide-content'+(destination?'?destination='+encodeURIComponent(destination):'')),
  getFeed: () => request('/api/feed'),

  // Diretório de estabelecimentos (Descubra a Vila)
  getEstablishments: (params = {}) => request(`/api/establishments?${new URLSearchParams(params)}`),
  getNearbyPlaces:   (params = {}) => request(`/api/establishments/nearby?${new URLSearchParams(params)}`),
  getReviews:        (estId)       => request(`/api/establishments/${estId}/reviews`),
  addReview:         (estId, body) => request(`/api/establishments/${estId}/reviews`, { method: 'POST', body }),
  deleteReview:      (id)          => request(`/api/establishments/reviews/${id}`, { method: 'DELETE' }),

  // Engajamento no feed (likes + comentários)
  getMyLikes:     ()           => request('/api/feed/my-likes'),
  likePost:       (id)         => request(`/api/feed/${id}/like`, { method: 'POST' }),
  getComments:    (postId)     => request(`/api/feed/${postId}/comments`),
  addComment:     (postId, body) => request(`/api/feed/${postId}/comments`, { method: 'POST', body: { body } }),
  deleteComment:  (id)         => request(`/api/feed/comments/${id}`, { method: 'DELETE' }),
  // Publicação no feed (admin): criar / editar / excluir posts (evento/promo)
  getFeedMidias:  ()           => request('/api/feed/midias'),
  registrarVisualizacao: (id)  => request(`/api/feed/${id}/view`, { method: 'POST' }),
  createPost:     (body)       => request('/api/feed',        { method: 'POST',   body }),
  updatePost:     (id, body)   => request(`/api/feed/${id}`,  { method: 'PUT',    body }),
  deletePost:     (id)         => request(`/api/feed/${id}`,  { method: 'DELETE' }),

  // Regiões
  // Ofertas divulgadas por WhatsApp
  getOffer:    (code)  => request(`/api/broadcast/offer/${encodeURIComponent(code)}`),
  acceptOffer: (code)  => request('/api/broadcast/accept', { method: 'POST', body: { code } }),
  getOptOut:   (token) => request(`/api/broadcast/opt-out/${token}`),
  optOut:      (token) => request('/api/broadcast/opt-out', { method: 'POST', body: { token } }),
  getRegions: () => request('/api/regions?todas=1'), // as sem serviço vêm marcadas (sem_servico)

  // Veículos
  getVehicles: (params = {}) => request(`/api/vehicles?${new URLSearchParams(comLoja(params))}`).then(veiculosDaLoja),

  // Passeios
  // Na loja o recorte vem antes do limite: senão a lista encolheria.
  getTours:        ({ limit, ...params } = {}) => request(`/api/tours?${new URLSearchParams(comLoja({ ...params, ...(limit ? { limit: lojaAberta() ? 200 : limit } : {}) }))}`)
    .then((r) => passeiosDaLoja(lembrarAgencia(r), limit, params.region_id)),
  getTour:         async (id)    => {
    if (!vendePasseio(id)) throw Object.assign(new Error('Este passeio não está nesta loja.'), { status: 404 })
    return passeioDaLoja(lembrarAgencia(await request(`/api/tours/${id}?${new URLSearchParams(comLoja(cidadeEscolhida?{region_id:cidadeEscolhida}:{}))}`)))
  },
  // Na loja, os valores e a frota da agência (a tela Preços do painel dela).
  getTourVehicles: (id, regionId = lojaAtual() ? null : cidadeEscolhida) => request(`/api/tours/${id}/vehicles?${new URLSearchParams(comLoja(regionId ? { region_id: regionId } : {}))}`).then(veiculosDaLoja),
  // Os que fazem o passeio (ou a rota) e não têm valor: o cliente pede a cotação.
  getTourVehiclesCotacao: (id, regionId) => semValorDe(`/api/tours/${id}`, regionId),
  calculateTour:   (id, body)    => request(`/api/tours/${id}/calculate`, { method: 'POST', body: naLoja(comCidade(body)) }),

  // Transfers
  getTransfers:       (params = {}) => request(`/api/transfers?${new URLSearchParams(params)}`),
  getTransferRoutes:  (params = {}) => request(`/api/transfers/routes?${new URLSearchParams(comLoja(params))}`).then(lembrarAgencia).then(rotasDaLoja),

  // Explorar Turiva (mapa) — só admin. Recebe o bounding-box visível.
  exploreMap:         (bbox = {}, types) => request(`/api/explore/map?${new URLSearchParams({ ...bbox, ...(types ? { types } : {}) })}`),
  // Veículos que atendem UMA rota (matriz veículo × rota). Sem isso o app
  // listava todos os de transfer — dava para pedir buggy num trecho aéreo.
  getRouteVehicles:   (routeId, params = {}) =>
    request(`/api/transfers/routes/${routeId}/vehicles?${new URLSearchParams(comLoja(params))}`).then(veiculosDaLoja),
  getRouteVehiclesCotacao: (routeId, regionId) => semValorDe(`/api/transfers/routes/${routeId}`, regionId),
  calculateTransfer:  (body)        => request('/api/transfers/calculate', { method: 'POST', body: naLoja(body) }),
  transferSurcharge:  (body)        => request('/api/transfers/surcharge', { method: 'POST', body }),
  // Alta temporada (público): regras ativas p/ sinalizar datas no calendário
  getSeasons:         (params = {}) => request(`/api/seasons?${new URLSearchParams(params)}`),
  requestQuote:       (body)        => cotarNaLoja(body?.chave_grupo ? '/api/transfers/quotes/round-trip' : '/api/transfers/quotes', body),
  getMyQuotes:        ()            => request('/api/transfers/quotes' + daLoja()),
  acceptQuote:        (id)          => request(`/api/transfers/quotes/${id}/accept`, { method: 'POST', body: indicacao() }),
  rejectQuote:        (id, body)    => request(`/api/transfers/quotes/${id}/reject`, { method: 'POST', body }),
  cancelQuote:        (id)          => request(`/api/transfers/quotes/${id}/cancel`, { method: 'POST' }),
  // Passeio personalizado (cotação) — mesmo fluxo do translado personalizado.
  requestTourQuote:   (body)        => cotarNaLoja('/api/tour-quotes', body),
  // Paradas do "Montar meu passeio" (lista do admin, migração 127).
  getTourStops:       (params = {}) => request(`/api/tour-stops?${new URLSearchParams(params)}`),
  getMyTourQuotes:    ()            => request('/api/tour-quotes' + daLoja()),
  acceptTourQuote:    (id)          => request(`/api/tour-quotes/${id}/accept`, { method: 'POST', body: indicacao() }),
  rejectTourQuote:    (id, body)    => request(`/api/tour-quotes/${id}/reject`, { method: 'POST', body }),
  cancelTourQuote:    (id)          => request(`/api/tour-quotes/${id}/cancel`, { method: 'POST' }),
  placesAutocomplete: (q)           => request(`/api/transfers/places/autocomplete?q=${encodeURIComponent(q)}`),
  placeDetails:       (placeId)     => request(`/api/transfers/places/details?place_id=${encodeURIComponent(placeId)}`),

  // Pagamentos
  // Quanto se paga para confirmar cada item, antes de pedir ({ min, max } em %).
  getSinal:               (itens) => request('/api/settings/sinal',       { method: 'POST', body: naLoja({ itens: itens.map(comCidade) }) }),
  requestBooking:         (body) => request('/api/payments/request',     { method: 'POST', body: naLoja(comCidade(body)) }),
  cartRequest:            (items, extra = {}) => request('/api/payments/cart-request', { method: 'POST', body: naLoja({ items: items.map(comCidade), ...extra }) }),
  // Contagem de visitas e contatos da loja; nunca atrapalha a navegação.
  contarMovimento:        (slug, tipo) => request(`/api/partner/${encodeURIComponent(slug)}/movimento`, { method: 'POST', body: { tipo }, keepalive: true }).catch(() => {}),
  getPartner:             (slug) => request(`/api/partner/${encodeURIComponent(slug)}`),
  resolveAffiliate:       (code) => request(`/api/affiliate/resolve/${encodeURIComponent(code)}`),
  affiliateActivate:      ()     => request('/api/affiliate/activate', { method: 'POST' }),
  affiliateMe:            ()     => request('/api/affiliate/me'),
  validateCoupon:         (body) => request('/api/payments/validate-coupon', { method: 'POST', body: naLoja(body) }),
  affiliateSavePix:       (body) => request('/api/affiliate/pix', { method: 'PUT', body }),
  createPaymentIntent:    (body) => request('/api/payments/intent',       { method: 'POST', body: naLoja(body) }),
  getCheckoutKey:         (id)   => request(`/api/payments/booking/${id}/checkout-key`),
  // Checkout parcial (R3): cancela as pernas ainda pendentes e libera o
  // pagamento só do(s) veículo(s) já aceito(s). Retorna { dynamic_total, ... }.
  checkoutAccepted:       (id)   => request(`/api/payments/booking/${id}/checkout-accepted`, { method: 'POST', body: {} }),
  getPaymentStatus:       (id)   => request(`/api/payments/${id}/status`),
  simulatePaymentApprove: (id)   => request(`/api/payments/${id}/simulate`, { method: 'POST', body: {} }),

  // Reservas
  createBooking: (body) => request('/api/bookings',     { method: 'POST', body }),
  // Sem o limite o servidor manda só as 20 últimas: as antigas sumiam da tela e
  // a cotação que já virou reserva voltava a aparecer como se estivesse aberta.
  getMyBookings: ()     => request('/api/bookings?limit=200' + daLoja().replace('?', '&')),

  // ── Estacionamento (vertical própria) ──────────────────────────
  // Aluguel de veículos: na loja, só os da agência dela.
  alugueis:       (regiao, quando) => request(`/api/aluguel?${new URLSearchParams(comLoja({ ...(regiao ? { regiao } : {}), ...quando }))}`),
  aluguel:        (id, regiao) => request(`/api/aluguel/${id}?${new URLSearchParams(comLoja(regiao ? { regiao } : {}))}`),
  aluguelAgenda:  (id, params) => request(`/api/aluguel/${id}/agenda?${new URLSearchParams(comLoja(params))}`),
  alugar:         (body)       => request('/api/aluguel/reservas', { method: 'POST', body: naLoja(body) }),
  aceitarTermo:   (id)         => request(`/api/aluguel/reservas/${id}/termo`, { method: 'POST', body: { aceito: true } }),
  parkingLots:        (regionId) => request(`/api/parking/lots${regionId ? `?region_id=${regionId}` : ''}`),
  parkingLot:         (id)   => request(`/api/parking/lots/${id}`),
  parkingQuote:       (body) => request('/api/parking/quote', { method: 'POST', body }),
  parkingReserve:     (body) => request('/api/parking/reservations', { method: 'POST', body }),
  parkingMyReservations: () => request('/api/parking/reservations'),
  parkingReservation: (id)   => request(`/api/parking/reservations/${id}`),
  privateParkingCardPreview: () => request('/api/parking/pilot/card-r1'),
  privateParkingCardPay: (body) => request('/api/parking/pilot/card-r1/pay', { method: 'POST', body }),
  parkingPay:         (id, body) => request(`/api/parking/reservations/${id}/pay`, { method: 'POST', body }),
  parkingPayPix:      (id, body) => request(`/api/parking/reservations/${id}/pay-pix`, { method: 'POST', body: body || {} }),
  parkingPixStatus:   (id) => request(`/api/parking/reservations/${id}/pix-status`),
  parkingCancel:      (id)   => request(`/api/parking/reservations/${id}/cancel`, { method: 'POST', body: {} }),
  parkingWithdrawal:  (id)   => request(`/api/parking/reservations/${id}/withdrawal`, { method: 'POST', body: {} }),
  parkingReview:      (id, body) => request(`/api/parking/reservations/${id}/review`, { method: 'POST', body }),
  parkingExtendQuote: (id, body) => request(`/api/parking/reservations/${id}/extend/quote`, { method: 'POST', body }),
  parkingExtend:      (id, body) => request(`/api/parking/reservations/${id}/extend`, { method: 'POST', body }),
  parkingRefundPreview: (id) => request(`/api/parking/reservations/${id}/refund-preview`),
  parkingChangeRequest: (id, body) => request(`/api/parking/reservations/${id}/change-request`, { method: 'POST', body }),
  parkingChange:        (id) => request(`/api/parking/reservations/${id}/change`),
  parkingChangePay:     (id, body) => request(`/api/parking/reservations/${id}/change-pay`, { method: 'POST', body }),
  getBooking:    (id)   => request(`/api/bookings/${id}`),
  // Ordem de Serviço da reserva finalizada (tela e arquivo em PDF).
  getOs:         (id)   => request(`/api/bookings/${id}/os`),
  baixarOs: async (id) => {
    if (tokenExpiringSoon()) await refreshOnce()
    const res = await fetch(`${BASE}/api/bookings/${id}/os/pdf`, { headers: { Authorization: `Bearer ${getToken()}` }, cache: 'no-store' })
    if (!res.ok || !res.headers.get('content-type')?.startsWith('application/pdf')) throw new Error('PDF indisponível')
    return res.blob()
  },
  pixSinal:(id,body)=>request('/api/payments/pix-sinal/'+encodeURIComponent(id),{method:'POST',body}),
  consultarSinalExterno:id=>request('/api/bookings/'+encodeURIComponent(id)+'/sinal-externo'),
  consultarSinal:id=>request('/api/bookings/'+id+'/controle-sinal'),
  cancelBooking: (id, body) => request(`/api/bookings/${id}/cancel`, { method: 'POST', body }),

  // Notificações
  cartSnapshot:          (body) => request('/api/bookings/cart-snapshot', { method: 'POST', body }),
  getNotifications:      ()   => request('/api/notifications?app=turista'),
  markNotificationsRead: ()   => request('/api/notifications/read-all', { method: 'POST' }),
  deleteNotification:    (id) => request(`/api/notifications/${id}`, { method: 'DELETE' }),
  pushSubscribe:         (sub) => request('/api/notifications/push-subscribe', { method: 'POST', body: sub }),
  pushUnsubscribe:       (body) => request('/api/notifications/push-unsubscribe', { method: 'POST', body }),
  getVapidKey:           ()   => request('/api/notifications/vapid-public-key'),
  pushTest:              ()   => request('/api/notifications/push-test', { method: 'POST' }),

  // Stories (Instagram-style)
  getStories: (owner) => request('/api/stories' + (owner ? `?owner=${encodeURIComponent(owner)}` : '')),

  // Publicação de stories/destaques — exige token de admin (requireAdmin na API).
  // Disponível no app do turista apenas quando o usuário logado é admin.
  createHighlight:    (body)      => request('/api/stories/highlights', { method: 'POST', body }),
  addStoryItem:       (hid, body) => request('/api/stories/highlights/' + hid + '/items', { method: 'POST', body }),
  deleteStoryItem:    (id)        => request('/api/stories/items/' + id, { method: 'DELETE' }),
  uploadSiteImage:    (photo_data, name) => request('/api/admin/site-image', { method: 'POST', body: { photo_data, name } }),
  getStorageSignedUrl: (body)     => request('/api/admin/storage-sign', { method: 'POST', body }),

  // Perfil público do operador
  getOperatorPublic: (id, comRotas = false) => request('/api/operator/' + id + '/public' + (comRotas ? '?rotas=1' : '')),

  // Operador: marca/desmarca um serviço como "mais buscado" (máx 5, destaque no
  // perfil público). type é sempre 'tour' hoje (a lojinha é de passeios).
  setFeaturedService: (type, id, featured) =>
    request(`/api/operator/preferences/${type}/${id}/featured`, { method: 'PUT', body: { featured } }),

  // Stories efêmeros do perfil (24h, círculo colorido na foto) + visualizações
  getLiveStories:     ()        => request('/api/stories/live'),
  addLiveStory:       (body)    => request('/api/stories/live', { method: 'POST', body }),
  viewLiveStory:      (id)      => request('/api/stories/live/' + id + '/view', { method: 'POST' }),
  getLiveStoryViewers:(id)      => request('/api/stories/live/' + id + '/viewers'),
  deleteLiveStory:    (id)      => request('/api/stories/live/' + id, { method: 'DELETE' }),
}

// Calendário de um serviço: as datas com acréscimo da região ou, no que a
// agência criou, as dela e os dias em que ela não atende. No carrinho, que abre
// sem as listas, o servidor é quem diz de quem é o serviço (`conferir`).
export function consultaTemporadas(regiao, tipo, id, { conferir = false } = {}) {
  const propria = temporadaPropria(tipo, id) || (conferir && id ? { service_type: tipo, service_id: id } : null)
  return {
    queryKey: ['seasons', regiao, ...(propria ? [tipo, id] : [])],
    queryFn:  () => api.getSeasons({ ...(regiao ? { region_id: regiao } : {}), ...(propria ? { ...propria, dias: 1 } : {}) }),
  }
}

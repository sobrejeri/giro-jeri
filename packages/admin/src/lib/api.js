const BASE = import.meta.env.VITE_API_URL || ''

const STORAGE = {
  token:   'giro_admin_token',
  refresh: 'giro_admin_refresh',
  user:    'giro_admin_user',
}

function getToken()   { return localStorage.getItem(STORAGE.token)   }
function getRefresh() { return localStorage.getItem(STORAGE.refresh) }

// Renova via API com o refresh_token guardado (mesmo mecanismo do coop/turista).
// Antes o admin dependia de supabase.auth.refreshSession() — a sessão interna
// do client dessincronizava com o token do localStorage e derrubava o login
// em loop. Usar o refresh_token guardado como fonte única resolve isso.
// Retorna 'ok' | 'invalid' | 'network' ('network' NÃO desloga).
async function tryRefresh() {
  const refreshToken = getRefresh()
  if (!refreshToken) return 'invalid'
  try {
    const res = await fetch(`${BASE}/api/auth/refresh`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ refresh_token: refreshToken }),
    })
    if (res.status === 401) return 'invalid'   // refresh token revogado
    if (!res.ok)            return 'network'    // 5xx / instabilidade
    const data = await res.json().catch(() => null)
    if (!data?.token)       return 'network'

    localStorage.setItem(STORAGE.token, data.token)
    if (data.refresh_token) localStorage.setItem(STORAGE.refresh, data.refresh_token)
    return 'ok'
  } catch {
    return 'network'   // exceção (rede/timeout) — não desloga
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
  // Preserva o destino em ?next= para voltar após o login (sessão expirada).
  const base = import.meta.env.BASE_URL || '/'
  const full = window.location.pathname + window.location.search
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

async function request(path, options = {}, isRetry = false) {
  const binary = typeof Blob !== 'undefined' && options.body instanceof Blob
  if (!isRetry && tokenExpiringSoon()) await refreshOnce()
  const token = getToken()
  let res
  try {
    res = await fetch(`${BASE}${path}`, {
      headers: {
        'Content-Type': binary ? options.body.type : 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...options,
      body: binary ? options.body : options.body !== undefined ? JSON.stringify(options.body) : undefined,
    })
  } catch {
    // fetch() só lança por falha de REDE (offline, DNS, servidor inalcançável),
    // nunca por status HTTP. Traduz o "Failed to fetch" cru numa mensagem clara,
    // para o usuário saber que é a internet dele — não um erro da plataforma.
    throw new Error(
      navigator.onLine === false
        ? 'Você está sem internet. Verifique sua conexão e tente novamente.'
        : 'Falha ao conectar ao servidor. Verifique sua internet e tente novamente.',
    )
  }

  if (res.status === 401) {
    if (!isRetry) {
      const r = await refreshOnce()
      if (r === 'ok') return request(path, options, true)
      // Servidor lento/instável: não desloga — evita o loop de login.
      if (r === 'network') throw new Error('Conexão instável. Tente novamente em instantes.')
    }
    clearSession()
    return null
  }

  if (res.status === 204) return null
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`)
  return data
}

export { request as adminRequest }

export const api = {
  taxaListas:()=>request('/api/taxa-jeri/config'),
  guiaReal:()=>request('/api/taxa-real'),
  guiaRealCriar:(body)=>request('/api/taxa-real',{method:'POST',body}),
  guiaRealAcao:(id,acao,body={})=>request('/api/taxa-real/'+encodeURIComponent(id)+'/'+acao,{method:'POST',body}),
  guiaRealArquivo:(id,tipo)=>request('/api/taxa-real/'+encodeURIComponent(id)+'/arquivos/'+tipo),
  taxaAdminPedidos:()=>request('/api/taxa-jeri/admin/pedidos'),
  taxaAdminDocumento:(id,kind)=>request('/api/taxa-jeri/documentos/'+encodeURIComponent(id)+'/'+encodeURIComponent(kind)),
  taxaAdminAcao:(id,action)=>request('/api/taxa-jeri/admin/pedidos/'+encodeURIComponent(id)+'/'+encodeURIComponent(action),{method:'POST',body:{}}),
  // Cadastro de agências por link (fila de aprovação)
  getCadastros:      (status)   => request('/api/admin/cadastros?status=' + encodeURIComponent(status)),
  abrirCadastros:    (aberto)   => request('/api/admin/cadastros/aberto', { method: 'PUT', body: { aberto } }),
  aprovarCadastro:   (id, body) => request(`/api/admin/cadastros/${id}/aprovar`, { method: 'POST', body }),
  devolverCadastro:  (id, acao, motivo) => request(`/api/admin/cadastros/${id}/${acao}`, { method: 'POST', body: { motivo } }),
  linkCadastro:      (id)       => request(`/api/admin/cadastros/${id}/link`, { method: 'POST' }),
  // Serviços próprios das agências (fila de aprovação)
  getMensalidades:      ()       => request('/api/admin/mensalidades'),
  salvarAjustesMensalidade: (body) => request('/api/admin/mensalidades/ajustes', { method: 'PUT', body }),
  definirMensalidade:   (id, body) => request('/api/admin/mensalidades/' + id, { method: 'PUT', body }),
  trocarPacote:         (id, pacote) => request('/api/admin/mensalidades/' + id + '/pacote', { method: 'PUT', body: { pacote } }),
  pagarMensalidade:     (id, body) => request('/api/admin/mensalidades/' + id + '/pagamentos', { method: 'POST', body }),
  pagamentosMensalidade:(id)     => request('/api/admin/mensalidades/' + id + '/pagamentos'),
  desfazerMensalidade:  (id, pagamento) => request('/api/admin/mensalidades/' + id + '/pagamentos/' + pagamento + '/desfazer', { method: 'POST' }),
  prazoMensalidade:     (id, dias) => request('/api/admin/mensalidades/' + id + '/prazo', { method: 'POST', body: { dias } }),
  encerrarMensalidade:  (id)     => request('/api/admin/mensalidades/' + id, { method: 'DELETE' }),
  // Taxas da Turiva: padrão da casa e taxa própria de cada agência.
  getTaxas:             ()       => request('/api/admin/taxas'),
  salvarTaxaPadrao:     (body)   => request('/api/admin/taxas', { method: 'PUT', body }),
  ligarRecebimentoDireto: (ligado) => request('/api/admin/taxas/direto', { method: 'PUT', body: { ligado } }),
  salvarTaxaAgencia:    (id, body) => request('/api/admin/taxas/' + id, { method: 'PUT', body }),
  getAgencyStores:      ()       => request('/api/admin/agency-stores'),
  setAgencyStore:       (id, personalizada) => request('/api/admin/agency-stores/' + id, { method: 'PATCH', body: { personalizada } }),
  setAgencyServices:    (id, bloqueados) => request('/api/admin/agency-stores/' + id + '/servicos', { method: 'PUT', body: { bloqueados } }),
  getAgencyServices:    (status) => request('/api/admin/agency-services?status=' + encodeURIComponent(status)),
  getAgencyServiceEdit: (id, tipo) => request(`/api/admin/agency-services/${id}/edit?tipo=${encodeURIComponent(tipo)}`),
  editAgencyService: (id, tipo, body) => request(`/api/admin/agency-services/${id}/edit?tipo=${encodeURIComponent(tipo)}`, { method: 'PUT', body }),
  setAgencyServiceActive: (id, tipo, ativo) => request('/api/admin/agency-services/' + id + '/ativo', { method: 'POST', body: { tipo, ativo } }),
  approveAgencyService: (id, tipo) => request('/api/admin/agency-services/' + id + '/approve', { method: 'POST', body: { tipo } }),
  rejectAgencyService:  (id, note, tipo) => request('/api/admin/agency-services/' + id + '/reject', { method: 'POST', body: { note, tipo } }),
  // Auth
  login: (body) => request('/api/auth/login', { method: 'POST', body }),
  me:           ()           => request('/api/auth/me'),
  updateMe:     (body)       => request('/api/auth/me', { method: 'PATCH', body }),
  uploadPhoto:  (photo_data) => request('/api/auth/me/photo', { method: 'POST', body: { photo_data } }),

  // Por que o cartão é recusado e o PIX não. Pergunta ao Mercado Pago o que a
  // conta do operador realmente aceita — habilitação e recusa por risco chegam
  // aqui com a MESMA mensagem, e só o gateway sabe distinguir.
  diagnosticarCartao: (operatorId) =>
    request(`/api/payments/diagnostico-cartao${operatorId ? `?operator_id=${operatorId}` : ''}`),

  // Notificações (modelos automáticos + envio manual)
  getNotifTemplates: ()            => request('/api/notifications/templates'),
  saveNotifTemplate: (key, body)   => request(`/api/notifications/templates/${key}`, { method: 'PUT', body }),
  broadcastNotif:    (body)        => request('/api/notifications/broadcast', { method: 'POST', body }),
  getBroadcasts:     ()            => request('/api/notifications/broadcasts'),

  // WhatsApp (Z-API) — diagnóstico e envio de teste
  getWaDiag:         ()            => request('/api/notifications/wa-diag'),
  sendWaTest:        (phone)       => request('/api/notifications/wa-test', { method: 'POST', body: { phone } }),
  sendWaTestLocation:(phone)       => request('/api/notifications/wa-test-location', { method: 'POST', body: { phone } }),

  // Dashboard KPIs
  getStats:          () => request('/api/admin/stats'),
  getFinancialDaily: (params = {}) => request(`/api/admin/financial-daily?${new URLSearchParams(params)}`),
  getFinancialBookings: (params = {}) => request(`/api/admin/financial-bookings?${new URLSearchParams(params)}`),
  getOperational:    (params = {}) => request(`/api/admin/operational?${new URLSearchParams(params)}`),
  getOperatorPerformance: (params = {}) => request(`/api/admin/operator-performance?${new URLSearchParams(params)}`),

  // Usuários
  getUsers:          (params = {}) => request(`/api/admin/users?${new URLSearchParams(params)}`),
  createUser:        (body)        => request('/api/admin/users', { method: 'POST', body }),
  updateUser:        (id, body)    => request(`/api/admin/users/${id}`, { method: 'PATCH', body }),
  // Recusado com 409 quando a conta tem histórico — a mensagem da API diz o
  // que impede e sugere desativar.
  deleteUser:        (id)          => request(`/api/admin/users/${id}`, { method: 'DELETE' }),
  resetUserPassword: (id, new_password) => request(`/api/admin/users/${id}/reset-password`, { method: 'POST', body: { new_password } }),
  sendUserResetLink: (id)          => request(`/api/admin/users/${id}/reset-link`, { method: 'POST' }),
  registerRecipient: (id)          => request(`/api/admin/users/${id}/register-recipient`, { method: 'POST', body: {} }),
  getAuthOrphans:    ()            => request('/api/admin/auth-orphans'),
  importAuthUser:    (body)        => request('/api/admin/import-auth-user', { method: 'POST', body }),

  // Frota liberada por operador (roteamento por veículo operado)
  // Repasses a pagar (080): comissões e valores de executor.
  getPayouts:          (params = {})                   => request(`/api/admin/payouts?${new URLSearchParams(params)}`),
  getPayoutsFila:      (params = {})                   => request(`/api/admin/payouts/fila?${new URLSearchParams(params)}`),
  getPayoutsIndicadores: ()                            => request('/api/admin/payouts/indicadores'),
  updatePayout:        (id, body)                      => request(`/api/admin/payouts/${id}`, { method: 'PUT', body }),
  payAllPayouts:       (body)                          => request('/api/admin/payouts/pay-all', { method: 'POST', body }),
  liberarRepasses:     (body)                          => request('/api/admin/payouts/liberar', { method: 'POST', body }),
  getPayoutsConciliacao: ()                            => request('/api/admin/payouts/conciliacao'),
  // Cria os repasses que faltaram em reservas já pagas. Idempotente.
  backfillPayouts:     (body = {})                     => request('/api/admin/payouts/backfill', { method: 'POST', body }),
  // Por que a tela de repasses está vazia. Só leitura.
  diagnosticoRepasses: ()                              => request('/api/admin/diagnostico/repasses'),
  diagnosticoGoLive:   ()                              => request('/api/admin/diagnostico/go-live'),
  getOperatorVehicles: (operatorId)                    => request(`/api/admin/operators/${operatorId}/vehicles`),
  setOperatorVehicle:  (operatorId, vehicleId, body)   => request(`/api/admin/operators/${operatorId}/vehicles/${vehicleId}`, { method: 'PUT', body }),
  // Modais operados pelo operador (076): o corte grosso do roteamento.
  getOperatorModals:   (operatorId)                    => request(`/api/admin/operators/${operatorId}/modals`),
  setOperatorModal:    (operatorId, modalId, body)     => request(`/api/admin/operators/${operatorId}/modals/${modalId}`, { method: 'PUT', body }),
  setOperatorCoop:     (operatorId, papel)             => request(`/api/admin/operators/${operatorId}/cooperativa`, { method: 'PUT', body: { papel } }),
  setOperatorCombos:   (operatorId, body)              => request(`/api/admin/operators/${operatorId}/combos`, { method: 'PUT', body }),

  // Financeiro
  getFinancial: (params = {}) => request(`/api/admin/financial?${new URLSearchParams(params)}`),
  reconcilePagarmeFees: (body = {}) => request('/api/admin/financial/reconcile-pagarme-fees', { method: 'POST', body }),

  // Catálogo — Tours
  getTours:   (params = {}) => request(`/api/catalog/tours?${new URLSearchParams(params)}`),
  createTour: (body)        => request('/api/catalog/tours', { method: 'POST', body }),
  updateTour: (id, body)    => request(`/api/catalog/tours/${id}`, { method: 'PUT', body }),
  deleteTour: (id)          => request(`/api/catalog/tours/${id}`, { method: 'DELETE' }),

  // Catálogo — Transfers
  getTransfers:   ()         => request('/api/transfers'),
  createTransfer: (body)     => request('/api/catalog/transfers', { method: 'POST', body }),
  updateTransfer: (id, body) => request(`/api/catalog/transfers/${id}`, { method: 'PUT', body }),
  deleteTransfer: (id)       => request(`/api/catalog/transfers/${id}`, { method: 'DELETE' }),

  // Catálogo — Rotas de Transfer
  // Categorias de passeio (a que agrupa e vira carrossel no app)
  // Modais de operação (terrestre, aéreo, aquático…) — cadastráveis desde a 075.
  getModals:        ()          => request('/api/catalog/modals'),
  createModal:      (body)      => request('/api/catalog/modals', { method: 'POST', body }),
  updateModal:      (id, body)  => request(`/api/catalog/modals/${id}`, { method: 'PUT', body }),
  deleteModal:      (id)        => request(`/api/catalog/modals/${id}`, { method: 'DELETE' }),
  // Aluguel de veículos (Catálogo → Aluguel): modelos, valores e termo.
  aluguelCatalogo:     ()         => request('/api/admin/aluguel'),
  aluguelSalvarModelo: (id, body) => request('/api/admin/aluguel/modelos' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body }),
  aluguelAtivo:        (id, ativo) => request(`/api/admin/aluguel/modelos/${id}/ativo`, { method: 'POST', body: { ativo } }),
  aluguelApagarModelo: (id)       => request('/api/admin/aluguel/modelos/' + id, { method: 'DELETE' }),
  aluguelTermo:        (termo)    => request('/api/admin/aluguel/termo', { method: 'PUT', body: { termo } }),

  // Paradas do "Montar meu passeio" (Catálogo → Paradas, migração 127).
  getTourStopsAdmin: ()         => request('/api/tour-stops/admin'),
  createTourStop:    (body)     => request('/api/tour-stops', { method: 'POST', body }),
  updateTourStop:    (id, body) => request(`/api/tour-stops/${id}`, { method: 'PUT', body }),
  deleteTourStop:    (id)       => request(`/api/tour-stops/${id}`, { method: 'DELETE' }),
  getCategories:    ()          => request('/api/catalog/categories'),
  createCategory:   (body)      => request('/api/catalog/categories', { method: 'POST', body }),
  updateCategory:   (id, body)  => request(`/api/catalog/categories/${id}`, { method: 'PUT', body }),
  deleteCategory:   (id)        => request(`/api/catalog/categories/${id}`, { method: 'DELETE' }),
  getTransferRoutes:   (params = {}) => request(`/api/catalog/transfer-routes?${new URLSearchParams(params)}`),
  createTransferRoute: (body)        => request('/api/catalog/transfer-routes', { method: 'POST', body }),
  saveFirstVehicleMatrix: (id, body) => request(`/api/admin/transfer-routes/${id}/first-vehicle-matrix`, { method: 'POST', body }),
  updateTransferRoute: (id, body)    => request(`/api/catalog/transfer-routes/${id}`, { method: 'PUT', body }),
  deleteTransferRoute: (id)          => request(`/api/catalog/transfer-routes/${id}`, { method: 'DELETE' }),

  // Veículos
  getVehicles:   (params = {}) => request(`/api/vehicles?${new URLSearchParams(params)}`),
  createVehicle: (body)        => request('/api/vehicles', { method: 'POST', body }),
  updateVehicle: (id, body)    => request(`/api/vehicles/${id}`, { method: 'PUT', body }),
  deleteVehicle: (id)          => request(`/api/vehicles/${id}`, { method: 'DELETE' }),

  // Motor de preços (campos: service_id, base_price, high_season_price)
  getPricingRules:   (params = {}) => request(`/api/admin/pricing-rules?${new URLSearchParams(params)}`),
  createPricingRule: (body)        => request('/api/admin/pricing-rules', { method: 'POST', body }),
  updatePricingRule: (id, body)    => request(`/api/admin/pricing-rules/${id}`, { method: 'PUT', body }),
  deletePricingRule: (id)          => request(`/api/admin/pricing-rules/${id}`, { method: 'DELETE' }),
  // Salva em lote todos os preços de um passeio (upsert por vehicle+service)
  saveTourPricing: async (tourId, regionId, rows) => {
    // rows: [{ vehicle_id, base_price, existing_id? }]
    // high_season_price é sempre calculado automaticamente pela % da temporada
    const results = []
    for (const row of rows) {
      if (row.existing_id) {
        const r = await request(`/api/admin/pricing-rules/${row.existing_id}`, {
          method: 'PUT',
          body: { base_price: row.base_price, high_season_price: null },
        })
        results.push(r)
      } else {
        const r = await request('/api/admin/pricing-rules', {
          method: 'POST',
          body: {
            vehicle_id: row.vehicle_id,
            service_id: tourId,
            region_id:  regionId,
            base_price: row.base_price,
          },
        })
        results.push(r)
      }
    }
    return results
  },

  // Reservas
  // Quem recebeu a solicitação e por quê (mesmas funções do roteamento real).
  getBookingRouting: (id) => request(`/api/admin/bookings/${id}/routing`),
  getBookingDetail:  (id) => request(`/api/bookings/${id}`),
  // Pedidos de cancelamento de reservas com sinal pago (o admin decide).
  getSinais:    ()         => request('/api/bookings/controle/sinais'),
  decidirSinal: (id, body) => request(`/api/bookings/${id}/controle-sinal`, { method: 'POST', body }),
  // Devolução do que entrou numa reserva cancelada (só registro, sem mover dinheiro).
  getDevolucoes:      (ids)      => request(`/api/bookings/controle/reembolsos-manuais?ids=${encodeURIComponent(ids.join(','))}`),
  getDevolucao:       (id)       => request(`/api/bookings/${id}/reembolso-manual`),
  devolverPeloMercadoPago: (id, valor_centavos) => request(`/api/bookings/${id}/reembolso-mercado-pago`, { method: 'POST', body: { valor_centavos, confirmo: true } }),
  registrarDevolucao: (id, body) => request(`/api/bookings/${id}/reembolso-manual`, { method: 'POST', body }),
  getAdminBookings:     (params = {}) => request(`/api/admin/bookings?${new URLSearchParams(params)}`),
  forceCompleteBooking: (id) => request(`/api/admin/bookings/${id}/force-complete`, { method: 'POST', body: {} }),
  createManualBooking:  (body) => request('/api/admin/bookings/manual', { method: 'POST', body }),
  cancelarReserva:      (id, motivo) => request(`/api/bookings/${id}/cancel`, { method: 'POST', body: { cancel_reason: motivo } }),
  confirmPaymentManual: (body) => request('/api/payments/manual-confirm', { method: 'POST', body }),

  // Regiões
  searchRegionLocations: (q, online = false) => request(`/api/regions/locations?q=${encodeURIComponent(q)}${online ? '&online=1' : ''}`),
  getRegions:   ()         => request('/api/regions/catalog'),
  getAllRegions: ()         => request('/api/regions/admin-list'),
  createRegion: (body)     => request('/api/regions', { method: 'POST', body }),
  updateRegion: (id, body) => request(`/api/regions/${id}`, { method: 'PUT', body }),

  // Cupons
  getCommissions: (params = {}) => request(`/api/admin/commissions?${new URLSearchParams(params)}`),
  getPagamentoAfiliados: () => request('/api/admin/commissions/proximo'),
  pagarComissoes: (body) => request('/api/admin/commissions/pagar', { method: 'POST', body }),
  payCommission:  (id)          => request(`/api/admin/commissions/${id}/pay`, { method: 'PUT' }),

  // Repasse ao motorista (pagamento manual, fora da plataforma)
  getDriverPayouts:   (params = {}) => request(`/api/admin/driver-payouts?${new URLSearchParams(params)}`),
  updateDriverPayout: (id, body)    => request(`/api/admin/driver-payouts/${id}`, { method: 'PATCH', body }),
  getCoupons:   (params = {}) => request(`/api/admin/coupons?${new URLSearchParams(params)}`),
  createCoupon: (body)        => request('/api/admin/coupons', { method: 'POST', body }),
  updateCoupon: (id, body)    => request(`/api/admin/coupons/${id}`, { method: 'PUT', body }),
  getCouponBroadcast:  (id) => request(`/api/admin/coupons/${id}/broadcast`),
  sendCouponBroadcast: (id) => request(`/api/admin/coupons/${id}/broadcast`, { method: 'POST' }),
  getBroadcast:        (id) => request(`/api/admin/broadcasts/${id}`),
  deleteCoupon: (id)          => request(`/api/admin/coupons/${id}`, { method: 'DELETE' }),

  // Alta Temporada
  getSeasons:   ()         => request('/api/admin/seasons'),
  createSeason: (body)     => request('/api/admin/seasons', { method: 'POST', body }),
  updateSeason: (id, body) => request(`/api/admin/seasons/${id}`, { method: 'PUT', body }),
  deleteSeason: (id)       => request(`/api/admin/seasons/${id}`, { method: 'DELETE' }),

  // Feriados / datas especiais
  getHolidays:   ()         => request('/api/admin/holidays'),
  createHoliday: (body)     => request('/api/admin/holidays', { method: 'POST', body }),
  updateHoliday: (id, body) => request(`/api/admin/holidays/${id}`, { method: 'PUT', body }),
  deleteHoliday: (id)       => request(`/api/admin/holidays/${id}`, { method: 'DELETE' }),

  // Auditoria
  getAuditLogs: (params = {}) => request(`/api/admin/audit-logs?${new URLSearchParams(params)}`),

  // Configurações
  getSettings:   ()          => request('/api/admin/settings'),
  updateSetting: (key, body) => request(`/api/admin/settings/${key}`, { method: 'PUT', body }),

  // Modais de serviço (config global): marcar "não combinável" (ex.: aéreo).
  getServiceModals:   ()        => request('/api/admin/service-modals'),
  setModalStandalone: (id, v)   => request(`/api/admin/service-modals/${id}`, { method: 'PUT', body: { is_standalone: v } }),

  // Marketing: prévia/contagem do feed de catálogo (passeios ativos com preço+imagem).
  getMarketingFeed:   ()        => request('/api/marketing/catalog.json'),

  // Upload de imagens do site (banner da home etc.) → devolve { url }
  uploadSiteImage: (photo_data, name) => request('/api/admin/site-image', { method: 'POST', body: { photo_data, name } }),

  // URL assinada para upload direto de vídeo/imagem ao Supabase Storage → devolve { signed_url, public_url }
  getStorageSignedUrl: (body) => request('/api/admin/storage-sign', { method: 'POST', body }),

  // Feed de eventos / promoções da vila
  getPublicGuideDestinations: () => request('/api/guide-destinations'),
  getGuideDestinations: () => request('/api/guide-destinations/admin'),
  createGuideDestination: body => request('/api/guide-destinations/admin', {method:'POST',body}),
  updateGuideDestination: (slug,body) => request('/api/guide-destinations/admin/'+encodeURIComponent(slug), {method:'PUT',body}),
  deleteGuideDestination: slug => request('/api/guide-destinations/admin/'+encodeURIComponent(slug), {method:'DELETE'}),
  getGuideContent: () => request('/api/guide-content/admin'),
  createGuideContent: body => request('/api/guide-content/admin', {method:'POST',body}),
  updateGuideContent: (id,body) => request(`/api/guide-content/admin/${encodeURIComponent(id)}`, {method:'PUT',body}),
  deleteGuideContent: id => request(`/api/guide-content/admin/${encodeURIComponent(id)}`, {method:'DELETE'}),
  getFeedPosts:   ()         => request('/api/feed/admin'),
  getFeedMidias:  ()         => request('/api/feed/midias'),
  createFeedPost: (body)     => request('/api/feed', { method: 'POST', body }),
  updateFeedPost: (id, body) => request(`/api/feed/${id}`, { method: 'PUT', body }),
  deleteFeedPost: (id)       => request(`/api/feed/${id}`, { method: 'DELETE' }),

  // Estabelecimentos (Descubra a Vila)
  getEstablishments:   ()         => request('/api/establishments/admin'),
  createEstablishment: (body)     => request('/api/establishments', { method: 'POST', body }),
  updateEstablishment: (id, body) => request(`/api/establishments/${id}`, { method: 'PUT', body }),
  deleteEstablishment: (id)       => request(`/api/establishments/${id}`, { method: 'DELETE' }),
  backfillEstablishmentPhotos: (limit = 20) => request('/api/establishments/backfill-photos', { method: 'POST', body: { limit } }),
  purgeEstablishments: () => request('/api/establishments/purge-all', { method: 'DELETE' }),

  // Notificações
  getNotifications:      ()    => request('/api/notifications?app=admin'),
  markNotificationsRead: ()    => request('/api/notifications/read-all', { method: 'POST' }),
  markNotificationRead:  (id) => request(`/api/notifications/${id}/read`, { method: 'POST' }),
  deleteNotification:    (id) => request(`/api/notifications/${id}`, { method: 'DELETE' }),
  // Solicitações de redefinição de senha pendentes (card do Dashboard)
  getResetRequests:      ()    => request('/api/admin/reset-requests'),
  pushSubscribe:         (sub) => request('/api/notifications/push-subscribe', { method: 'POST', body: sub }),
  pushUnsubscribe:       (body) => request('/api/notifications/push-unsubscribe', { method: 'POST', body }),
  getVapidKey:           ()    => request('/api/notifications/vapid-public-key'),
  pushTest:              ()    => request('/api/notifications/push-test', { method: 'POST' }),

  // Destaques (Instagram Highlights) — admin
  getStories:      ()          => request('/api/stories/admin'),
  createHighlight: (body)      => request('/api/stories/highlights',                   { method: 'POST',   body }),
  updateHighlight: (id, body)  => request('/api/stories/highlights/' + id,             { method: 'PUT',    body }),
  deleteHighlight: (id)        => request('/api/stories/highlights/' + id,             { method: 'DELETE' }),
  addStoryItem:    (hid, body) => request('/api/stories/highlights/' + hid + '/items', { method: 'POST',   body }),
  updateStoryItem: (id, body)  => request('/api/stories/items/' + id,                  { method: 'PUT',    body }),
  deleteStoryItem: (id)        => request('/api/stories/items/' + id,                  { method: 'DELETE' }),

  // ── Estacionamento (catálogo) ──────────────────────────────────────────────
  getParkingLots:     ()         => request('/api/parking/admin/lots'),
  createParkingLot:   (body)     => request('/api/parking/admin/lots', { method: 'POST', body }),
  updateParkingLot:   (id, body) => request('/api/parking/admin/lots/' + id, { method: 'PATCH', body }),
  addParkingTariff:   (id, body) => request('/api/parking/admin/lots/' + id + '/tariffs', { method: 'POST', body }),
  updateParkingTariff:(id, body) => request('/api/parking/admin/tariffs/' + id, { method: 'PATCH', body }),
  getParkingReservations: (status = '') => request('/api/parking/admin/reservations' + (status ? '?status=' + status : '')),
  getParkingPayouts:  (q = '') => request('/api/parking/admin/financial' + q),
}


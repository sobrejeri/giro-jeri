import { CHAVES_SESSAO as STORAGE } from './chavesSessao.js'
import { identidadePwa, aceitaPerfilPwa, orientacaoPwa, perfilDaConta } from './pwaPerfil.js'

const BASE = import.meta.env.VITE_API_URL || ''

// O login por senha pode retornar só user_type=seller; /me identifica se é
// vendedor ou membro da fila. Valida o token sem gravar sessão no app errado.
export async function validarEntradaPwa(data) {
  if (!identidadePwa) return data.user
  if (!data?.token) throw new Error('Não foi possível confirmar sua conta.')
  const res = await fetch(`${BASE}/api/auth/me`, { headers: { Authorization: `Bearer ${data.token}` }, cache: 'no-store' })
  if (!res.ok) throw new Error('Não foi possível confirmar o perfil. Tente novamente.')
  const resposta = await res.json()
  const user = resposta.user || resposta
  if (!user?.id) throw new Error('Perfil não encontrado.')
  if (!aceitaPerfilPwa(user)) throw Object.assign(new Error(orientacaoPwa(user)), { perfilPwa: perfilDaConta(user) })
  return user
}



function getToken()   { return localStorage.getItem(STORAGE.token)   }
function getRefresh() { return localStorage.getItem(STORAGE.refresh) }

// Renova o token via API. O operador autentica pela API (não pelo client
// do Supabase no browser), então NÃO existe sessão de client para
// refreshSession() usar — tentar isso fazia todo refresh falhar e derrubava o
// login. O refresh token guardado é a fonte de verdade, igual ao app turista.
// Retorna 'ok' | 'invalid' | 'network':
//  • 'ok'      → renovou, token atualizado
//  • 'invalid' → refresh token genuinamente rejeitado (401) → deslogar
//  • 'network' → servidor lento/instável (cold start do Render, rede) →
//                NÃO deslogar; mantém a sessão pra tentar de novo. Antes,
//                tratar isso como inválido causava o loop de login.
async function tryRefresh() {
  const refreshToken = getRefresh()
  if (!refreshToken) return 'invalid'
  try {
    const res = await fetch(`${BASE}/api/auth/refresh`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ refresh_token: refreshToken }),
    })
    if (res.status === 401) return 'invalid'   // token realmente inválido
    if (!res.ok)            return 'network'    // 5xx / cold start
    const data = await res.json().catch(() => null)
    if (!data?.token)       return 'network'

    localStorage.setItem(STORAGE.token, data.token)
    if (data.refresh_token) localStorage.setItem(STORAGE.refresh, data.refresh_token)
    return 'ok'
  } catch {
    return 'network'   // fetch falhou (timeout/rede) — não desloga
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

// Vendedor bloqueado, excluído ou fora do plano: sai do painel e o login diz por quê.
export const AVISO_LOGIN = `${STORAGE.token.replace(/_token$/, '')}_aviso_login`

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

// Faz uma requisição autenticada com re-tentativa automática após refresh.
async function request(path, options = {}, isRetry = false) {
  if (!isRetry && tokenExpiringSoon()) await refreshOnce()
  const token = getToken()
  let res
  try {
    const { responseType: _responseType, ...fetchOptions } = options
    res = await fetch(`${BASE}${path}`, {
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        // Admin operando o painel de uma empresa: diz ao servidor QUAL.
        ...(empresaDoAdmin && path.startsWith('/api/company/') ? { 'X-Company-Id': empresaDoAdmin } : {}),
      },
      ...fetchOptions,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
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

  // Endpoints de autenticação: um 401 significa "credenciais inválidas" —
  // não tentar refresh nem deslogar. Deixa o erro do servidor (ex.: "CNPJ não
  // encontrado") chegar a quem chamou, em vez de redirecionar pro login.
  const isAuthEndpoint = path.startsWith('/api/auth/login') || path.startsWith('/api/auth/refresh')

  if (res.status === 401 && !isAuthEndpoint) {
    if (!isRetry) {
      const r = await refreshOnce()
      if (r === 'ok') return request(path, options, true)
      // Servidor lento/instável (cold start): não desloga — propaga erro
      // pra UI, que tenta de novo. Evita o loop de login.
      if (r === 'network') throw new Error('Conexão instável. Tente novamente em instantes.')
    }
    clearSession()   // só desloga em 'invalid' (ou 401 persistente após retry)
    return null
  }

  if (res.status === 204) return null
  if (res.ok && options.responseType === 'fluxo') return res   // resposta que chega aos poucos (chat de ajuda)
  if (res.ok && options.responseType === 'pdf') {
    if (!res.headers.get('content-type')?.startsWith('application/pdf')) throw new Error('O servidor não devolveu um PDF.')
    return res.blob()
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 403 && data?.code === 'vendedor_sem_acesso' && !isAuthEndpoint) {
      try { sessionStorage.setItem(AVISO_LOGIN, data.error) } catch { /* sem storage */ }
      clearSession()
    }
    if (res.status === 402 && data?.code === 'mensalidade_vencida') window.dispatchEvent(new Event('mensalidade-vencida'))
    const e = new Error(data?.error || `Erro ${res.status}`)
    e.status = res.status          // quem chama precisa distinguir 413 (corpo grande)
    e.dados = data                 // campo com problema, tempo de espera etc.
    throw e
  }
  return data
}

// Empresa que o ADMIN está operando no painel Empresa (null para os demais).
let empresaDoAdmin = null
export function setEmpresaDoAdmin(id) { empresaDoAdmin = id || null }

export const api = {
  // Chat "turivabrasil" (aba Manual)
  getAjuda: () => request('/api/ajuda'),
  perguntarAjuda: (body, signal) => request('/api/ajuda', { method: 'POST', body, signal, responseType: 'fluxo' }),
  sinaisAdmin:()=>request('/api/bookings/controle/sinais'),
  sinaisExternosAdmin:()=>request('/api/bookings/controle/sinais-externos'),
  registrarSinalExterno:(id,body)=>request(`/api/bookings/${encodeURIComponent(id)}/sinal-externo`,{method:'POST',body}),
  resumoReembolsosManuais: ids => request('/api/bookings/controle/reembolsos-manuais?ids='+encodeURIComponent(ids.join(','))),
  reembolsoManual: id => request('/api/bookings/'+encodeURIComponent(id)+'/reembolso-manual'),
  registrarReembolsoManual: (id,body) => request('/api/bookings/'+encodeURIComponent(id)+'/reembolso-manual',{method:'POST',body}),
  decidirSinal:(id,body)=>request('/api/bookings/'+id+'/controle-sinal',{method:'POST',body}),
  encaminharCancelamentoSinalHml: (id,motivo) => request(`/api/bookings/${encodeURIComponent(id)}/sinal-hml/pedido-cancelamento/encaminhar`,{method:'POST',body:{motivo}}),
  lerPedidoCancelamentoSinalHml: id => request(`/api/bookings/${encodeURIComponent(id)}/sinal-hml/pedido-cancelamento`),
  previaDespachoPixPrivado: (id) => request(`/api/payments/sinal-piloto-real/${encodeURIComponent(id)}/despacho-previa`),
  previaOrdemPixPrivado: (id) => request(`/api/payments/sinal-piloto-real/${encodeURIComponent(id)}`),
  getCompanies: () => request('/api/company/companies'),
  getCompanyCommissions: () => request('/api/company/commissions'),
  // Equipe da empresa (operadores vinculados)
  getCompanyTeam:        ()         => request('/api/company/team'),
  createCompanyOperator: (body)     => request('/api/company/team', { method: 'POST', body }),
  updateCompanyOperator: (id, body) => request(`/api/company/team/${id}`, { method: 'PATCH', body }),
  setCompanyOperatorPassword: (id, new_password) => request(`/api/company/team/${id}/password`, { method: 'POST', body: { new_password } }),
  removeCompanyOperator: (id)       => request(`/api/company/team/${id}`, { method: 'DELETE' }),
  getCompanyBookings:    ({ from, to } = {}) => request(`/api/company/bookings?${new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) })}`),
  getCompanyExecutorPayouts: (params = {}) => request(`/api/company/executor-payouts?${new URLSearchParams(params)}`),
  updateCompanyExecutorPayout: (id, body) => request(`/api/company/executor-payouts/${id}`, { method: 'PATCH', body }),
  getCompanySellerPayouts: (params = {}) => request(`/api/company/seller-payouts?${new URLSearchParams(params)}`),
  updateCompanySellerPayout: (id, body) => request(`/api/company/seller-payouts/${id}`, { method: 'PATCH', body }),
  // Vendas feitas fora da plataforma (registro do operador)
  getExternalBookings:   ()         => request('/api/operator/external-bookings'),
  createExternalBooking: (body)     => request('/api/operator/external-bookings', { method: 'POST', body }),
  updateExternalBooking: (id, body) => request(`/api/operator/external-bookings/${id}`, { method: 'PATCH', body }),
  getCompanyAccount: () => request('/api/company/account'),
  saveCompanyAccount: (body) => request('/api/company/account', { method: 'PUT', body }),
  // Auth
  login: (body) => request('/api/auth/login', { method: 'POST', body }),
  me:    () => request('/api/auth/me'),

  // Recuperação de senha: o operador informa CPF/CNPJ; a API acha a conta e,
  // se tiver WhatsApp, manda o link automático — senão avisa o admin.
  forgotPassword: (body) => request('/api/auth/forgot-password', { method: 'POST', body }),
  // Criar ou trocar a senha pelo link recebido no WhatsApp.
  resetInfo:     (token) => request('/api/auth/reset-info', { method: 'POST', body: { token } }),
  resetPassword: (body)  => request('/api/auth/reset-password', { method: 'POST', body }),

  // Cadastro de agência por link (público)
  cadastroInfo:     ()      => request('/api/agencias/cadastro'),
  // Entrar no painel com o código do WhatsApp (número já confirmado da agência).
  whatsappPainel:   (phone) => request('/api/auth/whatsapp/start', { method: 'POST', body: { phone, painel: true, confirma: true } }),
  whatsappConferir: (body)  => request('/api/auth/whatsapp/verify', { method: 'POST', body }),
  whatsappDocumento: (body) => request('/api/auth/whatsapp/documento', { method: 'POST', body }),
  cadastroCodigo:   (phone) => request('/api/agencias/cadastro/codigo', { method: 'POST', body: { phone } }),
  cadastroConferir: (body)  => request('/api/agencias/cadastro/codigo/conferir', { method: 'POST', body }),
  cadastroSituacao: (token) => request('/api/agencias/cadastro/situacao', { method: 'POST', body: { token } }),
  cadastroEnviar:   (body)  => request('/api/agencias/cadastro/enviar', { method: 'POST', body }),

  // Painel operacional (Kanban)
  getOperational:       (params = {}) => request(`/api/admin/operational?${new URLSearchParams(params)}`),
  updateBookingStatus:  (id, body)    => request(`/api/bookings/${id}/status`, { method: 'PATCH', body }),
  getFleetDispatch:     (id)          => request(`/api/admin/operational/${id}/fleet-dispatch`),
  dispatchFleet:        (id, body)    => request(`/api/admin/operational/${id}/fleet-dispatch`, { method: 'POST', body }),
  assignBooking:        (id, body)    => request(`/api/admin/operational/${id}/assign`, { method: 'POST', body }),
  baixarOsPdf: (id) => request(`/api/admin/operational/${encodeURIComponent(id)}/os-pdf`, { responseType: 'pdf', cache: 'no-store' }),
  sendOsLink:           (id)          => request(`/api/admin/operational/${id}/os-link`, { method: 'POST', body: {} }),

  // Cotações
  setQuoteGroupPrice: (groupId, body) => request(`/api/transfers/quotes/group/${groupId}/quote`, { method: 'PATCH', body }),
  getPendingQuotes: ()         => request('/api/transfers/quotes/pending'),
  getQuotesHistory: ()         => request('/api/transfers/quotes/history'),
  setQuotePrice:   (id, body) => request(`/api/transfers/quotes/${id}/quote`, { method: 'PATCH', body }),
  // Cotações de PASSEIO personalizado (mesma lógica; a view já traz pending+quoted)
  getPendingTourQuotes: ()        => request('/api/tour-quotes/pending'),
  setTourQuotePrice:   (id, body) => request(`/api/tour-quotes/${id}/quote`, { method: 'PATCH', body }),
  // Cotação fechada pelo WhatsApp da Turiva (valor cobrado/pago + passageiros).
  contatoPropostaWhatsapp: (kind, id)   => request(`/api/cotacoes-whatsapp/${kind === 'tour' ? 'passeio' : 'translado'}/${id}/contato-proposta`),
  registrarPropostaEnviada: (kind, id, body) => request(`/api/cotacoes-whatsapp/${kind === 'tour' ? 'passeio' : 'translado'}/${id}/proposta-enviada-com-taxa`, { method: 'POST', body }),
  fecharCotacaoWhatsapp: (kind, id, body) => request(`/api/cotacoes-whatsapp/${kind === 'tour' ? 'passeio' : 'translado'}/${id}/fechar`, { method: 'POST', body }),
  getFechamentoWhatsapp: (bookingId)    => request(`/api/cotacoes-whatsapp/reservas/${bookingId}`),
  registrarSaldoWhatsapp:(bookingId)    => request(`/api/cotacoes-whatsapp/reservas/${bookingId}/saldo`, { method: 'POST' }),

  // Veículos
  getVehicles:   (params = {}) => request(`/api/vehicles?${new URLSearchParams(params)}`),
  createVehicle: (body)        => request('/api/vehicles', { method: 'POST', body }),
  updateVehicle: (id, body)    => request(`/api/vehicles/${id}`, { method: 'PUT', body }),
  deleteVehicle: (id)          => request(`/api/vehicles/${id}`, { method: 'DELETE' }),

  // Financeiro
  // Endpoints operator-scoped (filtram pelas reservas da próprio operador).
  // NÃO usar /api/admin/financial* aqui — aquilo é só admin (403 para coop).
  getFinancial:      (params = {}) => request(`/api/operator/financial?${new URLSearchParams(params)}`),
  getFinancialDaily: (params = {}) => request(`/api/operator/financial-daily?${new URLSearchParams(params)}`),
  // Os repasses DESTE operador — o que ele ganha, sem o razão da plataforma.
  getMeusRecebimentos: (params = {}) => request(`/api/operator/meus-recebimentos?${new URLSearchParams(params)}`),

  // Repasses ao motorista (o operador paga o executor por fora da plataforma).
  getDriverPayouts:   (params = {}) => request(`/api/operator/driver-payouts?${new URLSearchParams(params)}`),
  updateDriverPayout: (id, body)    => request(`/api/operator/driver-payouts/${id}`, { method: 'PATCH', body }),

  // Regiões
  searchRegionLocations: (q) => request(`/api/regions/locations?q=${encodeURIComponent(q)}`),
  getMyRegions: () => request('/api/regions/mine'),
  // Aluguel de veículos: o que ela aluga, a agenda, a entrega e a devolução.
  aluguel: () => request('/api/operator/aluguel'),
  aluguelRegras: (body) => request('/api/operator/aluguel/regras', { method: 'PUT', body }),
  aluguelTenho: (id, body) => request('/api/operator/aluguel/veiculos/' + id, { method: 'PUT', body }),
  aluguelSugerir: (texto) => request('/api/operator/aluguel/sugestoes', { method: 'POST', body: { texto } }),
  aluguelBloquear: (body) => request('/api/operator/aluguel/bloqueios', { method: 'POST', body }),
  aluguelDesbloquear: (id) => request('/api/operator/aluguel/bloqueios/' + id, { method: 'DELETE' }),
  aluguelEntregar: (id, body) => request(`/api/operator/aluguel/reservas/${id}/entregar`, { method: 'POST', body }),
  aluguelDevolver: (id, body) => request(`/api/operator/aluguel/reservas/${id}/devolver`, { method: 'POST', body }),
  // Busca de lugares para o local de embarque, perto da cidade da agência.
  buscarLugares: (q, r) => request('/api/transfers/places/autocomplete?' + new URLSearchParams({ q, ...(r ? { lat: r.center_latitude, lon: r.center_longitude } : {}) })),
  detalheDoLugar: (id) => request('/api/transfers/places/details?place_id=' + encodeURIComponent(id)),
  setMyRegions: (region_ids) => request('/api/regions/mine',{method:'PUT',body:{region_ids}}),
  addMyRegion: (body) => request('/api/regions/mine',{method:'POST',body}),
  getRegions: () => request('/api/regions/catalog'),

  // Catálogo — Passeios
  getCategories:     ()         => request('/api/catalog/categories'),
  getStateServices: () => request('/api/catalog/state-services'),
  getCatalogTours:   ()         => request('/api/catalog/tours'),
  createCatalogTour: (body)     => request('/api/catalog/tours', { method: 'POST', body }),
  updateCatalogTour: (id, body) => request(`/api/catalog/tours/${id}`, { method: 'PUT', body }),
  toggleCatalogTour: (id, flag) => request(`/api/catalog/tours/${id}`, { method: 'PUT', body: { is_active: flag } }),

  // Catálogo — Transfers (serviços-pai das rotas)
  getCatalogTransfers: () => request('/api/catalog/transfers'),

  // Catálogo — Rotas de Transfer (somente leitura para operador)
  getCatalogRoutes: () => request('/api/catalog/transfer-routes'),

  // Perfil do operador + conta de recebimento
  getProfile:    ()           => request('/api/operator/profile'),
  updateProfile: (body)       => request('/api/operator/profile', { method: 'PATCH', body }),
  uploadPhoto:   (photo_data) => request('/api/auth/me/photo', { method: 'POST', body: { photo_data } }),
  uploadCover:   (photo_data) => request('/api/auth/me/cover', { method: 'POST', body: { photo_data } }),
  // Lojinha da agência (/loja/<slug> no app do turista)
  getMensalidade: ()          => request('/api/operator/mensalidade'),
  gerarPixMensalidade: (pacote, periodo) => request('/api/operator/mensalidade/pix', { method: 'POST', body: { ...(pacote ? { pacote } : {}), ...(periodo === 'anual' ? { periodo } : {}) } }),
  statusPixMensalidade: (id)  => request(`/api/operator/mensalidade/pix/${id}`),
  getResultadosLoja: ()       => request('/api/operator/loja/resultados'),
  avisarMensalidadePaga: (pacote, periodo) => request('/api/operator/mensalidade/ja-paguei', { method: 'POST', body: { ...(pacote ? { pacote } : {}), ...(periodo === 'anual' ? { periodo } : {}) } }),
  removeCover:   ()           => request('/api/operator/store/capa', { method: 'DELETE' }),
  getStore:      ()           => request('/api/operator/store'),
  saveStore:     (body)       => request('/api/operator/store', { method: 'PUT', body }),
  // PDV da agência
  pdvCatalogo:     ()        => request('/api/operator/pdv/catalogo'),
  pdvOpcoes:       ()        => request('/api/operator/pdv/opcoes'),
  pdvMovimentos:   (p = {})  => request('/api/operator/pdv/movimentos?' + new URLSearchParams(Object.entries(p).filter(([, v]) => v))),
  pdvVenda:        (body)    => request('/api/operator/pdv/vendas', { method: 'POST', body }),
  pdvVendaLivre:   (body)    => request('/api/operator/pdv/vendas-livres', { method: 'POST', body }),
  pdvDespesa:      (body)    => request('/api/operator/pdv/despesas', { method: 'POST', body }),
  pdvAtualizarMovimento: (id, body) => request('/api/operator/pdv/movimentos/' + id, { method: 'PATCH', body }),
  pdvPagarRepasse: (id, body) => request('/api/operator/pdv/movimentos/' + id + '/repasse-pago', { method: 'POST', body }),
  pdvContarCaixa:  (id, body) => request('/api/operator/pdv/caixas/' + id + '/contagem', { method: 'POST', body }),
  pdvRecibo:       (id)      => request('/api/operator/pdv/movimentos/' + id + '/recibo'),
  pdvCaixa:        ()        => request('/api/operator/pdv/caixa'),
  pdvAbrirCaixa:   (body)    => request('/api/operator/pdv/caixa/abrir', { method: 'POST', body }),
  pdvFecharCaixa:  (body)    => request('/api/operator/pdv/caixa/fechar', { method: 'POST', body }),
  pdvCaixas:       (p = {})  => request('/api/operator/pdv/caixas?' + new URLSearchParams(Object.entries(p).filter(([, v]) => v))),
  pdvConferirCaixa: (id, body) => request('/api/operator/pdv/caixas/' + id + '/conferir', { method: 'POST', body }),
  pdvManterMovimento: (id)   => request('/api/operator/pdv/movimentos/' + id + '/manter', { method: 'POST', body: {} }),
  pdvClientes:     (q = '')  => request('/api/operator/pdv/clientes' + (q.trim() ? '?q=' + encodeURIComponent(q.trim()) : '')),
  pdvCriarCliente: (body)    => request('/api/operator/pdv/clientes', { method: 'POST', body }),
  pdvCliente:      (id)      => request('/api/operator/pdv/clientes/' + id),
  pdvEditarCliente: (id, body) => request('/api/operator/pdv/clientes/' + id, { method: 'PATCH', body }),
  // Vendedores da agência
  vendedores:      (p)        => request('/api/operator/vendedores' + (p ? '?' + new URLSearchParams(p) : '')),
  vendedor:        (id, p)    => request(`/api/operator/vendedores/${id}?` + new URLSearchParams(p)),
  criarVendedor:   (body)     => request('/api/operator/vendedores', { method: 'POST', body }),
  editarVendedor:  (id, body) => request('/api/operator/vendedores/' + id, { method: 'PATCH', body }),
  acessoVendedor:  (id)       => request(`/api/operator/vendedores/${id}/acesso`, { method: 'POST', body: {} }),
  excluirVendedor: (id)       => request('/api/operator/vendedores/' + id, { method: 'DELETE' }),
  pagarComissao:   (id, body) => request(`/api/operator/vendedores/${id}/comissoes`, { method: 'POST', body }),
  desfazerComissao: (id, pag) => request(`/api/operator/vendedores/${id}/comissoes/${pag}`, { method: 'DELETE' }),
  // Cooperativa: a fila única
  fila:            ()         => request('/api/operator/fila'),
  filaDisponivel:  (disponivel) => request('/api/operator/fila/disponivel', { method: 'POST', body: { disponivel } }),
  filaRecusar:     (vaga)     => request('/api/operator/fila/recusar/' + vaga, { method: 'POST', body: {} }),
  coopDisponivel:  (id, disponivel) => request('/api/operator/cooperativa/disponivel/' + id, { method: 'POST', body: { disponivel } }),
  coopEscalar:     (vaga, motorista_id) => request('/api/operator/cooperativa/escalar/' + vaga, { method: 'POST', body: { motorista_id } }),
  coopOrdem:       (body)     => request('/api/operator/cooperativa/ordem', { method: 'POST', body }),
  coopRegras:      (body)     => request('/api/operator/cooperativa/regras', { method: 'PUT', body }),
  coopHistorico:   ()         => request('/api/operator/cooperativa/historico'),
  // Repasses da cooperativa: quanto cada pessoa fez, tem a receber e já recebeu
  repasses:        (p)        => request('/api/operator/cooperativa/repasses?' + new URLSearchParams(p)),
  repassesPessoa:  (id, p)    => request(`/api/operator/cooperativa/repasses/${encodeURIComponent(id)}?` + new URLSearchParams(p)),
  repasseRegra:    (body)     => request('/api/operator/cooperativa/repasses/regra', { method: 'PUT', body }),
  repasseValor:    (body)     => request('/api/operator/cooperativa/repasses/valor', { method: 'PUT', body }),
  repassePagar:    (body)     => request('/api/operator/cooperativa/repasses/pagar', { method: 'POST', body }),
  repasseDesfazer: (acerto)   => request('/api/operator/cooperativa/repasses/desfazer', { method: 'POST', body: { acerto } }),
  meusRepasses:    (p)        => request('/api/operator/meus-repasses?' + new URLSearchParams(p)),
  passarReserva:   (bookingId, vendedor_id) => request('/api/operator/vendedores/reservas/' + bookingId, { method: 'POST', body: { vendedor_id } }),
  minhasVendas:    (p)        => request('/api/operator/minhas-vendas?' + new URLSearchParams(p)),
  // Serviços próprios da agência (aprovação do admin)
  getMyServices:   ()         => request('/api/operator/services'),
  createMyService: (body)     => request('/api/operator/services', { method: 'POST', body }),
  updateMyService: (id, body) => request('/api/operator/services/' + id, { method: 'PATCH', body }),
  deleteMyService: (id)       => request('/api/operator/services/' + id, { method: 'DELETE' }),

  // Tudo o que a agência cria, na tela Serviços (tipo = passeios, rotas, veiculos, temporadas, cupons)
  getCatalogo:     ()               => request('/api/operator/catalogo'),
  salvarCatalogo:  (tipo, id, body) => request(`/api/operator/catalogo/${tipo}${id ? '/' + id : ''}`, { method: id ? 'PUT' : 'POST', body }),
  ativarCatalogo:  (tipo, id, ativo) => request(`/api/operator/catalogo/${tipo}/${id}/ativo`, { method: 'POST', body: { ativo } }),
  apagarCatalogo:  (tipo, id)       => request(`/api/operator/catalogo/${tipo}/${id}`, { method: 'DELETE' }),
  // Valor de cada veículo e opcional nos serviços da agência (loja e balcão).
  getPrecos:       ()               => request('/api/operator/catalogo/precos'),
  salvarPrecos:    (itens)          => request('/api/operator/catalogo/precos', { method: 'PUT', body: { itens } }),
  salvarSinalDoServico: (body)      => request('/api/operator/catalogo/precos/sinal', { method: 'PUT', body }),
  salvarDiasFechados: (dias)        => request('/api/operator/catalogo/dias-fechados', { method: 'PUT', body: { dias } }),

  // Reputação: avaliações verificadas recebidas por este operador
  getReviews:    ()           => request('/api/operator/reviews'),

  // Preferências do operador (opt-in por serviço)
  getPreferences: () => request('/api/operator/preferences'),
  // Vários de uma vez ("Ligar todos"): type = tour | transfer.
  setServiceLocations: (type,id,display_region_ids) => request(`/api/operator/preferences/${type}/${id}/locations`,{method:'PUT',body:{display_region_ids}}),
  setPreferences: (type, ids, is_active) => request('/api/operator/preferences', { method: 'PUT', body: { type, ids, is_active } }),
  comecarLoja: () => request('/api/operator/store/comecar', { method: 'POST' }),
  getFleetConfig: () => request('/api/operator/fleet-config'),
  setPreference:  (type, entityId, isActive) =>
    request(`/api/operator/preferences/${type}/${entityId}`, {
      method: 'PUT',
      body:   { is_active: isActive },
    }),

  // Corridas (modelo Uber — primeiro a aceitar)
  // ── Estacionamento (parceiro) ──────────────────────────
  parkingPartnerReservations: (status) => request(`/api/parking/partner/reservations${status ? `?status=${status}` : ''}`),
  parkingReservation:  (id) => request(`/api/parking/reservations/${id}`),
  parkingAccept:       (id) => request(`/api/parking/reservations/${id}/accept`, { method: 'POST', body: {} }),
  parkingReject:       (id) => request(`/api/parking/reservations/${id}/reject`, { method: 'POST', body: {} }),
  parkingPartnerLots:  () => request('/api/parking/partner/lots'),
  parkingRegisterEntry: (body) => request('/api/parking/partner/entry', { method: 'POST', body }),
  parkingReservaEntrada: (id) => request('/api/parking/partner/reservations/' + id + '/entry', { method: 'POST' }),
  parkingValidateWithdrawal: (body) => request('/api/parking/partner/withdrawal', { method: 'POST', body }),
  parkingFinancial:    (q = '') => request(`/api/parking/partner/financial${q}`),
  parkingMyLots:       () => request('/api/parking/partner/my-lots'),
  parkingUpdateMyLot:  (id, body) => request('/api/parking/partner/lots/' + id, { method: 'PATCH', body }),
  parkingAddMyTariff:  (id, body) => request('/api/parking/partner/lots/' + id + '/tariffs', { method: 'POST', body }),
  parkingUpdateMyTariff: (id, body) => request('/api/parking/partner/tariffs/' + id, { method: 'PATCH', body }),
  parkingAddSeasonRule:    (id, body) => request('/api/parking/partner/lots/' + id + '/season-rules', { method: 'POST', body }),
  parkingUpdateSeasonRule: (id, body) => request('/api/parking/partner/season-rules/' + id, { method: 'PATCH', body }),
  parkingOverview:     () => request('/api/parking/partner/overview'),
  parkingPatio:        () => request('/api/parking/partner/patio'),
  parkingWalkin:       (body) => request('/api/parking/partner/walkin', { method: 'POST', body }),
  parkingStayExit:     (id, pin) => request('/api/parking/partner/stays/' + id + '/exit', { method: 'POST', body: { pin: pin || undefined } }),
  parkingStayMarkPaid: (id) => request('/api/parking/partner/stays/' + id + '/mark-paid', { method: 'POST', body: {} }),
  parkingChangeRequests: () => request('/api/parking/partner/change-requests'),
  parkingApproveChange:  (id) => request('/api/parking/partner/change-requests/' + id + '/approve', { method: 'POST', body: {} }),
  parkingRejectChange:   (id) => request('/api/parking/partner/change-requests/' + id + '/reject', { method: 'POST', body: {} }),

  getOperatorBookings: ()   => request('/api/operator/bookings'),
  recusarPedidoLoja:   (id) => request(`/api/operator/bookings/${id}/recusar`,  { method: 'POST', body: {} }),
  acceptBooking:       (id) => request(`/api/operator/bookings/${id}/accept`,   { method: 'POST', body: {} }),
  // Carrinho universal: aceita o PEDIDO inteiro de uma vez (atômico, tudo-ou-nada).
  acceptGroup:         (gid) => request(`/api/operator/bookings/group/${gid}/accept`, { method: 'POST', body: {} }),
  // Motor de pernas: aceite POR PERNA (item leg-shaped do feed, kind:'leg').
  acceptLeg:           (legId) => request(`/api/operator/legs/${legId}/accept`, { method: 'POST', body: {} }),
  startBooking:        (id) => request(`/api/operator/bookings/${id}/start`,    { method: 'POST', body: {} }),
  confirmBooking:      (id) => request(`/api/operator/bookings/${id}/confirm`,  { method: 'POST', body: {} }),
  // `executor` confirma quem de fato rodou (081) e é o que a tela de repasses
  // do admin mostra. Opcional: sem ele a conclusão funciona como sempre.
  completeBooking:     (id, executor, pin) => request(`/api/operator/bookings/${id}/complete`,
                                                 { method: 'POST', body: { ...(executor ? { executor } : {}), ...(pin ? { pin } : {}) } }),
  getExecutores:       () => request('/api/operator/executores'),

  // Mercado Pago (split de pagamentos / marketplace)
  getMpStatus:     () => request('/api/mp/status'),
  getMpConnectUrl: () => request('/api/mp/connect-url'),
  disconnectMp:    () => request('/api/mp/disconnect', { method: 'POST', body: {} }),

  // Pagar.me (recebedor do split) — self-service a partir dos dados do perfil
  getRecipientStatus: () => request('/api/operator/recipient-status'),
  registerRecipient:  () => request('/api/operator/register-recipient', { method: 'POST', body: {} }),
  recipientKycLink:   () => request('/api/operator/recipient-kyc-link', { method: 'POST', body: {} }),
  recipientAnticipation: () => request('/api/operator/recipient/anticipation', { method: 'POST', body: {} }),

  // Notificações
  getConversations:   ()         => request('/api/bookings/conversations'),
  getBookingMessages: (id)       => request(`/api/bookings/${id}/messages`),
  sendBookingMessage: (id, body) => request(`/api/bookings/${id}/messages`, { method: 'POST', body: { body } }),
  deleteBookingMessage: (id, msgId) => request(`/api/bookings/${id}/messages/${msgId}`, { method: 'DELETE' }),
  deleteConversation: (id) => request(`/api/bookings/${id}/conversation`, { method: 'DELETE' }),
  getNotifications:      ()    => request('/api/notifications?app=operador'),
  markNotificationsRead: ()    => request('/api/notifications/read-all', { method: 'POST' }),
  deleteNotification:    (id) => request(`/api/notifications/${id}`, { method: 'DELETE' }),
  pushSubscribe:         (sub) => request('/api/notifications/push-subscribe', { method: 'POST', body: sub }),
  pushUnsubscribe:       (body) => request('/api/notifications/push-unsubscribe', { method: 'POST', body }),
  getVapidKey:           ()    => request('/api/notifications/vapid-public-key'),
  pushTest:              ()    => request('/api/notifications/push-test', { method: 'POST' }),

  // Feed — publicação do operador (atribuída a ele; some ao ser excluída)
  getFeed:             ()      => request('/api/feed'),
  getFeedMidias:       ()      => request('/api/feed/midias'),
  createPost:          (body)  => request('/api/feed', { method: 'POST', body }),
  deletePost:          (id)    => request('/api/feed/' + id, { method: 'DELETE' }),
  uploadSiteImage:     (photo_data, name) => request('/api/admin/site-image', { method: 'POST', body: { photo_data, name } }),
  getStorageSignedUrl: (body)  => request('/api/admin/storage-sign', { method: 'POST', body }),
  // Destaques (Stories) do próprio operador — backend já checa posse.
  getMyHighlights: ()          => request('/api/stories/mine'),
  createHighlight: (body)      => request('/api/stories/highlights', { method: 'POST', body }),
  updateHighlight: (id, body)  => request('/api/stories/highlights/' + id, { method: 'PUT', body }),
  deleteHighlight: (id)        => request('/api/stories/highlights/' + id, { method: 'DELETE' }),
  addStoryItem:    (hid, body) => request('/api/stories/highlights/' + hid + '/items', { method: 'POST', body }),
  deleteStoryItem: (id)        => request('/api/stories/items/' + id, { method: 'DELETE' }),
  createLiveStory: (body)      => request('/api/stories/live', { method: 'POST', body }),
}



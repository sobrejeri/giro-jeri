import TaxaTurismo from './pages/TaxaTurismo'
import { TAXA_JERI_HML, useTaxaJeriAdmin, limparRascunhoTaxaExpirado } from './lib/taxaJeriFeature'
import PixSinal from './pages/checkout/PixSinal'
import PixPrivado from './pages/PixPrivado'
import { useEffect, useRef } from 'react'
import { Routes, Route, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { aceitaCotacao } from './lib/lojaAberta'
import { useTelas } from './lib/useTelas'
import { useAuth } from './contexts/AuthContext'
import { api } from './lib/api'
import { initMarketing, trackPageView } from './lib/marketing'
import { AnalyticsConsent } from './components/AnalyticsConsent'
import Layout              from './components/layout/Layout'
import CheckoutLayout      from './components/layout/CheckoutLayout'
import CheckoutSummary     from './pages/checkout/CheckoutSummary'
import CheckoutSolicitado  from './pages/checkout/CheckoutSolicitado'
import CheckoutPayment     from './pages/checkout/CheckoutPayment'
import CheckoutProcessando from './pages/checkout/CheckoutProcessando'
import CheckoutSucesso     from './pages/checkout/CheckoutSucesso'
import PrivateTransferPixPilot from './pages/PrivateTransferPixPilot'
import Home            from './pages/Home'
import JeriGuide       from './pages/JeriGuide'
import DiscoverVillage from './pages/DiscoverVillage'
import GuidePlace      from './pages/GuidePlace'
import PerfilPublico   from './pages/PerfilPublico'
import PerfilOperador  from './pages/PerfilOperador'
import ToursVisualSwitcher from './pages/ToursVisualSwitcher'
import TourDetail      from './pages/TourDetail'
import Transfers       from './pages/Transfers'
import PasseioPersonalizado from './pages/PasseioPersonalizado'
import Aluguel               from './pages/Aluguel'
import AluguelDetalhe        from './pages/AluguelDetalhe'
import Estacionamento        from './pages/Estacionamento'
import EstacionamentoDisponibilidade from './components/EstacionamentoDisponibilidade'
import EstacionamentoDetalhe from './pages/EstacionamentoDetalhe'
import EstacionamentoPagamento from './pages/EstacionamentoPagamento'
import EstacionamentoPilotoCartao from './pages/EstacionamentoPilotoCartao'
import EstacionamentoEstender from './pages/EstacionamentoEstender'
import EstacionamentoReserva from './pages/EstacionamentoReserva'
import Bookings        from './pages/Bookings'
import BookingDetail   from './pages/BookingDetail'
import Profile         from './pages/Profile'
import Favoritos       from './pages/Favoritos'
import Auth            from './pages/Auth'
import Oferta from './pages/Oferta'
import SairDasOfertas from './pages/SairDasOfertas'
import ResetPassword   from './pages/ResetPassword'
import Legal           from './pages/Legal'
import CartPage        from './pages/CartPage'
import Avaliacoes      from './pages/Avaliacoes'
import PartnerLink     from './pages/PartnerLink'
import AffiliateLink   from './pages/AffiliateLink'
import Affiliate       from './pages/Affiliate'
import Explore         from './pages/Explore'
import { destinoSeguro } from './lib/destinoSeguro'
import VirouAgencia from './components/VirouAgencia'
import SeloDoApp from './components/SeloDoApp'
import { useLoja } from './loja/LojaContext'

export function PrivateRoute({ children }) {
  const { token } = useAuth()
  const location = useLocation()
  // Guarda o destino (path + query) para voltar após o login — ex.: cliente
  // clica no link do WhatsApp deslogado, loga, e cai direto na reserva.
  if (!token) {
    const next = location.pathname + location.search
    return <Navigate to="/login" replace state={{ from: next }} />
  }
  return children
}

function SpaRedirectHandler() {
  const navigate = useNavigate()
  // Clique em notificação (push): no PWA (sobretudo iOS standalone) o
  // service worker não consegue navegar a janela já aberta — ela só recebe
  // foco e continua na tela atual (Lojinha). Então o SW nos envia o caminho
  // por postMessage e navegamos aqui, pelo router.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const onMsg = (event) => {
      const d = event.data
      if (!d || d.type !== 'navigate' || !d.path) return
      const base = import.meta.env.BASE_URL || '/'
      const bruto = d.path.startsWith(base) && base !== '/' ? '/' + d.path.slice(base.length) : d.path
      const rel = destinoSeguro(bruto)
      navigate(rel)
    }
    navigator.serviceWorker.addEventListener('message', onMsg)
    return () => navigator.serviceWorker.removeEventListener('message', onMsg)
  }, [navigate])
  return null
}

// Marketing: carrega os pixels (Meta/Google) a partir das settings públicas e
// registra a visita a cada troca de rota. O carregamento inicial já conta 1
// PageView dentro do initMarketing, então pulamos a 1ª execução do efeito de
// rota para não contar a landing duas vezes. Best-effort: sem IDs, é no-op.
function MarketingUnlessPrivatePilot() {
  const {pathname}=useLocation()
  return (pathname === '/piloto-transfer-pix' || pathname.startsWith('/piloto-transfer-pix/') || pathname === '/piloto-pix' || pathname.startsWith('/piloto-pix/')) ? null : <MarketingTracker />
}

export function MarketingTracker() {
  const location = useLocation()
  const primeira = useRef(true)
  const { data: settings } = useQuery({
    queryKey: ['public-settings'],
    queryFn:  () => api.getPublicSettings(),
    staleTime: 5 * 60 * 1000,
  })
  useEffect(() => { if (settings) initMarketing(settings) }, [settings])
  useEffect(() => {
    if (primeira.current) { primeira.current = false; return }
    trackPageView()
  }, [location.pathname])
  return <AnalyticsConsent id={settings?.marketing_ga4_id} />
}

// Tela inicial por papel: admin/operador abrem direto na Lojinha (Passeios);
// turista continua na Home.
function TaxaAdminRoute(){
  const visible=useTaxaJeriAdmin()
  return visible ? <TaxaTurismo /> : <Navigate to="/passeios" replace />
}

// Na loja, só abrem as telas do que a agência presta: as outras levam à primeira dela.
function SeTem({ tela, children }) {
  const telas = useTelas()
  return telas[tela] === false ? <Navigate to={telas.inicio} replace /> : children
}

function InicioPorPapel() {
  const { user } = useAuth()
  const { passeios, inicio } = useTelas()
  // A página de início é a dos passeios: sem eles, a loja abre no que a agência presta.
  if (!passeios) return <Navigate to={inicio} replace />
  const isCreator = user?.user_type === 'admin' || user?.user_type === 'operator'
  if (isCreator) return <Navigate to="/passeios" replace />
  return <Home />
}

// Chegou a /loja/<@> por dentro do app oficial: recarrega já na loja (o endereço
// é o mesmo; quem escolhe entre Turiva e loja é o main.jsx).
function AbrirLoja() {
  useEffect(() => { window.location.reload() }, [])
  return null
}

// Endereços da primeira versão da loja, que já podem ter sido enviados a clientes.
function PasseioDaLojaAntiga() {
  return <Navigate to={'/passeios/' + encodeURIComponent(useParams().id)} replace />
}

// O mesmo app serve o site oficial e a loja da agência (loja/AppDaLoja.jsx).
export default function App() {
  useEffect(()=>{
    limparRascunhoTaxaExpirado();
    const id=setInterval(limparRascunhoTaxaExpirado,30000);
    const check=()=>limparRascunhoTaxaExpirado();
    document.addEventListener('visibilitychange',check);
    return ()=>{clearInterval(id);document.removeEventListener('visibilitychange',check)};
  },[])
  const loja = useLoja()
  return (
    <>
    <SpaRedirectHandler />
    <MarketingUnlessPrivatePilot />
    <SeloDoApp />
    {!loja && <VirouAgencia />}
    <Routes>
      {/* Auth — full screen, sem layout */}
      {loja ? <>
        <Route path="/passeio/:id" element={<PasseioDaLojaAntiga />} />
        <Route path="/translado" element={<Navigate to="/transfers" replace />} />
      </> : <>
        <Route path="/c/:slug"  element={<PartnerLink />} />
        <Route path="/loja/:slug/*" element={<AbrirLoja />} />{/* recarrega já na loja: main.jsx */}
      </>}
      <Route path="/a/:code"  element={<AffiliateLink />} />
      <Route path="/explorar" element={<Explore />} />{/* Explorar Turiva (mapa) — gate de admin dentro do componente */}
      <Route path="/login"    element={<Auth defaultTab="login" />} />
      <Route path="/cadastro" element={<Auth defaultTab="register" />} />
      <Route path="/redefinir-senha" element={<ResetPassword />} />
      {/* Links das ofertas enviadas por WhatsApp — abrem sem login */}
      <Route path="/oferta/:code"            element={<Oferta />} />
      <Route path="/nao-quero-ofertas/:token" element={<SairDasOfertas />} />

      <Route path="/piloto-pix" element={<PrivateRoute><PixPrivado /></PrivateRoute>} />
      <Route path="/piloto-pix/:id" element={<PrivateRoute><PixPrivado /></PrivateRoute>} />
      <Route path="/piloto-transfer-pix" element={<PrivateRoute><PrivateTransferPixPilot /></PrivateRoute>} />
      <Route path="/piloto-transfer-pix/:id" element={<PrivateRoute><PrivateTransferPixPilot /></PrivateRoute>} />

      {/* Checkout — frame 430px, sem nav bars */}
      <Route path="/checkout" element={<PrivateRoute><CheckoutLayout /></PrivateRoute>}>
        <Route path="resumo"      element={<CheckoutSummary />} />
        <Route path="solicitado"  element={<CheckoutSolicitado />} />
        <Route path="sinal/:id" element={<PixSinal />} />
        <Route path="pagamento"   element={<CheckoutPayment />} />
        <Route path="processando" element={<CheckoutProcessando />} />
        <Route path="sucesso"     element={<CheckoutSucesso />} />
      </Route>

      {/* App — layout responsivo com nav */}
      <Route path="/" element={<Layout />}>
        <Route index                      element={<InicioPorPapel />} />
        <Route path="eventos"             element={<DiscoverVillage />} />
        <Route path="jericoacoara"        element={<JeriGuide key="jeri" initialDestination="jeri" />} />
        <Route path="prea"                element={<JeriGuide key="prea" initialDestination="prea" />} />
        <Route path="destinos/:slug"      element={<GuidePlace />} />
        <Route path="turiva"              element={<PerfilPublico />} />
        <Route path="op/:id"              element={<PerfilOperador />} />
        <Route path="passeios"            element={<SeTem tela="passeios"><ToursVisualSwitcher /></SeTem>} />
        <Route path="passeio-personalizado" element={<SeTem tela="passeios">{aceitaCotacao() ? <PasseioPersonalizado /> : <Navigate to="/passeios" replace />}</SeTem>} />
        <Route path="passeios/:id"        element={<TourDetail />} />
        <Route path="transfers"           element={<SeTem tela="transfers"><Transfers /></SeTem>} />
        {TAXA_JERI_HML && <Route path="taxa-turismo" element={<TaxaAdminRoute />} />}
        <Route path="aluguel"             element={<SeTem tela="aluguel"><Aluguel /></SeTem>} />
        <Route path="aluguel/:id"         element={<AluguelDetalhe />} />
        <Route path="estacionamento" element={<SeTem tela="vagas"><EstacionamentoDisponibilidade><Estacionamento /></EstacionamentoDisponibilidade></SeTem>} />
        <Route path="estacionamento/piloto-cartao" element={<PrivateRoute><EstacionamentoPilotoCartao /></PrivateRoute>} />
        <Route path="estacionamento/:id"  element={<EstacionamentoDisponibilidade><EstacionamentoDetalhe /></EstacionamentoDisponibilidade>} />
        <Route path="estacionamento/:id/pagar" element={<PrivateRoute><EstacionamentoPagamento /></PrivateRoute>} />
        <Route path="estacionamento/:id/estender" element={<PrivateRoute><EstacionamentoEstender /></PrivateRoute>} />
        <Route path="estacionamento/reserva/:id" element={<PrivateRoute><EstacionamentoReserva /></PrivateRoute>} />
        <Route path="carrinho"            element={<CartPage />} />
        <Route path="avaliacoes"          element={<Avaliacoes />} />
        <Route path="favoritos"           element={<Favoritos />} />
        <Route path="afiliado"            element={<Affiliate />} />
        <Route path="minhas-reservas"     element={<PrivateRoute><Bookings /></PrivateRoute>} />
        <Route path="minhas-reservas/:id" element={<PrivateRoute><BookingDetail /></PrivateRoute>} />
        <Route path="perfil"              element={<Profile />} />
        <Route path="termos"              element={<Legal />} />
        <Route path="privacidade"         element={<Legal />} />
        <Route path="cancelamento"        element={<Legal />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  )
}

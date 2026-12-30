import { useEffect } from 'react'
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from './contexts/AuthContext'
import Layout from './components/layout/Layout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import EstacionamentoPainel from './pages/Estacionamento'
import Financeiro from './pages/Financeiro'
import MinhaLoja from './pages/MinhaLoja'
import MeuPlano from './pages/MeuPlano'
import Manual from './pages/Manual'
import Servicos from './pages/Servicos'
import Aluguel from './pages/Aluguel'
import Precos from './pages/Precos'
import PdvCaixa from './pages/PdvCaixa'
import PdvClientes from './pages/PdvClientes'
import ClienteFicha from './pages/ClienteFicha'
import Vendedores from './pages/Vendedores'
import VendedorFicha from './pages/VendedorFicha'
import MinhasVendas from './pages/MinhasVendas'
import Fila from './pages/Fila'
import PerfilVendedor from './pages/PerfilVendedor'
import { ehVendedor } from './lib/vendedores'
import { aceitaPerfilPwa, identidadePwa, orientacaoPwa, perfilDaConta, enderecoPwa, PERFIS_PWA } from './lib/pwaPerfil.js'
import { naFila } from './lib/cooperativa'
import Perfil from './pages/Perfil'
import Reputacao from './pages/Reputacao'
import Publicacoes from './pages/Publicacoes'
import OsPublica from './pages/OsPublica'
import UpdatePrompt from './components/UpdatePrompt'
import Empresa from './pages/Empresa'
import CadastroAgencia from './pages/CadastroAgencia'
import CriarSenha from './pages/CriarSenha'
import VendasExternas from './pages/VendasExternas'

function PrivateRoute({ children }) {
  const { token, user, logout } = useAuth()
  const location = useLocation()
  // Guarda o destino para voltar após login (deep link do WhatsApp deslogado).
  if (!token) {
    const next = location.pathname + location.search
    return <Navigate to="/login" replace state={{ from: next }} />
  }
  if (identidadePwa && !aceitaPerfilPwa(user)) {
    const p = perfilDaConta(user)
    return <main className="mx-auto max-w-md p-6 pt-16 text-center"><h1 className="text-2xl font-bold">{identidadePwa.nome}</h1><p className="mt-3 text-gray-600">{orientacaoPwa(user)}</p>{p && <a className="mt-5 block rounded-xl bg-brand p-3 font-bold text-white" href={enderecoPwa(p)}>Abrir {PERFIS_PWA[p]?.nome || 'Turiva Admin'}</a>}<button onClick={logout} className="mt-4 w-full rounded-xl border p-3 font-semibold">Entrar com outra conta</button></main>
  }
  if (user?.user_type === 'company') return <Navigate to="/empresa" replace />
  return children
}

// Tela inicial: operador de estacionamento abre no painel dele; os demais nas
// Operações. O ADMIN abre conforme o painel que escolheu (padrão: passeios).
function HomeRedirect() {
  const { user, adminPanel } = useAuth()
  const previa = new URLSearchParams(useLocation().search).get('previaSinal')
  if (user?.user_type === 'admin' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(previa ?? '')) {
    return <Navigate to={`/dashboard?tab=novas&previaSinal=${encodeURIComponent(previa)}`} replace />
  }
  // Admin que deixou o painel em "Empresa" volta para ele ao abrir o app.
  if (user?.user_type === 'admin' && adminPanel === 'company') return <Navigate to="/empresa-painel" replace />
  const ehParking = user?.user_type === 'admin'
    ? adminPanel === 'parking'
    : user?.operator_segment === 'parking'
  return <Navigate to={ehParking ? '/estacionamento' : '/dashboard'} replace />
}

// Link dos avisos do WhatsApp: leva para as novas, já no pedido certo (?pedido=ID).
function ParaNovas() {
  const pedido = new URLSearchParams(useLocation().search).get('pedido')
  return <Navigate to={'/dashboard?tab=novas' + (pedido ? `&pedido=${encodeURIComponent(pedido)}` : '')} replace />
}

// Agência e vendedor usam o mesmo endereço, cada um com a sua tela.
// O antigo "Meu catálogo": a aba do endereço (#cupons, #agenda…) continua valendo.
function ParaServicos() {
  return <Navigate to={'/servicos' + useLocation().hash} replace />
}

function PorConta({ agencia: Agencia, vendedor: Vendedor }) {
  return ehVendedor(useAuth().user) ? <Vendedor /> : <Agencia />
}
// A equipe é da agência de passeios. Admin e estacionamento voltam para o painel.
function SoAgencia({ children }) {
  const { user } = useAuth()
  return user?.user_type === 'operator' && user.operator_segment !== 'parking' ? children : <HomeRedirect />
}

// A fila é da cooperativa e de quem trabalha nela.
function SoCooperativa({ children }) {
  return naFila(useAuth().user) ? children : <HomeRedirect />
}

// Deep link direto (WhatsApp): 404.html salva o caminho em sessionStorage e
// redireciona pra raiz do app; aqui recuperamos e navegamos pra ele.
function SpaRedirectHandler() {
  const navigate = useNavigate()
  useEffect(() => {
    const saved = sessionStorage.getItem('spa_redirect')
    if (!saved) return
    sessionStorage.removeItem('spa_redirect')
    const base = import.meta.env.BASE_URL || '/'
    const rel  = saved.startsWith(base) ? '/' + saved.slice(base.length) : saved
    if (rel && rel !== '/' && !rel.startsWith('//')) navigate(rel, { replace: true })
  }, [navigate])
  return null
}

// Faixa do topo do celular: escura nas telas de entrada, que têm o topo escuro.
const TELAS_ESCURAS = ['/login', '/cadastro', '/criar-senha']
function CorDaBarra() {
  const escura = TELAS_ESCURAS.includes(useLocation().pathname)
  useEffect(() => { document.querySelector('meta[name=theme-color]')?.setAttribute('content', escura ? '#121214' : '#FF6A00') }, [escura])
  return null
}

export default function App() {
  return (
    <>
    <SpaRedirectHandler />
    <CorDaBarra />
    <UpdatePrompt />
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/empresa" element={<Empresa />} />
      {/* PÚBLICAS: cadastro de agência por link e criação da senha. */}
      <Route path="/cadastro" element={<CadastroAgencia />} />
      <Route path="/criar-senha" element={<CriarSenha />} />
      {/* PÚBLICA: link da OS enviado no WhatsApp do cliente e do motorista —
          eles não têm conta, então fica FORA do PrivateRoute. */}
      <Route path="/os/:token" element={<OsPublica />} />
      <Route path="/" element={<PrivateRoute><Layout /></PrivateRoute>}>
        <Route index element={<HomeRedirect />} />
        <Route path="dashboard"  element={<Dashboard />} />
        {/* Unificadas no cockpit: Solicitações/Cotações viraram a aba "Novas" do
            painel Operações, e o Despacho acontece dentro dele. Mantemos as
            rotas (links do WhatsApp apontam para /reservas) redirecionando. */}
        <Route path="reservas"   element={<ParaNovas />} />
        <Route path="cotacoes"   element={<Navigate to="/dashboard?tab=novas" replace />} />
        <Route path="despacho"   element={<Navigate to="/dashboard" replace />} />
        <Route path="estacionamento" element={<EstacionamentoPainel />} />
        {/* Solicitações e Reservas foram unificadas no Início e no Pátio. */}
        <Route path="estacionamento/solicitacoes" element={<Navigate to="/estacionamento" replace />} />
        <Route path="estacionamento/reservas"     element={<Navigate to="/estacionamento/patio?modo=reservas" replace />} />
        <Route path="estacionamento/patio"        element={<EstacionamentoPainel section="patio" />} />
        <Route path="estacionamento/financeiro"   element={<EstacionamentoPainel section="financeiro" />} />
        <Route path="estacionamento/meu-local"    element={<EstacionamentoPainel section="meulocal" />} />
        {/* Passeios, translados, veículos e o que a agência cria ficam numa tela só. */}
        <Route path="servicos"   element={<Servicos />} />
        <Route path="catalogo"   element={<ParaServicos />} />
        <Route path="precos"     element={<Precos />} />
        <Route path="aluguel"    element={<SoAgencia><Aluguel /></SoAgencia>} />
        <Route path="veiculos"   element={<Navigate to="/servicos#veiculos" replace />} />
        <Route path="financeiro" element={<PorConta agencia={Financeiro} vendedor={MinhasVendas} />} />
        <Route path="passeios"   element={<Navigate to="/servicos#passeios" replace />} />
        <Route path="rotas"      element={<Navigate to="/servicos#rotas" replace />} />
        {/* Admin: painel da empresa dentro do menu de sempre. */}
        <Route path="empresa-painel" element={<Empresa embutido />} />
        <Route path="reputacao"  element={<Reputacao />} />
        <Route path="publicacoes" element={<Publicacoes />} />
        <Route path="vendas-externas" element={<VendasExternas />} />
        <Route path="perfil"     element={<PorConta agencia={Perfil} vendedor={PerfilVendedor} />} />
        <Route path="loja"       element={<MinhaLoja />} />
        <Route path="plano"      element={<MeuPlano />} />
        <Route path="manual"     element={<Manual />} />
        <Route path="manual/:capitulo" element={<Manual />} />
        {/* PDV: Vender e Balanço viraram uma tela só (Caixa), com abas. */}
        <Route path="caixa"      element={<PdvCaixa />} />
        <Route path="vender"     element={<Navigate to="/caixa" replace />} />
        <Route path="balanco"    element={<Navigate to="/caixa?aba=extrato" replace />} />
        <Route path="clientes"   element={<PdvClientes />} />
        <Route path="clientes/:id" element={<ClienteFicha />} />
        <Route path="fila"       element={<SoCooperativa><Fila /></SoCooperativa>} />
        <Route path="vendedores" element={<SoAgencia><Vendedores /></SoAgencia>} />
        <Route path="vendedores/:id" element={<SoAgencia><VendedorFicha /></SoAgencia>} />
      </Route>
      <Route path="*" element={<HomeRedirect />} />
    </Routes>
    </>
  )
}

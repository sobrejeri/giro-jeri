import TaxaEmissao from './pages/TaxaEmissao'
import { useEffect } from 'react'
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from './contexts/AuthContext'
import Layout from './components/layout/Layout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Usuarios from './pages/Usuarios'
import ServicosAgencias from './pages/ServicosAgencias'
import LojasAgencias from './pages/LojasAgencias'
import Cadastros from './pages/Cadastros'
import Catalogo from './pages/Catalogo'
import Precos from './pages/Precos'
import Regioes from './pages/Regioes'
import Cupons from './pages/Cupons'
import Afiliados from './pages/Afiliados'
import Marketing from './pages/Marketing'
import Temporada from './pages/Temporada'
import Financeiro from './pages/Financeiro'
import Auditoria from './pages/Auditoria'
import Configuracoes from './pages/Configuracoes'
import Reservas from './pages/Reservas'
import RevisaoTransferPrivado from './pages/RevisaoTransferPrivado'
import Feed from './pages/Feed'
import Conteudo from './pages/Conteudo'
import Estabelecimentos from './pages/Estabelecimentos'
import Estacionamentos from './pages/Estacionamentos'
import Stories from './pages/Stories'
import Notificacoes from './pages/Notificacoes'
import Perfil from './pages/Perfil'
import Repasses from './pages/Repasses'

function PrivateRoute({ children }) {
  const { token } = useAuth()
  const location = useLocation()
  // Guarda o destino para voltar após login (se a sessão cair no meio da tela).
  if (!token) {
    const next = location.pathname + location.search
    return <Navigate to="/login" replace state={{ from: next }} />
  }
  return children
}

// Deep link direto: 404.html salva o caminho em sessionStorage; recupera aqui.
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

export default function App() {
  return (
    <>
    <SpaRedirectHandler />
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<PrivateRoute><Layout /></PrivateRoute>}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard"    element={<Dashboard />} />
        <Route path="usuarios"     element={<Usuarios />} />
        <Route path="reservas"     element={<Reservas />} />
        <Route path="revisao-privada/transfer/:bookingId" element={<RevisaoTransferPrivado />} />
        <Route path="catalogo"     element={<Catalogo />} />
        <Route path="cadastros" element={<Cadastros />} />
        <Route path="lojas" element={<LojasAgencias />} />
        <Route path="servicos-agencias" element={<ServicosAgencias />} />
        <Route path="precos"       element={<Precos />} />
        <Route path="regioes"      element={<Regioes />} />
        <Route path="cupons"       element={<Cupons />} />
        <Route path="afiliados"    element={<Afiliados />} />
        <Route path="marketing"    element={<Marketing />} />
        <Route path="temporada"    element={<Temporada />} />
        <Route path="conteudo"     element={<Conteudo />} />
        <Route path="feed"         element={<Feed />} />
        <Route path="stories"      element={<Stories />} />
        <Route path="estabelecimentos" element={<Estabelecimentos />} />
        <Route path="estacionamentos" element={<Estacionamentos />} />
        {import.meta.env.VITE_TAXA_JERI_HOMOLOGACAO === 'true' && <Route path="taxa-turismo" element={<TaxaEmissao />} />}
        <Route path="financeiro"   element={<Financeiro />} />
        <Route path="repasses"     element={<Repasses />} />
        <Route path="auditoria"    element={<Auditoria />} />
        <Route path="notificacoes"  element={<Notificacoes />} />
        <Route path="configuracoes" element={<Configuracoes />} />
        <Route path="perfil"        element={<Perfil />} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
    </>
  )
}

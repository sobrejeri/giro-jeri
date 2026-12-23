import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useRef, useState } from 'react'
import Sidebar from './Sidebar'
import Header from './Header'
import NovaSolicitacaoPopup from '../NovaSolicitacaoPopup'
import PushPrompt from '../PushPrompt'
import SeloDoApp from '../SeloDoApp'
import { LembreteCaixa } from '../pdv/comum'
import { BloqueioMensalidade, CartaoMensalidade, FaixaConcluir, FaixaMensalidade, textoAbertos, useMensalidade } from '../Mensalidade'
import { TELAS_CONCLUIR } from '../../lib/mensalidade'
import { useAuth } from '../../contexts/AuthContext'

export default function Layout() {
  const [navOpen, setNavOpen] = useState(false)
  // Celular: puxar da borda esquerda para a direita ABRE O MENU; com o menu
  // aberto, puxar para a esquerda fecha. (O "voltar" do iPhone não acha tela
  // anterior porque a navegação do menu substitui a página no histórico.)
  const toque = useRef(null)
  const inicio = (e) => { const t = e.touches[0]; toque.current = window.innerWidth < 1024 ? { x: t.clientX, y: t.clientY } : null }
  const fim = (e) => {
    const c = toque.current; toque.current = null; if (!c) return
    const t = e.changedTouches[0]; const dx = t.clientX - c.x, dy = Math.abs(t.clientY - c.y)
    if (dy > Math.abs(dx) * 0.7) return
    if (!navOpen && c.x <= 32 && dx > 60) setNavOpen(true)
    else if (navOpen && dx < -60) setNavOpen(false)
  }
  const { user } = useAuth()
  // Lembrete de abrir o caixa: só para a agência (operador de passeios), 1x por dia.
  const lembrarCaixa = user?.user_type === 'operator' && user?.operator_segment !== 'parking'

  const { pathname } = useLocation()
  const navigate = useNavigate()
  const mensalidade = useMensalidade()
  const m = mensalidade.data
  // Vencida: a tela de pagamento cobre tudo. Quem tem serviço em aberto entra
  // só para concluir; terminou o último, a cobertura volta sozinha.
  const [concluindo, setConcluindo] = useState(false)
  const restrito = !!m?.bloqueada
  if (restrito && !(concluindo && textoAbertos(m.abertos))) {
    return <BloqueioMensalidade m={m} conferindo={mensalidade.isFetching} onConferir={() => mensalidade.refetch()}
      onConcluir={() => { setConcluindo(true); navigate(m.abertos.reservas ? '/dashboard' : '/caixa?aba=extrato', { replace: true }) }} />
  }
  if (restrito && !TELAS_CONCLUIR.includes(pathname)) return <Navigate to="/dashboard" replace />

  return (
    <div className="flex h-screen bg-gray-50 overflow-hidden" onTouchStart={inicio} onTouchEnd={fim}>
      <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />
      <div className="flex-1 flex flex-col min-w-0">
        <Header onMenu={() => setNavOpen(true)} />
        {restrito && <FaixaConcluir m={m} onPagar={() => setConcluindo(false)} />}
        <main className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6 scrollbar-thin">
          {m?.controlada && !restrito && (['/dashboard', '/estacionamento'].includes(pathname)
            ? <CartaoMensalidade m={m} />
            : <FaixaMensalidade m={m} onAbrir={() => navigate('/dashboard')} />)}
          <Outlet />
        </main>
      </div>
      {/* Aviso flutuante de nova solicitação — em qualquer tela do operador. */}
      {!restrito && <NovaSolicitacaoPopup />}
      {/* Convite para ativar notificações no celular. */}
      <PushPrompt />
      {/* Número de não lidas no ícone do app instalado. */}
      <SeloDoApp />
      {lembrarCaixa && !restrito && <LembreteCaixa />}
    </div>
  )
}

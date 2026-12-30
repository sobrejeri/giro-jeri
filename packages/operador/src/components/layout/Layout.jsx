import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import Sidebar from './Sidebar'
import Header from './Header'
import NovaSolicitacaoPopup from '../NovaSolicitacaoPopup'
import PushPrompt from '../PushPrompt'
import SeloDoApp from '../SeloDoApp'
import { LembreteCaixa } from '../pdv/comum'
import { BloqueioMensalidade, CartaoMensalidade, FaixaConcluir, FaixaMensalidade, textoAbertos, useMensalidade } from '../Mensalidade'
import BolinhaAjuda, { useAjuda } from '../manual/BolinhaAjuda'
import { TELAS_CONCLUIR } from '../../lib/mensalidade'
import { ehVendedor, telaDoVendedor } from '../../lib/vendedores'
import { casa } from '../../lib/cooperativa'
import BarraVendedor from '../vendedores/NavVendedor'
import { useAuth } from '../../contexts/AuthContext'

// O Safari pode iniciar o gesto nativo de voltar antes do touchend. Um
// listener ativo, restrito à borda do painel, reserva esse gesto para o menu.
// Não mexe no histórico, nas rolagens centrais ou nos gestos de outras telas.
function instalarGestosMenu(elemento, navOpen, setNavOpen) {
  let toque = null
  const doc = document.documentElement
  const body = document.body
  const anteriorDoc = doc.style.overscrollBehaviorX
  const anteriorBody = body.style.overscrollBehaviorX
  const ajustarBorda = () => {
    const mobile = window.innerWidth < 1024
    doc.style.overscrollBehaviorX = mobile ? 'none' : anteriorDoc
    body.style.overscrollBehaviorX = mobile ? 'none' : anteriorBody
  }
  ajustarBorda()
  window.addEventListener('resize', ajustarBorda)
  const inicio = (e) => {
    toque = null
    if (window.innerWidth >= 1024 || e.touches.length !== 1) return
    const t = e.touches[0]
    if (!navOpen && t.clientX > 40) return
    // Inputs, controles e rolagens no conteúdo continuam com seu comportamento.
    const interativo = e.target?.closest?.('input, textarea, select, button, a, [contenteditable="true"], [role="slider"]')
    const borda = t.clientX <= 24 && (!interativo || t.clientX <= 8)
    toque = { id: t.identifier, x: t.clientX, y: t.clientY, vertical: false }
    // Não espere o fim do arrasto: no iPhone o navegador pode consumi-lo antes.
    if (borda && e.cancelable) e.preventDefault()
  }
  const movimento = (e) => {
    const c = toque
    if (!c || e.touches.length !== 1) { toque = null; return }
    const t = Array.from(e.touches).find((a) => a.identifier === c.id)
    if (!t) return
    const dx = t.clientX - c.x, dy = Math.abs(t.clientY - c.y)
    if (dy > 14 && dy > Math.abs(dx)) c.vertical = true
    if (c.vertical) return
    // Reforço nos aparelhos que só cancelam o gesto no primeiro movimento.
    if (Math.abs(dx) > 10 && Math.abs(dx) > dy * 1.4 &&
        ((!navOpen && dx > 0) || (navOpen && dx < 0)) && e.cancelable) e.preventDefault()
  }
  const fim = (e) => {
    const c = toque; toque = null
    if (!c || c.vertical) return
    const t = Array.from(e.changedTouches).find((a) => a.identifier === c.id)
    if (!t) return
    const dx = t.clientX - c.x, dy = Math.abs(t.clientY - c.y)
    if (dy > Math.abs(dx) * 0.7) return
    if (!navOpen && c.x <= 40 && dx > 60) setNavOpen(true)
    else if (navOpen && dx < -60) setNavOpen(false)
  }
  const cancelar = () => { toque = null }
  elemento.addEventListener('touchstart', inicio, { passive: false, capture: true })
  elemento.addEventListener('touchmove', movimento, { passive: false, capture: true })
  elemento.addEventListener('touchend', fim, { passive: true, capture: true })
  elemento.addEventListener('touchcancel', cancelar, { passive: true, capture: true })
  return () => {
    elemento.removeEventListener('touchstart', inicio, true)
    elemento.removeEventListener('touchmove', movimento, true)
    elemento.removeEventListener('touchend', fim, true)
    elemento.removeEventListener('touchcancel', cancelar, true)
    window.removeEventListener('resize', ajustarBorda)
    doc.style.overscrollBehaviorX = anteriorDoc
    body.style.overscrollBehaviorX = anteriorBody
  }
}

export default function Layout() {
  const [navOpen, setNavOpen] = useState(false)
  const painel = useRef(null)
  const { user } = useAuth()
  // Lembrete de abrir o caixa: só para a agência (operador de passeios), 1x por dia.
  const vendedor = ehVendedor(user), pausado = vendedor && !!user.vendedor?.pausado
  const lembrarCaixa = (user?.user_type === 'operator' && user?.operator_segment !== 'parking') || (vendedor && !pausado)

  const { pathname } = useLocation()
  const navigate = useNavigate()
  const mensalidade = useMensalidade()
  const ajuda = useAjuda()
  const m = mensalidade.data
  // Vencida: a tela de pagamento cobre tudo. Quem tem serviço em aberto entra
  // só para concluir; terminou o último, a cobertura volta sozinha.
  const [concluindo, setConcluindo] = useState(false)
  const restrito = !!m?.bloqueada
  // Plano da agência é assunto dela: o vendedor não vê cobrança, só o aviso.
  const cobrir = restrito && !vendedor
  const podeConcluir = cobrir && concluindo && textoAbertos(m.abertos)
  useEffect(() => {
    if (!painel.current) return undefined
    return instalarGestosMenu(painel.current, navOpen, setNavOpen)
  }, [navOpen, restrito, podeConcluir, pathname])
  if (cobrir && !podeConcluir) {
    return <BloqueioMensalidade m={m} conferindo={mensalidade.isFetching} onConferir={() => mensalidade.refetch()}
      onConcluir={() => { setConcluindo(true); navigate(m.abertos.reservas ? (m.abertos.alugueis === m.abertos.reservas ? '/aluguel' : '/dashboard') : '/caixa?aba=extrato', { replace: true }) }} />
  }
  if (vendedor && !telaDoVendedor(pathname)) return <Navigate to="/dashboard" replace />
  if (cobrir && !TELAS_CONCLUIR.includes(pathname) && !pathname.startsWith('/manual/')) return <Navigate to="/dashboard" replace />

  return (
    <div ref={painel} className="flex h-screen bg-gray-50 overflow-hidden overscroll-x-none lg:overscroll-x-auto">
      <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />
      <div className="flex-1 flex flex-col min-w-0">
        <Header onMenu={() => setNavOpen(true)} />
        {vendedor && <BarraVendedor />}
        {cobrir && <FaixaConcluir m={m} onPagar={() => setConcluindo(false)} />}
        <main className={`flex-1 overflow-y-auto overflow-x-hidden overscroll-x-none lg:overscroll-x-auto p-4 sm:p-6 scrollbar-thin${ajuda.ligado ? ' com-bolinha' : ''}`}>
          {/* Em monitor grande o conteúdo para de crescer e fica no centro. As
              telas de catálogo têm fileiras de cartões e usam mais largura. */}
          <div className={'mx-auto w-full ' + (['/servicos', '/precos'].includes(pathname) ? 'max-w-[1680px]' : 'max-w-[1400px]')}>
            {(pausado || (vendedor && restrito)) && <p role="status" className="mb-4 rounded-2xl bg-amber-50 p-4 text-sm font-semibold text-amber-950 ring-1 ring-amber-200">{pausado ? `A ${casa(user)} desativou o seu acesso para receber pedidos e vender. Você ainda consulta suas vendas e fecha o seu caixa.` : `Os pedidos e as vendas novas da ${casa(user)} estão pausados. Conclua o que está em aberto.`}</p>}
            {m?.controlada && !vendedor && !restrito && (['/dashboard', '/estacionamento'].includes(pathname)
              ? <CartaoMensalidade m={m} />
              : <FaixaMensalidade m={m} onAbrir={() => navigate('/dashboard')} />)}
            <Outlet />
          </div>
        </main>
      </div>
      {/* Aviso flutuante de nova solicitação — em qualquer tela do operador. */}
      {!restrito && !pausado && <NovaSolicitacaoPopup />}
      {/* Chat "turivabrasil", em todas as telas. */}
      <BolinhaAjuda />
      {/* Convite para ativar notificações no celular. */}
      <PushPrompt />
      {/* Número de não lidas no ícone do app instalado. */}
      <SeloDoApp />
      {lembrarCaixa && !restrito && <LembreteCaixa />}
    </div>
  )
}

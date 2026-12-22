import { Outlet } from 'react-router-dom'
import { useState } from 'react'
import Sidebar from './Sidebar'
import Header from './Header'
import NovaSolicitacaoPopup from '../NovaSolicitacaoPopup'
import PushPrompt from '../PushPrompt'
import SeloDoApp from '../SeloDoApp'
import { LembreteCaixa } from '../pdv/comum'
import { useAuth } from '../../contexts/AuthContext'

export default function Layout() {
  const [navOpen, setNavOpen] = useState(false)
  const { user } = useAuth()
  // Lembrete de abrir o caixa: só para a agência (operador de passeios), 1x por dia.
  const lembrarCaixa = user?.user_type === 'operator' && user?.operator_segment !== 'parking'

  return (
    <div className="flex h-screen bg-gray-50 overflow-hidden">
      <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />
      <div className="flex-1 flex flex-col min-w-0">
        <Header onMenu={() => setNavOpen(true)} />
        <main className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6 scrollbar-thin">
          <Outlet />
        </main>
      </div>
      {/* Aviso flutuante de nova solicitação — em qualquer tela do operador. */}
      <NovaSolicitacaoPopup />
      {/* Convite para ativar notificações no celular. */}
      <PushPrompt />
      {/* Número de não lidas no ícone do app instalado. */}
      <SeloDoApp />
      {lembrarCaixa && <LembreteCaixa />}
    </div>
  )
}

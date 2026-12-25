import { Outlet, useLocation } from 'react-router-dom'
import { MapPin, ShieldCheck } from 'lucide-react'
import { useLoja } from '../../loja/LojaContext'
import { LogoDaLoja } from '../../loja/pecas'

/**
 * Layout para o fluxo de checkout.
 * Mobile/tablet: full-screen sem nav bars (moldura de app).
 * Desktop (lg+): página inteira, com uma barra superior de marca + selo de
 *   "pagamento seguro". Cada tela se organiza em duas colunas (ver COLUNAS_PC em
 *   pages/checkout/pecas.jsx). Só as telas antigas de cartão seguem na moldura.
 */
export default function CheckoutLayout() {
  const loja = useLoja() // pagando dentro da loja de uma agência
  const moldura = /\/(processando|sucesso)\/?$/.test(useLocation().pathname)
  return (
    // Fundo cinza liso, como em Minhas Reservas: aqui os cartões precisam se separar
    // bem do fundo.
    <div className="min-h-screen bg-[#f1f2f4] flex flex-col items-center">
      {/* Barra de topo — só desktop */}
      <div className="hidden lg:block w-full bg-white border-b border-gray-100">
        <div className="mx-auto flex max-w-[1080px] items-center justify-between px-6 py-3">
        <div className="flex items-center gap-2.5">
          {loja ? <LogoDaLoja tamanho="h-8 w-8 text-sm" /> : <div className="w-8 h-8 rounded-xl bg-brand flex items-center justify-center">
            <MapPin size={16} className="text-white" />
          </div>}
          <span className="font-extrabold text-gray-900 text-[15px]">{loja?.nome || 'Turiva'}</span>
        </div>
        <div className="flex items-center gap-2 text-gray-500">
          <ShieldCheck size={16} className="text-green-500" />
          <span className="text-[13px] font-semibold">Ambiente de pagamento seguro</span>
        </div>
        </div>
      </div>

      {/* Moldura do app */}
      <div className={`relative w-full max-w-[430px] min-h-screen overflow-x-clip bg-[#f1f2f4] ${moldura ? 'lg:shadow-2xl' : 'lg:min-h-0 lg:max-w-none'}`}>
        <Outlet />
      </div>
    </div>
  )
}

import { NavLink } from 'react-router-dom'
import { BarChart3, BookOpen, Contact, LayoutDashboard, Tag } from 'lucide-react'

// As cinco telas do vendedor. No celular ficam num cartão logo abaixo do nome
// (embaixo já moram o rodapé do Caixa e a bolinha de ajuda); no computador, no
// menu lateral.
export const NAV_VENDEDOR = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Operações' },
  { to: '/caixa', icon: Tag, label: 'Caixa' },
  { to: '/clientes', icon: Contact, label: 'Clientes' },
  { to: '/financeiro', icon: BarChart3, label: 'Financeiro' },
  { to: '/manual', icon: BookOpen, label: 'Manual' },
]
export default function BarraVendedor() {
  return <nav aria-label="Telas" className="shrink-0 border-b border-gray-100 bg-white px-3 pb-3 lg:hidden">
    <ul className="mx-auto grid max-w-xl grid-cols-5 rounded-2xl bg-[#121214] px-1">{NAV_VENDEDOR.map(({ to, icon: Ic, label }) => <li key={to} className="min-w-0"><NavLink to={to} replace
      className={({ isActive }) => 'flex h-[60px] flex-col items-center justify-center gap-1 text-[11px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-brand ' + (isActive ? 'text-white [&>svg]:text-brand' : 'text-white/60')}><Ic size={21} aria-hidden="true"/>{label}</NavLink></li>)}</ul>
  </nav>
}

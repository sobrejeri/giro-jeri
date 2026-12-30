import { NavLink } from 'react-router-dom'
import { BarChart3, BookOpen, Contact, LayoutDashboard, ListOrdered, Tag } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { daEquipe } from '../../lib/cooperativa'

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
/** Quem é de cooperativa tem também a Fila. */
export const navDoVendedor = (user) => (daEquipe(user) ? [NAV_VENDEDOR[0], { to: '/fila', icon: ListOrdered, label: 'Fila' }, ...NAV_VENDEDOR.slice(1)] : NAV_VENDEDOR)
export default function BarraVendedor() {
  const nav = navDoVendedor(useAuth().user), seis = nav.length > 5
  return <nav aria-label="Telas" className="shrink-0 border-b border-gray-100 bg-white px-3 pb-3 lg:hidden">
    <ul className={'mx-auto grid max-w-xl rounded-2xl bg-[#121214] px-1 ' + (seis ? 'grid-cols-6' : 'grid-cols-5')}>{nav.map(({ to, icon: Ic, label }) => <li key={to} className="min-w-0"><NavLink to={to} replace
      className={({ isActive }) => 'flex h-[60px] flex-col items-center justify-center gap-1 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-brand ' + (seis ? 'text-[10px] min-[380px]:text-[11px] ' : 'text-[11px] ') + (isActive ? 'text-white [&>svg]:text-brand' : 'text-white/60')}><Ic size={21} aria-hidden="true"/>{label}</NavLink></li>)}</ul>
  </nav>
}

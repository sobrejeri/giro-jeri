import { useTaxaJeriAdmin, terceiraAba } from '../../lib/taxaJeriFeature'
import { Ticket as TaxaTicket } from 'lucide-react'
import { linkInterno } from '../../lib/lojaAtual'
import { logoDaMarca, nomeDaMarca } from '../../lib/lojaAberta'
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../contexts/AuthContext'
import { useRegion } from '../../contexts/RegionContext'
import { rolarAteAncora } from '../../lib/ancora'
import { api } from '../../lib/api'
import { MapPin, LogOut, User, ChevronDown, Home, Compass, Car, Calendar, Info, Menu, ParkingSquare, BookOpen, KeyRound } from 'lucide-react'
import { useAlugueis } from '../../lib/useAlugueis'
import { useTelas } from '../../lib/useTelas'
import SeloDaLoja from '../SeloDaLoja'
import NotificationBell from '../NotificationBell'

export default function TopNav({ collapsed, onToggle }) {
  const taxaAdmin = useTaxaJeriAdmin()
  const thirdService = terceiraAba(taxaAdmin)
  const { veiculos: alugueis } = useAlugueis(), telas = useTelas()
  const { user, token, logout } = useAuth()
  const { region, openPicker } = useRegion()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { pathname } = useLocation()

  async function handleLogout() {
    await api.logout().catch(() => {})
    logout()
    navigate('/')
  }

  // "Sobre nós" é uma SEÇÃO da home, não uma tela. Era um `<a href="#sobre">`
  // puro: em qualquer outra tela ele só carimbava a âncora na URL
  // (`/transfers#sobre`) e nada acontecia, porque o alvo não existe fora da
  // home. Agora volta para a home e rola até lá — de onde quer que se clique.
  function irParaSobre(e) {
    e.preventDefault()
    navigate('/#sobre')
    rolarAteAncora('sobre')
  }

  const links = [
    // Loja sem passeios abre direto no que a agência presta: não tem a página de início.
    ...(telas.passeios ? [{ to: '/', label: t('nav.home', 'Início'), icon: Home, end: true }, { to: '/passeios', label: t('nav.tours'), icon: Compass }] : []),
    ...(telas.transfers ? [{ to: '/transfers', label: t('nav.transfers'), icon: Car }] : []),
    ...(telas.aluguel ?? alugueis.length > 0 ? [{ to: '/aluguel', label: t('aluguelPg.aba'), icon: KeyRound }] : []),
    ...(telas.vagas ? [{ to: thirdService, label: taxaAdmin?t('taxaJeri.title'):'Estacionamento', icon: taxaAdmin?TaxaTicket:ParkingSquare }] : []),
    { to: '/eventos', label: t('nav.discoverVillage'), icon: BookOpen },
    ...(token ? [
      { to: '/minhas-reservas', label: t('nav.bookings'), icon: Calendar },
      { to: '/perfil', label: t('nav.profile'), icon: User },
    ] : []),
  ]
  const guideRoute = /^\/(destinos\/|jericoacoara\/?$|prea\/?$)/.test(pathname)
  const current = links.find(item => item.end ? pathname === '/' : pathname === item.to || pathname.startsWith(item.to + '/') || (guideRoute && item.to === '/eventos'))
  const navClass = ({ isActive }) => 'turiva-side-link' + (isActive ? ' is-active' : '')
  return (
    <header className="hidden lg:block sticky top-0 z-50 bg-white border-b border-gray-100 turiva-desktop-topbar">
      <aside className="turiva-sidebar" aria-label="Menu principal">
        <Link to="/" className="turiva-sidebar-brand" aria-label={nomeDaMarca() + ' — início'}>
          <img src={logoDaMarca()} alt="" className="w-9 h-9 rounded-xl shrink-0" />
          <span className="turiva-sidebar-label min-w-0">
            <span className="block font-giro font-bold text-lg tracking-wide leading-tight">{nomeDaMarca('TURIVA')}<SeloDaLoja /></span>
            <span className="block text-[10px] text-gray-500 whitespace-nowrap">{telas.linha}</span>
          </span>
        </Link>
        <nav className="turiva-side-nav" aria-label="Navegação principal">
          {links.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={state => navClass({ ...state, isActive: state.isActive || (guideRoute && to === '/eventos') })} title={label} aria-label={label}>
              <Icon size={20} strokeWidth={1.8} className="shrink-0" />
              <span className="turiva-sidebar-label">{label}</span>
            </NavLink>
          ))}
          {telas.passeios && <a href={linkInterno('#sobre')} onClick={irParaSobre} className="turiva-side-link" title={t('nav.about')} aria-label={t('nav.about')}>
            <Info size={20} strokeWidth={1.8} className="shrink-0" /><span className="turiva-sidebar-label">{t('nav.about')}</span>
          </a>}
        </nav>
        <div className="turiva-sidebar-dunes" aria-hidden="true" />
      </aside>
      <div className="h-14 flex items-center gap-3 px-4 lg:px-6 2xl:px-10">
        <button type="button" onClick={onToggle} aria-expanded={!collapsed} aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'} title={collapsed ? 'Expandir menu' : 'Recolher menu'} className="w-9 h-9 rounded-lg hover:bg-orange-50 flex items-center justify-center text-gray-600 shrink-0">
          <Menu size={20} />
        </button>
        <div className="min-w-0 flex-1 text-sm font-semibold text-gray-800 truncate">{current?.label || nomeDaMarca()}</div>
        <button onClick={openPicker} title={region?.name || undefined} className="flex items-center gap-1.5 bg-white hover:bg-orange-50 border border-gray-200 rounded-full px-3 h-9 transition-colors shrink-0">
          <MapPin size={16} className="text-brand shrink-0" />
          <span className="text-[13px] font-semibold text-gray-700 max-w-[100px] xl:max-w-[200px] truncate">{region?.name ?? t('nav.selectRegion')}</span>
          <ChevronDown size={14} className="text-gray-400 shrink-0" />
        </button>
        <div className="flex items-center gap-3 shrink-0">
          {token ? <>
            <NotificationBell />
            <Link to="/perfil" className="flex items-center gap-2 rounded-full border border-gray-200 px-3 h-9 hover:bg-orange-50" title={user?.full_name}>
              {user?.profile_photo_url ? <img src={user.profile_photo_url} alt="" className="w-6 h-6 rounded-full object-cover" /> : <User size={18} className="text-brand" />}<span className="text-sm max-w-[110px] truncate">{user?.full_name?.split(' ')[0]}</span>
            </Link>
            <button onClick={handleLogout} aria-label={t('nav.logout')} title={t('nav.logout')} className="w-9 h-9 flex items-center justify-center rounded-lg text-gray-500 hover:bg-red-50 hover:text-red-600"><LogOut size={17} /></button>
          </> : <>
            <Link to="/login" className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-semibold text-gray-700 h-9 px-3 border border-gray-200 rounded-lg hover:bg-gray-50"><User size={16} /> {t('nav.login')}</Link>
            <Link to={telas.inicio} className="inline-flex items-center whitespace-nowrap h-9 px-4 bg-brand text-white text-sm font-semibold rounded-lg hover:bg-brand-600">{t('nav.bookNow')}</Link>
          </>}
        </div>
      </div>
    </header>
  )
}

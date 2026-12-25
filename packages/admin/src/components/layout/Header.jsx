import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import VerifiedBadge, { seloDe } from '../../../../turista/src/components/VerifiedBadge.jsx'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { Menu } from 'lucide-react'
import NotificationBell from '../NotificationBell'
import { getTitle } from './navigation'

export default function Header({ onMenu = () => {} }) {
  const { pathname } = useLocation()
  const { user }     = useAuth()
  const { data: me } = useQuery({
    queryKey: ['profile-avatar', user?.id],
    queryFn: () => api.me(),
    enabled: Boolean(user?.id),
  })
  const profile = me?.user || me
  const photo = profile ? profile.profile_photo_url : user?.profile_photo_url
  const name = profile?.full_name || user?.full_name
  // Nome da área, igual ao do menu; a ferramenta aparece nas abas abaixo.
  const title        = getTitle(pathname)

  return (
    <header
      className="min-h-16 flex items-center justify-between gap-2 px-4 sm:px-6 bg-gray-900 border-b border-gray-800 flex-shrink-0"
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <button
          onClick={onMenu}
          className="p-2 -ml-2 text-gray-400 hover:text-gray-100 hover:bg-gray-800 rounded-lg transition-colors lg:hidden"
          aria-label="Abrir menu"
        >
          <Menu size={22} />
        </button>
        <h1 className="text-lg font-semibold text-gray-100 truncate">{title}</h1>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <NotificationBell bookingsPath="/reservas" dark />
        <Link to="/perfil" aria-label="Abrir meu perfil" className="flex items-center gap-2 min-h-11 rounded-lg px-2 hover:bg-gray-800">
          <div className="relative overflow-hidden w-7 h-7 rounded-full bg-brand/20 flex items-center justify-center text-brand text-xs font-bold">
            {user?.user_type === 'admin' ? <span className="absolute inset-0 bg-black text-white flex items-center justify-center font-giro font-bold">T</span> : (name?.trim() || 'A')[0].toUpperCase()}
            {photo && <img key={photo} src={photo} alt="" className="absolute inset-0 w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none' }} />}
          </div>
          <span className="text-sm text-gray-400 hidden sm:flex items-center gap-1">{name}<VerifiedBadge tipo={seloDe(user?.user_type)} size={14} /></span>
        </Link>
      </div>
    </header>
  )
}

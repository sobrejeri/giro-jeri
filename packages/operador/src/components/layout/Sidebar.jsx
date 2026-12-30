import { identidadePwa, perfilDaConta, enderecoPwa, PERFIS_PWA } from '../../lib/pwaPerfil.js'
import { NavLink, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import VerifiedBadge, { seloDe } from '../../../../turista/src/components/VerifiedBadge.jsx'
import { LayoutDashboard, ListOrdered, Truck, Car, BarChart3, LogOut, Compass, MapPin, CalendarCheck, Star, X, ParkingSquare, Home, Wallet, Settings, ImagePlus, ClipboardList, Store, Tag, Receipt, Contact, Building2, BadgeCheck, BookOpen, Users, CircleDollarSign, KeyRound } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { nomesDaEquipe } from '../../lib/cooperativa'
import { useMensalidade } from '../Mensalidade'
import { TELAS_CONCLUIR, temPlanos } from '../../lib/mensalidade'
import { usePendencias } from '../../lib/pendencias'
import { useAluguel } from '../../lib/aluguel'
import { soAluga } from '../../lib/tiposLiberados'
import { navDoVendedor } from '../vendedores/NavVendedor'
import { AREA_EMPRESA } from '../../../../api/src/lib/areaEmpresa.js'

// Menu do operador de ESTACIONAMENTO (segmento parking) — espelha o mockup.
const NAV_PARKING = [
  { to: '/estacionamento',               icon: Home,          label: 'Início',       end: true },
  { to: '/estacionamento/patio',         icon: Car,           label: 'Pátio'        },
  { to: '/estacionamento/financeiro',    icon: Wallet,        label: 'Financeiro'   },
  { to: '/estacionamento/meu-local',     icon: Settings,      label: 'Meu local'    },
  { to: '/reputacao',                     icon: Star,          label: 'Avaliações'   },
  { to: '/publicacoes',                   icon: ImagePlus,        label: 'Publicações'  },
]

// seg: em qual segmento o item aparece — 'tours' (passeios/transfers), 'parking'
// (estacionamento) ou 'both'. O admin vê tudo.
const NAV = [
  // "Solicitações" e "Despacho" foram unificados dentro de Operações (aba
  // "Novas" para aceitar/cotar + o pipeline aguardando/despachar/iniciar/concluir).
  { to: '/dashboard',  icon: LayoutDashboard, label: 'Operações',    seg: 'tours'   },
  { to: '/fila',       icon: ListOrdered,     label: 'Fila',         seg: 'tours', coop: true }, // cooperativa: a vez de cada um
  // PDV da agência
  { to: '/caixa',      icon: Tag,             label: 'Caixa',        seg: 'tours'   }, // vender + extrato
  { to: '/clientes',   icon: Contact,         label: 'Clientes',     seg: 'tours'   },
  { to: '/vendedores', icon: Users,           label: 'Vendedores',   seg: 'tours', equipe: true },
  { to: '/estacionamento', icon: ParkingSquare, label: 'Estacionamento', seg: 'parking' },
  { to: '/servicos',   icon: Compass,         label: 'Serviços',     seg: 'tours'   }, // o que ela vende: da Turiva e o que ela cria
  { to: '/aluguel',    icon: KeyRound,        label: 'Aluguel',      seg: 'tours', aluguel: true }, // veículos que a agência aluga
  { to: '/precos',     icon: CircleDollarSign, label: 'Preços',      seg: 'tours'   }, // valor por veículo e opcional
  { to: '/financeiro', icon: BarChart3,       label: 'Financeiro',   seg: 'tours'   },
  // Só para operador vinculado a uma empresa (ver `daEmpresa` abaixo).
  { to: '/vendas-externas', icon: ClipboardList, label: 'Vendas externas', seg: 'tours', empresa: true },
  { to: '/reputacao',  icon: Star,            label: 'Reputação',    seg: 'tours'   },
  { to: '/publicacoes', icon: ImagePlus,         label: 'Publicações',  seg: 'both'    },
  { to: '/loja',       icon: Store,           label: 'Minha loja',   seg: 'tours'   },
  // Só para quem tem mensalidade, com os planos já oferecidos (`temPlanos`).
  { to: '/plano',      icon: BadgeCheck,      label: 'Meu plano',    seg: 'tours', plano: true },
  { to: '/manual',     icon: BookOpen,        label: 'Manual',       seg: 'tours'   }, // como usar o painel + chat de dúvidas
]

export default function Sidebar({ open = false, onClose = () => {} }) {
  const { user, logout, adminPanel, setAdminPanel } = useAuth()
  const { data: me } = useQuery({
    queryKey: ['profile-avatar', user?.id],
    queryFn: () => api.me(),
    enabled: Boolean(user?.id),
  })
  const profile = me?.user || me
  const photo = profile ? profile.profile_photo_url : user?.profile_photo_url
  const name = profile?.full_name || user?.full_name
  const navigate = useNavigate()
  const isAdmin = user?.user_type === 'admin'
  // Admin escolhe qual painel operar (passeios/translados ou estacionamento) —
  // tem acesso a tudo. Antes o filtro tinha "isAdmin || ...", então o admin via
  // TODOS os menus de uma vez, inclusive o estacionamento de outro parceiro.
  // Operador comum segue o seu operator_segment, como antes.
  const ehParking = isAdmin ? adminPanel === 'parking' : user?.operator_segment === 'parking'
  const segmento = ehParking ? 'parking' : 'tours'
  // Operador de uma EMPRESA registra as vendas feitas por fora, para a empresa
  // ver o desempenho da equipe. Mesma chave do Perfil (o react-query deduplica).
  const { data: perfil } = useQuery({
    queryKey: ['operator-profile'], queryFn: () => api.getProfile(),
    enabled: user?.user_type === 'operator', staleTime: 5 * 60 * 1000,
  })
  const mensalidade = useMensalidade().data, vencida = !!mensalidade?.bloqueada
  const daEmpresa = !!perfil?.company_id
  // Aluguel: aparece quando o banco já tem as tabelas.
  const comAluguel = !!useAluguel({ ativo: user?.user_type === 'operator' && !ehParking }).data?.disponivel
  const vendedor = user?.user_type === 'seller'
  // Admin no painel Empresa: o menu mostra só o painel da empresa (antes
  // continuava mostrando o menu de Passeios, o que confundia).
  const nav = isAdmin && adminPanel === 'company' ? [{ to: '/empresa-painel', icon: Building2, label: 'Painel da empresa' }]
    : vendedor ? navDoVendedor(user)
    : ehParking ? NAV_PARKING
    : NAV.filter((i) => !vencida || TELAS_CONCLUIR.includes(i.to)).filter((i) => (i.seg === 'both' || i.seg === segmento) && (!i.empresa || daEmpresa) && (!i.coop || user?.cooperativa) && (!i.aluguel || comAluguel) && (!i.equipe || user?.user_type === 'operator') && (!i.plano || temPlanos(mensalidade)) && (i.to !== '/precos' || !soAluga(user))).map((i) => (i.to === '/servicos' && soAluga(user) ? { ...i, icon: CalendarCheck, label: 'Cidades e agenda' } : i.equipe && user?.cooperativa ? { ...i, label: nomesDaEquipe(user.cooperativa).menu } : i))
  // Bolinha vermelha em cada painel com solicitação pendente — inclusive no que
  // não está aberto, para o admin saber que tem algo esperando do outro lado.
  const pendencias = usePendencias({ ativo: isAdmin })

  function trocarPainel(mode) {
    if (mode === adminPanel && mode !== 'company') return
    setAdminPanel(mode)
    navigate(mode === 'company' ? '/empresa-painel' : mode === 'parking' ? '/estacionamento' : '/dashboard', { replace: true })
    onClose()
  }

  return (
    <>
      {/* Backdrop (mobile) */}
      {open && <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={onClose} />}

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-60 flex-shrink-0 bg-white border-r border-gray-100 flex flex-col transform transition-transform duration-200 lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Logo */}
        <div className="h-16 flex items-center px-4 border-b border-gray-100 gap-2.5">
          <img src={import.meta.env.BASE_URL + (identidadePwa ? 'icons/icon-192.png' : 'logo-icon.jpeg')} alt="" className="w-8 h-8 rounded-lg shrink-0" />
          <div>
            <p className="font-giro font-semibold text-[14px] text-gray-900 leading-tight tracking-[0.09em]">TURIVA</p>
            <p className="text-[9px] text-gray-400 leading-none">{identidadePwa?.titulo || 'Operacional'}</p>
          </div>
          <button
            onClick={onClose}
            className="ml-auto p-1 text-gray-400 hover:text-gray-600 lg:hidden"
            aria-label="Fechar menu"
          >
            <X size={20} />
          </button>
        </div>

        {!identidadePwa && PERFIS_PWA[perfilDaConta(user)] && <a href={enderecoPwa(perfilDaConta(user))} className="mx-3 mt-3 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-800">Instalar {PERFIS_PWA[perfilDaConta(user)].nome}</a>}

        {/* Admin: escolhe qual painel operar (tem acesso a tudo). Operador comum
            não vê isto — segue direto o seu segmento. */}
        {isAdmin && (
          <div className="px-3 pt-3">
            <p className="text-[10px] uppercase tracking-wide text-gray-400 mb-1 px-1">Painel (admin)</p>
            <div className="flex gap-1 bg-gray-100 p-1 rounded-lg">
              {[['tours', 'Passeios'], ['parking', 'Estacionamento'], ...(AREA_EMPRESA ? [['company', 'Empresa']] : [])].map(([m, label]) => {
                const n = pendencias[m]
                return (
                  <button
                    key={m}
                    onClick={() => trocarPainel(m)}
                    aria-label={n > 0 ? `${label} — ${n} ${n === 1 ? 'pendente' : 'pendentes'}` : label}
                    className={`flex-auto text-[11px] font-medium px-1 py-1.5 rounded-md transition-colors whitespace-nowrap ${
                      adminPanel === m ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                    }`}
                  >
                    <span className="relative inline-block">
                      {label}
                      {n > 0 && (
                        <span data-pendente className="absolute -top-0.5 -right-2 w-2 h-2 rounded-full bg-red-500" aria-hidden />
                      )}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Nav */}
        <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto scrollbar-thin">
          {nav.map(({ to, icon: Icon, label, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              replace /* telas do menu não viram "página anterior": o gesto de voltar do iPhone não leva para a tela de antes */
              onClick={onClose}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-brand/10 text-brand'
                    : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                }`
              }
            >
              <Icon size={18} />
              {label}
            </NavLink>
          ))}
        </nav>

        {/* User */}
        <div className="px-3 py-4 border-t border-gray-100">
          <NavLink to="/perfil" replace onClick={onClose} aria-label="Abrir meu perfil" className={({ isActive }) => `flex items-center gap-3 px-3 py-2 mb-1 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${isActive ? 'bg-brand/10' : 'hover:bg-gray-50'}`}>
            <div className="relative w-8 h-8 rounded-full bg-brand/10 overflow-hidden flex items-center justify-center text-brand text-sm font-semibold flex-shrink-0">
              {isAdmin ? <span className="absolute inset-0 bg-black text-white flex items-center justify-center font-giro font-bold">T</span> : (name?.trim() || 'U')[0].toUpperCase()}
              {photo && <img key={photo} src={photo} alt="" className="absolute inset-0 w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none' }} />}
            </div>
            <div className="min-w-0">
              <p className="flex items-center gap-1 text-sm font-medium text-gray-900"><span className="truncate">{name || 'Operador'}</span><VerifiedBadge tipo={seloDe(user?.user_type)} size={14} /></p>
              <p className="text-xs text-gray-400 truncate">{vendedor ? `${user.vendedor?.motorista || 'Vendas'} · ${profile?.agencia?.nome || user?.agencia?.nome || 'agência'}` : profile?.email || user?.email || ''}</p>
            </div>
          </NavLink>
          <button
            onClick={logout}
            className="w-full flex items-center gap-3 px-3 py-2 text-sm text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
          >
            <LogOut size={16} />
            Sair
          </button>
        </div>
      </aside>
    </>
  )
}

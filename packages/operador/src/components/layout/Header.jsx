import { useLocation } from 'react-router-dom'
import { Menu } from 'lucide-react'
import NotificationBell from '../NotificationBell'
import InboxChat from '../InboxChat'
import { useAuth } from '../../contexts/AuthContext'
import { daEquipe, nomesDaEquipe } from '../../lib/cooperativa'
import { Avatar } from '../vendedores/pecas'
import { usePendencias } from '../../lib/pendencias'
import { soAluga } from '../../lib/tiposLiberados'

const TITLES = {
  '/dashboard':  'Operações',
  '/despacho':   'Despacho',
  '/estacionamento': 'Estacionamento',
  '/estacionamento/solicitacoes': 'Solicitações',
  '/estacionamento/reservas': 'Reservas',
  '/estacionamento/patio': 'Pátio',
  '/estacionamento/financeiro': 'Financeiro',
  '/estacionamento/meu-local': 'Meu local',
  '/veiculos':   'Gestão de Veículos',
  '/financeiro': 'Financeiro',
  '/passeios':   'Passeios que Executo',
  '/rotas':      'Rotas de Transfer',
  '/perfil':     'Meu Perfil',
  '/servicos':   'Serviços',
  '/precos':     'Preços',
  '/aluguel':    'Aluguel',
  '/publicacoes': 'Publicações',
  '/caixa':      'Caixa',
  '/clientes':   'Clientes',
  '/loja':       'Minha loja',
  '/vendedores': 'Vendedores',
  '/fila':       'Fila',
  '/plano':      'Meu plano',
  '/manual':     'Manual',
  '/reputacao':  'Reputação',
  '/vendas-externas': 'Vendas externas',
  '/empresa-painel': 'Empresa',
  '/reservas':   'Solicitações',
}

export default function Header({ onMenu = () => {} }) {
  const { pathname } = useLocation()
  const { user } = useAuth(), equipe = pathname.startsWith('/vendedores') && user?.cooperativa ? nomesDaEquipe(user.cooperativa) : null
  const title = (pathname === '/servicos' && soAluga(user) && 'Cidades e agenda') || (equipe && (pathname === '/vendedores' ? equipe.menu : equipe.Um)) || TITLES[pathname] || (pathname.startsWith('/clientes/') ? 'Cliente' : pathname.startsWith('/manual/') ? 'Manual' : pathname.startsWith('/vendedores/') ? 'Vendedor' : 'Painel Operacional')
  // No celular o seletor de painel fica dentro do menu fechado: a bolinha
  // aparece também no botão do menu quando algum painel tem pendência.
  const isAdmin = user?.user_type === 'admin'
  const pendencias = usePendencias({ ativo: isAdmin })
  const temPendencia = isAdmin && (pendencias.tours > 0 || pendencias.parking > 0)

  // Vendedor: no celular, o rosto abre o menu e o nome diz de qual agência é.
  if (user?.user_type === 'seller') return <header className="flex h-16 shrink-0 items-center gap-2 bg-white px-4 sm:px-6 lg:border-b lg:border-gray-100">
    <button type="button" onClick={onMenu} aria-label="Abrir menu" className="flex min-w-0 items-center gap-2.5 rounded-full text-left lg:hidden"><Avatar pessoa={{ id: user.id, nome: user.full_name, foto: user.profile_photo_url }}/>
      <span className="min-w-0"><span className="block truncate text-[15px] font-bold leading-tight text-gray-900">{user.full_name}</span><span className="block truncate text-[12px] text-gray-500">{user.vendedor?.motorista || 'Vendas'} · {user.agencia?.nome || 'agência'}</span></span></button>
    <h1 className="hidden truncate text-lg font-semibold text-gray-900 lg:block">{pathname === '/financeiro' && !daEquipe(user) ? 'Minhas vendas' : title}</h1>
    <div className="ml-auto flex shrink-0 items-center gap-1"><InboxChat/><NotificationBell bookingsPath="/reservas"/></div>
  </header>

  return (
    <header className="h-16 flex items-center gap-2 px-4 sm:px-6 bg-white border-b border-gray-100 flex-shrink-0">
      <button
        onClick={onMenu}
        className="relative p-2 -ml-2 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors lg:hidden"
        aria-label={temPendencia ? 'Abrir menu — há solicitações pendentes' : 'Abrir menu'}
      >
        <Menu size={22} />
        {temPendencia && (
          <span data-pendente className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-500 ring-2 ring-white" aria-hidden />
        )}
      </button>
      <h1 className="text-lg font-semibold text-gray-900 truncate">{title}</h1>
      <div className="ml-auto flex items-center gap-1">
        <InboxChat />
        <NotificationBell bookingsPath="/reservas" />
      </div>
    </header>
  )
}

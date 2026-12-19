import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Grid3x3, BookOpenText, Palmtree, PlusSquare } from 'lucide-react'
import { IconeDestaque, IconeNovoStory } from '../components/IconesPublicacao'
import { api } from '../lib/api'
import Feed from './Feed'
import Stories from './Stories'
import GuideContent from './GuideContent'
import GuideDestinations from './GuideDestinations'
import CriarPublicacao from '../components/CriarPublicacao'

// Publicações do app do turista organizadas como um perfil do Instagram:
// cabeçalho com foto, números e botões; abas com ícone embaixo.
// "Publicações" (eventos e promoções em grade) é a aba inicial, como no
// perfil do Instagram. As ações do topo abrem os formulários de cada aba.
const TABS = [
  { id: 'feed',         label: 'Publicações', Icon: Grid3x3 },
  { id: 'stories',      label: 'Destaques',   Icon: IconeDestaque },
  { id: 'guide',        label: 'Guia',        Icon: BookOpenText },
  { id: 'destinations', label: 'Destinos',    Icon: Palmtree },
]

export default function Conteudo() {
  const [tab, setTab] = useState('feed')
  // Pedido de ação vindo do topo (ex.: "Novo post"). O número muda a cada
  // clique para a aba abrir o formulário de novo mesmo se já estiver aberta.
  const [acao, setAcao] = useState(null)
  const pedir = (tipo, aba) => { setTab(aba); setAcao({ tipo, n: Date.now() }) }
  // Criar post ou story: fluxo em duas etapas, como no Instagram.
  const [criar, setCriar] = useState(null) // null | 'post' | 'story'

  const { data: postsData } = useQuery({ queryKey: ['feed-admin'], queryFn: () => api.getFeedPosts() })
  const { data: highlights = [] } = useQuery({ queryKey: ['stories-admin'], queryFn: () => api.getStories() })
  const posts = Array.isArray(postsData) ? postsData : (postsData?.data || [])
  const totalStories = (Array.isArray(highlights) ? highlights : []).reduce((t, h) => t + (h.stories || []).length, 0)
  const numeros = [
    [posts.length, 'publicações'],
    [Array.isArray(highlights) ? highlights.length : 0, 'destaques'],
    [totalStories, 'stories'],
  ]

  return (
    <div className="mx-auto w-full max-w-[935px] space-y-5">
      {/* Cabeçalho de perfil */}
      <h2 className="sr-only">Publicações</h2>
      <header className="flex items-center gap-5 sm:gap-10 pt-1">
        <div className="shrink-0 rounded-full p-[3px] bg-[conic-gradient(from_180deg,#f58529,#dd2a7b,#8134af,#515bd4,#f58529)]">
          <div className="rounded-full p-[3px] bg-gray-950">
            {/* Logo da Turiva como foto do perfil */}
            <img src={`${import.meta.env.BASE_URL}logo-icon.jpeg`} alt="Turiva" className="h-[72px] w-[72px] sm:h-[120px] sm:w-[120px] rounded-full object-cover bg-white" />
          </div>
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <p className="text-[18px] sm:text-[20px] font-semibold text-gray-50 truncate">turivabrasil</p>
            <p className="text-[13px] text-gray-400">Publicações exibidas no app do turista</p>
          </div>
          <ul className="flex gap-5 sm:gap-8 text-[14px] sm:text-[15px]">
            {numeros.map(([n, rotulo]) => (
              <li key={rotulo} className="text-gray-400"><span className="font-semibold text-gray-50">{n}</span> {rotulo}</li>
            ))}
          </ul>
          <div className="hidden sm:flex gap-2">
            <button onClick={() => setCriar('post')} className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-brand text-white text-[14px] font-semibold hover:bg-brand/90"><PlusSquare size={16} /> Novo post</button>
            <button onClick={() => setCriar('story')} className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-gray-800 text-gray-100 text-[14px] font-semibold hover:bg-gray-700"><IconeNovoStory size={16} /> Publicar story</button>
            <button onClick={() => pedir('destaque', 'stories')} className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-gray-800 text-gray-100 text-[14px] font-semibold hover:bg-gray-700"><IconeDestaque size={16} /> Novo destaque</button>
          </div>
        </div>
      </header>
      {/* Celular: botões numa linha, embaixo do perfil */}
      <div className="grid grid-cols-3 gap-1.5 sm:hidden">
        <button onClick={() => setCriar('post')} className="h-9 rounded-lg bg-brand text-white text-[13px] font-semibold">Novo post</button>
        <button onClick={() => setCriar('story')} className="h-9 rounded-lg bg-gray-800 text-gray-100 text-[13px] font-semibold">Story</button>
        <button onClick={() => pedir('destaque', 'stories')} className="h-9 rounded-lg bg-gray-800 text-gray-100 text-[13px] font-semibold">Destaque</button>
      </div>

      {/* Abas com ícone, como no perfil do Instagram */}
      <nav className="grid grid-cols-4 border-t border-gray-700" aria-label="Seções das publicações">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} onClick={() => setTab(id)} aria-pressed={tab === id}
            className={`flex items-center justify-center gap-1.5 h-12 -mt-px border-t text-[12px] font-semibold uppercase tracking-wide transition-colors ${
              tab === id ? 'border-gray-100 text-gray-50' : 'border-transparent text-gray-500 hover:text-gray-300'
            }`}>
            <Icon size={18} /> <span className="hidden sm:inline">{label}</span>
          </button>
        ))}
      </nav>

      {tab === 'feed' ? <Feed embedded acao={acao} onCriar={() => setCriar('post')} />
        : tab === 'stories' ? <Stories embedded acao={acao} onCriar={() => setCriar('story')} />
        : tab === 'guide' ? <GuideContent /> : <GuideDestinations />}

      <CriarPublicacao aberto={!!criar} modoInicial={criar || 'post'} onClose={() => setCriar(null)} />
    </div>
  )
}

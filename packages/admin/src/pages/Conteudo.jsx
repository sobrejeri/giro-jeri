import { useState } from 'react'
import { Newspaper, PlayCircle, MapPin } from 'lucide-react'
import Feed from './Feed'
import Stories from './Stories'
import GuideContent from './GuideContent'
import GuideDestinations from './GuideDestinations'

// Conteúdo do app do turista reunido numa aba só, com sub-abas: Destaques/Stories
// e Eventos/Promoções. Cada sub-aba renderiza a tela existente em modo `embedded`
// (sem o título próprio, já que a sub-aba serve de título) — os botões de ação
// de cada uma continuam no topo.
const TABS = [
  { id: 'stories', label: 'Stories & Destaques', Icon: PlayCircle },
  { id: 'feed',    label: 'Eventos & Promoções', Icon: Newspaper },
  { id: 'guide', label: 'Guia & Destinos', Icon: MapPin },
  { id: 'destinations', label: 'Novos destinos', Icon: MapPin },
]

export default function Conteudo() {
  const [tab, setTab] = useState('stories')
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-gray-100">Publicações</h2>
        <p className="text-sm text-gray-500">Destaques, publicações e conhecimento turístico exibidos no app do turista.</p>
      </div>

      <div className="flex gap-1 overflow-x-auto border-b border-gray-800">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`flex items-center gap-1.5 px-4 py-2 text-sm font-semibold border-b-2 -mb-px transition-colors ${
              tab === id ? 'border-brand text-brand' : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>

      {tab === 'stories' ? <Stories embedded /> : tab === 'feed' ? <Feed embedded /> : tab === 'guide' ? <GuideContent /> : <GuideDestinations /> }
    </div>
  )
}

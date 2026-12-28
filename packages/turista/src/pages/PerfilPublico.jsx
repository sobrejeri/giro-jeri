import GradePublicacoes from '../components/GradePublicacoes'
import { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, Play } from 'lucide-react'
import { api } from '../lib/api'
import { directoryPlaces } from '../lib/jeriGuideSearch.mjs'
import { useAuth } from '../contexts/AuthContext'
import { postsDaTuriva } from '../lib/publicacao'
import { itensDoDestaque } from '../lib/destaques'
import { useDestaques } from '../hooks/useDestaques'
import { useLiveStories } from '../hooks/useLiveStories'
import LiveStoryOverlay from '../components/LiveStoryOverlay'
import VerifiedBadge from '../components/VerifiedBadge'
import Stories from '../components/Stories'
import ProfilePostsFeed from '../components/ProfilePostsFeed'
import ReelsViewer from '../components/ReelsViewer'

// "10 mil", "1,5 mil", "1,2 mi" — número em formato compacto (pt-BR). Para a
// contagem de curtidas caber sem virar "10000".
const fmtCompacto = (n) =>
  new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n) || 0)

// Perfil público da Turiva (aberto a partir do nome nas publicações do feed).
export default function PerfilPublico() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const isAdmin = user?.user_type === 'admin'
  // Perfil da Turiva → só os stories da Turiva (admin), não os dos operadores.
  const { grupoTuriva, bumpSeen } = useLiveStories()
  const hasStories = !!grupoTuriva
  const hasUnseen  = grupoTuriva?.hasUnseen
  const [storyOpen, setStoryOpen] = useState(false)
  const [reelsInicio, setReelsInicio] = useState(null)   // vídeo tocado na aba Vídeos
  const [postoAberto, setPostoAberto] = useState(null)   // id do post tocado (abre o feed no perfil)

  const { data: feed } = useQuery({ queryKey: ['feed'], queryFn: () => api.getFeed(), staleTime: 60_000 })
  const destaques = useDestaques({ soTuriva: true })

  // Aba Guia da grade: os destinos do Guia Turiva (mesma lista da página do guia).
  const { data: destinosGuia } = useQuery({ queryKey: ['guide-destinations'], queryFn: () => api.getGuideDestinations(), retry: 1 })
  const guia = useMemo(() => directoryPlaces(destinosGuia), [destinosGuia])

  // Só o que a Turiva publicou: o de cada agência fica no perfil da agência.
  const posts = postsDaTuriva(Array.isArray(feed) ? feed : feed?.data).filter((p) => p.image_url || p.video_url)
  // Sem foto do autor nas publicações, usa a logo da Turiva (antes era só um "T").
  const avatarUrl = posts.find((p) => p.author_avatar)?.author_avatar || `${import.meta.env.BASE_URL}logo-icon.jpeg`
  const highlightCount = destaques.filter((h) => itensDoDestaque(h).length).length
  // Curtidas somadas de todas as publicações (o feed já traz like_count por post).
  const totalCurtidas = posts.reduce((s, p) => s + (Number(p.like_count) || 0), 0)

  useEffect(() => { window.scrollTo(0, 0) }, [])

  const ring = hasStories
    ? (hasUnseen ? 'bg-gradient-to-tr from-yellow-400 via-pink-500 to-purple-600' : 'bg-gray-300')
    : 'bg-transparent'

  return (
    <div className="min-h-[calc(100dvh-68px)] pb-6 bg-white">
      {/* No PC o título já aparece na barra do topo do site. */}
      <header className="lg:hidden bg-white px-4 pt-5 pb-3 sticky top-0 z-40 border-b border-gray-100">
        <div className="relative flex items-center justify-center min-h-[32px] max-w-lg mx-auto">
          <button onClick={() => navigate(-1)} className="absolute left-0 w-8 h-8 rounded-full bg-gray-50 flex items-center justify-center active:scale-95" aria-label="Voltar">
            <ChevronLeft size={20} className="text-gray-700" />
          </button>
          <h1 className="font-giro font-semibold text-[22px] text-gray-900 tracking-wide">Turiva</h1>
        </div>
      </header>

      <main className="max-w-lg mx-auto lg:max-w-[935px]">
        {/* Cabeçalho estilo Instagram */}
        {/* PC: como o Instagram no computador — foto grande à esquerda e, ao
            lado, nome, números e descrição. */}
        <div className="px-4 pt-4 pb-2 lg:px-8 lg:pt-10 lg:pb-6">
          <div className="flex items-center gap-5 lg:gap-20 lg:pl-10">
            <button
              onClick={() => { if (hasStories) setStoryOpen(true) }}
              className={`shrink-0 rounded-full p-[3px] ${ring} ${hasStories ? 'active:scale-95 transition-transform' : ''}`}
              aria-label={hasStories ? 'Ver story' : 'Turiva'}
            >
              <div className="w-[82px] h-[82px] lg:w-[150px] lg:h-[150px] rounded-full bg-brand/10 flex items-center justify-center overflow-hidden ring-2 ring-white">
                {avatarUrl
                  ? <img src={avatarUrl} alt="Turiva" className="w-full h-full object-cover" />
                  : <span className="text-brand font-bold text-[26px] leading-none">T</span>}
              </div>
            </button>
            <div className="flex-1 min-w-0">
            <div className="hidden lg:flex items-center gap-2 mb-5">
              <p className="text-[22px] font-semibold text-gray-900 leading-none">Turiva</p>
              <VerifiedBadge tipo="admin" size={20} />
            </div>
            <div className="flex justify-around text-center pl-2 lg:justify-start lg:gap-10 lg:pl-0 lg:text-left">
              <div>
                <p className="text-[20px] lg:text-[18px] font-extrabold text-gray-900 leading-none">{posts.length}</p>
                <p className="text-[12px] lg:text-[14px] text-gray-500 mt-0.5">publicações</p>
              </div>
              <div>
                <p className="text-[20px] lg:text-[18px] font-extrabold text-gray-900 leading-none">{highlightCount}</p>
                <p className="text-[12px] lg:text-[14px] text-gray-500 mt-0.5">destaques</p>
              </div>
              <div>
                <p className="text-[20px] lg:text-[18px] font-extrabold text-gray-900 leading-none">{fmtCompacto(totalCurtidas)}</p>
                <p className="text-[12px] lg:text-[14px] text-gray-500 mt-0.5">curtidas</p>
              </div>
            </div>
            <p className="hidden lg:block mt-5 text-[15px] text-gray-700">Passeios e Translados 🚗⛱️</p>
            </div>
          </div>
          <div className="mt-3 lg:hidden">
            <div className="flex items-center gap-1.5">
              <p className="font-bold text-gray-900 text-[15px] leading-tight">Turiva</p>
              <VerifiedBadge tipo="admin" size={16} />
            </div>
            <p className="text-[12.5px] text-gray-500 mt-0.5">Passeios e Translados 🚗⛱️</p>
          </div>
        </div>

        {/* Destaques */}
        <Stories soTuriva className="!bg-transparent !border-0" />

        {/* Grade em abas: Imagens · Vídeos · Guia (estilo perfil do Instagram) */}
        <GradePublicacoes posts={posts} onOpen={setPostoAberto} guia={guia} plano onOpenVideo={setReelsInicio} />
      </main>

      {storyOpen && grupoTuriva && (
        <LiveStoryOverlay
          stories={grupoTuriva.stories}
          avatarUrl={avatarUrl}
          isAdmin={isAdmin}
          onClose={() => setStoryOpen(false)}
          onSeen={bumpSeen}
        />
      )}

      {reelsInicio && <ReelsViewer posts={posts} startId={reelsInicio} onClose={() => setReelsInicio(null)} user={user} onDeitado={setPostoAberto} />}

      {/* Feed do perfil (abre ao tocar numa publicação da grade). */}
      {postoAberto && (
        <ProfilePostsFeed
          posts={posts}
          startId={postoAberto}
          onClose={() => setPostoAberto(null)}
          user={user}
          title="Turiva"
        />
      )}
    </div>
  )
}

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Grid3x3, Film, PlusSquare, Clock, Play, Trash2, X, ImagePlus } from 'lucide-react'
import VerifiedBadge, { seloDe } from '../../../turista/src/components/VerifiedBadge.jsx'
import { useAuth } from '../contexts/AuthContext'
import { api } from '../lib/api'
import PublicarFeed from '../components/PublicarFeed'
import StoriesOperador from '../components/StoriesOperador'

// Publicações do operador organizadas como um perfil do Instagram — o mesmo
// modelo do Admin (Conteúdo e campanhas › Publicações): cabeçalho com foto,
// números e botões; abas com ícone; grade de posts.
const TABS = [
  { id: 'feed',    label: 'Publicações', Icon: Grid3x3 },
  { id: 'stories', label: 'Destaques',   Icon: Film },
]

export default function Publicacoes() {
  const { user } = useAuth()
  const qc = useQueryClient()
  const [tab, setTab] = useState('feed')
  const [novoPost, setNovoPost] = useState(false)
  const [acao, setAcao] = useState(null)
  const pedir = (tipo) => { setTab('stories'); setAcao({ tipo, n: Date.now() }) }

  const { data: perfil } = useQuery({ queryKey: ['operator-profile'], queryFn: () => api.getProfile() })
  const { data: feed } = useQuery({ queryKey: ['feed'], queryFn: () => api.getFeed(), staleTime: 30_000 })
  const { data: highlights = [] } = useQuery({ queryKey: ['my-highlights'], queryFn: () => api.getMyHighlights() })
  const posts = (Array.isArray(feed) ? feed : (feed?.data || [])).filter((p) => p.created_by_user_id === user?.id)
  const hl = Array.isArray(highlights) ? highlights : []
  const numeros = [[posts.length, 'publicações'], [hl.length, 'destaques'], [hl.reduce((t, h) => t + (h.stories || []).length, 0), 'stories']]
  const del = useMutation({ mutationFn: (id) => api.deletePost(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['feed'] }) })
  const nome = perfil?.full_name || user?.full_name || 'Minha agência'

  return (
    <div className="mx-auto w-full max-w-[935px] space-y-5">
      <h1 className="sr-only">Minhas publicações</h1>
      {/* Cabeçalho de perfil */}
      <header className="flex items-center gap-5 pt-1 sm:gap-10">
        <div className="shrink-0 rounded-full bg-[conic-gradient(from_180deg,#f58529,#dd2a7b,#8134af,#515bd4,#f58529)] p-[3px]">
          <div className="rounded-full bg-gray-50 p-[3px]">
            {perfil?.profile_photo_url
              ? <img src={perfil.profile_photo_url} alt={nome} className="h-[72px] w-[72px] rounded-full object-cover sm:h-[120px] sm:w-[120px]" />
              : <span className="grid h-[72px] w-[72px] place-items-center rounded-full bg-brand text-2xl font-extrabold text-white sm:h-[120px] sm:w-[120px] sm:text-4xl">{nome[0]}</span>}
          </div>
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <p className="flex items-center gap-1.5 text-[18px] font-semibold text-gray-900 sm:text-[20px]"><span className="truncate">{perfil?.username || nome}</span><VerifiedBadge tipo={seloDe(perfil?.user_type || 'operator')} size={18} /></p>
            <p className="text-[13px] text-gray-500">Na Descubra e no seu perfil público</p>
          </div>
          <ul className="flex gap-5 text-[14px] sm:gap-8 sm:text-[15px]">
            {numeros.map(([n, rot]) => <li key={rot} className="text-gray-500"><span className="font-semibold text-gray-900">{n}</span> {rot}</li>)}
          </ul>
          <div className="hidden gap-2 sm:flex">
            <button onClick={() => setNovoPost(true)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-4 text-[14px] font-semibold text-white hover:bg-brand/90"><PlusSquare size={16} /> Novo post</button>
            <button onClick={() => pedir('story')} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gray-200 px-4 text-[14px] font-semibold text-gray-800 hover:bg-gray-300"><Clock size={16} /> Publicar story</button>
            <button onClick={() => pedir('destaque')} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gray-200 px-4 text-[14px] font-semibold text-gray-800 hover:bg-gray-300"><Film size={16} /> Novo destaque</button>
          </div>
        </div>
      </header>
      {/* Celular: botões numa linha, embaixo do perfil */}
      <div className="grid grid-cols-3 gap-1.5 sm:hidden">
        <button onClick={() => setNovoPost(true)} className="h-9 rounded-lg bg-brand text-[13px] font-semibold text-white">Novo post</button>
        <button onClick={() => pedir('story')} className="h-9 rounded-lg bg-gray-200 text-[13px] font-semibold text-gray-800">Story</button>
        <button onClick={() => pedir('destaque')} className="h-9 rounded-lg bg-gray-200 text-[13px] font-semibold text-gray-800">Destaque</button>
      </div>

      {/* Abas com ícone, como no perfil do Instagram */}
      <nav className="grid grid-cols-2 border-t border-gray-200" aria-label="Seções das publicações">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} onClick={() => setTab(id)} aria-pressed={tab === id} aria-label={label}
            className={`-mt-px flex h-12 items-center justify-center gap-1.5 border-t text-[12px] font-semibold uppercase tracking-wide transition-colors ${tab === id ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-400 hover:text-gray-600'}`}>
            <Icon size={18} /> <span className="hidden sm:inline">{label}</span>
          </button>
        ))}
      </nav>

      {tab === 'feed' ? (
        posts.length ? (
          <div className="-mx-4 grid grid-cols-3 gap-0.5 sm:mx-0 sm:gap-1">
            {posts.map((p) => (
              <div key={p.id} className="group relative aspect-square overflow-hidden bg-gray-100">
                {p.image_url ? <img src={p.image_url} alt={p.title || ''} loading="lazy" className="h-full w-full object-cover" />
                  : <video src={`${p.video_url}#t=0.1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />}
                {p.video_url && <span className="absolute left-1.5 top-1.5 text-white drop-shadow"><Play size={14} className="fill-white" /></span>}
                {p.title && <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/60 to-transparent px-2 pb-1.5 pt-4 text-[11px] font-semibold text-white">{p.title}</span>}
                <button onClick={() => { if (confirm('Excluir esta publicação?')) del.mutate(p.id) }} disabled={del.isPending} aria-label={'Excluir ' + (p.title || 'publicação')}
                  className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-full bg-black/55 text-white active:scale-90"><Trash2 size={13} /></button>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-14 text-center">
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-full border-2 border-gray-900"><ImagePlus size={28} className="text-gray-900" /></span>
            <p className="mt-3 text-lg font-extrabold text-gray-900">Compartilhe fotos e vídeos</p>
            <p className="text-sm text-gray-500">Seus posts aparecem na Descubra e no seu perfil público.</p>
            <button onClick={() => setNovoPost(true)} className="mt-3 text-sm font-bold text-brand">Criar a primeira publicação</button>
          </div>
        )
      ) : <StoriesOperador acao={acao} />}

      {/* Novo post: o formulário abre por cima, como no Instagram */}
      {novoPost && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" role="dialog" aria-modal="true" aria-label="Novo post">
          <div className="max-h-[94vh] w-full overflow-y-auto rounded-t-2xl bg-white p-3 sm:max-w-lg sm:rounded-2xl">
            <div className="mb-1 flex items-center px-1"><p className="flex-1 font-bold text-gray-900">Novo post</p>
              <button type="button" onClick={() => setNovoPost(false)} aria-label="Fechar" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100"><X size={18} /></button></div>
            <PublicarFeed meId={user?.id} soFormulario onPublicado={() => setNovoPost(false)} />
          </div>
        </div>
      )}
    </div>
  )
}

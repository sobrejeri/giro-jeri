// Reels (19/12/2026): ao tocar num vídeo do feed, abre em tela cheia como os
// Reels do Instagram. Desliza para cima/baixo e passa de um vídeo para o
// outro, que toca sozinho. Ícones na lateral: curtir, comentar e
// compartilhar, com os números reais. Um toque liga/desliga o som e dois
// toques curtem.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate, useLocation } from 'react-router-dom'
import { ChevronLeft, Heart, MessageCircle, Send, Volume2, VolumeX, MapPin, Play } from 'lucide-react'
import { api } from '../lib/api'
import { deAgencia } from '../lib/publicacao'
import { usePostLikes } from '../hooks/usePostLikes'
import VerifiedBadge from './VerifiedBadge'
import { useVisualizacao } from '../hooks/useVisualizacao'
import { anotarFormato, deitado } from '../lib/formatoVideo'
import { ehCarrossel, numeroCurto as fmt } from '../../../shared/midias.mjs'
import { CommentsSection } from '../pages/Feed'

const logo = `${import.meta.env.BASE_URL}logo-icon.jpeg`

function compartilhar(post) {
  const url = typeof post.public_url === 'string' && /^https:\/\/conteudo\.turivabrasil\.com\/descubra\/publicacao\/[0-9a-f-]{36}$/i.test(post.public_url) ? post.public_url : null
  const texto = [post.title, post.location && `📍 ${post.location}`].filter(Boolean).join('\n')
  if (navigator.share) navigator.share({ title: post.title, text: texto, ...(url ? { url } : {}) }).catch(() => {})
  else window.open(`https://wa.me/?text=${encodeURIComponent([texto, url].filter(Boolean).join('\n'))}`, '_blank', 'noopener,noreferrer')
}

function Reel({ post, ativo, mudo, setMudo, curtido, onCurtir, user, onAutor, onDeitado }) {
  const { t } = useTranslation()
  const video = useRef(null)
  const toques = useRef(null)
  const [coracao, setCoracao] = useState(0)
  const [aviso, setAviso] = useState(false)
  const [comentarios, setComentarios] = useState(false)
  const [legendaAberta, setLegendaAberta] = useState(false)
  const [carregando, setCarregando] = useState(true)
  useVisualizacao(video, post.id)

  useEffect(() => {
    const el = video.current
    if (!el) return
    el.muted = mudo
    if (mudo) el.setAttribute('muted', ''); else el.removeAttribute('muted')
  }, [mudo])
  useEffect(() => {
    const el = video.current
    if (!el) return
    if (!ativo) { el.pause?.(); return }
    el.currentTime = 0
    // O iPhone só deixa tocar com som depois de um toque. Se recusar, toca
    // sem som (o ícone de som mostra isso) em vez de ficar a tela preta.
    el.play?.().catch(() => { el.muted = true; setMudo(true); el.play?.().catch(() => {}) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ativo])

  // Um toque: som. Dois toques: curtir (com o coração no meio da tela).
  function tocar() {
    if (toques.current) {
      clearTimeout(toques.current); toques.current = null
      if (!curtido) onCurtir()
      setCoracao(Date.now())
      return
    }
    toques.current = setTimeout(() => {
      toques.current = null
      setMudo(!mudo); setAviso(true); setTimeout(() => setAviso(false), 700)
    }, 260)
  }

  const operador = deAgencia(post)
  const nome = operador ? (post.author_username || post.author_name || 'Operador') : 'turiva'
  const avatar = post.author_avatar || (operador ? null : logo)
  const titulo = (post.title || '').trim()
  // A descrição costuma repetir o título no começo: tira a repetição.
  const corpoBruto = (post.body || '').trim()
  const descricao = titulo && corpoBruto.toLowerCase().startsWith(titulo.toLowerCase()) ? corpoBruto.slice(titulo.length).replace(/^[\s.,:·–-]+/, '') : corpoBruto
  const longa = descricao.length > 70 || descricao.includes('\n')

  return (
    <section className="relative h-[100dvh] w-full snap-start snap-always overflow-hidden bg-black">
      <video ref={video} src={post.image_url ? post.video_url : `${post.video_url}#t=0.1`} poster={post.image_url || undefined}
        loop playsInline muted={mudo} preload="auto" onClick={tocar}
        onLoadedMetadata={(e) => { if (anotarFormato(post.video_url, e.currentTarget) >= 1) onDeitado(post.id) }}
        onWaiting={() => setCarregando(true)} onPlaying={() => setCarregando(false)} onLoadedData={() => setCarregando(false)}
        className="absolute inset-0 h-full w-full object-cover" />

      {/* Sombras em cima e embaixo para ler os textos sobre o vídeo */}
      <div className="pointer-events-none absolute inset-y-0 right-0 w-24 bg-gradient-to-l from-black/30 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/50 to-transparent" />
      <div className={`pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent transition-all ${legendaAberta ? 'h-[70dvh] from-black/90' : 'h-80'}`} />

      {ativo && carregando && <div className="pointer-events-none absolute left-1/2 top-1/2 -ml-5 -mt-5 h-10 w-10 rounded-full border-[3px] border-white/30 border-t-white animate-spin" />}
      {aviso && <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex h-16 w-16 items-center justify-center rounded-full bg-black/50 text-white">
        {mudo ? <VolumeX size={28} /> : <Volume2 size={28} />}
      </div>}
      {coracao > 0 && <Heart key={coracao} size={110} className="pointer-events-none absolute left-1/2 top-1/2 -ml-[55px] -mt-[55px] fill-white text-white drop-shadow-lg animate-[reelCoracao_.8s_ease-out_forwards]" />}

      {/* Ícones na lateral, como no Instagram */}
      <div className="absolute bottom-28 right-2.5 flex flex-col items-center gap-5 text-white [&_svg]:drop-shadow-[0_1px_4px_rgba(0,0,0,.65)] [&_span]:[text-shadow:0_1px_3px_rgba(0,0,0,.7)]">
        <button type="button" onClick={onCurtir} aria-label={curtido ? 'Descurtir' : 'Curtir'} className="flex flex-col items-center gap-1 active:scale-90 transition-transform">
          <Heart size={30} strokeWidth={1.8} className={`drop-shadow ${curtido ? 'fill-red-500 text-red-500' : ''}`} />
          <span className="text-[12px] font-semibold drop-shadow">{fmt(post.like_count)}</span>
        </button>
        <button type="button" onClick={() => setComentarios(true)} aria-label="Comentários" className="flex flex-col items-center gap-1 active:scale-90 transition-transform">
          <MessageCircle size={29} strokeWidth={1.8} className="drop-shadow -scale-x-100" />
          <span className="text-[12px] font-semibold drop-shadow">{fmt(post.comment_count)}</span>
        </button>
        <button type="button" onClick={() => compartilhar(post)} aria-label="Compartilhar" className="flex flex-col items-center gap-1 active:scale-90 transition-transform">
          <Send size={27} strokeWidth={1.8} className="drop-shadow -rotate-12" />
          <span className="text-[12px] font-semibold drop-shadow">Enviar</span>
        </button>
        <button type="button" onClick={() => setMudo(!mudo)} aria-label={mudo ? 'Ativar som' : 'Silenciar'} className="mt-1 flex h-9 w-9 items-center justify-center rounded-full bg-black/35 active:scale-90">
          {mudo ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>
      </div>

      {/* Autor e legenda embaixo */}
      <div className="absolute bottom-6 left-4 right-20 text-white [text-shadow:0_1px_3px_rgba(0,0,0,.6)]">
        <button type="button" onClick={onAutor} className="flex items-center gap-2.5">
          <span className="h-9 w-9 overflow-hidden rounded-full ring-2 ring-white/80 bg-white/20 flex items-center justify-center text-sm font-bold">
            {avatar ? <img src={avatar} alt="" className="h-full w-full object-cover" /> : nome[0]?.toUpperCase()}
          </span>
          <span className="text-[14px] font-bold drop-shadow">{nome}</span>
          <VerifiedBadge tipo={operador ? 'agencia' : 'admin'} size={15} />
        </button>
        {titulo && <p className="mt-2 text-[15px] font-bold leading-snug">{titulo}</p>}
        {descricao && (legendaAberta
          ? <div className="mt-1 max-h-[38dvh] overflow-y-auto overscroll-contain pr-1 text-[13.5px] leading-snug whitespace-pre-line">
              {descricao}
              <button type="button" onClick={() => setLegendaAberta(false)} className="ml-1 font-semibold text-white/70">menos</button>
            </div>
          : <button type="button" onClick={() => longa && setLegendaAberta(true)} className="mt-0.5 flex w-full items-end text-left text-[13.5px] leading-snug text-white/90">
              <span className="line-clamp-1 min-w-0 flex-1">{descricao}</span>
              {longa && <span className="ml-1 shrink-0 font-semibold text-white/70">… mais</span>}
            </button>)}
        {(post.location || post.view_count > 0) && <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-white/85">
          {post.view_count > 0 && <span className="inline-flex items-center gap-1"><Play size={11} className="fill-white/85" /> {t('feedPg.views', { count: post.view_count, n: fmt(post.view_count) })}</span>}
          {post.location && <span className="inline-flex items-center gap-1"><MapPin size={12} /> {post.location}</span>}
        </p>}
      </div>

      <CommentsSection postId={post.id} commentCount={post.comment_count || 0} user={user} open={comentarios} setOpen={setComentarios} />
    </section>
  )
}

// `onDeitado`: vídeo na horizontal não abre aqui; a tela de origem o mostra na publicação.
export default function ReelsViewer({ posts, startId, onClose, user, onDeitado }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { likedSet, handleLike } = usePostLikes(user)
  // Números sempre atualizados (curtidas e comentários) a partir do feed.
  const { data: feed } = useQuery({ queryKey: ['feed'], queryFn: () => api.getFeed(), staleTime: 60_000 })
  const frescos = useMemo(() => new Map((Array.isArray(feed) ? feed : feed?.data || []).map(p => [p.id, p])), [feed])
  const [fora, setFora] = useState(0) // vídeos deitados descobertos ao carregar
  const lista = useMemo(() => posts.filter(p => p.video_url && !ehCarrossel(p)).filter(p => !deitado(p.video_url)).map(p => ({ ...p, ...(frescos.get(p.id) || {}) })), [posts, frescos, fora]) // eslint-disable-line react-hooks/exhaustive-deps
  const [ativo, setAtivo] = useState(startId)
  const [mudo, setMudo] = useState(false)
  const rolagem = useRef(null)

  // Abre no vídeo tocado.
  useEffect(() => {
    const i = lista.findIndex(p => p.id === startId)
    if (i > 0 && rolagem.current) rolagem.current.scrollTop = i * rolagem.current.clientHeight
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Saiu um vídeo deitado da lista: o que está na tela continua no lugar.
  useLayoutEffect(() => {
    const i = lista.findIndex(p => p.id === ativo)
    if (fora && i >= 0 && rolagem.current) rolagem.current.scrollTop = i * rolagem.current.clientHeight
  }, [lista.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const naPublicacao = useRef(false)
  const achouDeitado = (id) => {
    if (id !== startId) return setFora(n => n + 1)
    naPublicacao.current = true
    fechar()
  }

  // Descobre qual vídeo está na tela.
  useEffect(() => {
    const raiz = rolagem.current
    if (!raiz) return
    const io = new IntersectionObserver((itens) => {
      for (const e of itens) if (e.isIntersecting) setAtivo(e.target.dataset.id)
    }, { root: raiz, threshold: 0.6 })
    raiz.querySelectorAll('[data-id]').forEach(el => io.observe(el))
    return () => io.disconnect()
  }, [lista.length])

  // Os vídeos ganham uma entrada própria no histórico: o "voltar" do celular
  // (arrastar da borda no iPhone, botão voltar no Android) fecha os vídeos e
  // volta para a tela de onde saíram, em vez de sair dela.
  const fecharRef = useRef(onClose)
  fecharRef.current = () => { onClose(); if (naPublicacao.current) onDeitado?.(startId) }
  useEffect(() => {
    window.history.pushState({ ...(window.history.state || {}), turivaVideos: true }, '')
    const voltar = () => fecharRef.current()
    window.addEventListener('popstate', voltar)
    return () => window.removeEventListener('popstate', voltar)
  }, [])
  const fechar = () => { if (window.history.state?.turivaVideos) window.history.back(); else fecharRef.current() }

  // O vídeo do feed para enquanto a tela cheia está aberta e volta depois.
  useEffect(() => {
    const doFeed = [...document.querySelectorAll('video')].filter(v => !v.paused && !rolagem.current?.contains(v))
    doFeed.forEach(v => { v.dataset.atras = '1'; v.pause() })
    return () => doFeed.forEach(v => { delete v.dataset.atras; if (v.isConnected) v.play().catch(() => {}) })
  }, [])

  // Trava a página de trás e fecha com Esc.
  useEffect(() => {
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const esc = (e) => e.key === 'Escape' && fechar()
    window.addEventListener('keydown', esc)
    return () => { document.body.style.overflow = antes; window.removeEventListener('keydown', esc) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Abrir o perfil troca a entrada dos vídeos pela do perfil: o "voltar" de lá
  // volta para a Descubra.
  const abrirAutor = (p) => {
    const destino = deAgencia(p) ? `/op/${p.created_by_user_id}` : '/turiva'
    if (location.pathname === destino) return fechar()   // já está no perfil: só fecha
    navigate(destino, { replace: true })
  }

  return createPortal(
    <div className="fixed inset-0 z-[60] bg-black" role="dialog" aria-modal="true" aria-label="Vídeos">
      <style>{'@keyframes reelCoracao{0%{opacity:0;transform:scale(.4)}25%{opacity:1;transform:scale(1.1)}60%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1.05) translateY(-20px)}}'}</style>
      <div ref={rolagem} className="mx-auto h-full w-full max-w-[430px] overflow-y-scroll snap-y snap-mandatory overscroll-contain scrollbar-hide">
        {lista.map(p => (
          <div key={p.id} data-id={p.id}>
            <Reel post={p} ativo={ativo === p.id} mudo={mudo} setMudo={setMudo} user={user}
              curtido={likedSet.has(p.id)} onCurtir={() => user ? handleLike(p.id) : navigate('/login')} onAutor={() => abrirAutor(p)} onDeitado={achouDeitado} />
          </div>
        ))}
      </div>
      <header className="pointer-events-none absolute inset-x-0 top-0 mx-auto flex max-w-[430px] items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),14px)]">
        <button type="button" onClick={fechar} aria-label="Voltar" className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full text-white active:scale-90"><ChevronLeft size={28} className="drop-shadow" /></button>
        <h2 className="text-[22px] font-bold text-white drop-shadow">Vídeos</h2>
      </header>
    </div>,
    document.body,
  )
}

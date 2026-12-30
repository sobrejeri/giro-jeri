import { telasDaqui, trocarMarca } from '../lib/lojaAberta'
import { useState, useMemo, useCallback, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import { findPlace, placePath } from '../lib/guidePlaces.mjs'
import { useAuth } from '../contexts/AuthContext'
import { lojaAtual, linkInterno } from '../lib/lojaAtual'
import { useRegion } from '../contexts/RegionContext'
import { nomeDaCidade, guiaDaCidade, imagemBannerRegional, centroDaDescoberta, consultaMapa } from '../lib/homeRegional.mjs'
import VerifiedBadge, { seloDe } from '../components/VerifiedBadge'
import LiveStoryOverlay from '../components/LiveStoryOverlay'
import LiveStoriesRow from '../components/LiveStoriesRow'
import { useLiveStories } from '../hooks/useLiveStories'
import { deAgencia, ehEvento, ehPromo, legendaDoPost } from '../lib/publicacao'
import FeedPublisher from '../components/FeedPublisher'
import ReelsViewer from '../components/ReelsViewer'
import CarrosselMidias, { Bolinhas, IconeCarrossel } from '../components/CarrosselMidias'
import { useVisualizacao } from '../hooks/useVisualizacao'
import { anotarFormato, formatoDe, moldura } from '../lib/formatoVideo'
import { midiasDoPost, numeroCurto, temVideo } from '../../../shared/midias.mjs'
import {
  MapPin, Calendar, Clock, Heart, Share2, CalendarDays, PartyPopper,
  BadgePercent, BedDouble, UtensilsCrossed, ShoppingBag, Sparkles,
  Star, Instagram, Navigation, Globe, MessageCircle, Send, Trash2, X,
  Search, Pencil, Plus,
  Wine, ShoppingCart, Pill, Scissors, Shirt, Wind, Volume2, VolumeX, Play, ArrowRight, ChevronDown, ChevronRight, BookOpen, Compass,
} from 'lucide-react'
import './ToursVisual2026.css'


/* ── helpers ───────────────────────────────────────────── */
// Embaralhamento estável (mulberry32) — mesma semente ⇒ mesma ordem no dia,
// então os carrosséis não "pulam" a cada render, mas variam de um dia p/ outro.
function shuffleStable(arr, seed) {
  let s = seed >>> 0
  const rnd = () => {
    s |= 0; s = (s + 0x6D2B79F5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const out = arr.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function fmtDate(d) {
  if (!d) return null
  const [y, m, day] = d.split('-')
  return `${day}/${m}/${y}`
}
function timeAgo(iso, t) {
  if (!iso) return ''
  const diff = Date.now() - new Date(iso).getTime()
  const min = Math.floor(diff / 60000)
  if (min < 1) return t('feedPg.timeNow')
  if (min < 60) return t('feedPg.timeMinutes', { count: min })
  const h = Math.floor(min / 60)
  if (h < 24) return t('feedPg.timeHours', { count: h })
  const d = Math.floor(h / 24)
  return t('feedPg.timeDays', { count: d })
}

function WhatsAppIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" />
      <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.477 2 12c0 1.89.525 3.66 1.438 5.168L2.546 20.2A1 1 0 0 0 3.8 21.454l3.032-.892A9.957 9.957 0 0 0 12 22c5.523 0 10-4.477 10-10S17.523 2 12 2zm0 18a7.966 7.966 0 0 1-4.229-1.206l-.294-.18-2.456.722.722-2.456-.18-.294A7.966 7.966 0 0 1 4.357 12c0-4.271 3.372-7.643 7.643-7.643S19.643 7.729 19.643 12 16.271 19.643 12 19.643z" />
    </svg>
  )
}

// Categorias do diretório (mesmas chaves que a API devolve em place.category).
// Ordem = ordem dos chips. Labels com default embutido (i18n opcional depois).
function getCats(t) {
  return {
    gastronomia: { label: t('feedPg.catEat', 'Onde comer'),        Icon: UtensilsCrossed },
    bar:         { label: t('feedPg.catBar', 'Bares'),             Icon: Wine },
    hospedagem:  { label: t('feedPg.catStay', 'Onde ficar'),       Icon: BedDouble },
    mercado:     { label: t('feedPg.catMarket', 'Mercados'),       Icon: ShoppingCart },
    farmacia:    { label: t('feedPg.catPharmacy', 'Farmácias'),    Icon: Pill },
    beleza:      { label: t('feedPg.catBeauty', 'Beleza & Barbearia'), Icon: Scissors },
    moda:        { label: t('feedPg.catFashion', 'Moda & Calçados'),   Icon: Shirt },
    kite:        { label: t('feedPg.catKite', 'Kite & Aventura'),  Icon: Wind },
    compras:     { label: t('feedPg.catShop', 'Lojas'),            Icon: ShoppingBag },
  }
}
// Cor de cada categoria nos ícones do filtro (celular).
const COR_CATEGORIA = {
  tudo:        { fundo: 'bg-orange-50 text-brand',      ativo: 'bg-brand' },
  eventos:     { fundo: 'bg-violet-50 text-violet-600', ativo: 'bg-violet-600' },
  promocoes:   { fundo: 'bg-emerald-50 text-emerald-600', ativo: 'bg-emerald-600' },
  gastronomia: { fundo: 'bg-red-50 text-red-500',       ativo: 'bg-red-500' },
  bar:         { fundo: 'bg-fuchsia-50 text-fuchsia-600', ativo: 'bg-fuchsia-600' },
  hospedagem:  { fundo: 'bg-sky-50 text-sky-600',       ativo: 'bg-sky-600' },
  mercado:     { fundo: 'bg-lime-50 text-lime-700',     ativo: 'bg-lime-600' },
  farmacia:    { fundo: 'bg-teal-50 text-teal-600',     ativo: 'bg-teal-600' },
  beleza:      { fundo: 'bg-pink-50 text-pink-500',     ativo: 'bg-pink-500' },
  moda:        { fundo: 'bg-amber-50 text-amber-600',   ativo: 'bg-amber-500' },
  kite:        { fundo: 'bg-cyan-50 text-cyan-600',     ativo: 'bg-cyan-600' },
  compras:     { fundo: 'bg-indigo-50 text-indigo-600', ativo: 'bg-indigo-600' },
  outra:       { fundo: 'bg-gray-100 text-gray-600',    ativo: 'bg-gray-800' },
}
const CATEGORY_IDS = ['gastronomia', 'bar', 'hospedagem', 'mercado', 'farmacia', 'beleza', 'moda', 'kite', 'compras']
const CAT_ICONS = Object.fromEntries(
  Object.entries(getCats((k, d) => d || k)).map(([k, v]) => [k, v.Icon]))

function getFilters(t) {
  const cats = getCats(t)
  return [
    { id: 'tudo',      label: t('feedPg.filterAll'),    Icon: Sparkles },
    { id: 'eventos',   label: t('feedPg.filterEvents'), Icon: CalendarDays },
    { id: 'promocoes', label: t('feedPg.filterPromos'), Icon: BadgePercent },
    ...CATEGORY_IDS.map((id) => ({ id, label: cats[id].label, Icon: cats[id].Icon })),
  ]
}

function waLink(num) {
  const d = (num || '').replace(/\D/g, '')
  if (!d) return null
  return `https://wa.me/${d.length <= 11 ? '55' + d : d}`
}
function igLink(handle) {
  if (!handle) return null
  if (/^https?:\/\//.test(handle)) return handle
  return `https://instagram.com/${handle.replace(/^@/, '')}`
}
function mapLink(place, region) {
  if (place.maps_url) return place.maps_url
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(consultaMapa(place, region))}`
}

/* ── StarRating ────────────────────────────────────────── */
function StarRating({ value, onChange, size = 18 }) {
  const stars = [1, 2, 3, 4, 5]
  if (onChange) {
    return (
      <div className="flex gap-0.5">
        {stars.map((s) => (
          <button key={s} type="button" onClick={() => onChange(s)} className="p-0.5 active:scale-110 transition-transform">
            <Star size={size} className={s <= value ? 'fill-amber-400 text-amber-400' : 'text-gray-300'} />
          </button>
        ))}
      </div>
    )
  }
  return (
    <div className="flex gap-0.5 items-center">
      {stars.map((s) => (
        <Star key={s} size={size} className={s <= Math.round(value) ? 'fill-amber-400 text-amber-400' : 'text-gray-300'} />
      ))}
    </div>
  )
}

/* ── Comments Section ──────────────────────────────────── */
export function CommentsSection({ postId, commentCount, user, open, setOpen }) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const qc = useQueryClient()

  const { data: comments, isLoading } = useQuery({
    queryKey: ['comments', postId],
    queryFn:  () => api.getComments(postId),
    enabled:  open,
  })

  const addMut = useMutation({
    mutationFn: (body) => api.addComment(postId, body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['comments', postId] }); qc.invalidateQueries({ queryKey: ['feed'] }); setText('') },
  })

  const delMut = useMutation({
    mutationFn: (id) => api.deleteComment(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['comments', postId] }); qc.invalidateQueries({ queryKey: ['feed'] }) },
  })

  function handleSubmit(e) {
    e.preventDefault()
    const body = text.trim()
    if (!body) return
    addMut.mutate(body)
  }

  if (!open) return null

  // Bottom sheet estilo Instagram: abre pelo ícone de comentário do post.
  return createPortal(
    <>
      <div className="fixed inset-0 bg-black/50 z-[70]" onClick={() => setOpen(false)} />
      <div className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] bg-white rounded-t-3xl z-[70] max-h-[80dvh] flex flex-col">
        <div className="flex justify-center pt-3 pb-1 shrink-0"><div className="w-10 h-1 bg-gray-200 rounded-full" /></div>
        <div className="flex items-center justify-center relative px-5 py-2 border-b border-gray-100 shrink-0">
          <p className="text-[15px] font-bold text-gray-900">
            {commentCount > 0 ? t('feedPg.commentsCount', { count: commentCount }) : t('feedPg.comments', 'Comentários')}
          </p>
          <button onClick={() => setOpen(false)} className="absolute right-4 w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center">
            <X size={15} className="text-gray-500" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-3">
          {isLoading ? (
            <div className="flex justify-center py-6">
              <div className="w-5 h-5 border-2 border-brand border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            <div className="space-y-3">
              {(comments || []).map((c) => (
                <div key={c.id} className="flex gap-2.5">
                  <div className="w-7 h-7 rounded-full bg-gray-200 shrink-0 overflow-hidden">
                    {c.users?.profile_photo_url
                      ? <img src={c.users.profile_photo_url} alt="" className="w-full h-full object-cover" />
                      : <div className="w-full h-full flex items-center justify-center text-[10px] font-bold text-gray-500">{(c.users?.full_name || '?')[0]}</div>}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[12px]">
                      <span className="font-bold text-gray-900">{c.users?.username ? `@${c.users.username}` : (c.users?.full_name || t('feedPg.anonymousUser'))}</span>
                      <VerifiedBadge tipo={seloDe(c.users?.user_type)} size={13} className="ml-1 -mt-0.5" />{' '}
                      <span className="text-gray-600">{c.body}</span>
                    </p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-[10px] text-gray-400">{timeAgo(c.created_at, t)}</span>
                      {user && c.user_id === user.id && (
                        <button onClick={() => delMut.mutate(c.id)} className="text-[10px] text-gray-400 hover:text-red-400">{t('feedPg.delete')}</button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {(comments || []).length === 0 && (
                <p className="text-[13px] text-gray-400 text-center py-8">{t('feedPg.noComments')}</p>
              )}
            </div>
          )}
        </div>

        {/* Barra de escrever comentário, fixa no rodapé do sheet. */}
        <div className="shrink-0 border-t border-gray-100 px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] bg-white">
          {user ? (
            <form onSubmit={handleSubmit} className="space-y-1.5">
              <div className="flex gap-2">
                <input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={t('feedPg.commentPlaceholder')}
                  maxLength={500}
                  autoFocus
                  className="flex-1 h-10 px-4 rounded-full bg-gray-100 text-[14px] text-gray-800 placeholder-gray-400 outline-none focus:ring-2 focus:ring-brand/30"
                />
                <button
                  type="submit"
                  disabled={!text.trim() || addMut.isPending}
                  className="w-10 h-10 rounded-full bg-brand text-white flex items-center justify-center shrink-0 disabled:opacity-40 active:scale-90 transition-transform"
                >
                  <Send size={15} />
                </button>
              </div>
              {addMut.isError && (
                <p className="text-[11px] text-red-500 px-1">
                  {addMut.error?.message || t('feedPg.sendError')}
                </p>
              )}
            </form>
          ) : (
            <p className="text-[13px] text-gray-400 text-center py-1">{t('feedPg.loginToComment')}</p>
          )}
        </div>
      </div>
    </>,
    document.body,
  )
}

/* ── Review Modal ──────────────────────────────────────── */
function ReviewModal({ place, onClose, user }) {
  const { t } = useTranslation()
  const [rating, setRating]   = useState(0)
  const [comment, setComment] = useState('')
  const qc = useQueryClient()

  const { data: reviews, isLoading } = useQuery({
    queryKey: ['reviews', place.id],
    queryFn:  () => api.getReviews(place.id),
  })

  const addMut = useMutation({
    mutationFn: (body) => api.addReview(place.id, body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['reviews', place.id] }); qc.invalidateQueries({ queryKey: ['establishments'] }); setRating(0); setComment('') },
  })

  const delMut = useMutation({
    mutationFn: (id) => api.deleteReview(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['reviews', place.id] }); qc.invalidateQueries({ queryKey: ['establishments'] }) },
  })

  function handleSubmit(e) {
    e.preventDefault()
    if (rating < 1) return
    addMut.mutate({ rating, comment: comment.trim() || null })
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-md bg-white rounded-t-2xl sm:rounded-2xl max-h-[85vh] overflow-y-auto">
        <div className="sticky top-0 bg-white px-4 pt-4 pb-3 border-b border-gray-100 flex items-center justify-between">
          <h3 className="font-bold text-gray-900 text-[15px]">{place.name}</h3>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-600"><X size={20} /></button>
        </div>

        <div className="p-4 space-y-4">
          {user && (
            <form onSubmit={handleSubmit} className="space-y-3 pb-3 border-b border-gray-100">
              <p className="text-[13px] font-semibold text-gray-700">{t('feedPg.yourReview')}</p>
              <StarRating value={rating} onChange={setRating} size={28} />
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={t('feedPg.commentOptionalPlaceholder')}
                maxLength={500}
                rows={2}
                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-[13px] text-gray-800 placeholder-gray-400 outline-none focus:ring-2 focus:ring-brand/30 resize-none"
              />
              <button
                type="submit"
                disabled={rating < 1 || addMut.isPending}
                className="w-full h-10 rounded-xl bg-brand text-white text-[13px] font-bold disabled:opacity-40 active:scale-[0.98] transition-transform"
              >
                {addMut.isPending ? t('feedPg.sending') : t('feedPg.submitReview')}
              </button>
              {addMut.isError && (
                <p className="text-[11px] text-red-500">
                  {addMut.error?.message || t('feedPg.sendError')}
                </p>
              )}
            </form>
          )}
          {!user && (
            <p className="text-[13px] text-gray-400 text-center py-2">{t('feedPg.loginToReview')}</p>
          )}

          {isLoading ? (
            <div className="flex justify-center py-6">
              <div className="w-5 h-5 border-2 border-brand border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (reviews || []).length > 0 ? (
            <div className="space-y-3">
              <p className="text-[13px] font-semibold text-gray-700">{t('feedPg.reviewsCount', { count: reviews.length })}</p>
              {reviews.map((r) => (
                <div key={r.id} className="flex gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-gray-200 shrink-0 overflow-hidden">
                    {r.users?.profile_photo_url
                      ? <img src={r.users.profile_photo_url} alt="" className="w-full h-full object-cover" />
                      : <div className="w-full h-full flex items-center justify-center text-[11px] font-bold text-gray-500">{(r.users?.full_name || '?')[0]}</div>}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[12px] font-bold text-gray-900">{r.users?.username ? `@${r.users.username}` : (r.users?.full_name || t('feedPg.anonymousUser'))}</span>
                      <VerifiedBadge tipo={seloDe(r.users?.user_type)} size={13} className="-ml-1" />
                      <StarRating value={r.rating} size={11} />
                    </div>
                    {r.comment && <p className="text-[12px] text-gray-600 mt-0.5">{r.comment}</p>}
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-[10px] text-gray-400">{timeAgo(r.created_at, t)}</span>
                      {user && r.user_id === user.id && (
                        <button onClick={() => delMut.mutate(r.id)} className="text-[10px] text-gray-400 hover:text-red-400">{t('feedPg.delete')}</button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[12px] text-gray-400 text-center py-4">{t('feedPg.noReviews')}</p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/* ── feed card (evento / promoção) ─────────────────────── */
// Vídeo do feed estilo reels: autoplay MUDO quando entra na tela (exigência dos
// navegadores para autoplay), pausa ao sair, e um botão 🔈 para ligar/desligar
// o som. O estado de som é compartilhado por todos os vídeos via um "mudo
// global" simples, para não sair som de dois ao mesmo tempo.
let _feedMutedGlobal = true
const _feedMuteListeners = new Set()
function setFeedMuted(v) { _feedMutedGlobal = v; _feedMuteListeners.forEach((fn) => fn(v)) }

function FeedVideo({ src, poster, postId, emCarrossel = false, onFormato, onAbrir, titulo }) {
  const ref = useRef(null)
  useVisualizacao(ref, postId)
  const [muted, setMuted] = useState(_feedMutedGlobal)

  // Sincroniza com o mudo global (quando outro vídeo liga/desliga o som).
  useEffect(() => {
    const fn = (v) => setMuted(v)
    _feedMuteListeners.add(fn)
    return () => { _feedMuteListeners.delete(fn) }
  }, [])

  // O React não grava "muted" como atributo, e sem ele o iPhone não toca o vídeo sozinho.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.muted = muted
    if (muted) el.setAttribute('muted', '')
    else el.removeAttribute('muted')
  }, [muted])

  // Play/pause conforme a visibilidade na tela.
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting && e.intersectionRatio >= 0.6) {
          el.play?.().catch(() => {})
        } else {
          el.pause?.()
        }
      }
    }, { threshold: [0, 0.6, 1] })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  function toggleMute(e) {
    e.stopPropagation()
    const novo = !muted
    setFeedMuted(novo)
    // Ao LIGAR o som, garante que o vídeo esteja tocando.
    if (!novo) ref.current?.play?.().catch(() => {})
  }

  return (
    <>
      <video
        ref={ref}
        // Sem capa, o iPhone mostra uma tela preta até o vídeo tocar.
        // "#t=0.1" faz ele exibir o primeiro quadro no lugar.
        src={poster ? src : `${src}#t=0.1`}
        poster={poster || undefined}
        muted={muted}
        preload="metadata"
        autoPlay={!emCarrossel} loop playsInline
        onLoadedMetadata={(e) => { const r = anotarFormato(src, e.currentTarget); if (r) onFormato?.(r) }}
        className="relative z-10 w-full h-full object-cover bg-black"
      />
      <button
        onClick={toggleMute}
        aria-label={muted ? 'Ativar som' : 'Silenciar'}
        className="absolute bottom-3 right-3 z-30 w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center active:scale-90 transition-transform"
      >
        {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
      </button>
      {/* Em pé, o toque abre a tela cheia. Deitado ou no carrossel, liga o som. */}
      <button type="button" onClick={onAbrir || toggleMute} tabIndex={onAbrir ? undefined : -1} aria-hidden={onAbrir ? undefined : true}
        aria-label={onAbrir ? `Assistir ${titulo} em tela cheia` : undefined} className="absolute inset-0 z-20" />
    </>
  )
}

/** Quantas pessoas assistiram ao vídeo. Aparece a partir da primeira. */
function Visualizacoes({ post, className }) {
  const { t } = useTranslation()
  if (!temVideo(post) || !(post.view_count > 0)) return null
  return <p className={className}>{t('feedPg.views', { count: post.view_count, n: numeroCurto(post.view_count) })}</p>
}

function VideoAberto({ post }) {
  const ref = useRef(null)
  useVisualizacao(ref, post.id, { comControles: true })
  return <video ref={ref} src={post.video_url} poster={post.image_url || undefined} controls autoPlay playsInline className="turiva-premium-full-media" />
}

export function PostCard({ post, liked, onLike, user, isAdmin, canEdit, onEdit, onDelete, compactDesktop = false, onOpenReels }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { grupoDe, bumpSeen } = useLiveStories()
  const [storyOpen, setStoryOpen] = useState(false)
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [expandido, setExpandido] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)
  // Proporção da foto, como no Instagram: entre 4:5 (em pé) e 1,91:1 (deitada).
  // Assim o cartaz aparece inteiro, sem faixas cinzas nem cortes grandes.
  const [proporcao, setProporcao] = useState(post.video_url ? moldura(formatoDe(post.video_url) || 0.8) : 1)
  const [videoDeitado, setVideoDeitado] = useState(formatoDe(post.video_url) >= 1)
  const midias = midiasDoPost(post)
  const carrossel = midias.length > 1
  const [naMidia, setNaMidia] = useState(0)
  const videoDaVez = (m) => <FeedVideo key={m.url} src={m.url} poster={m.poster} postId={post.id} emCarrossel />
  const detailRef = useRef(null)
  useEffect(() => {
    if (detailOpen && detailRef.current && !detailRef.current.open) detailRef.current.showModal()
  }, [detailOpen])
  // Legenda longa fica recolhida (estilo Instagram) com "ver mais".
  const legendaLonga = (post.body || '').length > 120 || (post.body || '').split('\n').length > 3
  const isPromo  = ehPromo(post)
  const legenda  = legendaDoPost(post, t)
  const dateLabel = fmtDate(post.event_date)
  const validLabel = fmtDate(post.valid_until)
  // Autor do post: operador (@username, com fallback no nome) ou Turiva (admin).
  const isOperatorPost = deAgencia(post)
  const authorName = isOperatorPost
    ? (post.author_username ? `@${post.author_username}` : (post.author_name || 'Operador'))
    : 'Turiva'
  // Anel de story do AUTOR do post (Turiva ou o operador que publicou).
  const grupoAutor = grupoDe(post.created_by_user_id)
  const hasUnseen  = grupoAutor?.hasUnseen
  const showRing   = !!grupoAutor
  function openAuthor() {
    if (isOperatorPost) navigate(`/op/${post.created_by_user_id}`)
    else navigate('/turiva')
  }

  const naLoja = !!lojaAtual()
  const fixedDestination = findPlace(post.destination_slug)
  const dynamicUrl=typeof post.destination_url==='string'&&/^https:\/\/conteudo\.turivabrasil\.com\/destinos\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(post.destination_url)?post.destination_url:null
  const destination = fixedDestination?{name:fixedDestination.name,url:linkInterno(placePath(fixedDestination.slug))}:dynamicUrl&&!naLoja&&post.destination_name?{name:post.destination_name,url:dynamicUrl}:null
  // As páginas públicas (conteudo.turivabrasil.com) são do Turiva: na loja de
  // uma agência não abrem, e o compartilhar leva o endereço da própria loja.
  const publicUrl = naLoja ? null : typeof post.public_url === 'string' && /^https:\/\/conteudo\.turivabrasil\.com\/descubra\/publicacao\/[0-9a-f-]{36}$/i.test(post.public_url) ? post.public_url : null
  const shareUrl = naLoja ? `${window.location.origin}${linkInterno('eventos')}#publicacao-${post.id}` : publicUrl
  function share() {
    const parts = [post.title]
    if (isPromo && post.discount_label) parts.push(`🏷️ ${post.discount_label}`)
    if (dateLabel)     parts.push(`🗓️ ${dateLabel}${post.event_time ? ` · ${post.event_time}` : ''}`)
    if (validLabel)    parts.push(t('feedPg.validUntil', { date: validLabel }))
    if (post.location) parts.push(`📍 ${post.location}`)
    const text = parts.join('\n')
    if (navigator.share) navigator.share({ title: post.title, text, ...(shareUrl ? { url: shareUrl } : {}) }).catch(() => {})
    else window.open(`https://wa.me/?text=${encodeURIComponent([text, shareUrl].filter(Boolean).join('\n'))}`, '_blank', 'noopener,noreferrer')
  }

  return (
    <article className="-mx-4 bg-white turiva-feed-post">
      {compactDesktop ? <div className="turiva-premium-post-inner">
        <button type="button" className="turiva-premium-thumb" onClick={() => setDetailOpen(true)} aria-label={post.video_url ? `Assistir ${post.title}` : `Conhecer ${post.title}`}>
          {post.image_url ? <img src={post.image_url} alt="" loading="lazy" /> : post.video_url ? <video key={post.video_url} src={post.video_url} preload="metadata" muted playsInline onLoadedMetadata={e => { const video = e.currentTarget; if (Number.isFinite(video.duration) && video.duration > 0 && video.currentTime === 0) video.currentTime = Math.min(0.5, video.duration / 2) }} /> : <span className="turiva-premium-thumb-fallback"><Globe size={28}/></span>}
          {carrossel ? <IconeCarrossel className="absolute right-2 top-2" /> : post.video_url && <span className="turiva-premium-play"><Play size={18} fill="currentColor"/></span>}
        </button>
        <div className="turiva-premium-post-copy">
          <button className="turiva-premium-post-title" onClick={() => setDetailOpen(true)}>{post.title}</button>
          {post.body && <p className="turiva-premium-excerpt">{post.body}</p>}
          <div className="turiva-premium-actions">
            <button className="turiva-premium-primary" onClick={() => setDetailOpen(true)}>{post.video_url ? <Play size={15}/> : <ArrowRight size={15}/>} {post.video_url ? "Assistir" : "Conhecer"}</button>
            <button onClick={share} aria-label={t("feedPg.share")} title={t("feedPg.share")}><Share2 size={16}/><span className="turiva-premium-share-label">Compartilhar</span></button>
          </div>
        </div>
      </div> : <>

      {/* ── Cabeçalho acima da foto (como no Instagram) ── */}
      <div className="flex items-center gap-2.5 px-4 py-2.5">
        <button
          onClick={() => { if (showRing) setStoryOpen(true); else openAuthor() }}
          aria-label={authorName}
          className={`shrink-0 rounded-full ${showRing ? (hasUnseen ? 'p-[2px] bg-gradient-to-tr from-yellow-400 via-pink-500 to-purple-600' : 'p-[2px] bg-gray-200') : ''} active:scale-95 transition-transform`}
        >
          <div className={`w-9 h-9 rounded-full overflow-hidden bg-white ${showRing ? 'ring-2 ring-white' : 'ring-1 ring-gray-200'}`}>
            <img src={post.author_avatar || (isOperatorPost ? '' : `${import.meta.env.BASE_URL}logo-icon.jpeg`)} alt=""
              className="w-full h-full object-cover" onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} />
          </div>
        </button>
        <button onClick={openAuthor} className="min-w-0 flex-1 text-left active:opacity-80">
          <p className="text-[14px] font-semibold text-gray-900 leading-tight flex items-center gap-1">
            <span className="truncate">{authorName}</span> <VerifiedBadge tipo={isOperatorPost ? 'agencia' : 'admin'} size={14} />
          </p>
          {legenda && <p className="text-[12px] text-gray-500 leading-tight truncate">{legenda}</p>}
        </button>
        {dateLabel && !isPromo && (
          <span className="shrink-0 inline-flex items-center gap-1 bg-orange-50 text-brand text-[11px] font-bold px-2.5 py-1 rounded-full">
            <Calendar size={12} /> {dateLabel}
          </span>
        )}
        {isPromo && post.discount_label && (
          <span className="shrink-0 inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 text-[11px] font-extrabold px-2.5 py-1 rounded-full">
            <BadgePercent size={12} /> {post.discount_label}
          </span>
        )}
      </div>

      {/* ── Mídia de ponta a ponta, na proporção da própria foto ── */}
      <div className="relative w-full overflow-hidden bg-gray-100 turiva-feed-media" style={{ aspectRatio: String(carrossel ? 1 : proporcao) }}>
        {carrossel ? (
          <CarrosselMidias itens={midias} titulo={post.title} atual={naMidia} onAtual={setNaMidia} video={videoDaVez} />
        ) : post.video_url ? (
          <FeedVideo src={post.video_url} poster={post.image_url} postId={post.id} titulo={post.title}
            onFormato={(r) => { setVideoDeitado(r >= 1); setProporcao(moldura(r)) }}
            onAbrir={onOpenReels && !videoDeitado ? () => onOpenReels(post.id) : undefined} />
        ) : post.image_url ? (
          <img src={post.image_url} alt={post.title}
            onLoad={(e) => { const { naturalWidth: w, naturalHeight: h } = e.currentTarget; if (w && h) setProporcao(moldura(w / h)) }}
            className="absolute inset-0 w-full h-full object-cover lg:object-contain" draggable={false} />
        ) : (
          <div className={`absolute inset-0 flex items-center justify-center p-6 ${isPromo ? 'bg-gradient-to-br from-emerald-500 to-teal-400' : 'bg-gradient-to-br from-[#FF6A00] via-[#FF8A3D] to-[#1A4D5F]'}`}>
            <p className="text-white font-extrabold text-2xl text-center leading-tight">{post.title}</p>
          </div>
        )}
      </div>

      {carrossel && <Bolinhas total={midias.length} atual={naMidia} className="pt-2.5" />}

      {/* ── Ações (curtir · comentar · compartilhar) ── */}
      <div className="flex items-center gap-5 px-4 pt-3">
        <button onClick={onLike} className="active:scale-90 transition-transform" aria-label={t('feedPg.like')}>
          <Heart size={24} className={liked ? 'fill-red-500 text-red-500' : 'text-gray-800'} />
        </button>
        <button onClick={() => setCommentsOpen(true)} className="active:scale-90 transition-transform" aria-label={t('feedPg.comment')}>
          <MessageCircle size={23} className="text-gray-800" />
        </button>
        <button onClick={share} className="active:scale-90 transition-transform" aria-label={t('feedPg.share')}>
          <Share2 size={22} className="text-gray-800" />
        </button>
        {canEdit && (
          <div className="ml-auto flex items-center gap-3">
            <button onClick={() => onEdit?.(post)} className="active:scale-90 transition-transform" aria-label={t('feedPg.edit')}>
              <Pencil size={19} className="text-gray-500" />
            </button>
            <button onClick={() => onDelete?.(post)} className="active:scale-90 transition-transform" aria-label={t('feedPg.delete')}>
              <Trash2 size={19} className="text-red-400" />
            </button>
          </div>
        )}
      </div>

      {post.like_count > 0 && (
        <p className="px-4 mt-1.5 text-[13px] font-bold text-gray-900">
          {t('feedPg.likesCount', { count: post.like_count })}
        </p>
      )}
      <Visualizacoes post={post} className="px-4 mt-1 text-[13px] text-gray-500" />

      <div className="px-4 py-3 space-y-1.5">
        <p className="text-[14px] text-gray-900">
          <span className="font-bold">{authorName}</span><VerifiedBadge tipo={isOperatorPost ? 'agencia' : 'admin'} size={13} className="ml-1 -mt-0.5" />{' '}
          {publicUrl ? <a href={publicUrl} className="font-semibold hover:underline">{post.title}</a> : <span className="font-semibold">{post.title}</span>}
        </p>
        {post.body && (
          <div>
            <p className={`text-[13px] text-gray-600 whitespace-pre-line leading-relaxed ${!expandido && legendaLonga ? 'line-clamp-3' : ''}`}>
              {post.body}
            </p>
            {legendaLonga && (
              <button
                onClick={() => setExpandido((v) => !v)}
                className="mt-0.5 text-[12px] font-semibold text-gray-400 active:text-gray-600"
              >
                {expandido ? t('feedPg.showLess', 'ver menos') : t('feedPg.showMore', 'ver mais')}
              </button>
            )}
          </div>
        )}
        {(post.event_time || (validLabel && isPromo) || post.location || destination) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1.5 text-[12px] font-medium">
            {post.event_time && <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-gray-700"><Clock size={12} className="text-brand" />{post.event_time}</span>}
            {validLabel && isPromo && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700"><Calendar size={12} />{t('feedPg.validUntil', { date: validLabel })}</span>}
            {post.location && <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-gray-700"><MapPin size={12} className="text-brand" />{post.location}</span>}
            {destination && <a href={destination.url} className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-1 font-semibold text-brand"><Globe size={12}/>{destination.name} · {trocarMarca('Guia Turiva')}</a>}
          </div>
        )}
        {/* Link "ver comentários" (estilo Instagram) — abre o sheet ao tocar. */}
        {post.comment_count > 0 && (
          <button onClick={() => setCommentsOpen(true)} className="text-[13px] text-gray-400 active:text-gray-600">
            {t('feedPg.viewAllComments', { count: post.comment_count, defaultValue: 'Ver os {{count}} comentários' })}
          </button>
        )}
      </div>

      </>}
      {compactDesktop && detailOpen && createPortal(
        <dialog ref={detailRef} className="turiva-premium-dialog" aria-label={post.title} onClose={() => setDetailOpen(false)} onClick={e => { if(e.target === e.currentTarget) e.currentTarget.close() }}>
          <div className="turiva-premium-dialog-content">
            <div className="flex items-center justify-between gap-3 mb-3">
              <button onClick={openAuthor} className="inline-flex items-center gap-1 text-sm font-semibold text-gray-700">{authorName}<VerifiedBadge tipo={isOperatorPost ? 'agencia' : 'admin'} size={14} /></button>
              <button aria-label="Fechar publicação" onClick={() => detailRef.current?.close()} className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center"><X size={20}/></button>
            </div>
            {carrossel ? <><div className="relative mx-auto aspect-square w-full max-w-[60vh] overflow-hidden rounded-[10px]"><CarrosselMidias itens={midias} titulo={post.title} atual={naMidia} onAtual={setNaMidia} video={videoDaVez} /></div><Bolinhas total={midias.length} atual={naMidia} className="mt-3" /></>
              : post.video_url ? <VideoAberto post={post} /> : post.image_url && <img src={post.image_url} alt={post.title} className="turiva-premium-full-media"/>}
            <h2 className="text-xl font-bold mt-4">{post.title}</h2>
            {post.body && <p className="text-sm text-gray-700 whitespace-pre-line break-words mt-2">{post.body}</p>}
            <Visualizacoes post={post} className="mt-2 text-xs text-gray-500" />
            <div className="flex flex-wrap gap-3 text-xs text-gray-600 mt-3">{dateLabel && <span>{dateLabel}</span>}{post.event_time && <span>{post.event_time}</span>}{validLabel && isPromo && <span>{t('feedPg.validUntil', { date: validLabel })}</span>}{post.discount_label && <span>{post.discount_label}</span>}{post.location && <span>{post.location}</span>}</div>
            {destination && <a href={destination.url} className="block text-brand font-semibold text-sm mt-3">{destination.name} · {trocarMarca('Guia Turiva')}</a>}
            {publicUrl && <a href={publicUrl} className="block text-brand text-sm mt-2">Abrir publicação</a>}
            <div className="flex flex-wrap items-center gap-4 mt-4 border-t pt-3">
              <button onClick={onLike} aria-label={t('feedPg.like')} className="flex items-center gap-1"><Heart size={20} className={liked ? 'fill-red-500 text-red-500' : 'text-gray-700'}/>{post.like_count || 0}</button>
              <button onClick={() => {detailRef.current?.close(); setCommentsOpen(true)}} aria-label={t('feedPg.comment')} className="flex items-center gap-1"><MessageCircle size={20}/>{post.comment_count || 0}</button>
              <button onClick={share} aria-label={t('feedPg.share')}><Share2 size={20}/></button>
              {showRing && <button onClick={() => {detailRef.current?.close(); setStoryOpen(true)}} className="text-sm text-brand">Stories</button>}
              {canEdit && <><button onClick={() => {detailRef.current?.close(); onEdit?.(post)}} aria-label={t('feedPg.edit')}><Pencil size={19}/></button><button onClick={() => {detailRef.current?.close(); onDelete?.(post)}} aria-label={t('feedPg.delete')}><Trash2 size={19}/></button></>}
            </div>
          </div>
        </dialog>, document.body
      )}

      {/* Sheet de comentários — só monta quando aberto. */}
      <CommentsSection postId={post.id} commentCount={post.comment_count || 0} user={user}
        open={commentsOpen} setOpen={setCommentsOpen} />

      {/* Story SOBRE o feed (sem trocar de tela) */}
      {storyOpen && showRing && (
        <LiveStoryOverlay
          stories={grupoAutor?.stories || []}
          avatarUrl={post.author_avatar}
          isAdmin={isAdmin || grupoAutor?.authorId === user?.id}
          onClose={() => setStoryOpen(false)}
          onSeen={bumpSeen}
        />
      )}
    </article>
  )
}

/* ── estabelecimento ───────────────────────────────────── */
function PlaceCard({ place, compact = false, onReview }) {
  const { t } = useTranslation()
  const { region } = useRegion()
  const CATS = getCats(t)
  // Categoria conhecida → rótulo/ícone; personalizada (patrocinado) → o próprio
  // texto com ícone genérico.
  const cat = CATS[place.category] || { label: place.category || '', Icon: MapPin }
  const wa  = waLink(place.whatsapp)
  const ig  = igLink(place.instagram)
  const web = place.website || null
  const km  = place.distance != null ? (place.distance / 1000) : null

  return (
    <div className={`bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden flex flex-col ${compact ? 'w-64 shrink-0' : ''}`}>
      <div className="relative h-36" onClick={onReview} role="button" tabIndex={0}>
        {place.image_url
          ? <img src={place.image_url} alt={place.name} className="w-full h-full object-cover" />
          : <div className="w-full h-full bg-gradient-to-br from-orange-300 to-amber-200 flex items-center justify-center"><cat.Icon size={30} className="text-white/60" /></div>}
        {(place.sponsored || place.is_featured) && (
          <span className="absolute top-2 left-2 inline-flex items-center gap-1 bg-brand text-white text-[10px] font-extrabold px-2 py-0.5 rounded-full shadow">
            <Star size={11} className="fill-white" /> {t('feedPg.sponsored', 'Patrocinado')}
          </span>
        )}
        <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 bg-black/55 text-white text-[10px] font-semibold px-2 py-0.5 rounded-full backdrop-blur-sm">
          <cat.Icon size={11} /> {cat.label}{place.locality ? ` · ${place.locality}` : ''}{km != null ? ` · ${km.toFixed(1)} km` : ''}
        </span>
      </div>

      <div className="p-3.5 flex-1 flex flex-col">
        <div className="flex items-start gap-2">
          <p className="font-bold text-gray-900 text-[14px] leading-tight flex-1">{place.name}</p>
          {place.price_range && <span className="text-[12px] font-bold text-emerald-600 shrink-0">{place.price_range}</span>}
        </div>

        {(place.avg_rating != null || place.review_count > 0) && (
          <button onClick={onReview} className="flex items-center gap-1.5 mt-1.5 group">
            <div className="flex gap-0.5">
              {[1,2,3,4,5].map((s) => (
                <Star key={s} size={11} className={s <= Math.round(place.avg_rating || 0) ? 'fill-amber-400 text-amber-400' : 'text-gray-300'} />
              ))}
            </div>
            <span className="text-[11px] font-semibold text-gray-500 group-hover:text-brand">
              {place.avg_rating} ({place.review_count})
            </span>
          </button>
        )}
        {!place.avg_rating && !place.review_count && place.id && onReview && (
          <button onClick={onReview} className="flex items-center gap-1 mt-1.5 text-[11px] text-gray-400 hover:text-brand">
            <Star size={11} /> {t('feedPg.rate')}
          </button>
        )}

        {place.description && <p className="text-[12px] text-gray-500 mt-1 line-clamp-2">{place.description}</p>}
        {place.price_note && <p className="text-[11px] font-semibold text-emerald-600 mt-1">{place.price_note}</p>}
        <div className="flex-1" />

        <div className="flex items-center gap-2 mt-3">
          {wa && (
            <a href={wa} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
               className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-xl bg-green-500 text-white text-[12px] font-bold active:scale-95 transition-transform">
              <WhatsAppIcon size={14} /> WhatsApp
            </a>
          )}
          <a href={mapLink(place, region)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
             className="w-9 h-9 inline-flex items-center justify-center rounded-xl bg-gray-100 text-gray-600 active:scale-95 transition-transform" aria-label={t('feedPg.map')}>
            <Navigation size={15} />
          </a>
          {ig && (
            <a href={ig} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
               className="w-9 h-9 inline-flex items-center justify-center rounded-xl bg-gray-100 text-pink-500 active:scale-95 transition-transform" aria-label="Instagram">
              <Instagram size={15} />
            </a>
          )}
          {web && (
            <a href={web} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
               className="w-9 h-9 inline-flex items-center justify-center rounded-xl bg-gray-100 text-blue-500 active:scale-95 transition-transform" aria-label={t('feedPg.website')}>
              <Globe size={15} />
            </a>
          )}
        </div>
      </div>
    </div>
  )
}

function EmptyState({ icon: Icon, title, sub }) {
  return (
    <div className="bg-white rounded-2xl shadow-sm p-10 text-center">
      <Icon size={40} className="mx-auto text-gray-300 mb-3" />
      <p className="font-bold text-gray-800">{title}</p>
      <p className="text-[13px] text-gray-400 mt-1">{sub}</p>
    </div>
  )
}

function SectionTitle({ children }) {
  return <h2 className="text-[15px] font-extrabold text-gray-900 px-1">{children}</h2>
}

// PRNG determinístico a partir de uma semente (mulberry32): a MESMA semente dá a
// MESMA ordem. Assim curtir/re-renderizar não bagunça o feed — a ordem só muda
// quando a semente muda (ao reabrir a Descubra ou puxar para atualizar).
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function embaralhar(arr, seed) {
  const rnd = mulberry32(seed || 1)
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
// Ordena o feed no estilo Instagram: publicações NOVAS (criadas depois da última
// vez que o usuário abriu) vêm primeiro, em ordem cronológica; o restante é
// embaralhado pela semente. Resultado: o feed não fica padronizado (a ordem
// alterna a cada atualização), mas um post novo aparece no topo — e depois entra
// no rodízio como os outros.
function ordenarFeed(arr, seed, lastSeen) {
  const sorted = [...arr].sort((x, y) =>
    String(y.created_at || '').localeCompare(String(x.created_at || '')))
  const novos  = sorted.filter((p) => String(p.created_at || '') > lastSeen)
  const vistos = sorted.filter((p) => !(String(p.created_at || '') > lastSeen))
  return [...novos, ...embaralhar(vistos, seed)]
}

/* ── página ────────────────────────────────────────────── */
export default function Feed() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [filter, setFilter]       = useState('tudo')
  const [desktop, setDesktop] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches)
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)')
    const sync = () => setDesktop(media.matches)
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])
  const { data: settings } = useQuery({ queryKey: ['public-settings'], queryFn: () => api.getPublicSettings(), staleTime: 5 * 60_000, enabled: desktop })
  const [reviewPlace, setReviewPlace] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const { user } = useAuth()
  const { userCoords, region, getServiceQuery, manualRegion } = useRegion()
  const cidade = nomeDaCidade(region)
  const guiaLocal = guiaDaCidade(region)
  const featureImage = imagemBannerRegional(region, settings?.home_banner_image_url, null)
  const qc = useQueryClient()
  const FILTERS = useMemo(() => getFilters(t), [t])
  const cats = useMemo(() => getCats(t), [t])
  const [searchFocus, setSearchFocus] = useState(false)
  const [buscaAberta, setBuscaAberta] = useState(false)   // lupa do topo abre/fecha o buscador
  // No celular a lupa fica no topo da Descubra (ao lado do título), fora deste
  // componente: ela avisa por um evento para abrir/fechar a busca.
  useEffect(() => {
    const alternar = () => setBuscaAberta((v) => { if (v) { setSearchQuery(''); setSearchFocus(false) } return !v })
    window.addEventListener('turiva:busca-descubra', alternar)
    return () => window.removeEventListener('turiva:busca-descubra', alternar)
  }, [])

  // Ordem do feed estilo Instagram: embaralha a cada abertura/atualização, mas
  // mantém o que é novo no topo. `feedSeed` troca no mount (reabrir a Descubra) e
  // a cada "puxar para atualizar" (evento do PullToRefresh, no Layout). NÃO muda
  // ao curtir — por isso o post não pula de lugar quando você toca no coração.
  const [feedSeed, setFeedSeed] = useState(() => (Math.random() * 2 ** 32) >>> 0)
  const [feedLastSeen] = useState(() => {
    // Sem histórico (1ª visita): usa "agora" — assim tudo já entra no rodízio em
    // vez de virar "tudo novo" (que deixaria o feed cronológico, sem embaralhar).
    // Só publicações criadas DEPOIS de uma visita anterior contam como novas.
    try { return localStorage.getItem('feed_seen_ts') || new Date().toISOString() }
    catch { return new Date().toISOString() }
  })
  useEffect(() => {
    const onRefresh = () => setFeedSeed((Math.random() * 2 ** 32) >>> 0)
    window.addEventListener('app:pull-refresh', onRefresh)
    return () => window.removeEventListener('app:pull-refresh', onRefresh)
  }, [])

  // Publicação no feed: compositor/editor. undefined = fechado, null = nova
  // publicação, objeto = editar aquele post. Admin E operador podem publicar
  // (o backend aceita operador em POST /feed e a baixa é por dono).
  const isAdmin = user?.user_type === 'admin'
  const isOperator = user?.user_type === 'operator'
  const isCreator = isAdmin || isOperator
  const [composerPost, setComposerPost] = useState(undefined)

  // Abre o compositor quando chega da barra inferior (botão central Publicar).
  const [searchParams, setSearchParams] = useSearchParams()
  useEffect(() => {
    if (searchParams.get('novo') === '1' && isCreator) {
      setComposerPost(null)
      const next = new URLSearchParams(searchParams); next.delete('novo')
      setSearchParams(next, { replace: true })
    }
  }, [searchParams, isCreator]) // eslint-disable-line react-hooks/exhaustive-deps
  async function handleDeletePost(post) {
    if (!confirm(t('feedPg.confirmDelete', { title: post.title }))) return
    try { await api.deletePost(post.id) } catch (err) { alert(err?.message || t('feedPg.deleteError')); return }
    qc.invalidateQueries({ queryKey: ['feed'] })
  }

  const center = centroDaDescoberta(region, userCoords, manualRegion)

  const { data: feedData,   isLoading: loadingFeed }   = useQuery({ queryKey: ['feed'],           queryFn: () => api.getFeed() })
  // Patrocinados: estabelecimentos do NOSSO banco marcados como "Destaque" no
  // admin. Entram fixos no topo do carrossel da categoria, com a tag
  // "Patrocinado"; o resto do carrossel vem do Google.
  const { data: sponsoredData } = useQuery({
    queryKey: ['establishments-sponsored', region?.id],
    queryFn:  () => api.getEstablishments(getServiceQuery()),
    staleTime: 5 * 60_000,
  })
  const { data: nearbyData, isLoading: loadingNearby } = useQuery({
    queryKey:  ['nearby', region?.id, center?.lat.toFixed(3), center?.lon.toFixed(3)],
    queryFn:   () => api.getNearbyPlaces({ lat: center.lat, lon: center.lon }),
    enabled: Boolean(center),
    staleTime: 30 * 60 * 1000,
  })

  const { data: myLikes } = useQuery({
    queryKey: ['my-likes'],
    queryFn:  () => api.getMyLikes(),
    enabled:  !!user,
  })
  const likedSet = useMemo(() => new Set(myLikes || []), [myLikes])

  const likeMut = useMutation({
    mutationFn: (postId) => api.likePost(postId),
    onMutate: async (postId) => {
      await qc.cancelQueries({ queryKey: ['feed'] })
      await qc.cancelQueries({ queryKey: ['my-likes'] })
      const prevFeed = qc.getQueryData(['feed'])
      const prevLikes = qc.getQueryData(['my-likes'])
      const wasLiked = likedSet.has(postId)
      qc.setQueryData(['my-likes'], (old) => wasLiked ? (old || []).filter((id) => id !== postId) : [...(old || []), postId])
      qc.setQueryData(['feed'], (old) => (old || []).map((p) => p.id === postId ? { ...p, like_count: (p.like_count || 0) + (wasLiked ? -1 : 1) } : p))
      return { prevFeed, prevLikes }
    },
    onError: (_err, _postId, ctx) => {
      if (ctx?.prevFeed) qc.setQueryData(['feed'], ctx.prevFeed)
      if (ctx?.prevLikes) qc.setQueryData(['my-likes'], ctx.prevLikes)
    },
    onSettled: () => { qc.invalidateQueries({ queryKey: ['feed'] }); qc.invalidateQueries({ queryKey: ['my-likes'] }) },
  })

  const handleLike = useCallback((postId) => {
    if (!user) return
    likeMut.mutate(postId)
  }, [user, likeMut])

  const allPostsRaw = Array.isArray(feedData) ? feedData : (feedData?.data || [])
  // Reordena estilo Instagram: novos no topo, resto embaralhado pela semente.
  const allPosts = useMemo(
    () => ordenarFeed(allPostsRaw, feedSeed, feedLastSeen),
    [allPostsRaw, feedSeed, feedLastSeen])
  // Marca como "visto" até a publicação mais recente — na próxima abertura, o que
  // hoje é novo já entra no rodízio em vez de ficar preso no topo.
  useEffect(() => {
    if (!allPostsRaw.length) return
    const maxTs = allPostsRaw.reduce(
      (m, p) => (String(p.created_at || '') > m ? String(p.created_at || '') : m), '')
    if (maxTs) { try { localStorage.setItem('feed_seen_ts', maxTs) } catch { /* storage bloqueado */ } }
  }, [allPostsRaw])
  // Diretório ao vivo via /nearby (Geoapify/OpenStreetMap — gratuito): sem lista
  // curada do banco, para não misturar duas fontes e evitar duplicidade.
  const googlePlaces = nearbyData?.results || []
  // Patrocinados (banco, is_featured) primeiro; o diretório preenche o resto,
  // sem repetir um lugar que já é patrocinado (dedupe por nome).
  const sponsored = useMemo(
    () => (sponsoredData || []).filter((p) => p.is_featured).map((p) => ({ ...p, sponsored: true })),
    [sponsoredData])
  const allPlaces = useMemo(() => {
    const nomes = new Set(sponsored.map((p) => (p.name || '').toLowerCase().trim()))
    const resto = googlePlaces.filter((g) => !nomes.has((g.name || '').toLowerCase().trim()))
    return [...sponsored, ...resto]
  }, [sponsored, googlePlaces])
  const usingNearby = (!!nearbyData?.enabled && googlePlaces.length > 0) || sponsored.length > 0

  // Categorias personalizadas: as que vêm dos patrocinados e não estão nas 9
  // fixas. Ganham carrossel e chip próprios (só patrocinados, sem Google).
  const customCats = useMemo(() => {
    const s = new Set()
    for (const p of sponsored) if (p.category && !CATEGORY_IDS.includes(p.category)) s.add(p.category)
    return [...s]
  }, [sponsored])
  const allCatIds = useMemo(() => [...CATEGORY_IDS, ...customCats], [customCats])
  const catInfo = (id) => cats[id] || { label: id, Icon: MapPin }
  const filtersAll = useMemo(
    () => [...FILTERS, ...customCats.map((id) => ({ id, label: id, Icon: MapPin }))],
    [FILTERS, customCats])

  // Filtro de busca em memória — bate em title/name/location/locality/address.
  const q = searchQuery.trim().toLowerCase()
  const matches = (s) => !q || String(s || '').toLowerCase().includes(q)
  const posts  = !q ? allPosts  : allPosts.filter((p) => matches(p.title) || matches(p.location) || matches(p.body))
  const places = !q ? allPlaces : allPlaces.filter((p) => matches(p.name) || matches(p.locality) || matches(p.address))

  const loadingPlacesAll = loadingNearby

  // Sugestões de autocomplete: nomes de lugares (com o ícone da categoria) e
  // títulos de eventos que casam com o que está sendo digitado.
  const suggestions = useMemo(() => {
    const term = searchQuery.trim().toLowerCase()
    if (term.length < 2) return []
    const out = []; const seen = new Set()
    const add = (label, Icon) => {
      const k = (label || '').toLowerCase()
      if (!label || seen.has(k)) return
      seen.add(k); out.push({ label, Icon })
    }
    for (const p of allPlaces) {
      if (out.length >= 8) break
      if ((p.name || '').toLowerCase().includes(term)) add(p.name, cats[p.category]?.Icon || MapPin)
    }
    for (const p of allPosts) {
      if (out.length >= 8) break
      if ((p.title || '').toLowerCase().includes(term)) add(p.title, CalendarDays)
    }
    return out
  }, [searchQuery, allPlaces, allPosts, cats])

  const events   = posts.filter(ehEvento)
  const promos   = posts.filter(ehPromo)

  const Loader = (
    <div className="h-40 flex items-center justify-center">
      <div className="w-6 h-6 border-2 border-brand border-t-transparent rounded-full animate-spin" />
    </div>
  )

  const [reelsInicio, setReelsInicio] = useState(null)   // id do vídeo tocado (abre os Reels)
  const renderPost = (p) => (
    <PostCard key={p.id} post={p} compactDesktop={desktop} liked={likedSet.has(p.id)} onLike={() => handleLike(p.id)} user={user}
      isAdmin={isAdmin}
      canEdit={isAdmin || (isOperator && p.created_by_user_id === user?.id)}
      onEdit={(post) => setComposerPost(post)} onDelete={handleDeletePost}
      onOpenReels={!desktop ? setReelsInicio : undefined} />
  )
  // Avaliação interna só vale para estabelecimento do NOSSO banco (id uuid).
  // Item vindo do Google (id "g:..." / "geo:...") mostra a nota do próprio
  // Google e não abre o formulário de avaliação — não há onde gravar.
  const ehDoBanco = (p) => p.id && !String(p.id).includes(':')
  const renderPlace = (p) => (
    <PlaceCard key={p.id} place={p} onReview={ehDoBanco(p) ? () => setReviewPlace(p) : undefined} />
  )
  const renderPlaceCompact = (p) => (
    <PlaceCard key={p.id} place={p} compact onReview={ehDoBanco(p) ? () => setReviewPlace(p) : undefined} />
  )

  let content
  if (filter === 'eventos') {
    content = loadingFeed ? Loader
      : events.length ? <div className="space-y-1.5 turiva-feed-post-grid">{events.map(renderPost)}</div>
      : <EmptyState icon={CalendarDays} title={t('feedPg.emptyEvents.title')} sub={t('feedPg.emptyEvents.sub')} />
  } else if (filter === 'promocoes') {
    content = loadingFeed ? Loader
      : promos.length ? <div className="space-y-1.5 turiva-feed-post-grid">{promos.map(renderPost)}</div>
      : <EmptyState icon={BadgePercent} title={t('feedPg.emptyPromos.title')} sub={t('feedPg.emptyPromos.sub')} />
  } else if (allCatIds.includes(filter)) {
    const list = places.filter((p) => p.category === filter)
    // Categoria selecionada: carrossel de DUAS linhas que rola na horizontal
    // (grid-rows-2 + grid-flow-col), em vez de uma grade vertical comprida.
    content = (loadingPlacesAll && !list.length) ? Loader
      : list.length ? (
          <div className="grid grid-rows-2 grid-flow-col auto-cols-[46%] gap-3 overflow-x-auto -mx-4 px-4 pb-2 scrollbar-hide snap-x turiva-feed-place-grid">
            {/* h-full + [&>div]:h-full: a célula estica na grade e o card preenche
                a célula, então os botões ficam alinhados entre todos. */}
            {list.map((p) => <div key={p.id} className="snap-start h-full [&>div]:h-full">{renderPlace(p)}</div>)}
          </div>
        )
      : <EmptyState icon={CAT_ICONS[filter] || MapPin} title={t('feedPg.emptyCategory.title')} sub={t('feedPg.emptyCategory.sub')} />
  } else {
    const blocks = []
    // Carrossel de uma categoria (tag em cima + prévia horizontal).
    const renderCatSection = ({ catId, list }) => {
      const c = catInfo(catId)
      return (
        <section key={catId} className="space-y-2 turiva-feed-category">
          <div className="flex items-center justify-between px-1">
            <SectionTitle>
              <span className="inline-flex items-center gap-1.5">
                <c.Icon size={16} className="text-brand" /> {c.label}
              </span>
            </SectionTitle>
            {list.length > 6 && (
              <button onClick={() => setFilter(catId)} className="text-[12px] font-bold text-brand active:scale-95">
                {t('feedPg.seeAll', 'Ver todos')}
              </button>
            )}
          </div>
          <div className="flex gap-3 overflow-x-auto -mx-4 px-4 pb-1 scrollbar-hide">
            {list.slice(0, 10).map(renderPlaceCompact)}
          </div>
        </section>
      )
    }
    // Categorias com conteúdo, embaralhadas p/ o feed não ficar padronizado
    // (mesma ordem no dia, muda a cada dia).
    const catSections = []
    for (const catId of allCatIds) {
      const list = places.filter((p) => p.category === catId)
      if (list.length) catSections.push({ catId, list })
    }
    const daySeed = Math.floor(Date.now() / 86400000)
    const shuffledCats = shuffleStable(catSections, daySeed)

    // Intercala publicações e carrosséis: alguns posts, um carrossel, mais
    // posts, outro carrossel… em vez de todos os posts e depois todos os
    // carrosséis. Assim a rolagem vai alternando e não fica monótona.
    const postEls = posts.map(renderPost)
    const CHUNK = 2
    let ci = 0
    for (let i = 0; i < postEls.length; i += CHUNK) {
      blocks.push(
        <section key={`posts-${i}`} className="space-y-1.5">
          <div className="space-y-1.5 turiva-feed-post-grid">
            {postEls.slice(i, i + CHUNK)}
          </div>
        </section>
      )
      if (ci < shuffledCats.length) blocks.push(renderCatSection(shuffledCats[ci++]))
    }
    // Carrosséis que sobraram (mais categorias que grupos de posts) vão ao fim.
    for (; ci < shuffledCats.length; ci++) blocks.push(renderCatSection(shuffledCats[ci]))

    content = blocks.length ? blocks
      : (loadingFeed || loadingPlacesAll) ? Loader
      : <EmptyState icon={Sparkles} title={t('feedPg.emptyAll.title')} sub={t('feedPg.emptyAll.sub')} />
  }

  return (
    // `turiva-tours-visual2026 t2026-feed`: visual novo da Lojinha, só no celular
    // (as regras ficam num @media; o PC continua como estava).
    <div className="min-h-full pb-4 lg:pb-10 bg-white turiva-tours-visual2026 t2026-feed turiva-feed-desktop">
      {desktop && <header className="t2026-feed-header bg-white px-4 pt-5 pb-3 sticky top-0 lg:top-[57px] z-30 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        <div className="max-w-2xl mx-auto">
          <div className="relative flex items-center justify-center min-h-[32px] turiva-feed-title-row">
            {/* Descubra é uma aba do menu (turista e operador) — sem seta de voltar. */}
            <div className="turiva-feed-heading"><h1 className="font-giro font-semibold text-[22px] text-gray-900 tracking-wide">{t('feedPg.title')}</h1><p className="hidden lg:block text-sm text-gray-600 mt-1">{t('feedPg.subtitle', { region: cidade || t('homePg.genericPlace') })}</p></div>
            {/* Lupa no topo: abre/fecha o buscador para economizar espaço. */}
            <button
              onClick={() => {
                if (buscaAberta) { setSearchQuery(''); setSearchFocus(false) }
                setBuscaAberta((v) => !v)
              }}
              className={`absolute right-0 w-8 h-8 rounded-full flex items-center justify-center active:scale-95 transition-transform ${buscaAberta ? 'bg-brand/10 text-brand' : 'bg-gray-50 text-gray-700'}`}
              aria-label={t('feedPg.searchPlaceholder')}
              aria-expanded={buscaAberta}
            >
              <Search size={19} />
            </button>
          </div>
        </div>
      </header>}

      {/* No celular o atalho repetia a aba "Guia e destinos" logo acima: fica só no PC. */}
      <div className="hidden lg:block max-w-2xl mx-auto px-4 pt-3 turiva-feed-guide"><Link to="/eventos/?aba=guia" className="flex items-center gap-3 rounded-2xl border border-orange-100 bg-gradient-to-r from-orange-50 to-amber-50 px-3 py-2.5 text-gray-800 lg:block lg:p-3"><span className="grid place-items-center h-9 w-9 rounded-xl bg-white text-brand shadow-sm shrink-0 lg:hidden"><BookOpen size={18}/></span><span className="min-w-0 flex-1"><span className="flex items-center gap-2 font-bold text-sm"><Globe size={17} className="text-brand hidden lg:inline"/> {trocarMarca('Guia Turiva')}</span><span className="block text-xs text-gray-600 truncate lg:whitespace-normal lg:mt-1">{guiaLocal ? t('homePg.guideOf',{place:cidade}) : t('feedPg.guideOtherDestinations')}</span></span><ChevronRight size={18} className="text-brand shrink-0 lg:hidden"/><span className="hidden lg:block mt-2 text-xs font-bold text-brand">Conhecer o guia →</span></Link></div>
      {/* ── Stories 24h (perfis) no topo, estilo Instagram ───────────────── */}
      <LiveStoriesRow className={`t2026-stories lg:max-w-2xl lg:mx-auto ${desktop ? '': '!mt-2'}`} />
      {desktop && <section className="turiva-premium-hero">
        {featureImage && <img src={featureImage} alt="" className="turiva-premium-hero-image"/>}
        <div className="turiva-premium-hero-copy"><span className="turiva-premium-eyebrow">Em destaque</span><h2>{cidade ? t('feedPg.tripStartsHere',{place:cidade}) : t('homePg.discoverDefault')}</h2><p>Descubra o que fazer e planeje cada momento da sua viagem.</p><Link to={guiaLocal ? '/eventos/?aba=guia' : '/passeios'}>Planejar minha viagem <ArrowRight size={17}/></Link></div>
      </section>}

      {/* ── Buscador — escondido por padrão; a lupa do topo mostra/esconde ─── */}
      {buscaAberta && (
        <div className="max-w-2xl mx-auto px-4 pt-3 lg:pt-3 max-lg:pt-1">
          <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search size={19} className="absolute left-4 max-lg:left-3.5 max-lg:text-gray-500 max-lg:w-[17px] top-1/2 -translate-y-1/2 text-brand" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => setSearchFocus(true)}
              onBlur={() => setTimeout(() => setSearchFocus(false), 150)}
              placeholder={t('feedPg.searchPlaceholder')}
              className="w-full h-12 pl-12 pr-11 rounded-2xl bg-white border border-gray-200 shadow-sm text-[14px] text-gray-800 placeholder-gray-400 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 transition max-lg:h-10 max-lg:pl-10 max-lg:rounded-xl max-lg:bg-gray-100 max-lg:border-transparent max-lg:shadow-none max-lg:focus:ring-0 max-lg:focus:border-transparent"
            />

            {/* Sugestões enquanto digita — toca e preenche a busca. */}
            {searchFocus && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 bg-white rounded-2xl border border-gray-100 shadow-lg overflow-hidden">
                {suggestions.map((s, i) => (
                  <button
                    key={i}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => { setSearchQuery(s.label); setSearchFocus(false) }}
                    className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left active:bg-gray-50 border-b border-gray-50 last:border-0"
                  >
                    <s.Icon size={15} className="text-brand shrink-0" />
                    <span className="text-[13.5px] text-gray-800 truncate">{s.label}</span>
                  </button>
                ))}
              </div>
            )}
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 active:scale-90 transition-transform"
                aria-label={t('feedPg.clearSearch')}
              >
                <X size={14} />
              </button>
            )}
          </div>
          {!desktop && <button type="button" onClick={() => { setSearchQuery(''); setSearchFocus(false); setBuscaAberta(false) }} className="shrink-0 text-[14px] font-semibold text-gray-900">Cancelar</button>}
          </div>
          <p className="text-[12px] text-gray-400 text-center mt-2 max-lg:hidden">{t('feedPg.subtitle', { region: cidade || t('homePg.genericPlace') })}</p>
          {searchQuery.trim()&&<Link to="/eventos/?aba=guia" state={{guideQuery:searchQuery.trim().slice(0,200)}} className="block rounded-xl bg-orange-50 p-3 text-brand font-bold text-sm mt-2">Pesquisar também no {trocarMarca('Guia Turiva')} →</Link>}
        </div>
      )}

      {/* ── Filtros (cards) — abaixo do buscador ───────────────────────────── */}
      {/* Sem faixa branca: sobre o fundo de areia ela virava uma listra no meio
          da tela. As pastilhas ficam soltas, como na home. */}
      {desktop ? (
      <div className="t2026-feed-chips mt-3">
        <div className="max-w-2xl mx-auto px-4 py-2.5">
          <div className="flex gap-2 overflow-x-auto pb-0.5 scrollbar-hide turiva-feed-filters">
            {!desktop && <button type="button" onClick={() => {
              if (buscaAberta) { setSearchQuery(''); setSearchFocus(false) }
              setBuscaAberta(v => !v)
            }} className={`shrink-0 inline-flex items-center justify-center rounded-full ${buscaAberta ? 'bg-brand text-white' : 'bg-white text-gray-600'}`} aria-label={t('feedPg.searchPlaceholder')} aria-expanded={buscaAberta}><Search size={17}/></button>}
            {desktop ? <>
              <button onClick={() => setFilter('tudo')} aria-pressed={filter === 'tudo'} className={filter === 'tudo' ? 'bg-brand text-white' : 'bg-white text-gray-700'}>Tudo</button>
              {telasDaqui()?.includes('passeios') !== false && <Link to="/passeios"><Compass size={16}/> Passeios</Link>}
              <Link to="/eventos/?aba=guia"><BookOpen size={16}/> Dicas</Link>
              <button onClick={() => setFilter('eventos')} aria-pressed={filter === 'eventos'} className={filter === 'eventos' ? 'bg-brand text-white' : 'bg-white text-gray-700'}><CalendarDays size={16}/> Eventos</button>
              <label className="turiva-premium-more"><span className="sr-only">Mais categorias</span><select aria-label="Mais categorias" value={['tudo','eventos'].includes(filter) ? '' : filter} onChange={e => setFilter(e.target.value || 'tudo')}><option value="">Mais categorias</option>{filtersAll.filter(x => !['tudo','eventos'].includes(x.id)).map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select><ChevronDown size={15}/></label>
            </> : filtersAll.map(({ id, label, Icon }) => {
              const active = filter === id
              return (
                <button
                  key={id}
                  onClick={() => setFilter(id)}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition-colors ${
                    active ? 'bg-brand text-white' : 'bg-white border border-gray-200/80 text-gray-600 active:bg-gray-50'
                  }`}
                >
                  <Icon size={13} /> {label}
                </button>
              )
            })}
          </div>
        </div>
      </div>
      ) : (
        /* Celular (19/12/2026): categorias em ícones coloridos com o nome
           embaixo. A busca abre pela lupa no topo da Descubra. */
        <div className="max-w-2xl mx-auto pt-1">
          <div className="flex gap-1 overflow-x-auto px-3 pt-3 pb-2 scrollbar-hide" role="tablist" aria-label="Categorias">
            {filtersAll.map(({ id, label, Icon }) => {
              const active = filter === id
              const cor = COR_CATEGORIA[id] || COR_CATEGORIA.outra
              return (
                <button key={id} type="button" role="tab" aria-selected={active} onClick={() => setFilter(id)}
                  className="flex w-[70px] shrink-0 flex-col items-center gap-1.5 rounded-xl py-1 active:scale-95 transition-transform">
                  <span className={`flex h-[52px] w-[52px] items-center justify-center rounded-2xl transition-colors ${active ? cor.ativo + ' text-white shadow-md' : cor.fundo}`}>
                    <Icon size={22} strokeWidth={2} />
                  </span>
                  <span className={`line-clamp-2 text-center text-[11px] leading-tight ${active ? 'font-bold text-gray-900' : 'font-medium text-gray-600'}`}>{label}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      <main className="t2026-feed-main max-w-2xl mx-auto px-4 pt-4 space-y-6">
        <>
          {content}
          {usingNearby && (
            <p className="text-center text-[10px] text-gray-300 pt-2 pb-1">
              {t('feedPg.mapAttribution')}
            </p>
          )}
        </>
      </main>

      {reelsInicio && <ReelsViewer posts={posts} startId={reelsInicio} onClose={() => setReelsInicio(null)} user={user} />}

      {reviewPlace && (
        <ReviewModal place={reviewPlace} onClose={() => setReviewPlace(null)} user={user} />
      )}

      {composerPost !== undefined && (
        <FeedPublisher
          post={composerPost}
          onClose={() => setComposerPost(undefined)}
          onSaved={() => qc.invalidateQueries({ queryKey: ['feed'] })}
        />
      )}
    </div>
  )
}

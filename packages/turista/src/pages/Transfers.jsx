import { useTaxaJeriAdmin, terceiraAba } from '../lib/taxaJeriFeature'
import { Ticket as TaxaTicket } from 'lucide-react'
import { aceitaCotacao, logoDaMarca, nomeDaMarca } from '../lib/lojaAberta'
import { conferirCotacaoIdaVolta } from '../lib/cotacaoIdaVolta'
import OpcoesCotacaoTranslado, { useOpcoesCotacaoTranslado, VoltaCotacaoTranslado } from '../components/OpcoesCotacaoTranslado'
import { useState, useRef, useMemo, useEffect, useCallback } from 'react'
import { useTelaPc } from '../lib/telaPc'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useQuery }    from '@tanstack/react-query'
import { useNavigate, useLocation } from 'react-router-dom'
import { useAuth }     from '../contexts/AuthContext'
import { useRegion }   from '../contexts/RegionContext'
import { useCart }     from '../contexts/CartContext'
import { useFavorites } from '../contexts/FavoritesContext'
import { draftFromRoute } from '../lib/cartDraft'
import { useSheetSwipe } from '../lib/useSheetSwipe'
import { horasDeAntecedencia, primeiroReservavel, HORAS_PADRAO_TRANSFER } from '../lib/antecedencia'
import { highSeasonMonthSet } from '../lib/season'
import DateSheet from '../components/DateSheet'
import { api }         from '../lib/api'
import { somenteTransporte, capacidadeDaCombinacao } from '../lib/transporte'
import { getPlaceSuggestions, getPlaceDetails } from '../lib/geoServices'
import { filtrarPontos, normalizarLugar, pontosDaRegiao } from '../lib/pontosTuristicos'
import { useLocaisProximos } from '../lib/locaisProximos'
import { ehSobCotacao } from '../lib/sobCotacao'
import CodigoIndicacao from '../components/CodigoIndicacao'
import TransfersDesktop from './TransfersDesktop'
import FilterChip from '../components/tours/FilterChip'
import NadaProntoNaCidade from '../components/NadaProntoNaCidade'
import './ToursVisual2026.css'
import NotificationBell from '../components/NotificationBell'
import HeaderLanguagePicker from '../components/HeaderLanguagePicker'
import {
  MapPin, Calendar, Clock, Users, ChevronDown,
  Minus, Plus, Car, X, Check, Info, Zap, Send, CheckCircle2, Route, Loader2, Search,
  Plane, Compass, ShoppingCart, Heart, ParkingSquare, LocateFixed, ChevronRight,
} from 'lucide-react'
import SeloDaLoja from '../components/SeloDaLoja'
import {
  format, startOfDay, startOfMonth, endOfMonth, eachDayOfInterval,
  isSameDay, isBefore, addMonths, subMonths, getDay, isToday, addDays,
} from 'date-fns'
import { ptBR } from 'date-fns/locale'

/* ── Place Autocomplete (shared mobile / desktop / cart) ───── */
function usePlaceSuggestions(query, center) {
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(false)
  const lat = center?.lat, lon = center?.lon
  useEffect(() => {
    setResults([])
    if (!query || query.trim().length < 2) { setLoading(false); return }
    const controller = new AbortController()
    setLoading(true)
    const timer = setTimeout(async () => {
      try {
        const list = await getPlaceSuggestions(query, { lat, lon }, controller.signal)
        if (!controller.signal.aborted) setResults((list || []).map(p => ({
          id: String(p.place_id), label: p.main_text || p.display_name.split(',')[0],
          sublabel: p.secondary_text || '', full: p.display_name,
          lat: p.lat != null ? Number(p.lat) : null, lon: p.lon != null ? Number(p.lon) : null,
          _source: p._source,
        })))
      } catch {}
      if (!controller.signal.aborted) setLoading(false)
    }, 350)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query, lat, lon])
  return { results, loading }
}

// Coordenadas/endereço de um place_id do Google (SDK no navegador).
async function resolvePlaceDetails(placeId) {
  try {
    const det = await getPlaceDetails(placeId)
    if (!det) return null
    return { lat: parseFloat(det.lat), lon: parseFloat(det.lon), address: det.address || det.name || null }
  } catch { return null }
}

// `sugestoes` (opcional): atalhos que aparecem ao TOCAR no campo, antes da busca
// externa e sem repetir nomes dela. Campo vazio mostra a lista; digitando, filtra.
//   { tipo: 'pontos',   itens: ['Pedra Furada', …] }  → pontos turísticos, só o
//     nome (lib/pontosTuristicos — sem coordenada inventada)
//   { tipo: 'proximos', itens, carregando }            → lugares perto da
//     localização escolhida (lib/locaisProximos), com a coordenada real
// Não vai nos campos de embarque do carrinho/translado (pousada/endereço).
const TIPOS_SUGESTAO = {
  pontos:   { titulo: ['transfersPg.touristSpots', 'Pontos turísticos'], Icone: Compass,     max: Infinity },
  proximos: { titulo: ['transfersPg.nearbyPlaces', 'Lugares próximos'],  Icone: LocateFixed, max: 15 },
}

export function PlaceInput({ value, onChange, onPick, placeholder, dotClass, sugestoes }) {
  const { t } = useTranslation()
  const [open, setOpen]  = useState(false)
  const wrapRef          = useRef(null)
  const pickSeqRef       = useRef(0)
  const { region, userCoords, manualRegion } = useRegion()
  const regionCenter = region?.center_latitude != null && region?.center_longitude != null
    ? { lat: region.center_latitude, lon: region.center_longitude } : null
  const center = manualRegion ? regionCenter : (userCoords || regionCenter)
  const { results, loading } = usePlaceSuggestions(open ? value : '', center)
  useEffect(() => () => { pickSeqRef.current++ }, [])
  const tipo      = TIPOS_SUGESTAO[sugestoes?.tipo] || null
  const itens     = (sugestoes?.itens || []).map((s) => (typeof s === 'string' ? { id: s, label: s } : s))
  const destaques = open && tipo
    ? filtrarPontos(itens, value, (s) => `${s.label} ${s.sublabel || ''}`).slice(0, tipo.max)
    : []
  const carregandoSugestoes = !!(open && tipo && sugestoes?.carregando && !value && !destaques.length)
  const jaDestacados = new Set(destaques.map((s) => normalizarLugar(s.label)))
  const externos     = jaDestacados.size ? results.filter((r) => !jaDestacados.has(normalizarLugar(r.label))) : results

  useEffect(() => {
    function handleClick(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  async function handlePick(r) {
    const seq = ++pickSeqRef.current
    onChange(r.label)
    onPick?.(null)
    setOpen(false)
    if (!onPick) return
    // Para resultados do Google, busca lat/lon via Places Details.
    // A cidade do fallback é um centro administrativo, não um endereço de embarque.
    let lat = r._source === 'municipios' ? null : r.lat, lon = r._source === 'municipios' ? null : r.lon, address = r.full
    if (r._source === 'google' && r.id) {
      const det = await resolvePlaceDetails(r.id)
      if (det) { lat = det.lat; lon = det.lon; address = det.address || r.full }
    }
    if (seq !== pickSeqRef.current) return
    onPick({ place_id: r._source === 'google' ? r.id : null, label: r.label, address, lat, lon })
  }

  // Atalho escolhido: ponto turístico vai só com o nome; lugar próximo leva a
  // coordenada real do diretório (vira o pin de embarque).
  function pickDestaque(s) {
    pickSeqRef.current++
    onChange(s.label)
    setOpen(false)
    onPick?.({ place_id: null, label: s.label, address: s.address || s.label, lat: s.lat ?? null, lon: s.lon ?? null })
  }

  return (
    <div ref={wrapRef} className="relative">
      <div className="flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2.5">
        <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotClass}`} />
        <input
          type="text"
          value={value}
          onChange={e => { pickSeqRef.current++; onChange(e.target.value); onPick?.(null); setOpen(true) }}
          onFocus={() => setOpen(true)}
          placeholder={placeholder}
          className="min-w-0 flex-1 text-[16px] text-gray-800 bg-transparent outline-none placeholder-gray-400 lg:text-[13px]"
        />
        {loading
          ? <Loader2 size={13} className="animate-spin text-gray-400 shrink-0" />
          : value
            ? <button type="button" onClick={() => { pickSeqRef.current++; onChange(''); onPick?.(null); setOpen(false) }} className="shrink-0">
                <X size={13} className="text-gray-400" />
              </button>
            : <Search size={13} className="text-gray-400 shrink-0" />}
      </div>

      {open && (destaques.length > 0 || externos.length > 0 || carregandoSugestoes) && (
        <div className="absolute z-50 left-0 right-0 mt-1 bg-white rounded-2xl shadow-xl border border-gray-100 overflow-y-auto max-h-[46vh]">
          {(destaques.length > 0 || carregandoSugestoes) && (
            <p className="px-3 pt-2.5 pb-1 text-[10px] font-bold text-gray-400 uppercase tracking-wide">
              {t(...tipo.titulo)}
            </p>
          )}
          {carregandoSugestoes && (
            <div className="flex items-center gap-2 px-3 py-2.5 text-[12px] text-gray-400">
              <Loader2 size={13} className="animate-spin shrink-0" />
              {t('transfersPg.nearbyLoading', 'Buscando lugares próximos…')}
            </div>
          )}
          {destaques.map((s) => (
            <button key={`sug-${s.id}`} type="button" onClick={() => pickDestaque(s)}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:bg-gray-50 active:bg-gray-100 border-b border-gray-50 last:border-0"
            >
              <tipo.Icone size={13} className="text-brand shrink-0" />
              <div className="min-w-0">
                <p className="text-[12px] text-gray-800 font-medium leading-snug truncate">{s.label}</p>
                {s.sublabel && <p className="text-[10px] text-gray-400 leading-snug truncate">{s.sublabel}</p>}
              </div>
            </button>
          ))}
          {(destaques.length > 0 || carregandoSugestoes) && externos.length > 0 && (
            <p className="px-3 pt-2.5 pb-1 text-[10px] font-bold text-gray-400 uppercase tracking-wide">
              {t('transfersPg.otherPlaces', 'Outros lugares')}
            </p>
          )}
          {externos.map(r => (
            <button key={r.id} type="button" onClick={() => handlePick(r)}
              className="w-full flex items-start gap-2.5 px-3 py-2.5 text-left hover:bg-gray-50 active:bg-gray-100 border-b border-gray-50 last:border-0"
            >
              <MapPin size={13} className="text-brand shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[12px] text-gray-700 leading-snug truncate">{r.label}</p>
                {r.sublabel && <p className="text-[10px] text-gray-400 leading-snug truncate">{r.sublabel}</p>}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/* ── Rotas populares (derivadas do catálogo real) ───────────── */
const GRADIENTS = [
  'from-orange-400 to-amber-300',
  'from-purple-400 to-violet-300',
  'from-blue-400 to-sky-300',
  'from-teal-400 to-emerald-300',
  'from-sky-400 to-cyan-300',
  'from-indigo-400 to-blue-300',
  'from-rose-400 to-pink-300',
  'from-emerald-400 to-green-300',
]

// Exportado: a tela de PC usa o MESMO encurtamento nos chips de saída. Uma
// segunda cópia divergiria — "Aeroporto JJD" aqui e o nome inteiro lá.
export const shortPlace = (s = '') =>
  s.replace('Aeroporto de Jericoacoara (Cruz)', 'Aeroporto JJD')
   .replace('Jericoacoara', 'Jeri')

// Aeroporto e Fortaleza primeiro; depois por menor preço
function pickPopularRoutes(routes) {
  if (!routes.length) return []
  const score = (r) => {
    const s = `${r.origin_name} ${r.destination_name}`.toLowerCase()
    if (s.includes('aeroporto')) return 0
    if (s.includes('fortaleza')) return 1
    return 2
  }
  return [...routes]
    .sort((a, b) => score(a) - score(b) || Number(a.default_price) - Number(b.default_price))
    .slice(0, 8)
}

// Atalho de carrinho sobre a foto da rota: dá para marcar várias rotas de uma
// vez sem configurar cada uma. Data, horário e veículos ficam para o carrinho.
function CartToggle({ inCart, onToggle }) {
  return (
    <button
      onClick={(e) => { e.stopPropagation(); onToggle() }}
      aria-label={inCart ? 'Remover do carrinho' : 'Adicionar ao carrinho'}
      aria-pressed={!!inCart}
      className={`absolute bottom-2 right-2 w-8 h-8 rounded-full flex items-center justify-center shadow-sm active:scale-90 transition-all ${
        inCart ? 'bg-brand text-white' : 'bg-white/90 backdrop-blur-sm text-gray-600'
      }`}
    >
      {inCart ? <Check size={15} strokeWidth={3} /> : <Plus size={16} strokeWidth={2.5} />}
    </button>
  )
}

// Favoritar a rota (mesmo comportamento do coração dos passeios). Fica no
// canto superior direito da capa; toca de novo para desfavoritar.
function FavToggle({ isFav, onFav }) {
  return (
    <button
      onClick={(e) => { e.stopPropagation(); onFav() }}
      aria-label={isFav ? 'Remover dos favoritos' : 'Favoritar'}
      aria-pressed={!!isFav}
      className="absolute top-2 right-2 w-8 h-8 rounded-full bg-white/85 backdrop-blur-sm flex items-center justify-center active:scale-90 transition-transform"
    >
      <Heart size={15} className={`transition-colors duration-200 ${isFav ? 'fill-brand text-brand' : 'text-gray-500'}`} />
    </button>
  )
}

// `full` = ocupa a largura da célula (grade "todas as rotas"); sem ele mantém
// a largura fixa do carrossel horizontal.
// Os dois cartões de rota aparecem também no perfil da agência.
export function PresetCard({ route, bg, active, onSelect, full = false, inCart, onToggleCart, isFav, onFav }) {
  const { t } = useTranslation()
  const img = route.cover_image_url
  // Rota sob cotação (128): sem preço e sem carrinho — o toque abre o
  // translado personalizado já com origem e destino.
  const sobCotacao = ehSobCotacao(route)
  // Prévia da descrição no card, igual aos passeios: a da ROTA quando existe,
  // senão a da categoria.
  const desc = route.description || route.transfers?.full_description || route.transfers?.short_description
  // Mesmo visual dos cartões de passeio: capa 4:3, coração e + sobre a foto, e
  // título/preço embaixo (em vez do texto sobre a imagem).
  return (
    <div
      onClick={onSelect}
      className={`snap-start ${full ? 'w-full' : 'flex-none w-[44%] min-w-[166px] max-w-[230px]'} flex flex-col text-left cursor-pointer rounded-[22px] overflow-hidden bg-white transition-all duration-200 active:scale-[0.98] ${
        active ? 'ring-2 ring-brand shadow-[0_6px_24px_rgba(255,101,0,0.18)]' : 'shadow-[0_4px_20px_rgba(0,0,0,0.06)]'
      }`}
    >
      <div className={`relative aspect-[4/3] bg-gradient-to-br ${bg}`}>
        {img && <img src={img} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" />}
        <span className="absolute top-2.5 left-2.5 bg-brand text-white text-[9.5px] font-extrabold uppercase tracking-wide px-2.5 py-1 rounded-full shadow-sm">
          {t('transfersPg.privateBadge')}
        </span>
        {onFav && <FavToggle isFav={isFav} onFav={onFav} />}
        {onToggleCart && !sobCotacao && <CartToggle inCart={inCart} onToggle={onToggleCart} />}
      </div>

      <div className="p-3 flex-1 flex flex-col">
        <span className="block text-[14px] font-extrabold text-gray-900 leading-snug line-clamp-2 min-h-[2.4em]">
          {shortPlace(route.origin_name)} → {shortPlace(route.destination_name)}
        </span>
        {route.max_pessoas > 0 && (
          <div className="flex items-center gap-1 mt-1.5 text-[11.5px] text-gray-600">
            <Users size={11} className="text-brand" /> {t('transfersPg.upToVehicle', { n: route.max_pessoas })}
          </div>
        )}
        {desc && (
          <p className="text-[11.5px] text-gray-500 leading-snug mt-1.5 line-clamp-2">{desc}</p>
        )}
        <div className="mt-auto pt-2.5 border-t border-gray-100">
          <p className="h-[12px] text-[10px] text-gray-400 leading-none">{sobCotacao ? t('transfersPg.quoteCta') : t('transfersPg.startingFrom')}</p>
          <p className="whitespace-nowrap text-[16px] font-extrabold text-brand leading-none mt-1">
            {sobCotacao ? t('transfersPg.quoteOnly') : `R$ ${Number(route.from_price ?? route.default_price).toLocaleString('pt-BR')}`}
          </p>
        </div>
      </div>
    </div>
  )
}


// Com valor por veículo cadastrado o preço é o menor deles, daí o "a partir de".
const precoDoVoo = (route) => (route.has_vehicle_prices ? 'A partir de · por voo' : 'por voo')

/* ── Card de translado exclusivo (helicóptero) ──────────────────
 * Mesma linguagem visual das rotas comuns — foto de capa, rótulo sobre a
 * imagem e preço no rodapé —, com o selo "Exclusivo" e o preço por voo em vez
 * do "a partir de". Sem foto cadastrada, cai num gradiente de céu com o ícone
 * do avião, para não virar um cartão vazio no meio dos que têm imagem.
 */
export function ExclusiveCard({ route, active, onSelect, inCart, onToggleCart, isFav, onFav }) {
  const { t } = useTranslation()
  const img = route.cover_image_url
  const sobCotacao = ehSobCotacao(route)
  const desc = route.description || route.transfers?.full_description || route.transfers?.short_description
  return (
    <div
      onClick={onSelect}
      className={`snap-start flex-none w-[44%] min-w-[166px] max-w-[230px] flex flex-col text-left cursor-pointer rounded-[22px] overflow-hidden bg-white transition-all duration-200 active:scale-[0.98] ${
        active ? 'ring-2 ring-brand shadow-[0_6px_24px_rgba(255,101,0,0.18)]' : 'shadow-[0_4px_20px_rgba(0,0,0,0.06)]'
      }`}
    >
      <div className="relative aspect-[4/3] bg-gradient-to-br from-sky-400 to-indigo-300">
        {img ? (
          <img src={img} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center"><Plane size={34} className="text-white/40" /></div>
        )}
        <span className="absolute top-2.5 left-2.5 bg-brand text-white text-[9.5px] font-extrabold uppercase tracking-wide px-2.5 py-1 rounded-full shadow-sm">
          Exclusivo
        </span>
        {onFav && <FavToggle isFav={isFav} onFav={onFav} />}
        {onToggleCart && !sobCotacao && <CartToggle inCart={inCart} onToggle={onToggleCart} />}
      </div>

      <div className="p-3 flex-1 flex flex-col">
        <span className="block text-[14px] font-extrabold text-gray-900 leading-snug line-clamp-2 min-h-[2.4em]">
          {shortPlace(route.origin_name)} → {shortPlace(route.destination_name)}
        </span>
        {route.max_pessoas > 0 && (
          <div className="flex items-center gap-1 mt-1.5 text-[11.5px] text-gray-600">
            <Plane size={11} className="text-brand" /> {t('transfersPg.upToFlight', { n: route.max_pessoas })}
          </div>
        )}
        {desc && (
          <p className="text-[11.5px] text-gray-500 leading-snug mt-1.5 line-clamp-2">{desc}</p>
        )}
        <div className="mt-auto pt-2.5 border-t border-gray-100">
          <p className="h-[12px] text-[10px] text-gray-400 leading-none">{sobCotacao ? t('transfersPg.quoteCta') : precoDoVoo(route)}</p>
          <p className="whitespace-nowrap text-[16px] font-extrabold text-brand leading-none mt-1">
            {sobCotacao ? t('transfersPg.quoteOnly') : `R$ ${Number(route.from_price ?? route.default_price).toLocaleString('pt-BR')}`}
          </p>
        </div>
      </div>
    </div>
  )
}

/* ── Folha de detalhe da rota ────────────────────────────────
 * Mesma ideia da folha do passeio: abrir ao tocar no cartão, mostrar a
 * descrição/roteiro e o preço, e só então mandar para o carrinho — para o
 * cliente conferir antes de reservar. Veículo, data e horário ficam no carrinho.
 */
function TransferSheet({ route, onClose, onAdd }) {
  const { t } = useTranslation()
  const { dragRef, sheetStyle, backdropStyle } = useSheetSwipe(onClose)
  if (!route) return null
  const exclusivo = route.transfers?.is_exclusive
  const desc = route.description || route.transfers?.full_description || route.transfers?.short_description
  return createPortal(
    <>
      <div className="fixed inset-0 bg-black/45 z-[70]" style={backdropStyle} onClick={onClose} />
      <div
        className="fixed bottom-0 left-0 right-0 mx-auto w-full max-w-[430px] bg-white rounded-t-3xl z-[70] max-h-[88dvh] flex flex-col shadow-2xl"
        style={sheetStyle}
      >
        <div ref={dragRef} className="relative shrink-0" style={{ touchAction: 'none' }}>
          {/* Grabber: arraste a imagem para baixo para fechar. */}
          <div className="absolute top-2 left-1/2 -translate-x-1/2 w-10 h-1.5 rounded-full bg-white/70 z-10" />
          <div className="h-[168px] bg-gradient-to-br from-sky-400 to-indigo-300 rounded-t-3xl overflow-hidden">
            {route.cover_image_url
              ? <img src={route.cover_image_url} alt="" className="w-full h-full object-cover" />
              : <div className="w-full h-full flex items-center justify-center">{exclusivo ? <Plane size={44} className="text-white/40" /> : <Car size={44} className="text-white/40" />}</div>}
            <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
          </div>
          <button onClick={onClose} aria-label="Fechar" className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/90 backdrop-blur-sm flex items-center justify-center active:scale-90 transition-transform">
            <X size={16} className="text-gray-700" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 pt-4 pb-4 flex-1">
          <p className="text-[19px] font-extrabold text-gray-900 leading-tight">
            {shortPlace(route.origin_name)} → {shortPlace(route.destination_name)}
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2">
            {route.max_pessoas > 0 && (
              <span className="inline-flex items-center gap-1 text-[12.5px] text-gray-600">
                <Users size={13} className="text-gray-400" /> {t(exclusivo ? 'transfersPg.upToFlight' : 'transfersPg.upToVehicle', { n: route.max_pessoas })}
              </span>
            )}
            {route.transfers?.name && <span className="text-[12.5px] text-gray-600">{route.transfers.name}</span>}
          </div>

          {desc && (
            <p className="text-[13px] text-gray-600 leading-relaxed mt-3 whitespace-pre-line">{desc}</p>
          )}

          <p className="text-[12px] text-gray-400 mt-4">
            Veículo, data e horário você escolhe no carrinho.
          </p>
        </div>

        <div className="shrink-0 border-t border-gray-100 px-5 pt-3 flex items-center gap-3" style={{ paddingBottom: 'calc(1.75rem + env(safe-area-inset-bottom))' }}>
          <div className="min-w-0">
            <p className="text-[10.5px] text-gray-400 leading-none">{exclusivo ? precoDoVoo(route) : t('transfersPg.startingFrom')}</p>
            <p className="text-[18px] font-extrabold text-brand leading-tight mt-0.5">
              R$ {Number(route.from_price ?? route.default_price).toLocaleString('pt-BR')}
            </p>
          </div>
          <button onClick={onAdd} className="flex-1 inline-flex items-center justify-center gap-2 bg-brand text-white font-bold rounded-2xl py-3.5 text-[14px] active:scale-[0.98] transition-transform">
            <ShoppingCart size={16} /> Adicionar ao carrinho
          </button>
        </div>
      </div>
    </>,
    document.body,
  )
}

/* ── Route picker (bottom sheet) ────────────────────────────── */
function RouteSheet({ title, options, selected, onSelect, onClose }) {
  return createPortal(
    <>
      <div className="fixed inset-0 bg-black/40 z-50" onClick={onClose} />
      <div className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] bg-white rounded-t-3xl z-50">
        <div className="flex justify-center pt-3 pb-1"><div className="w-10 h-1 bg-gray-200 rounded-full" /></div>
        <div className="flex items-center justify-between px-5 py-3">
          <p className="text-[16px] font-bold text-gray-900">{title}</p>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center"><X size={14} className="text-gray-500" /></button>
        </div>
        <div className="px-4 pb-8 space-y-2 max-h-72 overflow-y-auto">
          {options.map(opt => (
            <button key={opt} onClick={() => { onSelect(opt); onClose() }}
              className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl border transition-all active:scale-[0.98] ${selected === opt ? 'border-brand bg-orange-50' : 'border-gray-100 bg-white'}`}
            >
              <div className="flex items-center gap-3">
                <MapPin size={14} className={selected === opt ? 'text-brand' : 'text-gray-400'} />
                <span className={`text-[13px] font-semibold ${selected === opt ? 'text-brand' : 'text-gray-800'}`}>{opt}</span>
              </div>
              {selected === opt && <Check size={14} className="text-brand" />}
            </button>
          ))}
        </div>
      </div>
    </>,
    document.body,
  )
}

/* ── Vehicle suggestion ─────────────────────────────────────── */
export function suggestVehicles(vehicles, people) {
  if (!vehicles.length) return null
  const transporte = somenteTransporte(vehicles)
  const single = transporte.filter(v => v.seat_capacity >= people)
                         .sort((a, b) => a.seat_capacity - b.seat_capacity)[0]
  if (single) return { vehicle: single, qty: 1 }
  const biggest = [...vehicles].sort((a, b) => b.seat_capacity - a.seat_capacity)[0]
  if (!biggest) return null
  return { vehicle: biggest, qty: Math.ceil(people / biggest.seat_capacity) }
}

/* ── Vehicle row with qty controls ──────────────────────────── */
export function VehicleRow({ vehicle, unitPrice, qty, onAdd, onRemove }) {
  const { t } = useTranslation()
  return (
    <div className={`flex items-center gap-3 px-4 py-3 transition-all border-l-4 ${qty > 0 ? 'border-brand bg-brand/5' : 'border-transparent'}`}>
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${qty > 0 ? 'bg-brand' : 'bg-gray-100'}`}>
        <Car size={18} className={qty > 0 ? 'text-white' : 'text-gray-400'} />
      </div>
      <div className="flex-1 min-w-0 text-left">
        <p className="text-[13px] font-bold text-gray-900 truncate">{vehicle.name}</p>
        <div className="flex items-center gap-2 mt-0.5">
          <Users size={10} className="text-gray-400" />
          <span className="text-[11px] text-gray-400">{t('transfersPg.upToPeopleCapacity', { count: vehicle.seat_capacity })}</span>
        </div>
        {unitPrice && (
          <p className="text-[11px] text-gray-500 mt-0.5">
            R$ {Number(unitPrice).toLocaleString('pt-BR')}<span className="text-gray-400"> {t('transfersPg.perVehicle')}</span>
          </p>
        )}
      </div>
      {qty === 0 ? (
        <button onClick={onAdd}
          className="w-8 h-8 rounded-full bg-brand flex items-center justify-center active:scale-95 transition-transform shrink-0">
          <Plus size={14} className="text-white" />
        </button>
      ) : (
        <div className="flex items-center gap-2 shrink-0">
          <button onClick={onRemove}
            className="w-7 h-7 rounded-full border border-gray-200 flex items-center justify-center active:scale-95 transition-transform">
            <Minus size={11} className="text-gray-600" />
          </button>
          <span className="text-[14px] font-bold text-gray-900 w-4 text-center tabular-nums">{qty}</span>
          <button onClick={onAdd}
            className="w-7 h-7 rounded-full bg-brand flex items-center justify-center active:scale-95 transition-transform">
            <Plus size={11} className="text-white" />
          </button>
        </div>
      )}
    </div>
  )
}

/* ── Main ───────────────────────────────────────────────────── */
export default function Transfers() {
  const taxaAdmin = useTaxaJeriAdmin()
  const thirdService = terceiraAba(taxaAdmin)
  const { t } = useTranslation()
  const navigate  = useNavigate()
  // Busca da home pode chegar com rota/data/pessoas pré-selecionadas
  const { state: navState, search: urlSearch } = useLocation()
  const telaPc = useTelaPc()
  const { upsertItem: saveCartItem, items: savedCartItems, removeItem: dropCartItem, count: cartCount } = useCart()
  const { token } = useAuth()
  const { region, userCoords, getServiceQuery, openPicker } = useRegion()
  const pontos = pontosDaRegiao(region) // atalhos de pontos turísticos (translado personalizado)
  const { favs, toggleFav } = useFavorites()

  // Marcar rotas direto da vitrine, várias de uma vez. Entra como rascunho —
  // o carrinho é quem cobra veículos, data, horário e pessoas. Tocar de novo
  // desmarca. Não mexe na rota selecionada logo abaixo.
  const cartIds = useMemo(() => new Set(savedCartItems.map((i) => i.id)), [savedCartItems])
  const toggleRouteInCart = useCallback((route) => {
    if (cartIds.has(route.id)) dropCartItem(route.id)
    else saveCartItem(draftFromRoute(route, {
      region_id: region?.id || null,
      shortName: (o, d) => `${shortPlace(o)} → ${shortPlace(d)}`,
    }))
  }, [cartIds, dropCartItem, saveCartItem, region?.id])

  // Tocar no cartão: guarda a rota e leva ao carrinho. O formulário de
  // veículos/data/horário/passageiros saiu desta tela — é lá que ele vive
  // agora, e todos os campos continuam obrigatórios para solicitar.
  const abrirNoCarrinho = useCallback((route) => {
    saveCartItem(draftFromRoute(route, {
      region_id: region?.id || null,
      shortName: (o, d) => `${shortPlace(o)} → ${shortPlace(d)}`,
    }))
    navigate('/carrinho')
  }, [saveCartItem, region?.id, navigate])
  const timeRef      = useRef(null)
  const customTimeRef = useRef(null)
  // Tracks the last suggestion we auto-applied so we know when to follow updates
  const autoAppliedRef = useRef(null) // "vehicleId:qty"

  // mode: 'rota' | 'custom'
  // "Pedir de novo" de uma cotação encerrada: abre a cotação com o mesmo trajeto.
  const cotar = aceitaCotacao() ? navState?.cotar : null
  const [mode, setMode] = useState(cotar ? 'custom' : 'rota')
  // Lugares perto da localização escolhida, para a ORIGEM do personalizado
  // (só busca quando a aba personalizada está aberta).
  const proximos = useLocaisProximos({ ativo: mode === 'custom' })
  const [sheetRoute, setSheetRoute] = useState(null)  // rota aberta na folha de detalhe
  const [showSearch, setShowSearch] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')

  const [origin,     setOrigin]     = useState(navState?.origin || 'Jericoacoara')
  const [dest,       setDest]       = useState(navState?.dest   || '')
  const [date,       setDate]       = useState(() => {
    const d = navState?.date ? new Date(`${navState.date}T12:00:00`) : new Date()
    return startOfDay(Number.isNaN(d.getTime()) ? new Date() : d)
  })
  const [time,       setTime]       = useState(navState?.time || '08:00')
  const [people,     setPeople]     = useState(Number(navState?.people) || 2)
  const [cart,       setCart]       = useState(() => {  // vehicleId → qty
    // "Retomar" do carrinho flutuante: restaura os veículos salvos da rota
    if (navState?.restoreFromCart && Array.isArray(navState.cartVehicles)) {
      const c = {}
      for (const v of navState.cartVehicles) c[v.id] = v.qty
      return c
    }
    return {}
  })
  const [notes,      setNotes]      = useState('')
  const [showDate,   setShowDate]   = useState(false)
  const [showOrigin, setShowOrigin] = useState(false)
  const [showDest,   setShowDest]   = useState(false)
  const [loading,    setLoading]    = useState(false)

  // Custom ride state
  const [customOrigin,   setCustomOrigin]   = useState(cotar?.origem || '')
  const [customDest,     setCustomDest]     = useState(cotar?.destino || '')
  // Metadados do place picado (place_id + coordenadas) — quando o usuário escolhe
  // um item da busca do Maps, guardamos pra mandar para o operador junto da
  // solicitação. Se digitar livre sem selecionar, segue só com o texto mesmo.
  const [customOriginMeta, setCustomOriginMeta] = useState(cotar?.origemMeta || null)
  const [customDestMeta,   setCustomDestMeta]   = useState(cotar?.destinoMeta || null)
  const [customDate,     setCustomDate]     = useState(startOfDay(new Date()))
  const [customTime,     setCustomTime]     = useState('08:00')
  const [customPeople,   setCustomPeople]   = useState(Number(cotar?.pessoas) || 2)
  const [customNotes,    setCustomNotes]    = useState('')
  const [showCustomDate, setShowCustomDate] = useState(false)
  const [customLoading,  setCustomLoading]  = useState(false)
  const [customSuccess,  setCustomSuccess]  = useState(false)
  const [customError,    setCustomError]    = useState('')
  // A rota escolhida na vitrine fica fixa até o cliente abrir o modo livre.
  const [customRoute,    setCustomRoute]    = useState(null)
  const rotaDaVitrine = customRoute
  const opcoesCotacao = useOpcoesCotacaoTranslado(rotaDaVitrine, region?.id, format(customDate, 'yyyy-MM-dd'), customTime, mode === 'custom')
  const { resetar: resetarOpcoesCotacao, marcar: marcarNaCotacao } = opcoesCotacao
  const rascunhoCotado = useRef(null) // item do carrinho que virou este pedido
  const abrirCotacaoDaRota = useCallback((r, dados = null) => {
    const ponto = (lat, lon) => (lat != null && lon != null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lon))
      ? { lat: Number(lat), lon: Number(lon) } : null)
    setCustomOrigin(r.origin_name || '')
    setCustomDest(r.destination_name || '')
    setCustomOriginMeta(ponto(r.origin_latitude, r.origin_longitude))
    setCustomDestMeta(ponto(r.destination_latitude, r.destination_longitude))
    setCustomRoute(r)
    resetarOpcoesCotacao()
    if (dados) {
      marcarNaCotacao((dados.marcados || []).map((v) => v.id))
      if (/^\d{4}-\d{2}-\d{2}$/.test(dados.data || '')) setCustomDate(new Date(`${dados.data}T00:00:00`))
      if (dados.hora) setCustomTime(dados.hora)
      if (Number(dados.pessoas) > 0) setCustomPeople(Math.min(20, Number(dados.pessoas)))
      setCustomNotes(dados.observacao || '')
    }
    rascunhoCotado.current = dados?.carrinho || null
    setCustomSuccess(false); setCustomError('')
    setMode('custom')
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [resetarOpcoesCotacao, marcarNaCotacao])

  async function handleRequestQuote() {
    if (!token) { navigate('/login', { state: { from: '/transfers' } }); return }
    if (!canCustomBook) return
    setCustomLoading(true)
    setCustomError('')
    try {
      const pedido = opcoesCotacao.montarPedido({
        region_id:                region?.id || '',
        origin_place_name:        customOrigin.trim(),
        origin_place_id:          customOriginMeta?.place_id || undefined,
        origin_latitude:          customOriginMeta?.lat ?? undefined,
        origin_longitude:         customOriginMeta?.lon ?? undefined,
        origin_address_text:      customOriginMeta?.address || undefined,
        destination_place_name:   customDest.trim(),
        destination_place_id:     customDestMeta?.place_id || undefined,
        destination_latitude:     customDestMeta?.lat ?? undefined,
        destination_longitude:    customDestMeta?.lon ?? undefined,
        destination_address_text: customDestMeta?.address || undefined,
        service_date:             format(customDate, 'yyyy-MM-dd'),
        service_time:             customTime,
        people_count:             customPeople,
        luggage_count:            0,
        special_notes:            opcoesCotacao.especificar(customNotes),
        ...(rotaDaVitrine ? { route_id: rotaDaVitrine.id } : {}),
        vehicles:                 opcoesCotacao.pedidos,
      })
      const resposta = await api.requestQuote(pedido)
      conferirCotacaoIdaVolta(pedido, resposta)
      setCustomSuccess(pedido.chave_grupo ? 'ida-volta' : true)
      if (rotaDaVitrine && rascunhoCotado.current === rotaDaVitrine.id) dropCartItem(rotaDaVitrine.id)
    } catch (err) {
      setCustomError(err.message || t('transfersPg.quoteError'))
    } finally {
      setCustomLoading(false)
    }
  }

  const customDateLabel = isToday(customDate) ? t('transfersPg.today')
    : isSameDay(customDate, addDays(startOfDay(new Date()), 1)) ? t('transfersPg.tomorrow')
    : format(customDate, 'd MMM', { locale: ptBR })

  // Aba "Translado personalizado", sem a rota que tenha vindo da vitrine.
  const pedirPersonalizado = () => {
    if (customRoute) {
      setCustomRoute(null); resetarOpcoesCotacao()
      setCustomOrigin(''); setCustomDest(''); setCustomOriginMeta(null); setCustomDestMeta(null)
    }
    setMode('custom'); setCustomSuccess(false); setCustomError('')
  }

  // Trocou para uma cidade sem cotação: volta às rotas com preço.
  const podeCotar = aceitaCotacao()
  useEffect(() => { if (!podeCotar) setMode('rota') }, [podeCotar])

  /* ── Queries ── */
  const { data: routesData, isSuccess: rotasLidas } = useQuery({
    queryKey: ['transfer-routes', region?.id || null],
    queryFn:  () => api.getTransferRoutes(region?.id ? { region_id: region.id } : {}),
  })
  const todasRotas = Array.isArray(routesData?.routes) ? routesData.routes
                   : Array.isArray(routesData) ? routesData : []

  // Veio de um atalho de rota SOB COTAÇÃO (ex.: página inicial no PC):
  // abre direto o personalizado com essa rota, uma vez só.
  const cotacaoAberta = useRef(false)
  useEffect(() => {
    if (cotacaoAberta.current || !navState?.cotacaoRotaId || !todasRotas.length) return
    const r = todasRotas.find((x) => x.id === navState.cotacaoRotaId)
    // Rota com valor também: o veículo escolhido no carrinho não tem preço nela.
    if (r && (ehSobCotacao(r) || (navState.cotacao && podeCotar))) { cotacaoAberta.current = true; abrirCotacaoDaRota(r, navState.cotacao) }
  }, [navState, todasRotas, abrirCotacaoDaRota, podeCotar])

  // Links públicos abrem somente a rota encontrada no catálogo; não alteram o carrinho.
  const rotaSeoAberta = useRef(null)
  useEffect(() => {
    const id = new URLSearchParams(urlSearch).get('rota')
    if (!id || rotaSeoAberta.current === id || !todasRotas.length) return
    const r = todasRotas.find(x => x.id === id)
    if (!r) return
    rotaSeoAberta.current = id
    if (ehSobCotacao(r)) abrirCotacaoDaRota(r)
    else if (!telaPc) setSheetRoute(r) // no computador, a rota abre no painel ao lado
  }, [urlSearch, todasRotas, abrirCotacaoDaRota, telaPc])

  // Translado EXCLUSIVO (ex.: helicóptero) sai da lista comum e ganha carrossel
  // próprio: misturar um trecho de R$ 3.000 com um de R$ 200 na mesma lista
  // confunde o cliente — e o operador que só opera helicóptero recebe
  // solicitação de buggy. Mesma separação dos passeios exclusivos.
  const rotasExclusivas = todasRotas.filter((r) => r.transfers?.is_exclusive)
  const routes          = todasRotas.filter((r) => !r.transfers?.is_exclusive)

  // UM carrossel por categoria, não um só com tudo dentro.
  //
  // Antes as rotas exclusivas iam todas para o mesmo carrossel, com o nome da
  // PRIMEIRA delas no título. Com só uma categoria exclusiva funcionava por
  // coincidência; ao criar a segunda (lancha, buggy 4x4…), as rotas das duas
  // apareceriam juntas sob o nome de uma delas.
  const categoriasExclusivas = useMemo(() => {
    const porId = new Map()
    for (const r of rotasExclusivas) {
      const id = r.transfer_id || r.transfers?.name || 'sem-categoria'
      if (!porId.has(id)) {
        porId.set(id, { id, nome: r.transfers?.name || 'Translado exclusivo', rotas: [] })
      }
      porId.get(id).rotas.push(r)
    }
    return [...porId.values()]
  }, [rotasExclusivas])

  // Alta temporada: meses com acréscimo, p/ sinalizar no calendário.
  const { data: seasonsData } = useQuery({
    queryKey: ['seasons', region?.id],
    queryFn:  () => api.getSeasons(region?.id ? { region_id: region.id } : {}),
    staleTime: 10 * 60 * 1000,
    retry: 3,               // API pode estar “acordando” (Render) — não desistir na 1ª
    refetchOnWindowFocus: true,
  })
  const highSeasonMonths = useMemo(() => highSeasonMonthSet(seasonsData || []), [seasonsData])

  const origins    = useMemo(() => [...new Set(routes.map(r => r.origin_name))], [routes])
  const dests      = useMemo(() => routes.filter(r => r.origin_name === origin).map(r => r.destination_name), [routes, origin])
  // Procura em TODAS as rotas: o carrossel de translado exclusivo também define
  // origem/destino, e sem isso a rota aérea ficava "não encontrada" (sem preço).
  // Já `origins`/`dests` acima usam só as comuns — rota exclusiva não entra nos
  // seletores manuais, ela é escolhida pelo carrossel.
  const matched    = useMemo(
    () => todasRotas.find(r => r.origin_name === origin && r.destination_name === dest),
    [todasRotas, origin, dest],
  )
  const unitPrice  = matched ? Number(matched.default_price) : null

  // Veículos: com a rota escolhida, usa os que ATENDEM aquela rota (matriz
  // veículo × rota). É o que impede pedir buggy num trecho de helicóptero — e
  // o contrário. Sem rota ainda, mostra a lista geral da região.
  const { data: vehiclesData } = useQuery({
    queryKey: ['vehicles', 'transfer', region?.id, matched?.id || null],
    queryFn:  () => matched?.id
      ? api.getRouteVehicles(matched.id, region?.id ? { region_id: region.id } : {})
      : (region?.id ? api.getVehicles({ region_id: region.id }) : Promise.resolve([])),
    enabled:  !!region?.id || !!matched?.id,
  })
  const vehicles = (Array.isArray(vehiclesData) ? vehiclesData : vehiclesData?.vehicles || [])
                    .filter(v => v.is_transfer_allowed !== false && v.is_active !== false)
  const popularRoutes = useMemo(() => pickPopularRoutes(routes), [routes])

  // Vitrine de rotas: por padrão mostra as populares num carrossel. O turista
  // pode filtrar pelo local de saída ou abrir a lista completa — antes só as 8
  // primeiras apareciam e as demais ficavam invisíveis, sem nenhuma pista de
  // que existiam.
  const [routeOrigin,   setRouteOrigin]   = useState('')     // '' = todas as saídas
  const [showAllRoutes, setShowAllRoutes] = useState(false)

  // Locais de saída com pelo menos uma rota, ordenados por quantidade. Conta
  // as comuns E as exclusivas: o filtro vale para os dois carrosséis ao mesmo
  // tempo, então a contagem do chip precisa refletir tudo que ele revela.
  const originOptions = useMemo(() => {
    const m = new Map()
    for (const r of todasRotas) m.set(r.origin_name, (m.get(r.origin_name) || 0) + 1)
    return [...m.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }))
  }, [todasRotas])

  // Busca por texto: casa origem, destino, nome do serviço e tags.
  const busca = searchTerm.trim().toLowerCase()
  const rotaMatch = (r) => {
    if (!busca) return true
    const hay = `${r.origin_name || ''} ${r.destination_name || ''} ${r.transfers?.name || ''} ${(r.tags || []).join(' ')}`.toLowerCase()
    return hay.includes(busca)
  }

  // Filtrar por saída já é um pedido explícito: mostra todas daquela origem.
  const routesShown = useMemo(() => {
    if (busca) {
      return routes.filter(rotaMatch).sort((a, b) => Number(a.default_price) - Number(b.default_price))
    }
    if (routeOrigin) {
      return routes
        .filter(r => r.origin_name === routeOrigin)
        .sort((a, b) => Number(a.default_price) - Number(b.default_price))
    }
    if (showAllRoutes) {
      return [...routes].sort((a, b) =>
        a.origin_name.localeCompare(b.origin_name) || Number(a.default_price) - Number(b.default_price))
    }
    return popularRoutes
  }, [routes, routeOrigin, showAllRoutes, popularRoutes, busca]) // eslint-disable-line react-hooks/exhaustive-deps

  const routesExpanded = !!routeOrigin || showAllRoutes

  // O mesmo filtro de saída recorta os carrosséis exclusivos — sem isso o
  // turista filtrava "Jeri" e continuava vendo voos partindo de outro lugar.
  // Categoria que fica sem nenhuma rota naquela saída some junto com o título.
  const categoriasExclusivasShown = useMemo(() => {
    if (busca) {
      return categoriasExclusivas
        .map(cat => ({ ...cat, rotas: cat.rotas.filter(rotaMatch) }))
        .filter(cat => cat.rotas.length > 0)
    }
    if (!routeOrigin) return categoriasExclusivas
    return categoriasExclusivas
      .map(cat => ({ ...cat, rotas: cat.rotas.filter(r => r.origin_name === routeOrigin) }))
      .filter(cat => cat.rotas.length > 0)
  }, [categoriasExclusivas, routeOrigin, busca]) // eslint-disable-line react-hooks/exhaustive-deps

  const exclusivasShown = categoriasExclusivasShown.flatMap(c => c.rotas)

  // Antecedência mínima (America/Fortaleza): bloqueia datas E horários
  // anteriores a "agora + N horas". Padrão 4h; a rota selecionada pode definir
  // a sua própria antecedência (transfers.min_advance_hours, via admin).
  // Regra em lib/antecedencia.js — a mesma do PC e do resumo do checkout. Aqui
  // estavam 4h cravadas contra as 3h do servidor.
  const DEFAULT_MIN_ADVANCE_HOURS = HORAS_PADRAO_TRANSFER
  const MIN_ADVANCE_HOURS = horasDeAntecedencia('transfer', matched?.transfers?.min_advance_hours)
  const minBookable = useMemo(() => primeiroReservavel(MIN_ADVANCE_HOURS), [MIN_ADVANCE_HOURS])
  const minDate = useMemo(() => startOfDay(minBookable), [minBookable])
  // Horário mínimo: só restringe quando a data escolhida é o 1º dia disponível.
  const minTime = isSameDay(date, minDate) ? format(minBookable, 'HH:mm') : '00:00'

  useEffect(() => {
    if (isBefore(date, minDate)) setDate(minDate)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minDate])
  // Se a data é o dia mínimo e o horário ficou antes do limite, empurra o horário.
  useEffect(() => {
    if (isSameDay(date, minDate) && time && time < minTime) setTime(minTime)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, minTime])

  // TRANSFER PERSONALIZADO (customDate/customTime): sem rota, usa o padrão.
  const customMinBookable = useMemo(() => primeiroReservavel(DEFAULT_MIN_ADVANCE_HOURS), [])
  const customMinDate = useMemo(() => startOfDay(customMinBookable), [customMinBookable])
  const customMinTime = isSameDay(customDate, customMinDate) ? format(customMinBookable, 'HH:mm') : '00:00'
  useEffect(() => {
    if (isBefore(customDate, customMinDate)) setCustomDate(customMinDate)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customMinDate])
  useEffect(() => {
    if (isSameDay(customDate, customMinDate) && customTime && customTime < customMinTime) setCustomTime(customMinTime)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customDate, customMinTime])

  const customChosen = (() => {
    const [th, tm] = String(customTime || '00:00').split(':').map(Number)
    const d = new Date(customDate); d.setHours(th || 0, tm || 0, 0, 0); return d
  })()
  const customAdvanceOk = customChosen >= customMinBookable
  const canCustomBook = customOrigin.trim().length >= 2 && customDest.trim().length >= 2 && !!customTime && customAdvanceOk && opcoesCotacao.podeCotar

  const suggestion = useMemo(() => suggestVehicles(vehicles, people), [vehicles, people])

  // Auto-apply the suggestion when it first appears or changes (people/vehicle list update).
  // Only overrides the cart if it's empty or still matches what we previously auto-applied
  // — user's manual choices are preserved.
  useEffect(() => {
    if (!suggestion) return
    const key = `${suggestion.vehicle.id}:${suggestion.qty}`
    if (key === autoAppliedRef.current) return
    const cartEntries = Object.entries(cart).filter(([, q]) => q > 0)
    const isEmpty = cartEntries.length === 0
    const matchesPrevAuto = autoAppliedRef.current &&
      cartEntries.length === 1 &&
      cartEntries[0][0] === autoAppliedRef.current.split(':')[0] &&
      Number(cartEntries[0][1]) === Number(autoAppliedRef.current.split(':')[1])
    if (isEmpty || matchesPrevAuto) {
      setCart({ [suggestion.vehicle.id]: suggestion.qty })
      autoAppliedRef.current = key
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestion?.vehicle?.id, suggestion?.qty])

  const cartItems    = Object.entries(cart)
    .filter(([, q]) => q > 0)
    .map(([id, qty]) => ({ vehicle: vehicles.find(v => v.id === id), qty }))
    .filter(x => x.vehicle)
  const cartCapacity = capacidadeDaCombinacao(cartItems)
  const cartTotal    = cartItems.reduce((s, { vehicle, qty }) => s + Number(vehicle.base_price ?? unitPrice ?? 0) * qty, 0)
  const cartHasItems = cartItems.length > 0

  // Monta o rascunho do carrinho a partir da PRÉ-SELEÇÃO (rota definida +
  // veículos + pessoas). NÃO é auto-salvo: só vai pro carrinho no "Continuar".
  // Data/hora são refinadas depois, na edição dentro do carrinho.
  const buildCartDraft = () => ({
    id:      matched.id,
    kind:    'transfer',
    name:    `${shortPlace(origin)} → ${shortPlace(dest)}`,
    origin, dest,
    dateIso: format(date, 'yyyy-MM-dd'),
    time, people,
    region_id: region?.id || null,
    booking_cutoff_time: matched?.transfers?.booking_cutoff_time || null,
    min_advance_hours: matched?.transfers?.min_advance_hours ?? null,
    service_window_start: matched?.transfers?.service_window_start || null,
    service_window_end:   matched?.transfers?.service_window_end   || null,
    vehicles: cartItems.map(({ vehicle, qty }) => ({
      id: vehicle.id, name: vehicle.name, qty,
      price: Number(vehicle.base_price ?? unitPrice ?? 0), cap: vehicle.seat_capacity || null,
    })),
    total: cartTotal,
  })
  // Basta a rota + veículos cobrindo as pessoas; o horário é definido no carrinho.
  // Data+hora escolhidas como wall-clock, p/ conferir a antecedência de 4h.
  const chosenDateTime = useMemo(() => {
    const [th, tm] = String(time || '00:00').split(':').map(Number)
    const d = new Date(date); d.setHours(th || 0, tm || 0, 0, 0); return d
  }, [date, time])
  const advanceOk    = chosenDateTime >= minBookable
  const canBook      = !!matched && cartHasItems && cartCapacity >= people && advanceOk

  // True when suggestion is already the only item in cart at the right qty
  const suggestionIsApplied = !!(suggestion &&
    cartItems.length === 1 &&
    cartItems[0].vehicle.id === suggestion.vehicle.id &&
    cartItems[0].qty === suggestion.qty)

  // Acréscimo de alta temporada / feriado NÃO é mais calculado aqui: a data
  // final é definida no carrinho, então é lá que o total com temporada é
  // computado. Nesta pré-seleção mostra-se só o total dos veículos.

  const dateLabel = isToday(date) ? t('transfersPg.today')
    : isSameDay(date, addDays(startOfDay(new Date()), 1)) ? t('transfersPg.tomorrow')
    : format(date, 'd MMM', { locale: ptBR })

  async function handleConfirm() {
    if (!token) { navigate('/login', { state: { from: '/transfers' } }); return }
    if (!canBook) return
    // Pré-seleção → carrinho: continua a solicitação (data/hora/edição) lá.
    saveCartItem(buildCartDraft())
    navigate('/carrinho')
  }

  return (
    <>
    <div className="lg:hidden min-h-screen pb-16 turiva-tours-visual2026">
      {/* Header — o mesmo cabeçalho laranja da Lojinha (visual novo), para não
          mudar de cara ao alternar Passeios / Translados / Vagas. */}
      <div className="t2026-header px-4 pt-5 pb-3 lg:max-w-3xl lg:mx-auto lg:mt-4 lg:rounded-2xl">
        <div className="relative flex items-center min-h-[44px] justify-start">
          {/* Cabeçalho de marca — igual para turista e operador (mesmo da Lojinha). */}
          <div className="flex items-center gap-2.5 min-w-0">
            <img src={logoDaMarca()} alt="" className="w-10 h-10 rounded-2xl shrink-0" />
            <div className="min-w-0 leading-none">
              <p className="font-giro font-bold text-[19px] text-gray-900 tracking-[0.02em] leading-none">{nomeDaMarca('TURIVA')}<SeloDaLoja /></p>
              <p className="text-[11.5px] text-gray-500 leading-none mt-1">Passeios &amp; Transfers</p>
            </div>
          </div>
          <div className="absolute right-0 flex items-center gap-1.5">
            <button
              onClick={() => { setShowSearch((s) => !s); if (showSearch) setSearchTerm('') }}
              className={`w-8 h-8 rounded-xl flex items-center justify-center active:scale-95 transition-transform ${showSearch ? 'bg-brand text-white' : 'bg-gray-100 text-gray-600'}`}
              aria-label={t('transfersPg.searchReservation')}
            >
              <Search size={15} />
            </button>
            <NotificationBell />
            <button
              onClick={() => navigate('/carrinho')}
              className="relative w-8 h-8 rounded-xl bg-gray-100 text-gray-600 flex items-center justify-center active:scale-95 transition-transform"
              aria-label={t('toursPg.cartAria')}
            >
              <ShoppingCart size={15} />
              {cartCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-brand text-white text-[10px] font-bold flex items-center justify-center">
                  {cartCount}
                </span>
              )}
            </button>
          </div>
        </div>
        {/* Idioma logo abaixo da lupa / sino / carrinho, como na Lojinha. */}
        <HeaderLanguagePicker />

        {showSearch && (
          <form
            onSubmit={(e) => { e.preventDefault(); e.currentTarget.querySelector('input')?.blur() }}
            className="mt-2 relative"
          >
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              autoFocus
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar translado (rota, cidade…)"
              className="w-full pl-8 pr-8 py-2 bg-gray-100 rounded-xl text-[13px] text-gray-900 placeholder-gray-400 outline-none"
            />
            {searchTerm && (
              <button type="button" onClick={() => setSearchTerm('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-gray-200 flex items-center justify-center">
                <X size={12} className="text-gray-500" />
              </button>
            )}
          </form>
        )}
      </div>

      {/* Cidade de saída sobre o cabeçalho, como na Lojinha (substitui a faixa
          "Saindo de" no celular). */}
      <button type="button" onClick={openPicker}
        className="t2026-location mx-4 -mt-5 relative z-10 flex w-[calc(100%-2rem)] items-center gap-3 rounded-[18px] bg-white px-4 py-3 text-left shadow-md"
        aria-label={t('homePg.changeLeavingFrom')}>
        <MapPin size={19} className="shrink-0 text-brand" />
        <span className="min-w-0 flex-1 truncate text-[13px] text-gray-500">{t('homePg.leavingFrom')}: <strong className="ml-1 text-[15px] text-gray-900">{region?.name || 'Jericoacoara'}</strong></span>
        <ChevronRight size={18} className="shrink-0 text-gray-500" />
      </button>

      <div className="t2026-content px-4 pt-4 space-y-4">
        {/* Alternador Passeios | Translados | Vagas (mesma lojinha) */}
        <div className="t2026-tabs flex bg-gray-100 rounded-2xl p-1" data-taxa={taxaAdmin ? 'sim' : undefined}>
          <button
            onClick={() => navigate('/passeios')}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-[13px] font-bold text-gray-500 active:scale-95 transition-transform"
          >
            <Compass size={15} /> {t('estacionamentoPg.desktop.breadcrumbTours')}
          </button>
          <button
            className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-[13px] font-bold bg-white text-brand shadow-sm"
            aria-current="page"
          >
            <Car size={15} /> {t('estacionamentoPg.list.tabTransfers')}
          </button>
          <button
            onClick={() => navigate(thirdService)}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-[13px] font-bold text-gray-500 active:scale-95 transition-transform"
          >
            {taxaAdmin ? <TaxaTicket size={15} className="shrink-0"/> : <ParkingSquare size={15}/>} {taxaAdmin ? t('taxaJeri.title') : t('estacionamentoPg.desktop.spotsCrumb')}
          </button>
        </div>

        {/* Mode toggle */}
        {aceitaCotacao() && <div className="t2026-mode flex gap-2">
          <button
            onClick={() => setMode('rota')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-[12px] font-bold transition-all ${
              mode === 'rota' ? 'bg-brand text-white shadow-sm' : 'bg-gray-100 text-gray-500'
            }`}
          >
            <Route size={13} />
            {t('transfersPg.modeRoute')}
          </button>
          <button
            onClick={pedirPersonalizado}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-[12px] font-bold transition-all ${
              mode === 'custom' ? 'bg-brand text-white shadow-sm' : 'bg-gray-100 text-gray-500'
            }`}
          >
            <Zap size={13} />
            {t('transfersPg.modeCustom')}
          </button>
        </div>}
      </div>

      {/* ── CUSTOM RIDE FORM ─────────────────────────────────── */}
      {mode === 'custom' && (
        <div className="px-4 pt-4 space-y-3 lg:max-w-3xl lg:mx-auto">
          {customSuccess ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="w-16 h-16 rounded-2xl bg-emerald-100 flex items-center justify-center mb-4">
                <CheckCircle2 size={32} className="text-emerald-500" />
              </div>
              <p className="text-[18px] font-extrabold text-gray-900 mb-2">{t('transfersPg.quoteRequestedTitle')}</p>
              <p className="text-[13px] text-gray-500 max-w-[240px] mb-6">
                {customSuccess === 'ida-volta' ? 'Ida e volta enviadas no mesmo pedido. Acompanhe o status de cada trecho em Minhas Reservas.' : t('transfersPg.quoteSuccessDesc')}
              </p>
              <button
                onClick={() => navigate('/minhas-reservas')}
                className="bg-brand text-white font-bold rounded-2xl px-6 py-3 text-[14px] active:scale-95 transition-transform"
              >
                {t('transfersPg.viewQuotes')}
              </button>
              <button
                onClick={() => { setCustomSuccess(false); setCustomOrigin(''); setCustomDest(''); setCustomOriginMeta(null); setCustomDestMeta(null); setCustomNotes(''); setCustomRoute(null); resetarOpcoesCotacao() }}
                className="mt-3 text-[13px] text-gray-400 underline"
              >
                {t('transfersPg.requestAnother')}
              </button>
            </div>
          ) : (
            <>
              {/* Rota da vitrine (sob cotação): a etiqueta que acompanha o pedido. */}
              {rotaDaVitrine && (
                <section className="t2026-quote-tag bg-white rounded-2xl border border-brand/25 p-3 flex items-center gap-3">
                  {rotaDaVitrine.cover_image_url
                    ? <img src={rotaDaVitrine.cover_image_url} alt="" className="w-14 h-14 rounded-xl object-cover shrink-0 bg-gray-100" />
                    : <span className="w-14 h-14 rounded-xl bg-brand/10 flex items-center justify-center shrink-0"><Route size={20} className="text-brand" /></span>}
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-brand">{t('transfersPg.quoteTagTitle')}</p>
                    <p className="text-[14px] font-extrabold text-gray-900 leading-snug">
                      {rotaDaVitrine.origin_name} → {rotaDaVitrine.destination_name}
                    </p>
                    <p className="text-[11px] text-gray-500 leading-snug mt-0.5">{t('transfersPg.quoteTagDesc')}</p>
                  </div>
                </section>
              )}

              <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 flex items-start gap-3">
                <Zap size={14} className="text-amber-500 shrink-0 mt-0.5" />
                <p className="text-[12px] text-amber-700 leading-relaxed">
                  {rotaDaVitrine ? 'O trecho já está definido. Escolha os detalhes para pedir a cotação.' : t('transfersPg.customIntro')}
                </p>
              </div>

              {!rotaDaVitrine && (
                <section className="bg-white rounded-2xl border border-gray-100 relative overflow-visible">
                  <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide px-4 pt-3 pb-2">{t('transfersPg.routeSection')}</p>
                  <div className="px-4 pb-4 space-y-3">
                    <div>
                      <label className="text-[10px] text-gray-400 font-semibold uppercase tracking-wide">{t('transfersPg.pickup')}</label>
                      <div className="mt-1">
                        <PlaceInput
                          value={customOrigin}
                          onChange={setCustomOrigin}
                          onPick={setCustomOriginMeta}
                          placeholder={t('transfersPg.placeSearchPlaceholder')}
                          dotClass="bg-brand"
                          sugestoes={{ tipo: 'proximos', ...proximos }}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-400 font-semibold uppercase tracking-wide">{t('transfersPg.destination')}</label>
                      <div className="mt-1">
                        <PlaceInput
                          value={customDest}
                          onChange={setCustomDest}
                          onPick={setCustomDestMeta}
                          placeholder={t('transfersPg.placeSearchPlaceholder')}
                          dotClass="border-2 border-gray-400 bg-transparent"
                          sugestoes={{ tipo: 'pontos', itens: pontos }}
                        />
                      </div>
                    </div>
                  </div>
                </section>
              )}
              <OpcoesCotacaoTranslado opcoes={opcoesCotacao} />

              {/* Data & Horário */}
              <section className="bg-white rounded-2xl border border-gray-100">
                <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide px-4 pt-3 pb-2">{rotaDaVitrine ? 'Data e horário da ida' : t('transfersPg.dateTimeSection')}</p>
                <div className="flex gap-2 px-4 pb-4">
                  <button aria-label={rotaDaVitrine ? 'Escolher data da ida' : undefined} onClick={() => setShowCustomDate(true)}
                    className="flex-1 flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2.5 active:scale-95 transition-transform">
                    <Calendar size={13} className="text-brand" />
                    <div className="text-left">
                      <p className="text-[9px] text-gray-400 leading-none">{t('transfersPg.dateLabel')}</p>
                      <p className="text-[12px] font-semibold text-gray-800 mt-0.5">{customDateLabel}</p>
                    </div>
                  </button>
                  <button onClick={() => customTimeRef.current?.showPicker?.() || customTimeRef.current?.focus()}
                    className="flex-1 flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2.5 active:scale-95 transition-transform relative">
                    <Clock size={13} className="text-brand" />
                    <div className="text-left flex-1">
                      <p className="text-[9px] text-gray-400 leading-none">{t('transfersPg.timeLabel')}</p>
                      <p className="text-[12px] font-semibold text-gray-800 mt-0.5">{customTime || t('transfersPg.select')}</p>
                    </div>
                    <input
                      ref={customTimeRef}
                      type="time"
                      value={customTime}
                      min={customMinTime}
                      onChange={e => setCustomTime(e.target.value)}
                      className="absolute inset-0 opacity-0 w-full cursor-pointer"
                    />
                  </button>
                </div>
              </section>
              {rotaDaVitrine && <VoltaCotacaoTranslado key={rotaDaVitrine.id} opcoes={opcoesCotacao} />}

              {/* Passageiros */}
              <section className="bg-white rounded-2xl border border-gray-100">
                <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide px-4 pt-3 pb-2">{t('transfersPg.passengersSection')}</p>
                <div className="flex items-center justify-between px-4 pb-4">
                  <div className="flex items-center gap-2">
                    <Users size={16} className="text-brand" />
                    <p className="text-[13px] font-bold text-gray-900">{t('transfersPg.passengersCount', { count: customPeople })}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => setCustomPeople(p => Math.max(1, p - 1))}
                      className="w-8 h-8 rounded-full border border-gray-200 flex items-center justify-center active:scale-95 transition-transform">
                      <Minus size={12} className="text-gray-600" />
                    </button>
                    <span className="text-[15px] font-bold text-gray-900 w-5 text-center tabular-nums">{customPeople}</span>
                    <button onClick={() => setCustomPeople(p => Math.min(20, p + 1))}
                      className="w-8 h-8 rounded-full bg-brand flex items-center justify-center active:scale-95 transition-transform">
                      <Plus size={12} className="text-white" />
                    </button>
                  </div>
                </div>
              </section>

              {/* Observações */}
              <section className="bg-white rounded-2xl border border-gray-100">
                <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide px-4 pt-3 pb-2">{t('transfersPg.notesSection')}</p>
                <div className="px-4 pb-4">
                  <textarea
                    rows={3}
                    value={customNotes}
                    onChange={e => setCustomNotes(e.target.value)}
                    placeholder={t('transfersPg.notesPlaceholderCustom')}
                    className="w-full text-[13px] text-gray-700 bg-gray-50 rounded-xl px-3 py-2.5 resize-none focus:outline-none focus:ring-1 focus:ring-brand/30 placeholder-gray-400"
                  />
                </div>
              </section>

              <CodigoIndicacao />

              {customError && (
                <p className="text-[12px] text-red-500 bg-red-50 rounded-xl px-4 py-2.5">{customError}</p>
              )}

              <div className="flex items-start gap-2 px-1 pb-16">
                <Info size={13} className="text-blue-400 shrink-0 mt-0.5" />
                <p className="text-[11px] text-gray-400 leading-relaxed">
                  {t('transfersPg.priceNoteCustom')}
                </p>
              </div>
            </>
          )}

          {showCustomDate && (
            <DateSheet value={customDate} onChange={setCustomDate} onClose={() => setShowCustomDate(false)} minDate={customMinDate} seasons={seasonsData || []} highSeasonMonths={highSeasonMonths} />
          )}
        </div>
      )}

      {/* ── FIXED ROUTE FORM ─────────────────────────────────── */}
      {mode === 'rota' && (
      <><div className="px-4 pt-4 space-y-3 lg:max-w-3xl lg:mx-auto">

        {rotasLidas && !todasRotas.length && <NadaProntoNaCidade cidade={region?.name} aoPedir={aceitaCotacao() ? pedirPersonalizado : null} />}

        {/* ROTAS POPULARES */}
        {routes.length > 0 && (
        <div className="t2026-routes">
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="flex items-center gap-2">
              <Route size={18} className="shrink-0 text-brand" />
              {busca ? 'Resultados' : routeOrigin ? `Saindo de ${shortPlace(routeOrigin)}` : t('transfersPg.popularRoutes')}
            </h2>
            {!busca && routes.length > popularRoutes.length && !routeOrigin && (
              <button
                onClick={() => setShowAllRoutes((v) => !v)}
                className="text-[11px] font-bold text-brand active:scale-95 transition-transform"
              >
                {showAllRoutes ? 'Ver menos' : `Ver todas (${routes.length})`}
              </button>
            )}
          </div>

          {/* Filtro por local de saída — só faz sentido com mais de uma saída
              e fora da busca por texto (que já recorta tudo). */}
          {!busca && originOptions.length > 1 && (
            <div className="flex gap-2 overflow-x-auto -mr-4 pr-4 pb-3" style={{ scrollbarWidth: 'none' }}>
              {/* Mesmas pastilhas da Lojinha (contorno laranja na ativa). */}
              <FilterChip label="Todas" ativo={routeOrigin === ''} onClick={() => setRouteOrigin('')} />
              {originOptions.map(({ name, count }) => (
                <FilterChip
                  key={name}
                  label={<>{shortPlace(name)} <span className="text-gray-400">{count}</span></>}
                  ativo={routeOrigin === name}
                  onClick={() => { setRouteOrigin((v) => (v === name ? '' : name)); setShowAllRoutes(false) }}
                />
              ))}
            </div>
          )}

          {routesShown.length === 0 ? (
            // Silencia o aviso quando a saída só tem voo exclusivo — ele
            // aparece logo abaixo, e dizer "nenhuma rota" seria mentira.
            exclusivasShown.length === 0 && (
              <p className="text-[12px] text-gray-400 bg-white/60 rounded-xl px-3 py-3">
                Nenhuma rota saindo daqui por enquanto.
              </p>
            )
          ) : routesExpanded ? (
            // Expandida: grade, para dar pra bater o olho em todas de uma vez.
            <div className="grid grid-cols-2 gap-3">
              {routesShown.map((r, i) => (
                <PresetCard
                  key={r.id}
                  route={r}
                  full
                  bg={GRADIENTS[i % GRADIENTS.length]}
                  active={origin === r.origin_name && dest === r.destination_name}
                  onSelect={() => (ehSobCotacao(r) ? abrirCotacaoDaRota(r) : setSheetRoute(r))}
                  inCart={cartIds.has(r.id)}
                  onToggleCart={ehSobCotacao(r) ? undefined : () => toggleRouteInCart(r)}
                  isFav={favs.has(r.id)}
                  onFav={() => toggleFav(r.id)}
                />
              ))}
            </div>
          ) : (
            <div className="flex gap-3 overflow-x-auto -mr-4 pr-4 pb-2 snap-x snap-mandatory" style={{ scrollbarWidth: 'none' }}>
              {routesShown.map((r, i) => (
                <PresetCard
                  key={r.id}
                  route={r}
                  bg={GRADIENTS[i % GRADIENTS.length]}
                  active={origin === r.origin_name && dest === r.destination_name}
                  onSelect={() => (ehSobCotacao(r) ? abrirCotacaoDaRota(r) : setSheetRoute(r))}
                  inCart={cartIds.has(r.id)}
                  onToggleCart={ehSobCotacao(r) ? undefined : () => toggleRouteInCart(r)}
                  isFav={favs.has(r.id)}
                  onFav={() => toggleFav(r.id)}
                />
              ))}
            </div>
          )}
        </div>
        )}

        {/* TRANSLADOS EXCLUSIVOS (helicóptero) — carrossel separado, para não
            misturar com as rotas comuns nem no preço nem na operação. */}
        {categoriasExclusivasShown.map((cat) => (
          <div key={cat.id}>
            <div className="flex items-baseline justify-between mb-2.5">
              {/* O título é o NOME DA CATEGORIA cadastrada no admin: criar uma
                  categoria nova já nomeia o carrossel dela. */}
              <p className="text-[13px] font-bold text-gray-700">{cat.nome}</p>
              <span className="text-[10px] font-bold text-brand bg-brand/10 px-2 py-0.5 rounded-full">
                Exclusivo
              </span>
            </div>
            <div className="flex gap-3 overflow-x-auto -mr-4 pr-4 pb-2 snap-x snap-mandatory" style={{ scrollbarWidth: 'none' }}>
              {cat.rotas.map((r) => (
                <ExclusiveCard
                  key={r.id}
                  route={r}
                  active={origin === r.origin_name && dest === r.destination_name}
                  onSelect={() => (ehSobCotacao(r) ? abrirCotacaoDaRota(r) : setSheetRoute(r))}
                  inCart={cartIds.has(r.id)}
                  onToggleCart={ehSobCotacao(r) ? undefined : () => toggleRouteInCart(r)}
                  isFav={favs.has(r.id)}
                  onFav={() => toggleFav(r.id)}
                />
              ))}
            </div>
          </div>
        ))}

      </div>

    </> )} {/* end mode === 'rota' */}

      {/* Bottom CTA — Custom ride */}
      {mode === 'custom' && !customSuccess && (
        <div className="fixed bottom-16 left-1/2 -translate-x-1/2 w-full max-w-[430px] px-4 pb-3 z-40">
          <button
            onClick={canCustomBook ? handleRequestQuote : undefined}
            disabled={customLoading || !canCustomBook}
            className={`w-full font-bold rounded-2xl py-4 text-[14px] flex items-center justify-center gap-2 transition-transform shadow-xl ${
              canCustomBook ? 'bg-brand text-white active:scale-[0.98] shadow-brand/20' : 'bg-gray-200 text-gray-400 cursor-not-allowed'
            }`}
          >
            <Send size={16} />
            {customLoading ? t('transfersPg.requesting') : opcoesCotacao.pendencia || t('transfersPg.requestQuote')}
          </button>
        </div>
      )}

      {/* Folha de detalhe: abre ao tocar num cartão de rota; o "Adicionar ao
          carrinho" é que leva ao carrinho (revisão antes de reservar). */}
      {sheetRoute && (
        <TransferSheet
          route={sheetRoute}
          onClose={() => setSheetRoute(null)}
          onAdd={() => { const r = sheetRoute; setSheetRoute(null); abrirNoCarrinho(r) }}
        />
      )}
    </div>

    <div className="hidden lg:block">
      <TransfersDesktop />
    </div>
    </>
  )
}


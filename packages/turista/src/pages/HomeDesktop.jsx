import { useAlugueis } from '../lib/useAlugueis'
import { useTelas } from '../lib/useTelas'
import { useTaxaJeriAdmin, terceiraAba } from '../lib/taxaJeriFeature'
import { Ticket as TaxaTicket } from 'lucide-react'
import { linkInterno } from '../lib/lojaAtual'
import { aceitaCotacao, logoDaMarca, nomeDaMarca } from '../lib/lojaAberta'
import { useState, useMemo, useEffect } from 'react'
import { useNavigate, useLocation, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import { rolarAteAncora } from '../lib/ancora'
import { precoDeEntrada } from '../lib/precoCartao'
import { ehSobCotacao, linkCotacaoDoPasseio } from '../lib/sobCotacao'
import { duracao } from '../lib/formato'
import { useRegion } from '../contexts/RegionContext'
import { useFavorites } from '../contexts/FavoritesContext'
import DesktopDatePicker from '../components/DesktopDatePicker'
import {
  Star, Clock, Heart, ArrowRight, Compass, Car, Users,
  ShieldCheck, MapPin, CalendarCheck, Headphones, Lock, RefreshCcw,
  ChevronDown, Instagram, Send, Sparkles, HeartHandshake, Plane,
  Sun, Search, Smartphone, Waves, Mountain, KeyRound, ParkingSquare, Route, Sunset, CarFront, MessageCircle,
} from 'lucide-react'
import { waSupportLink } from '../lib/support'
import { nomeDaCidade, nomeCurtoDaCidade, guiaDaCidade, tituloBannerRegional, imagemBannerRegional, etiquetaServico } from '../lib/homeRegional.mjs'

const fmtPrice   = (v) => `R$ ${Number(v || 0).toLocaleString('pt-BR')}`
const todayIso   = () => new Date().toISOString().slice(0, 10)

// Benefícios — bloco de confiança
const BENEFITS = [
  { icon: Headphones,    titleKey: 'localSupportTitle',  descKey: 'localSupportDesc' },
  { icon: Sparkles,      titleKey: 'quickBookingTitle',   descKey: 'quickBookingDesc' },
  { icon: Lock,          titleKey: 'securePayment',        descKey: 'securePaymentDesc' },
  { icon: RefreshCcw,    titleKey: 'cancelInApp',          descKey: 'cancelInAppDesc' },
]

// Diferenciais do transfer
const TRANSFER_PERKS = [
  { icon: Car,           key: 'comfortableVehicles' },
  { icon: Users,         key: 'experiencedDrivers' },
  { icon: Clock,         key: 'guaranteedPunctuality' },
  { icon: ShieldCheck,   key: 'onlineBooking' },
]

// Gradientes de fallback quando um tour não tem foto de capa
const FALLBACK_GRADIENTS = [
  'from-orange-400 via-orange-300 to-amber-200',
  'from-teal-500 via-cyan-400 to-blue-300',
  'from-amber-500 via-orange-400 to-pink-300',
  'from-emerald-500 via-teal-400 to-cyan-300',
  'from-rose-500 via-orange-400 to-amber-300',
  'from-indigo-500 via-purple-400 to-pink-300',
]

// Prevalece a categoria cadastrada, a mesma que aparece no filtro.
const tagFor = etiquetaServico

/* ── Card menor "Experiências em destaque" ─────────────────── */
function MiniTourCard({ tour, isFav, onToggleFav, gradient, onClick }) {
  const precoEntrada = precoDeEntrada(tour)
  const { t } = useTranslation()
  return (
    <button
      onClick={onClick}
      className="group text-left bg-white rounded-2xl overflow-hidden border border-gray-100 shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col"
    >
      <div className="relative aspect-[16/10] overflow-hidden">
        {tour?.cover_image_url ? (
          <img src={tour.cover_image_url} alt={tour.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
        ) : (
          <div className={`w-full h-full bg-gradient-to-br ${gradient}`} />
        )}
        <button
          onClick={(e) => { e.stopPropagation(); onToggleFav?.(tour.id) }}
          aria-label={t('homePg.favoriteAria')}
          className="absolute top-2 right-2 w-8 h-8 rounded-full bg-white/95 hover:bg-white shadow-sm flex items-center justify-center transition-colors"
        >
          <Heart size={14} className={isFav ? 'fill-red-500 text-red-500' : 'text-gray-500'} />
        </button>
      </div>
      <div className="p-3.5 flex flex-1 flex-col">
        <p className="font-bold text-gray-900 text-[15px] leading-tight line-clamp-1">{tour?.name}</p>
        <div className="flex items-center gap-2 text-[11px] text-gray-400 mt-1">
          {tour?.duration_hours && (
            <span className="inline-flex items-center gap-1"><Clock size={11} />{duracao(tour.duration_hours)}</span>
          )}
          {tour?.rating_average > 0 && (
            <span className="inline-flex items-center gap-1"><Star size={11} className="text-amber-400 fill-amber-400" />{tour.rating_average}</span>
          )}
        </div>
        <div className="mt-auto pt-2.5 border-t border-gray-50 flex items-end justify-between gap-2">
          {precoEntrada ? (
            <div>
              <p className="text-[10px] text-gray-400 leading-none">{t('homePg.fromLabel')}</p>
              <p className="text-brand font-extrabold text-[15px] leading-tight mt-0.5">{fmtPrice(precoEntrada.valor)}</p>
            </div>
          ) : (
            <p className="text-[12px] text-brand font-bold">{ehSobCotacao(tour) ? t('toursPg.card.quoteOnly') : t('homePg.checkPrices')}</p>
          )}
          <span className="text-[11px] text-brand font-semibold">{t('homePg.reserveArrow')}</span>
        </div>
      </div>
    </button>
  )
}

/* ── Card de rota de transfer em destaque (Serviços em destaque) ── */
function RouteMiniCard({ route, gradient, onClick }) {
  const { t } = useTranslation()
  // Rota sob cotação (128): sem preço — o clique abre o translado personalizado.
  const price = ehSobCotacao(route) ? 0 : (Number(route.from_price ?? route.default_price) || 0)
  return (
    <button
      onClick={onClick}
      className="group text-left bg-white rounded-2xl overflow-hidden border border-gray-100 shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col"
    >
      <div className="relative aspect-[16/10] overflow-hidden">
        {route.cover_image_url ? (
          <img
            src={route.cover_image_url} alt="" loading="lazy"
            className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div className={`absolute inset-0 bg-gradient-to-br ${gradient} flex items-center justify-center`}>
            <Plane size={40} className="text-white/30" />
          </div>
        )}
        <span className="absolute top-2 left-2 bg-black/35 backdrop-blur-sm text-white text-[10px] font-bold px-2.5 py-1 rounded-full">
          {t('homePg.transferBadge')}
        </span>
      </div>
      <div className="p-3.5 flex flex-1 flex-col">
        <p className="font-bold text-gray-900 text-[15px] leading-tight line-clamp-2">
          {route.origin_name} → {route.destination_name}
        </p>
        <div className="mt-auto pt-2.5 border-t border-gray-50 flex items-end justify-between gap-2">
          {price > 0 ? (
            <div>
              <p className="text-[10px] text-gray-400 leading-none">{t('homePg.privateFromLabel')}</p>
              <p className="text-brand font-extrabold text-[15px] leading-tight mt-0.5">{fmtPrice(price)}</p>
            </div>
          ) : (
            <p className="text-[12px] text-brand font-bold">{ehSobCotacao(route) ? t('transfersPg.quoteOnly') : t('homePg.checkPrices')}</p>
          )}
          <span className="text-[11px] text-brand font-semibold">{t('homePg.reserveArrow')}</span>
        </div>
      </div>
    </button>
  )
}

/* ── Card do "Seu próximo passeio" — imagem em cima, texto e CTA embaixo ── */
function FeaturedCard({ tour, tag, gradient, isFav, onToggleFav, onClick }) {
  const { t } = useTranslation()
  const precoEntrada = precoDeEntrada(tour)
  return (
    <div
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick?.() } }}
      className="group cursor-pointer bg-white rounded-2xl overflow-hidden border border-gray-100 shadow-sm hover:shadow-xl hover:-translate-y-0.5 transition-all flex flex-col focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
    >
      <div className="relative h-52 overflow-hidden">
        {tour?.cover_image_url ? (
          <img src={tour.cover_image_url} alt={tour.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
        ) : (
          <div className={`w-full h-full bg-gradient-to-br ${gradient}`} />
        )}
        {tag && (
          <span className="absolute top-3 left-3 bg-white/95 text-gray-800 text-[11px] font-bold px-3 py-1 rounded-full shadow-sm">
            {tag}
          </span>
        )}
        <button
          onClick={(e) => { e.stopPropagation(); onToggleFav?.(tour.id) }}
          aria-label={t('homePg.favoriteAria')}
          className="absolute top-2.5 right-2.5 w-9 h-9 rounded-full bg-white/95 hover:bg-white shadow-sm flex items-center justify-center transition-colors"
        >
          <Heart size={15} className={isFav ? 'fill-red-500 text-red-500' : 'text-gray-500'} />
        </button>
      </div>
      <div className="p-5 flex flex-col flex-1">
        <h3 className="font-extrabold text-gray-900 text-[17px] leading-snug line-clamp-1">{tour?.name}</h3>
        <p className="text-[13px] text-gray-500 mt-1 line-clamp-1">{tour?.short_description || ''}</p>
        <div className="mt-auto pt-4 flex items-end justify-between gap-3">
          <div className="min-w-0">
            {precoEntrada ? (
              <>
                <p className="text-[11px] text-gray-400 leading-none">{t('homePg.fromLabel')}</p>
                <p className="text-gray-900 font-extrabold text-[20px] leading-tight mt-0.5">
                  {fmtPrice(precoEntrada.valor)}
                  {precoEntrada.porPessoa && <span className="text-[11px] text-gray-400 font-medium"> {t('homePg.perPerson')}</span>}
                </p>
              </>
            ) : (
              <p className="text-brand font-bold text-[14px]">{ehSobCotacao(tour) ? t('toursPg.card.quoteOnly') : t('homePg.checkPrices')}</p>
            )}
          </div>
          <span className="inline-flex items-center gap-1 text-brand font-bold text-[13px] border border-brand/30 bg-brand/5 group-hover:bg-brand/10 rounded-xl px-4 py-2 transition-colors shrink-0">
            {t('homePg.viewDetails')} <ArrowRight size={14} />
          </span>
        </div>
      </div>
    </div>
  )
}

// Card do mosaico (PC): foto ocupando tudo, texto em branco por cima.
function MosaicoCard({ tour, grande, largo, tag, gradient, isFav, onToggleFav, onClick }) {
  const { t } = useTranslation()
  const precoEntrada = precoDeEntrada(tour)
  return (
    <div onClick={onClick} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick?.() } }}
      className={`group relative cursor-pointer overflow-hidden rounded-3xl shadow-sm hover:shadow-xl transition-shadow focus:outline-none focus-visible:ring-4 focus-visible:ring-brand/40 ${grande ? 'col-span-2 row-span-2' : largo ? 'col-span-2' : ''}`}>
      {tour?.cover_image_url
        ? <img src={tour.cover_image_url} alt={tour.name} className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-700" />
        : <div className={`absolute inset-0 bg-gradient-to-br ${gradient}`} />}
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
      {tag && <span className="absolute top-4 left-4 bg-white/95 text-gray-800 text-[11px] font-bold px-3 py-1 rounded-full shadow-sm">{tag}</span>}
      <button onClick={(e) => { e.stopPropagation(); onToggleFav?.(tour.id) }} aria-label={t('homePg.favoriteAria')}
        className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/90 hover:bg-white shadow-sm flex items-center justify-center">
        <Heart size={15} className={isFav ? 'fill-red-500 text-red-500' : 'text-gray-600'} />
      </button>
      <div className={`absolute inset-x-0 bottom-0 ${grande ? 'p-7' : 'p-5'}`}>
        <h3 className={`text-white font-extrabold leading-tight drop-shadow ${grande ? 'text-[30px] 2xl:text-[34px]' : 'text-[18px] line-clamp-2'}`}>{tour?.name}</h3>
        {grande && tour?.short_description && <p className="text-white/85 text-[14px] mt-2 line-clamp-2 max-w-[520px]">{tour.short_description}</p>}
        <div className="mt-3 flex items-end justify-between gap-3">
          <span className="text-white text-[14px] font-bold whitespace-nowrap">
            {precoEntrada
              ? <><span className="block text-[11px] font-semibold leading-none text-white/80">{t('homePg.fromLabel')}</span><span className="text-[18px] leading-tight">{fmtPrice(precoEntrada.valor)}</span></>
              : <span className="text-orange-300">{ehSobCotacao(tour) ? t('toursPg.card.quoteOnly') : t('homePg.checkPrices')}</span>}
          </span>
          <span className="inline-flex items-center gap-1.5 bg-white text-gray-900 group-hover:bg-brand group-hover:text-white font-bold text-[13px] rounded-full px-4 py-2 transition-colors shrink-0">
            {t('homePg.viewDetails')} <ArrowRight size={14} />
          </span>
        </div>
      </div>
    </div>
  )
}

// Ícone da pastilha de categoria por palavra-chave (os nomes vêm do admin).
// Ícone + cor de cada categoria (pastilhas da home no PC). Cada tipo de
// passeio tem a sua cor — antes era um traço cinza igual para todos.
function chipVisual(name = '') {
  const s = name.toLowerCase()
  if (/voo|panor|heli|aéreo|aereo/.test(s)) return { Icon: Plane, cor: 'from-sky-500 to-indigo-500' }
  if (/lago|lagoa|praia/.test(s)) return { Icon: Waves, cor: 'from-cyan-500 to-teal-500' }
  if (/aventura|adventure|trilha/.test(s)) return { Icon: Mountain, cor: 'from-emerald-500 to-lime-500' }
  if (/buggy|4x4|quadri/.test(s)) return { Icon: CarFront, cor: 'from-orange-500 to-amber-400' }
  if (/sol|sunset|pôr|por do/.test(s)) return { Icon: Sunset, cor: 'from-rose-500 to-orange-400' }
  return { Icon: Compass, cor: 'from-brand to-orange-400' }
}

// Faixa de confiança logo abaixo da busca (PC): só o que é verdade na Turiva.
const CONFIANCA = [
  [MessageCircle, 'from-emerald-500 to-green-400', 'trustNoSignupTitle', 'trustNoSignupDesc'],
  [ShieldCheck,   'from-teal-600 to-cyan-500',     'trustPayAfterTitle', 'trustPayAfterDesc'],
  [Users,         'from-orange-500 to-amber-400',  'trustLocalTitle',    'trustLocalDesc'],
  [Headphones,    'from-indigo-500 to-sky-500',    'trustSupportTitle',  'trustSupportDesc'],
]

// Esta tela busca os PRÓPRIOS dados. Já recebeu tudo por propriedade — nove
// delas — e quando a home de celular foi redesenhada o `<HomeDesktop />` passou
// a ser montado sem NENHUMA: o PC ficou meses mostrando "Nenhum passeio
// disponível nesta região" com o catálogo cheio, porque toda propriedade tinha
// valor padrão vazio e a tela não tinha como saber a diferença entre "não veio
// nada" e "não existe nada".
//
// As consultas usam as MESMAS chaves da home de celular, então o TanStack Query
// junta as duas: os dois blocos ficam montados ao mesmo tempo (um escondido por
// CSS) e mesmo assim sai uma requisição só de cada coisa.
export default function HomeDesktop() {
  const taxaAdmin = useTaxaJeriAdmin()
  const thirdService = terceiraAba(taxaAdmin)
  const { veiculos: alugueis } = useAlugueis(), telas = useTelas()
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const { hash } = useLocation()
  const { region, openPicker, userCoords, getServiceQuery } = useRegion()
  const { favs, toggleFav } = useFavorites()

  // Abrir turivabrasil.com/#sobre direto (link colado, favorito, aba restaurada)
  // também tem que cair na seção. O React Router não rola sozinho.
  useEffect(() => { if (hash) rolarAteAncora(hash.slice(1)) }, [hash])

  // Catálogo — a mesma chave e a mesma consulta da home de celular.
  const geo = getServiceQuery()
  const coarseLat = userCoords?.lat != null ? Math.round(userCoords.lat * 100) / 100 : null
  const coarseLon = userCoords?.lon != null ? Math.round(userCoords.lon * 100) / 100 : null
  const { data: toursData, isLoading } = useQuery({
    queryKey: ['tours', 'home', region?.id, coarseLat, coarseLon],
    queryFn:  () => api.getTours({ limit: 12, ...geo }),
  })
  const tours = Array.isArray(toursData?.tours) ? toursData.tours
              : Array.isArray(toursData)        ? toursData
              : []
  const featured = tours.slice(0, 10)

  // Banner do admin (Configurações → Aparência).
  const { data: settings } = useQuery({
    queryKey: ['public-settings'],
    queryFn:  () => api.getPublicSettings(),
    staleTime: 5 * 60 * 1000,
  })
  const bannerImg      = settings?.home_banner_image_url || null
  const bannerTitle    = settings?.home_banner_title     || null
  const bannerSubtitle = settings?.home_banner_subtitle  || null
  // Só aceita URL http(s) — um valor mal digitado no admin não vira link solto.
  const instagramUrl   = (() => {
    const bruto = String(settings?.instagram_url || '').trim()
    return /^https?:\/\/\S+$/i.test(bruto) ? bruto : null
  })()

  // Operadores parceiros — vitrine de confiança, só no PC.
  const { data: partnersData } = useQuery({
    queryKey: ['partners'],
    queryFn:  () => api.getPartners(),
    staleTime: 10 * 60 * 1000,
  })
  const partners = Array.isArray(partnersData) ? partnersData : []
  const partnersDaqui = partners.filter((p) => !region?.id || !Array.isArray(p.region_ids) || p.region_ids.includes(region.id)).slice(0, 24)
  // Nota geral REAL (média ponderada das notas dos operadores). Sem avaliação, não aparece.
  const notaGeral = useMemo(() => {
    let soma = 0, total = 0
    for (const p of partners) {
      const n = Number(p.rating_count) || 0, m = Number(p.rating_average) || 0
      if (n > 0 && m > 0) { soma += m * n; total += n }
    }
    return total > 0 ? { valor: soma / total, media: (soma / total).toFixed(1).replace('.', ','), total } : null
  }, [partners])

  // Nome do lugar — segue SEMPRE a região atual do app (localização
  // selecionada/detectada), e NUNCA o título do banner do admin: aquilo é texto
  // promocional livre, não um topônimo. Com o fallback antigo, um banner escrito
  // como "Descubra Jericoacoara" entrava nos encaixes de frase e produzia
  // "Viva o melhor de Descubra Jericoacoara", "Chegue em Descubra Jericoacoara"
  // e "momentos únicos em Descubra Jericoacoara". O banner do admin continua
  // aparecendo — como título próprio do hero, logo abaixo.
  const cidade = nomeDaCidade(region)
  const placeName = cidade || t('homePg.genericPlace')
  const placeShort = nomeCurtoDaCidade(region, placeName)
  const guiaLocal = guiaDaCidade(region)
  const headline = tituloBannerRegional(bannerTitle, region, {
    descobrir: cidade ? t('homePg.discoverPlace',{place:cidade}) : t('homePg.discoverDefault'),
    fallback: cidade ? t('homePg.heroHeadline',{place:placeName}) : t('homePg.discoverDefault'),
  })

  // Estado do box de busca
  const [aba,       setTab]       = useState('passeios') // 'passeios' | 'transfers'
  const tab = telas.transfers ? aba : 'passeios'         // loja sem translados: só passeios
  const [tOrigin,   setTOrigin]   = useState('')          // transfer: saindo de
  const [tDest,     setTDest]     = useState('')          // transfer: para onde
  const [date,      setDate]      = useState(todayIso())
  const [people,    setPeople]    = useState(2)
  const [search,    setSearch]    = useState('')          // busca livre (hero)
  const [chip,      setChip]      = useState('')          // categoria da seção "próximo passeio"

  const list = useMemo(() => {
    const src = featured?.length ? featured : tours
    return (Array.isArray(src) ? src : []).filter((t) => t)
  }, [tours, featured])

  // Pastilhas de categoria da seção "Seu próximo passeio" — do catálogo real
  // da região (nunca uma lista fixa). "Todos" volta a mostrar o topo.
  const homeCats = useMemo(() => {
    const m = new Map()
    for (const tr of list) { if (tr?.categories?.id) m.set(tr.categories.id, tr.categories.name) }
    return [...m.entries()].map(([id, name]) => ({ id, name })).filter((c) => c.name)
  }, [list])
  // Ao trocar a cidade, nunca deixe um filtro antigo esconder o catálogo local.
  useEffect(() => { setChip('') }, [region?.id])
  useEffect(() => { if (chip && !homeCats.some(c => c.id === chip)) setChip('') }, [chip, homeCats])
  const featuredList = useMemo(() => {
    const base = chip ? list.filter((tr) => tr?.categories?.id === chip) : list
    return base.slice(0, 5)
  }, [list, chip])

  // Alta temporada: datas exatas em laranja no calendário da busca.
  const { data: seasonsData } = useQuery({
    queryKey: ['seasons', region?.id],
    queryFn:  () => api.getSeasons(region?.id ? { region_id: region.id } : {}),
    staleTime: 10 * 60 * 1000,
    retry: 3,
  })
  const seasons = Array.isArray(seasonsData) ? seasonsData : []

  // Rotas predefinidas de transfer — alimentam os dropdowns "Saindo de" / "Para onde?"
  const { data: routesData, isPending: carregandoRotas } = useQuery({
    queryKey: ['transfer-routes', region?.id || null],
    queryFn:  () => api.getTransferRoutes(region?.id ? { region_id: region.id } : {}),
  })
  const routes = Array.isArray(routesData?.routes) ? routesData.routes
               : Array.isArray(routesData) ? routesData : []

  // Rotas que o admin destacou entram em "Serviços em destaque" junto dos
  // passeios. Sai da mesma consulta acima — não é uma segunda ida ao servidor.
  const featuredRoutes = useMemo(
    () => routes.filter((r) => r.is_featured && r.is_active !== false).slice(0, 6),
    [routes],
  )

  // Avaliações REAIS (mais recentes) — reputação dos operadores. Se ainda
  // não houver nenhuma, a seção some (nada de depoimento inventado).
  const { data: reviewsData } = useQuery({
    queryKey: ['home-reviews'],
    queryFn:  () => api.getCoopReviews({ limit: 6 }),
    staleTime: 60_000,
  })
  const homeReviews = Array.isArray(reviewsData?.reviews) ? reviewsData.reviews : []
  const routeOrigins = useMemo(() => [...new Set(routes.map((r) => r.origin_name))], [routes])
  // De onde saem as rotas desta cidade, para o cartão dos transfers.
  const saidas = new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(
    routeOrigins.filter((o) => o !== region?.name).slice(0, 5))
  const routeDests   = useMemo(
    () => [...new Set(routes.filter((r) => r.origin_name === tOrigin).map((r) => r.destination_name))],
    [routes, tOrigin],
  )

  // Origem padrão do transfer: prefere a região atual, senão Jericoacoara
  useEffect(() => {
    if (tOrigin && routeOrigins.includes(tOrigin)) return
    if (!routeOrigins.length) { setTOrigin(''); return }
    const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    setTOrigin(
      routeOrigins.find((o) => region?.name && norm(o).includes(norm(region.name)))
      || routeOrigins.find((o) => /jeri/i.test(o))
      || routeOrigins[0],
    )
  }, [routeOrigins, tOrigin, region?.name])

  // Se trocar a origem, o destino escolhido pode não existir mais na rota
  useEffect(() => {
    if (tDest && !routeDests.includes(tDest)) setTDest('')
  }, [routeDests, tDest])

  const topThree = list.slice(0, 3)
  const gridRest = list.slice(5, 11)
  const heroImg = imagemBannerRegional(region, bannerImg, list.find((t) => t.cover_image_url)?.cover_image_url)

  function handleSearch() {
    if (tab === 'transfers') {
      navigate('/transfers', { state: { origin: tOrigin, dest: tDest, date, people } })
    } else {
      navigate('/passeios', { state: { date, people, search: search.trim() || undefined } })
    }
  }

  return (
    <div className="w-full">
      {/* ── HERO IMERSIVO: foto de ponta a ponta, título grande em branco ── */}
      <section className="relative isolate overflow-hidden min-h-[520px] 2xl:min-h-[600px] flex items-start">
        {heroImg ? (
          <img src={heroImg} alt={placeName} className="absolute inset-0 -z-10 w-full h-full object-cover" />
        ) : (
          <div className="absolute inset-0 -z-10 bg-gradient-to-br from-[#0d3b46] via-[#1c8ba3] to-orange-300" />
        )}
        {/* Escurece à esquerda e embaixo: texto branco legível sobre qualquer foto. */}
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-black/70 via-black/35 to-black/0" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/55 via-transparent to-black/20" />

        <div className="w-full max-w-[1760px] mx-auto px-6 2xl:px-10 pt-16 2xl:pt-20 pb-36">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-white text-[13px] font-semibold px-3.5 py-1.5">
            <MapPin size={14} className="text-orange-300" /> {t('homePg.heroEyebrow', { place: placeName })}
          </span>
          <h1 className="mt-5 font-giro text-white font-extrabold leading-[1.02] text-[48px] xl:text-[60px] 2xl:text-[72px] max-w-[820px] drop-shadow-[0_2px_18px_rgba(0,0,0,.35)] break-words">
            {headline}
          </h1>
          <p className="mt-4 text-white/90 text-[18px] 2xl:text-[20px] font-medium leading-relaxed max-w-[560px]">
            {bannerSubtitle || t('homePg.heroTagline')}
          </p>
          {notaGeral && (
            <Link to="/avaliacoes" className="mt-5 inline-flex items-center gap-2 text-white text-[14px] font-semibold hover:underline">
              <span className="inline-flex">{[1,2,3,4,5].map((n) => <Star key={n} size={16} className={n <= Math.round(notaGeral.valor) ? 'fill-amber-400 text-amber-400' : 'text-white/40'} />)}</span>
              <span className="font-extrabold">{notaGeral.media}</span>
              <span className="text-white/80">· {t('homePg.heroRatingCount', { count: notaGeral.total })}</span>
            </Link>
          )}
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link to="/passeios" className="inline-flex items-center gap-2 bg-brand hover:bg-brand-600 text-white font-bold text-[15px] px-6 py-3.5 rounded-xl shadow-lg shadow-black/25 transition-colors">
              {t('homePg.heroCtaTours')} <ArrowRight size={17} />
            </Link>
            <a href={waSupportLink(t('homePg.heroWhatsText'))} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-2 bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/30 text-white font-bold text-[15px] px-6 py-3.5 rounded-xl transition-colors">
              <MessageCircle size={17} /> {t('homePg.heroCtaWhats')}
            </a>
          </div>
        </div>
      </section>

      {/* ── BARRA DE BUSCA (sobe por cima da foto) ── */}
      <div className="relative z-30 w-full max-w-[1760px] mx-auto px-6 2xl:px-10 -mt-24">
        <div className="flex items-end gap-1.5 pl-2">
          {[
            ['passeios', Compass, t('homePg.toursCardTitle')],
            telas.transfers && ['transfers', CarFront, t('homePg.transfersCardTitle')],
          ].filter(Boolean).map(([id, Icone, rotulo]) => (
            <button key={id} type="button" onClick={() => setTab(id)}
              className={`inline-flex items-center gap-2 rounded-t-2xl px-5 py-3 text-[14px] font-bold transition-colors ${
                tab === id ? 'bg-white text-gray-900' : 'bg-black/35 hover:bg-black/45 text-white backdrop-blur-md'
              }`}>
              <Icone size={17} className={tab === id ? 'text-brand' : ''} /> {rotulo}
            </button>
          ))}
          {aceitaCotacao() && <Link to="/passeio-personalizado" className="inline-flex items-center gap-2 rounded-t-2xl px-5 py-3 text-[14px] font-bold bg-black/35 hover:bg-black/45 text-white backdrop-blur-md transition-colors">
            <Route size={17} /> {t('homePg.svcCustomTitle')}
          </Link>}
          {(telas.aluguel ?? alugueis.length > 0) && <Link to="/aluguel" className="inline-flex items-center gap-2 rounded-t-2xl px-5 py-3 text-[14px] font-bold bg-black/35 hover:bg-black/45 text-white backdrop-blur-md transition-colors">
            <KeyRound size={17} /> {t('aluguelPg.aba')}
          </Link>}
          {telas.vagas && <Link to={thirdService} className="inline-flex items-center gap-2 rounded-t-2xl px-5 py-3 text-[14px] font-bold bg-black/35 hover:bg-black/45 text-white backdrop-blur-md transition-colors">
            {taxaAdmin ? <TaxaTicket size={17} className="shrink-0"/> : <ParkingSquare size={17}/>} {taxaAdmin ? t('taxaJeri.title') : t('homePg.svcParkingTitle')}
          </Link>}
        </div>
        <div className="bg-white rounded-2xl rounded-tl-none shadow-[0_18px_50px_-12px_rgba(0,0,0,.28)] border border-gray-100 p-2.5 flex items-stretch gap-1">
          {tab === 'transfers' ? (
            <>
              <div className="min-w-0 flex flex-col justify-center gap-0.5 px-4 py-2.5 rounded-xl hover:bg-gray-50 focus-within:bg-gray-50 transition-colors flex-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">{t('homePg.leavingFrom')}</label>
                <div className="relative w-full min-w-0">
                  <select value={tOrigin} onChange={(e) => setTOrigin(e.target.value)} className="text-[14px] font-semibold text-gray-800 bg-transparent outline-none appearance-none w-full min-w-0 truncate pr-5 cursor-pointer">
                    {routeOrigins.length === 0 && <option value="">{t(carregandoRotas ? 'homePg.loadingRoutes' : 'homePg.noRoutesInRegion')}</option>}
                    {routeOrigins.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                  <ChevronDown size={14} className="absolute right-0 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                </div>
              </div>
              <div className="w-px bg-gray-100 my-2" />
              <div className="min-w-0 flex flex-col justify-center gap-0.5 px-4 py-2.5 rounded-xl hover:bg-gray-50 focus-within:bg-gray-50 transition-colors flex-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">{t('homePg.whereTo')}</label>
                <div className="relative w-full min-w-0">
                  <select value={tDest} onChange={(e) => setTDest(e.target.value)} className="text-[14px] font-semibold text-gray-800 bg-transparent outline-none appearance-none w-full min-w-0 truncate pr-5 cursor-pointer">
                    <option value="">{routeDests.length ? t('homePg.selectDestination') : t('homePg.chooseOriginFirst')}</option>
                    {routeDests.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                  <ChevronDown size={14} className="absolute right-0 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="min-w-0 flex flex-col justify-center gap-0.5 px-4 py-2.5 rounded-xl hover:bg-gray-50 focus-within:bg-gray-50 transition-colors flex-[1.6]">
                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">{t('homePg.searchWhatLabel')}</label>
                <div className="flex items-center gap-2 min-w-0">
                  <Search size={15} className="text-brand shrink-0" />
                  <input value={search} onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleSearch() }}
                    placeholder={t('homePg.searchPlaceholder')}
                    className="w-full min-w-0 text-[14px] font-semibold text-gray-800 placeholder-gray-400 placeholder:font-normal bg-transparent outline-none" />
                </div>
              </div>
              <div className="w-px bg-gray-100 my-2" />
              <button type="button" onClick={openPicker} className="min-w-0 flex flex-col justify-center gap-0.5 px-4 py-2.5 rounded-xl hover:bg-gray-50 focus-within:bg-gray-50 transition-colors flex-1 text-left">
                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">{t('homePg.leavingFrom')}</span>
                <span className="flex items-center gap-1.5 min-w-0">
                  <MapPin size={14} className="text-brand shrink-0" />
                  <span className="text-[14px] font-semibold text-gray-800 truncate">{region?.name || t('homePg.selectRegion')}</span>
                </span>
              </button>
            </>
          )}
          <div className="w-px bg-gray-100 my-2" />
          <div className="min-w-0 flex flex-col justify-center gap-0.5 px-4 py-2.5 rounded-xl hover:bg-gray-50 focus-within:bg-gray-50 transition-colors w-[170px] shrink-0">
            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">{t('homePg.dateLabel')}</label>
            <DesktopDatePicker valueIso={date} onChange={setDate} minIso={todayIso()} seasons={seasons} />
          </div>
          <div className="w-px bg-gray-100 my-2" />
          <div className="min-w-0 flex flex-col justify-center gap-0.5 px-4 py-2.5 rounded-xl hover:bg-gray-50 focus-within:bg-gray-50 transition-colors w-[150px] shrink-0">
            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">{t('homePg.peopleLabel')}</label>
            <div className="relative w-full min-w-0">
              <select value={people} onChange={(e) => setPeople(Number(e.target.value))} className="text-[14px] font-semibold text-gray-800 bg-transparent outline-none appearance-none w-full min-w-0 truncate pr-5 cursor-pointer">
                {[1,2,3,4,5,6,7,8,9,10,12,15,20].map((n) => (
                  <option key={n} value={n}>{n} {t(n !== 1 ? 'homePg.personPlural' : 'homePg.personSingular')}</option>
                ))}
              </select>
              <ChevronDown size={14} className="absolute right-0 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            </div>
          </div>
          <button onClick={handleSearch}
            className="shrink-0 inline-flex items-center justify-center gap-2 bg-brand hover:bg-brand-600 text-white font-bold text-[15px] rounded-xl px-7 transition-colors shadow-md shadow-brand/30">
            <Search size={17} /> {tab === 'transfers' ? t('homePg.searchTransfersCta') : t('homePg.searchToursCta')}
          </button>
        </div>

        {/* Faixa de confiança: o que tira o medo de pedir. */}
        <div className="mt-5 grid grid-cols-2 xl:grid-cols-4 gap-3">
          {CONFIANCA.map(([Icone, cor, titulo, texto]) => (
            <div key={titulo} className="flex items-center gap-3 rounded-2xl bg-white border border-gray-100 shadow-sm px-4 py-3.5">
              <span className={`w-11 h-11 rounded-xl bg-gradient-to-br ${cor} text-white flex items-center justify-center shrink-0 shadow-sm`}>
                <Icone size={20} strokeWidth={2.2} />
              </span>
              <span className="min-w-0">
                <span className="block text-[14px] font-extrabold text-gray-900 leading-tight">{t(`homePg.${titulo}`)}</span>
                <span className="block text-[12px] text-gray-500 leading-snug mt-0.5">{t(`homePg.${texto}`)}</span>
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* ── SEU PRÓXIMO PASSEIO COMEÇA AQUI ─────────────────── */}
      <section className="mt-12 w-full max-w-[1760px] mx-auto px-4 lg:px-6 2xl:px-10">
        <div className="flex items-end justify-between gap-6 mb-5">
          <div>
            <h2 className="flex items-center gap-2.5 text-[28px] font-extrabold text-gray-900 leading-tight">
              {t('homePg.nextTourHeading')} <Sun size={26} className="text-brand shrink-0" strokeWidth={2.2} />
            </h2>
            <p className="text-[13px] text-gray-500 mt-1">{t('homePg.nextTourSubtitle')}</p>
          </div>
          <Link to="/passeios" className="hidden lg:inline-flex items-center gap-1 text-[14px] font-semibold text-brand hover:gap-1.5 transition-all shrink-0">
            {t('homePg.viewAllToursLink')} <ArrowRight size={16} />
          </Link>
        </div>

        {/* Pastilhas de categoria */}
        {homeCats.length > 0 && (
          <div className="flex items-center gap-2.5 overflow-x-auto scrollbar-hide pb-1 mb-5">
            <button
              onClick={() => setChip('')}
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-5 py-[13px] text-[13px] font-semibold transition-all ${
                !chip ? 'bg-brand text-white shadow-sm shadow-brand/25' : 'bg-white text-gray-700 border border-gray-100 shadow-sm hover:border-gray-200'
              }`}
            >
              {t('homePg.chipAll')}
            </button>
            {homeCats.map((c) => {
              const { Icon, cor } = chipVisual(c.name)
              const ativo = chip === c.id
              return (
                <button
                  key={c.id}
                  onClick={() => setChip(ativo ? '' : c.id)}
                  className={`shrink-0 inline-flex items-center gap-2 rounded-full pl-1.5 pr-4 py-1.5 text-[13px] font-semibold transition-all ${
                    ativo ? 'bg-brand text-white shadow-sm shadow-brand/25' : 'bg-white text-gray-700 border border-gray-100 shadow-sm hover:border-gray-200'
                  }`}
                >
                  <span className={`w-8 h-8 rounded-full flex items-center justify-center ${ativo ? 'bg-white/20' : `bg-gradient-to-br ${cor}`} text-white`}>
                    <Icon size={15} strokeWidth={2.3} />
                  </span>
                  {c.name}
                </button>
              )
            })}
          </div>
        )}

        {isLoading ? (
          <div className="h-56 flex items-center justify-center">
            <div className="w-8 h-8 border-2 border-brand border-t-transparent rounded-full animate-spin" />
          </div>
        ) : featuredList.length === 0 ? (
          <div className="text-center text-gray-400 py-12 border border-dashed border-gray-200 rounded-2xl">
            {t('homePg.noToursInRegion')}
          </div>
        ) : (
          // Mosaico: o primeiro passeio em destaque grande, os outros ao lado.
          // Loja com poucos serviços: 4 fecham o mosaico com o último largo; 1 ou
          // 2 ficam lado a lado, sem mosaico.
          <div className={`grid gap-4 ${featuredList.length < 3 ? `h-[380px] ${featuredList.length === 2 ? 'grid-cols-2' : ''}` : `h-[520px] 2xl:h-[600px] grid-rows-2 ${featuredList.length === 3 ? 'grid-cols-3' : 'grid-cols-4'}`}`}>
            {featuredList.map((tour, i) => (
              <MosaicoCard
                key={tour.id}
                tour={tour}
                grande={i === 0 && featuredList.length > 2}
                largo={i === 3 && featuredList.length === 4}
                tag={tagFor(tour)}
                gradient={FALLBACK_GRADIENTS[i % FALLBACK_GRADIENTS.length]}
                isFav={favs?.has?.(tour.id)}
                onToggleFav={toggleFav}
                onClick={() => navigate(ehSobCotacao(tour) ? linkCotacaoDoPasseio(tour) : `/passeios/${tour.id}`)}
              />
            ))}
          </div>
        )}
      </section>

      {/* ── COMO FUNCIONA ─────────────────────────────────────── */}
      <section className="mt-12 w-full max-w-[1760px] mx-auto px-4 lg:px-6 2xl:px-10">
        <div className="rounded-3xl bg-white border border-gray-100 shadow-sm p-8 2xl:p-10 grid grid-cols-[minmax(0,.8fr)_minmax(0,2fr)] gap-10 items-center">
          <div>
            <p className="text-brand text-[12px] font-bold uppercase tracking-[.18em]">{t('homePg.howEyebrow')}</p>
            <h2 className="mt-2 text-[30px] font-extrabold text-gray-900 leading-tight">{t('homePg.howTitle')}</h2>
            <p className="mt-2 text-[14px] text-gray-500 leading-relaxed">{t('homePg.howDesc')}</p>
          </div>
          <ol className="grid grid-cols-3 gap-5">
            {[['howStep1Title', 'howStep1Desc', Search], ['howStep2Title', 'howStep2Desc', MessageCircle], ['howStep3Title', 'howStep3Desc', CalendarCheck]].map(([tt, dd, Icone], n) => (
              <li key={tt} className="relative rounded-2xl bg-gray-50 p-5">
                <span className="absolute top-4 right-5 text-[44px] font-black text-gray-200 leading-none">{n + 1}</span>
                <span className="w-12 h-12 rounded-2xl bg-brand text-white flex items-center justify-center shadow-md shadow-brand/30"><Icone size={22} /></span>
                <p className="mt-4 text-[16px] font-extrabold text-gray-900">{t(`homePg.${tt}`)}</p>
                <p className="mt-1 text-[13px] text-gray-500 leading-relaxed">{t(`homePg.${dd}`)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ── SERVIÇOS EM DESTAQUE (passeios + rotas de transfer) ── */}
      <section className="mt-8 w-full max-w-[1760px] mx-auto px-4 lg:px-6 2xl:px-10">
        <div className="flex items-end justify-between mb-5">
          <div>
            <h2 className="text-[24px] font-extrabold text-gray-900">{t('homePg.featuredServicesTitle')}</h2>
            <p className="text-[13px] text-gray-500 mt-1">{t('homePg.featuredServicesSubtitle')}</p>
          </div>
          <Link to="/passeios" className="inline-flex items-center gap-1 text-[14px] font-semibold text-brand hover:gap-1.5 transition-all">
            {t('homePg.viewAllTours')} <ArrowRight size={16} />
          </Link>
        </div>
        {gridRest.length === 0 && featuredRoutes.length === 0 && !isLoading ? (
          <div className="text-center text-gray-400 py-8 border border-dashed border-gray-200 rounded-2xl">
            {t('homePg.comingSoonTours')}
          </div>
        ) : (
          <div className="vitrine">
          <div className="vitrine-grade">
            {gridRest.map((tour, i) => (
              <MiniTourCard
                key={tour.id}
                tour={tour}
                isFav={favs?.has?.(tour.id)}
                onToggleFav={toggleFav}
                gradient={FALLBACK_GRADIENTS[i % FALLBACK_GRADIENTS.length]}
                onClick={() => navigate(ehSobCotacao(tour) ? linkCotacaoDoPasseio(tour) : `/passeios/${tour.id}`)}
              />
            ))}
            {featuredRoutes.map((r, i) => (
              <RouteMiniCard
                key={`route-${r.id}`}
                route={r}
                gradient={FALLBACK_GRADIENTS[(i + 1) % FALLBACK_GRADIENTS.length]}
                // Rota sob cotação: Translados abre direto no personalizado,
                // com origem e destino desta rota (cotacaoRotaId).
                onClick={() => navigate('/transfers', { state: { origin: r.origin_name, dest: r.destination_name,
                  ...(ehSobCotacao(r) ? { cotacaoRotaId: r.id } : {}) } })}
              />
            ))}
            {/* Fecha a última fileira: o convite ocupa o que sobrar dela. */}
            <Link
              to="/passeios"
              className="vitrine-convite group relative overflow-hidden rounded-2xl border border-dashed border-brand/35 bg-gradient-to-br from-orange-50 via-white to-amber-50 p-6 flex flex-col justify-center hover:border-brand/60 transition-colors"
            >
              <span className="w-11 h-11 rounded-2xl bg-white shadow-sm flex items-center justify-center">
                <Compass size={20} className="text-brand" />
              </span>
              <p className="mt-4 text-[18px] font-extrabold text-gray-900 leading-tight">{t('homePg.moreToursTitle', { place: placeShort })}</p>
              <p className="mt-1.5 text-[13px] text-gray-500 max-w-[380px]">{t('homePg.moreToursText')}</p>
              <span className="mt-4 inline-flex items-center gap-1.5 text-[14px] font-bold text-brand group-hover:gap-2 transition-all">
                {t('homePg.viewAllToursLink')} <ArrowRight size={16} />
              </span>
            </Link>
          </div>
          </div>
        )}
      </section>

      {/* ── FAIXA DE TRANSFERS ──────────────────────────────── */}
      {routes.length > 0 && (
      <section className="mt-8 w-full max-w-[1760px] mx-auto px-4 lg:px-6 2xl:px-10">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0d3b46] via-[#155e75] to-[#1c8ba3] p-10 lg:p-12">
          {/* Ornamentos */}
          <div className="absolute -top-24 -right-24 w-80 h-80 rounded-full bg-white/5" />
          <div className="absolute -bottom-32 -left-16 w-96 h-96 rounded-full bg-white/5" />

          <div className="relative grid grid-cols-2 gap-8 items-center">
            <div>
              <h2 className="text-white font-extrabold text-[32px] leading-tight">
                {t('homePg.transferBannerTitle', { place: placeName })} <br /><span className="italic text-orange-300">{t('homePg.transferBannerSubtitle')}</span>
              </h2>
              {saidas && (
                <p className="text-white/85 text-[15px] mt-4 leading-relaxed max-w-md">
                  {t('homePg.transferBannerDesc', { places: saidas })}
                </p>
              )}
              <button
                onClick={() => navigate('/transfers')}
                className="mt-6 inline-flex items-center gap-2 bg-brand hover:bg-brand-600 text-white font-bold text-[14px] px-6 py-3 rounded-xl transition-colors shadow-lg shadow-black/20"
              >
                {t('homePg.viewTransfers')} <ArrowRight size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 relative z-10">
              {TRANSFER_PERKS.map(({ icon: Icon, key }) => (
                <div key={key} className="flex items-center gap-3 bg-white/10 backdrop-blur-sm rounded-xl px-4 py-3 border border-white/10">
                  <div className="w-9 h-9 rounded-lg bg-brand/90 flex items-center justify-center">
                    <Icon size={17} className="text-white" />
                  </div>
                  <p className="text-white font-semibold text-[14px]">{t(`homePg.${key}`)}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
      )}

      {/* ── BENEFÍCIOS ───────────────────────────────────────── */}
      {/* `scroll-mt-20` desconta o cabeçalho fixo: sem ele o topo da seção para
          EMBAIXO da barra e o clique em "Sobre nós" parece não ter feito nada. */}
      <section id="sobre" className="scroll-mt-20 mt-8 w-full max-w-[1760px] mx-auto px-4 lg:px-6 2xl:px-10">
        <div className="grid grid-cols-4 gap-4">
          {BENEFITS.map(({ icon: Icon, titleKey, descKey }) => (
            <div key={titleKey} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
              <div className="w-12 h-12 rounded-xl bg-brand/10 flex items-center justify-center mb-4">
                <Icon size={22} className="text-brand" />
              </div>
              <p className="font-extrabold text-gray-900 text-[15px]">{t(`homePg.${titleKey}`)}</p>
              <p className="text-[12px] text-gray-500 mt-1 leading-relaxed">{t(`homePg.${descKey}`)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── OPERADORES PARCEIRAS ───────────────────────────── */}
      {partnersDaqui.length > 0 && (
        <section className="mt-8 w-full max-w-[1760px] mx-auto px-4 lg:px-6 2xl:px-10">
          <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-8">
            <div className="flex items-center gap-3 mb-5">
              <div className="w-11 h-11 rounded-xl bg-teal-50 flex items-center justify-center shrink-0">
                <HeartHandshake size={20} className="text-teal-600" />
              </div>
              <div>
                <h2 className="text-[20px] font-extrabold text-gray-900 leading-tight">{t('homePg.partnersTitle')}</h2>
                <p className="text-[13px] text-gray-400">{t('homePg.partnersDescDesktop')}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {partnersDaqui.map((p) => (
                <Link key={p.id} to={`/avaliacoes?operator=${p.id}`}
                  className="flex items-center gap-2.5 bg-gray-50 hover:bg-gray-100 rounded-full pl-1.5 pr-4 py-1.5 transition-colors">
                  <div className="w-8 h-8 rounded-full bg-gray-200 overflow-hidden shrink-0">
                    {p.profile_photo_url
                      ? <img src={p.profile_photo_url} alt="" className="w-full h-full object-cover" />
                      : <div className="w-full h-full flex items-center justify-center text-[11px] font-bold text-gray-500">{(p.full_name || '?')[0].toUpperCase()}</div>}
                  </div>
                  <span className="text-[13px] font-semibold text-gray-700">{p.full_name}</span>
                  {Number(p.rating_count) > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-[12px] font-bold text-amber-600">
                      <Star size={11} className="fill-amber-400 text-amber-400" />
                      {p.rating_average}
                    </span>
                  )}
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── DEPOIMENTOS (REAIS) ──────────────────────────────── */}
      {homeReviews.length > 0 && (
        <section className="mt-10 w-full max-w-[1760px] mx-auto px-4 lg:px-6 2xl:px-10">
          <div className="flex items-end justify-between mb-6">
            <div>
              <h2 className="text-[26px] font-extrabold text-gray-900">{t('homePg.testimonialsTitle')}</h2>
              <p className="text-[13px] text-gray-500 mt-1">{t('homePg.testimonialsSubtitle', { place: placeShort })}</p>
            </div>
            <Link to="/avaliacoes" className="text-[14px] font-semibold text-brand inline-flex items-center gap-1 hover:gap-1.5 transition-all">
              {t('homePg.viewMoreReviews')} <ArrowRight size={16} />
            </Link>
          </div>
          <div className="grid grid-cols-2 xl:grid-cols-3 gap-4">
            {homeReviews.map((r) => (
              <div key={r.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 flex flex-col">
                <div className="flex items-center gap-1 mb-3">
                  {[1,2,3,4,5].map((s) => (
                    <Star key={s} size={16}
                      className={s <= r.rating ? 'fill-amber-400 text-amber-400' : 'text-gray-200'} />
                  ))}
                </div>
                {r.comment
                  ? <p className="text-gray-700 text-[14px] leading-relaxed">"{r.comment}"</p>
                  : <p className="text-gray-400 text-[14px] italic">{t(r.rating > 1 ? 'homePg.ratedWithStarsPlural' : 'homePg.ratedWithStarsSingular', { rating: r.rating })}</p>}
                <div className="mt-4 pt-4 border-t border-gray-50 flex items-center gap-3">
                  {r.author_photo
                    ? <img src={r.author_photo} alt={r.author_name} className="w-9 h-9 rounded-full object-cover" />
                    : <div className="w-9 h-9 rounded-full bg-gradient-to-br from-orange-400 to-amber-300 flex items-center justify-center text-white font-bold text-[13px]">
                        {String(r.author_name || 'T')[0]}
                      </div>}
                  <div className="min-w-0">
                    <p className="text-[13px] font-bold text-gray-900 leading-tight truncate">{r.author_name}</p>
                    <p className="text-[11px] text-gray-400 truncate">
                      {r.service_name}{r.operator_name ? ` · ${r.operator_name}` : ''}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── CTA FINAL ────────────────────────────────────────── */}
      <section className="mt-10 w-full max-w-[1760px] mx-auto px-4 lg:px-6 2xl:px-10">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#1c8ba3] via-[#0d3b46] to-[#0a2e37] p-10 lg:p-12">
          <div className="absolute -top-16 -right-10 w-64 h-64 rounded-full bg-brand/20 blur-2xl" />
          <div className="relative flex items-center justify-between gap-8">
            <div className="max-w-2xl">
              <h2 className="text-white font-extrabold text-[28px] leading-tight">
                {t('homePg.ctaFinalTitle', { place: placeName })}
              </h2>
              <p className="text-white/85 text-[15px] mt-3">
                {t('homePg.ctaFinalDesc')}
              </p>
            </div>
            <div className="flex items-center gap-4 shrink-0">
              <button
                onClick={() => navigate('/passeios')}
                className="inline-flex items-center gap-2 bg-brand hover:bg-brand-600 text-white font-bold text-[15px] px-7 py-3.5 rounded-xl transition-colors shadow-lg shadow-black/30"
              >
                {t('homePg.startBooking')} <ArrowRight size={16} />
              </button>
              <div className="hidden xl:flex items-center gap-2 text-white/80 text-[12px] max-w-[180px] leading-snug">
                <Lock size={16} className="text-brand shrink-0" />
                {t('homePg.trackBookingPlatform')}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── FOOTER ───────────────────────────────────────────── */}
      <footer className="mt-16 border-t border-gray-100 pt-10 pb-8 bg-white">
        <div className="max-w-[1760px] mx-auto px-4 lg:px-6 2xl:px-10">
        <div className="grid grid-cols-4 gap-8 mb-8">
          <div>
            <div className="flex items-center gap-2 mb-3">
              <img src={logoDaMarca()} alt="" className="w-8 h-8 rounded-lg" />
              <p className="font-giro font-bold text-[15px] text-gray-900 tracking-wide">{nomeDaMarca('TURIVA')}</p>
            </div>
            <p className="text-[12px] text-gray-500 leading-relaxed">
              {t('homePg.footerDesc')}
            </p>
            {/* href="#" recarregava a home e parecia link quebrado. Só aparece
                quando o perfil está configurado no admin (instagram_url) — sem
                perfil, nada de ícone morto. */}
            {instagramUrl && (
              <div className="flex items-center gap-3 mt-4">
                <a
                  href={instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center transition-colors"
                  aria-label={t('homePg.instagramAria')}
                >
                  <Instagram size={14} className="text-gray-600" />
                </a>
              </div>
            )}
          </div>

          <div>
            <p className="text-[13px] font-bold text-gray-900 mb-3">{t('homePg.footerExploreTitle')}</p>
            <ul className="space-y-2 text-[13px] text-gray-500">
              {guiaLocal && <li><a href={linkInterno(guiaLocal)} className="hover:text-brand transition-colors">{t('homePg.guideOf',{place:cidade})}</a></li>}
              <li><Link to="/passeios"  className="hover:text-brand transition-colors">{t('homePg.toursCardTitle')}</Link></li>
              {telas.transfers && <li><Link to="/transfers" className="hover:text-brand transition-colors">{t('homePg.transfersCardTitle')}</Link></li>}
              <li><Link to="/eventos"   className="hover:text-brand transition-colors">{cidade ? t('homePg.discoverPlace',{place:cidade}) : t('homePg.discoverDefault')}</Link></li>
              <li><Link to="/minhas-reservas" className="hover:text-brand transition-colors">{t('homePg.footerMyBookings')}</Link></li>
              <li><Link to="/afiliado"  className="hover:text-brand transition-colors">{t('homePg.footerAffiliate')}</Link></li>
            </ul>
          </div>

          <div>
            <p className="text-[13px] font-bold text-gray-900 mb-3">{t('homePg.footerCategoriesTitle')}</p>
            <ul className="space-y-2 text-[13px] text-gray-500">
              <li><span className="hover:text-brand transition-colors cursor-pointer">{t('homePg.categoryPrivateTours')}</span></li>
              <li><span className="hover:text-brand transition-colors cursor-pointer">{t('homePg.categorySharedTours')}</span></li>
              <li><span className="hover:text-brand transition-colors cursor-pointer">{t('homePg.categoryAirportTransfer')}</span></li>
              <li><span className="hover:text-brand transition-colors cursor-pointer">{t('homePg.categoryCustomTransfer')}</span></li>
            </ul>
          </div>

          <div>
            <p className="text-[13px] font-bold text-gray-900 mb-3">{t('homePg.footerSupportTitle')}</p>
            <ul className="space-y-2 text-[13px] text-gray-500">
              <li>
                <Link to="/minhas-reservas" className="hover:text-brand transition-colors inline-flex items-center gap-1.5">
                  <Send size={12} /> {t('homePg.bookingCenter')}
                </Link>
              </li>
              <li><Link to="/termos"     className="hover:text-brand transition-colors">{t('homePg.termsOfUse')}</Link></li>
              <li><Link to="/privacidade" className="hover:text-brand transition-colors">{t('homePg.privacyPolicy')}</Link></li>
              <li>
                <button onClick={openPicker} className="hover:text-brand transition-colors inline-flex items-center gap-1.5">
                  <MapPin size={12} /> {region?.name || t('homePg.selectRegion')}
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-gray-100 pt-5 flex items-center justify-between text-[11px] text-gray-400">
          <p>{t('homePg.footerCopyright', { year: new Date().getFullYear() })}</p>
          <p>{t('homePg.footerMadeWithPrefix')} <span className="text-brand">♥</span> {t('homePg.footerMadeWithSuffix')}</p>
        </div>
        </div>
      </footer>
    </div>
  )
}

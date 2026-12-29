import { nomeDaMarca } from '../lib/lojaAberta'
import { useState, useMemo, useEffect } from 'react'
import SharedPassengerInput, { nextSharedPassengerCount } from '../components/tours/SharedPassengerInput'
import { useParams, useNavigate, useLocation, Link, Navigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { somenteServicos, somenteTransporte, capacidadeDaCombinacao } from '../lib/transporte'
import { useAuth } from '../contexts/AuthContext'
import { useRegion } from '../contexts/RegionContext'
import { PageSpinner } from '../components/ui/Spinner'
import Card from '../components/ui/Card'
import OriginPicker from '../components/OriginPicker'
import ServicosAdicionais from '../components/ServicosAdicionais'
import VeiculosSobCotacao from '../components/VeiculosSobCotacao'
import { useVeiculosSobCotacao } from '../lib/veiculosSobCotacao'
import { abrirCotacao, marcadosParaCotar } from '../lib/pedirCotacao'
import { temEmbarqueFixo } from '../lib/embarqueFixo'
import TourReviews from '../components/TourReviews'
import { useMoeda } from '../lib/moeda'
import { setSEO } from '../lib/seo'
import { trackViewContent } from '../lib/marketing'
import { precoDeEntrada } from '../lib/precoCartao'
import { ehSobCotacao, linkCotacaoDoPasseio } from '../lib/sobCotacao'
import { duracao, hora } from '../lib/formato'
import {
  Clock, Users, ChevronLeft, CheckCircle, XCircle,
  Zap, Sun, Waves, Anchor, UserCheck,
  Plus, Minus, MapPin, Bus, Info,
} from 'lucide-react'

const CATEGORY_ICONS = {
  'buggy':      Zap,
  'por-do-sol': Sun,
  'lagoas':     Waves,
  'barco':      Anchor,
}

function fmt(value) {
  return `R$ ${Number(value).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
}

const priceOf = (v) => Number(v?.base_price || 0)

function suggest(vehicles, people, filter = 'recommended') {
  if (!vehicles.length) return null
  // somenteTransporte: guia/serviço adicional nunca vira sugestão de veículo.
  const ok = somenteTransporte(vehicles)
    .filter(v => v.is_private_allowed !== false && v.is_tour_allowed !== false)
  if (!ok.length) return null
  const fits = ok.filter(v => v.seat_capacity >= people)

  if (filter === 'economico') {
    const cheapestFit = fits.slice().sort((a, b) => priceOf(a) - priceOf(b))[0]
    if (cheapestFit) return { vehicle: cheapestFit, qty: 1 }
    const cheapest = ok.slice().sort((a, b) => priceOf(a) - priceOf(b))[0]
    return { vehicle: cheapest, qty: Math.ceil(people / cheapest.seat_capacity) }
  }

  if (filter === 'conforto') {
    const roomiestFit = fits.slice().sort((a, b) => b.seat_capacity - a.seat_capacity)[0]
    if (roomiestFit) return { vehicle: roomiestFit, qty: 1 }
    const biggest = ok.slice().sort((a, b) => b.seat_capacity - a.seat_capacity)[0]
    return { vehicle: biggest, qty: Math.ceil(people / biggest.seat_capacity) }
  }

  const single = fits.slice().sort((a, b) => a.seat_capacity - b.seat_capacity)[0]
  if (single) return { vehicle: single, qty: 1 }
  const biggest = ok.slice().sort((a, b) => b.seat_capacity - a.seat_capacity)[0]
  if (!biggest) return null
  return { vehicle: biggest, qty: Math.ceil(people / biggest.seat_capacity) }
}

function VehicleCard({ vehicle, qty, onAdd, onRemove }) {
  const { t } = useTranslation()
  return (
    <div className={`bg-white rounded-xl p-3 border flex items-center gap-3 transition-all ${qty > 0 ? 'border-brand shadow-sm shadow-brand/10' : 'border-gray-100'}`}>
      <div className={`w-12 h-10 rounded-lg flex items-center justify-center overflow-hidden shrink-0 ${vehicle.image_url ? 'bg-white' : 'bg-gray-100'}`}>
        {vehicle.image_url ? (
          <img src={vehicle.image_url} alt={vehicle.name} className="w-full h-full object-contain p-0.5" />
        ) : (
          <Zap size={16} className="text-gray-400" />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-bold text-gray-900 truncate">{vehicle.name}</p>
        <div className="flex items-center gap-1 mt-0.5">
          <Users size={10} className="text-gray-400" />
          <span className="text-[11px] text-gray-500">{t('tourDetailPg.capacityUpTo', { count: vehicle.seat_capacity })}</span>
        </div>
        {vehicle.base_price && (
          <p className="text-[11px] text-gray-500 mt-0.5">
            R$ {Number(vehicle.base_price).toLocaleString('pt-BR')}
            <span className="text-gray-400"> {t('tourDetailPg.perVehicle')}</span>
          </p>
        )}
      </div>
      {qty === 0 ? (
        <button
          onClick={onAdd}
          className="w-7 h-7 rounded-full bg-brand flex items-center justify-center active:scale-95 transition-transform shrink-0"
        >
          <Plus size={12} className="text-white" />
        </button>
      ) : (
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={onRemove}
            className="w-6 h-6 rounded-full border border-gray-200 flex items-center justify-center active:scale-95 transition-transform"
          >
            <Minus size={10} className="text-gray-600" />
          </button>
          <span className="text-[13px] font-bold text-gray-900 w-4 text-center">{qty}</span>
          <button
            onClick={onAdd}
            className="w-6 h-6 rounded-full bg-brand flex items-center justify-center active:scale-95 transition-transform"
          >
            <Plus size={10} className="text-white" />
          </button>
        </div>
      )}
    </div>
  )
}

const FILTERS = [
  { id: 'recommended', emoji: '⭐' },
  { id: 'economico',   emoji: '💰' },
  { id: 'conforto',    emoji: '🛡️' },
]

export default function TourDetail() {
  const { t } = useTranslation()
  const { id }    = useParams()
  const navigate  = useNavigate()
  const location  = useLocation()
  const { token } = useAuth()
  const { region, userCoords } = useRegion()
  const { aprox } = useMoeda()

  const [mode,   setMode]   = useState('shared')
  const [people, setPeople] = useState(location.state?.people || 2)
  const [cart,   setCart]   = useState({})
  const [filter, setFilter] = useState('recommended')
  const [origin, setOrigin] = useState(null)
  const [showOriginPicker, setShowOriginPicker] = useState(false)

  const { data: tour, isLoading } = useQuery({
    queryKey: ['tour', id, region?.id],
    queryFn:  () => api.getTour(id),
  })

  // Ponto de embarque FIXO (migração 124 — ex.: heliponto). O servidor já grava
  // esse local na reserva, ignorando o que o cliente escolhe; a tela precisa
  // dizer isso ANTES: mostra o ponto e não pede "local de saída".
  const embarqueFixo = temEmbarqueFixo(tour)
  useEffect(() => {
    if (!embarqueFixo) return
    setOrigin({
      name: tour.meeting_point_name || t('tourDetailPg.fixedBoardingFallback'),
      latitude: Number(tour.meeting_latitude), longitude: Number(tour.meeting_longitude),
    })
  }, [embarqueFixo, tour?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // SEO: título/descrição/OG + JSON-LD do passeio (indexação + prévia no Google).
  useEffect(() => {
    if (!tour?.name) return
    const desc = (tour.short_description || tour.full_description || '')
      .replace(/\s+/g, ' ').trim().slice(0, 160)
    const preco = Number(precoDeEntrada(tour)?.valor) || null
    return setSEO({
      title:       tour.name,
      description: desc || `Reserve ${tour.name} em Jericoacoara com a ${nomeDaMarca()}.`,
      image:       tour.cover_image_url || undefined,
      url:         typeof window !== 'undefined' ? window.location.href : undefined,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: tour.name,
        description: desc || undefined,
        image: tour.cover_image_url ? [tour.cover_image_url] : undefined,
        brand: { '@type': 'Brand', name: nomeDaMarca() },
        ...(preco ? { offers: { '@type': 'Offer', price: preco, priceCurrency: 'BRL', availability: 'https://schema.org/InStock' } } : {}),
        ...(tour.rating_average && tour.rating_count
          ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: Number(tour.rating_average).toFixed(1), reviewCount: tour.rating_count } }
          : {}),
      },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour?.id, tour?.name])

  // Marketing: ViewContent (Meta/Google) ao abrir o passeio. content_ids = id
  // do passeio, o mesmo do feed — é o que casa a visita com o anúncio dinâmico.
  useEffect(() => {
    if (!tour?.id) return
    trackViewContent({ id: tour.id, name: tour.name, value: Number(precoDeEntrada(tour)?.valor) || undefined })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour?.id])

  const { data: vehiclesData, isFetched: vehiclesLoaded } = useQuery({
    queryKey: ['tour-vehicles', id, region?.id],
    queryFn:  () => api.getTourVehicles(id, region?.id),
    enabled:  !!id && mode === 'private',
    staleTime: 5 * 60 * 1000,
  })

  // Matriz = app 1:1: só os veículos com regra ATIVA para este passeio no
  // Motor de Preços. Sem fallback para o catálogo inteiro — se o admin não
  // ativou o veículo para o passeio, ele não aparece aqui.
  // Só transporte: guia/serviço adicional não é veículo e não pode aparecer
  // no catálogo com "Até 1 pessoa" e cobrança "/veículo".
  const vehicles = useMemo(() => somenteTransporte(vehiclesData || []), [vehiclesData])
  // Guia, fotógrafo: à parte, liga ou desliga, um por passeio e só com preço.
  const servicos = useMemo(() => somenteServicos(vehiclesData || []).filter(s => priceOf(s) > 0), [vehiclesData])
  // Sem valor neste passeio: o cliente pede a cotação.
  const { lista: semValor, pronto: semValorLido } = useVeiculosSobCotacao('tour', id, region?.id, mode === 'private')

  useEffect(() => {
    if (!tour) return
    if (!tour.is_shared_enabled && tour.is_private_enabled) setMode('private')
    else if (tour.is_shared_enabled && !tour.is_private_enabled) setMode('shared')
  }, [tour])

  useEffect(() => { setCart({}) }, [mode])

  const IconComp = CATEGORY_ICONS[tour?.categories?.slug] || Zap

  const suggestion = useMemo(() => suggest(vehicles, people, filter), [vehicles, people, filter])

  const sortedVehicles = useMemo(() => {
    const arr = vehicles.slice()
    if (filter === 'economico') return arr.sort((a, b) => priceOf(a) - priceOf(b))
    if (filter === 'conforto')  return arr.sort((a, b) => b.seat_capacity - a.seat_capacity)
    return arr
  }, [vehicles, filter])

  const cartItems = Object.entries(cart)
    .filter(([, q]) => q > 0)
    .map(([vid, qty]) => ({ vehicle: vehicles.find(x => x.id === vid) || servicos.find(x => x.id === vid), qty }))
    .filter(x => x.vehicle)
    .sort((a, b) => (a.vehicle.is_transport === false) - (b.vehicle.is_transport === false))

  const cartTotal    = cartItems.reduce((sum, { vehicle, qty }) => sum + (vehicle.base_price ? Number(vehicle.base_price) * qty : 0), 0)
  const cartCapacity = capacidadeDaCombinacao(cartItems)
  const cartHasItems = cartItems.some(({ vehicle }) => vehicle.is_transport !== false)
  // Trocar o veículo não desmarca o serviço adicional já escolhido.
  const aplicarSugestao = () => setCart(c => ({ ...Object.fromEntries(servicos.filter(s => c[s.id]).map(s => [s.id, 1])), [suggestion.vehicle.id]: suggestion.qty }))

  const regionId = tour?.regions?.id || tour?.region_id

  const cotar = (v) => abrirCotacao(navigate, 'tour', id, {
    marcados: marcadosParaCotar(v, cartItems.map(({ vehicle, qty }) => ({ id: vehicle.id, qty, servico: vehicle.is_transport === false })), people),
    pessoas: people,
    origem: origin && !embarqueFixo ? { nome: origin.name, lat: origin.latitude, lon: origin.longitude } : null,
  })

  function handleContinue() {
    if (!token) {
      navigate('/login', { state: { from: `/passeios/${id}` } })
      return
    }
    if (!origin) { setShowOriginPicker(true); return }

    if (mode === 'shared') {
      const pricePerPerson = Number(tour.shared_price_per_person)
      const total = pricePerPerson * people
      navigate('/checkout/resumo', {
        state: {
          service_name:          tour.name,
          short_description:     tour.short_description || null,
          service_type:          'tour',
          booking_mode:          'shared',
          service_date:          t('tourDetailPg.toConfirm'),
          service_date_iso:      new Date().toISOString().split('T')[0],
          service_time:          t('tourDetailPg.toConfirm'),
          people_count:          people,
          price_per_person:      pricePerPerson,
          origin_text:           origin.name,
          pickup_latitude:       origin.latitude,
          pickup_longitude:      origin.longitude,
          pickup_place_name:     origin.name,
          total_price:           total,
          breakdown:             { [t('tourDetailPg.breakdownPerPerson', { count: people })]: total },
          cover_image_url:       tour.cover_image_url || null,
          region_id:             regionId,
          service_id:            tour.id,
          vehicles:              [],
          booking_cutoff_time:   tour.booking_cutoff_time || null,
          min_advance_hours:     tour.min_advance_hours ?? null,
          service_window_start:  tour.service_window_start || null,
          service_window_end:    tour.service_window_end || null,
          open_editing:          true,
        },
      })
    } else {
      navigate('/checkout/resumo', {
        state: {
          service_name:          tour.name,
          short_description:     tour.short_description || null,
          service_type:          'tour',
          booking_mode:          'private',
          service_date:          t('tourDetailPg.toConfirm'),
          service_date_iso:      new Date().toISOString().split('T')[0],
          service_time:          t('tourDetailPg.toConfirm'),
          people_count:          people,
          origin_text:           origin.name,
          pickup_latitude:       origin.latitude,
          pickup_longitude:      origin.longitude,
          pickup_place_name:     origin.name,
          vehicle_name:          cartItems.map(({ vehicle, qty }) => (vehicle.is_transport === false ? vehicle.name : `${qty}x ${vehicle.name}`)).join(' + '),
          total_price:           cartTotal,
          breakdown:             { [t('tourDetailPg.breakdownVehicles')]: cartTotal },
          cover_image_url:       tour.cover_image_url || null,
          region_id:             regionId,
          service_id:            tour.id,
          vehicles:              cartItems.map(({ vehicle, qty }) => ({ vehicle_id: vehicle.id, qty, unit_price: Number(vehicle.base_price) || 0 })),
          booking_cutoff_time:   tour.booking_cutoff_time || null,
          min_advance_hours:     tour.min_advance_hours ?? null,
          service_window_start:  tour.service_window_start || null,
          service_window_end:    tour.service_window_end || null,
          open_editing:          true,
        },
      })
    }
  }

  if (isLoading) return <PageSpinner />
  if (!tour) return (
    <div className="max-w-4xl mx-auto px-4 py-20 text-center text-gray-400">
      {t('tourDetailPg.notFound')}
    </div>
  )
  // Sob cotação (128): não há reserva por valor fixo — link direto (busca,
  // compartilhamento, página inicial no PC) cai no pedido de cotação.
  if (ehSobCotacao(tour)) return <Navigate to={linkCotacaoDoPasseio(tour)} replace />

  const sharedPrice = tour.shared_price_per_person ? Number(tour.shared_price_per_person) : null
  const sharedTotal = sharedPrice ? sharedPrice * people : 0
  const canContinueShared  = mode === 'shared' && sharedPrice > 0
  const canContinuePrivate = mode === 'private' && cartHasItems && cartCapacity >= people

  return (
    <div className="max-w-5xl lg:max-w-[1440px] mx-auto px-4 lg:px-6 2xl:px-10 py-8 lg:py-6">
      <Link to="/passeios" className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-brand mb-6 lg:mb-4 transition-colors">
        <ChevronLeft size={16} />
        {t('tourDetailPg.backToTours')}
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] 2xl:grid-cols-[minmax(0,1fr)_400px] gap-8 lg:gap-6 items-start">
        {/* ── Tour info ─────────────────────────────── */}
        <div className="space-y-6">
          <div className="h-64 md:h-80 lg:h-[420px] 2xl:h-[500px] rounded-2xl relative overflow-hidden">
            {tour.cover_image_url ? (
              <img src={tour.cover_image_url} alt={tour.name} className="w-full h-full object-cover" />
            ) : (
              <div className="h-full bg-gradient-to-br from-orange-100 to-amber-100 flex items-center justify-center">
                <IconComp size={80} className="text-brand/15" />
              </div>
            )}
            {tour.highlight_badge && (
              <span className="absolute top-4 left-4 bg-brand text-white text-xs font-semibold px-3 py-1.5 rounded-full">
                {tour.highlight_badge}
              </span>
            )}
          </div>

          <div>
            <p className="text-sm font-medium text-brand mb-2">{tour.categories?.name}</p>
            <h1 className="font-display font-bold text-2xl md:text-3xl text-gray-900 mb-3">
              {tour.name}
            </h1>
            <div className="flex flex-wrap items-center gap-4 text-sm text-gray-500 mb-4">
              {tour.duration_hours && (
                <span className="flex items-center gap-1.5"><Clock size={15} /> {duracao(tour.duration_hours)}</span>
              )}
              {mode !== 'shared' && tour.max_people && (
                <span className="flex items-center gap-1.5"><Users size={15} /> {t('tourDetailPg.maxPeople', { count: tour.max_people })}</span>
              )}
              {tour.difficulty_level && (
                <span className="flex items-center gap-1.5"><UserCheck size={15} /> {tour.difficulty_level}</span>
              )}
            </div>
            <p className="whitespace-pre-line text-gray-600 leading-relaxed">{tour.full_description || tour.short_description}</p>

            <div className="mt-6">
              <TourReviews tourId={tour.id} ratingAverage={tour.rating_average} ratingCount={tour.rating_count} />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {tour.includes_text && (
              <Card className="p-5">
                <h4 className="font-semibold text-gray-900 mb-3 flex items-center gap-2">
                  <CheckCircle size={16} className="text-green-500" /> {t('tourDetailPg.included')}
                </h4>
                <ul className="space-y-1.5">
                  {tour.includes_text.split(',').map((item, i) => (
                    <li key={i} className="text-sm text-gray-600 flex items-start gap-2">
                      <CheckCircle size={13} className="text-green-400 mt-0.5 shrink-0" />
                      {item.trim()}
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {tour.excludes_text && (
              <Card className="p-5">
                <h4 className="font-semibold text-gray-900 mb-3 flex items-center gap-2">
                  <XCircle size={16} className="text-gray-400" /> {t('tourDetailPg.notIncluded')}
                </h4>
                <ul className="space-y-1.5">
                  {tour.excludes_text.split(',').map((item, i) => (
                    <li key={i} className="text-sm text-gray-600 flex items-start gap-2">
                      <XCircle size={13} className="text-gray-300 mt-0.5 shrink-0" />
                      {item.trim()}
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {/* A regra é uma só para todos os passeios. O texto antigo do cadastro
                (cancellation_policy_text) prometia "gratuito até 24h". */}
            <Card className="p-5">
              <h4 className="font-semibold text-gray-900 mb-3 flex items-center gap-2">
                <XCircle size={16} className="text-red-400" /> {t('tourDetailPg.cancellation')}
              </h4>
              <p className="text-sm text-gray-600">{t('policy.cancel')}</p>
            </Card>
          </div>

          {tour.tour_schedules && tour.tour_schedules.length > 0 && (
            <Card className="p-5">
              <h4 className="font-semibold text-gray-900 mb-3">{t('tourDetailPg.schedulesTitle')}</h4>
              <div className="flex flex-wrap gap-2">
                {tour.tour_schedules.map((s) => (
                  <span key={s.id} className="inline-flex items-center gap-1.5 bg-orange-50 text-brand text-sm font-medium px-3 py-1.5 rounded-full">
                    <Clock size={13} /> {hora(s.departure_time)} — {s.schedule_name}
                  </span>
                ))}
              </div>
            </Card>
          )}
        </div>

        {/* ── Booking sidebar ───────────────────────── */}
        <div>
          <Card className="p-5 sticky top-20 space-y-4">
            <h3 className="font-semibold text-gray-900">{t('tourDetailPg.bookTitle')}</h3>

            {tour.is_shared_enabled && tour.is_private_enabled && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setMode('shared')}
                  className={`h-9 rounded-xl text-sm font-medium transition-colors ${mode === 'shared' ? 'bg-brand text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                >
                  {t('tourDetailPg.shared')}
                </button>
                <button
                  onClick={() => setMode('private')}
                  className={`h-9 rounded-xl text-sm font-medium transition-colors ${mode === 'private' ? 'bg-brand text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                >
                  {t('tourDetailPg.private')}
                </button>
              </div>
            )}

            {!tour.is_private_enabled && tour.is_shared_enabled && (
              <div className="bg-orange-50 text-brand text-xs font-medium px-3 py-2 rounded-lg text-center">
                {t('tourDetailPg.sharedOnly')}
              </div>
            )}
            {tour.is_private_enabled && !tour.is_shared_enabled && (
              <div className="bg-orange-50 text-brand text-xs font-medium px-3 py-2 rounded-lg text-center">
                {t('tourDetailPg.privateOnly')}
              </div>
            )}

            {/* Origin — ponto fixo do passeio (sem escolha) ou local do cliente */}
            {embarqueFixo ? (
              <div className="w-full flex items-start gap-3 rounded-xl px-3 py-2.5 border border-gray-200 bg-gray-50 text-left">
                <MapPin size={15} className="text-brand shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] text-gray-400 leading-none">{t('tourDetailPg.fixedBoardingLabel')}</p>
                  <p className="text-[13px] font-semibold mt-0.5 text-gray-800">{origin?.name}</p>
                  <p className="text-[11px] text-gray-500 mt-0.5 leading-snug">{t('tourDetailPg.fixedBoardingHint')}</p>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${Number(tour.meeting_latitude)},${Number(tour.meeting_longitude)}`}
                    target="_blank" rel="noreferrer"
                    className="inline-block mt-1 text-[12px] font-semibold text-brand hover:underline"
                  >
                    {t('tourDetailPg.fixedBoardingMap')}
                  </a>
                </div>
              </div>
            ) : (
            <button
              onClick={() => setShowOriginPicker(true)}
              className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 border transition-colors text-left ${
                origin ? 'bg-white border-gray-200 hover:border-gray-300' : 'bg-brand/5 border-brand border-dashed'
              }`}
            >
              <MapPin size={15} className="text-brand shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-[10px] text-gray-400 leading-none">{t('tourDetailPg.originLabel')}</p>
                <p className={`text-[13px] font-semibold mt-0.5 truncate ${
                  origin ? 'text-gray-700' : 'text-brand'
                }`}>
                  {origin?.name || t('tourDetailPg.selectLocation')}
                </p>
              </div>
            </button>
            )}

            {/* People */}
            <div>
              <p className="text-[13px] font-semibold text-gray-700 mb-2">{t('tourDetailPg.peopleLabel')}</p>
              <div className="flex items-center justify-between bg-gray-50 rounded-xl px-4 py-2.5">
                <button
                  onClick={() => setPeople(p => Math.max(1, p - 1))}
                  className="w-8 h-8 rounded-full border border-gray-200 bg-white flex items-center justify-center hover:bg-gray-50 active:scale-95 transition-transform"
                >
                  <Minus size={14} className="text-gray-600" />
                </button>
                {mode === 'shared' ? (<SharedPassengerInput value={people} onChange={setPeople} label={t('tourDetailPg.peopleLabel')} className="text-xl" />) : (<span className="text-xl font-bold text-gray-900 tabular-nums">{people}</span>)}
                <button
                  onClick={() => setPeople(p => mode === 'shared' ? nextSharedPassengerCount(p) : p + 1)}
                  className="w-8 h-8 rounded-full bg-brand flex items-center justify-center active:scale-95 transition-transform"
                >
                  <Plus size={14} className="text-white" />
                </button>
              </div>
            </div>

            {/* ── SHARED ────────────────────── */}
            {mode === 'shared' && (
              <>
                {sharedPrice ? (
                  <>
                    <div className="bg-brand rounded-xl p-4">
                      <p className="text-white/70 text-[12px] font-medium">{t('tourDetailPg.pricePerPerson')}</p>
                      <p className="text-white text-[26px] font-extrabold leading-tight mt-0.5">
                        R$ {sharedPrice.toLocaleString('pt-BR')}
                      </p>
                      <p className="text-white/70 text-[12px] mt-0.5">
                        {tour.name}{tour.duration_hours ? ` · ${duracao(tour.duration_hours)}` : ''}
                      </p>
                      <div className="flex items-center justify-between mt-3 bg-white/15 rounded-lg px-3 py-2">
                        <span className="text-white/80 text-[13px]">
                          {t('tourDetailPg.peopleBadge', { count: people })}
                        </span>
                        <span className="text-white font-bold text-[15px]">
                          R$ {sharedTotal.toLocaleString('pt-BR')}
                        </span>
                      </div>
                    </div>
                    <div className="bg-blue-50 rounded-xl p-3 border border-blue-100">
                      <div className="flex items-start gap-2">
                        <Bus size={13} className="text-blue-500 shrink-0 mt-0.5" />
                        <p className="text-[11px] text-blue-700 leading-relaxed">
                          {t('tourDetailPg.sharedInfo')}
                        </p>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="bg-gray-50 rounded-xl p-4 text-center">
                    <p className="text-[13px] text-gray-400">{t('tourDetailPg.sharedUnavailable')}</p>
                  </div>
                )}
              </>
            )}

            {/* ── PRIVATE ───────────────────── */}
            {mode === 'private' && (
              <>
                {suggestion && (
                  <div>
                    <p className="text-[13px] font-semibold text-gray-700 mb-2">
                      {t('tourDetailPg.suggestionFor', { count: people })}
                    </p>
                    <div className="flex gap-1.5 mb-2">
                      {FILTERS.map(({ id: fid, emoji }) => (
                        <button
                          key={fid}
                          onClick={() => setFilter(fid)}
                          className={`shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold border transition-all ${
                            filter === fid
                              ? 'bg-brand text-white border-brand'
                              : 'bg-white text-gray-500 border-gray-200 hover:border-gray-300'
                          }`}
                        >
                          {emoji} {t(`tourDetailPg.filter.${fid}`)}
                        </button>
                      ))}
                    </div>
                    <div className="bg-white rounded-xl p-2.5 border border-gray-100 flex items-center gap-2.5">
                      <div className={`w-12 h-10 rounded-lg flex items-center justify-center overflow-hidden shrink-0 ${suggestion.vehicle.image_url ? 'bg-white' : 'bg-gray-100'}`}>
                        {suggestion.vehicle.image_url ? (
                          <img src={suggestion.vehicle.image_url} alt={suggestion.vehicle.name} className="w-full h-full object-contain p-0.5" />
                        ) : (
                          <Zap size={16} className="text-gray-400" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[12px] font-bold text-gray-900">
                          {suggestion.qty > 1 ? `${suggestion.qty}x ` : ''}{suggestion.vehicle.name}
                        </p>
                        <div className="flex items-center gap-1 mt-0.5">
                          <Users size={9} className="text-gray-400" />
                          <span className="text-[10px] text-gray-500">
                            {t('tourDetailPg.capacityUpTo', { count: suggestion.vehicle.seat_capacity * suggestion.qty })}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        {suggestion.vehicle.base_price && (
                          <span className="text-[13px] font-bold text-brand">
                            R$ {(Number(suggestion.vehicle.base_price) * suggestion.qty).toLocaleString('pt-BR')}
                          </span>
                        )}
                        <button
                          onClick={aplicarSugestao}
                          className="bg-brand text-white text-[10px] font-bold px-2.5 py-1 rounded-full active:scale-95 transition-transform"
                        >
                          {t('tourDetailPg.apply')}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {vehiclesLoaded && semValorLido && sortedVehicles.length === 0 && semValor.length === 0 && (
                  <div className="bg-gray-50 border border-gray-100 rounded-xl px-3 py-4 text-center">
                    <p className="text-[12px] text-gray-500">{t('tourDetailPg.noVehicles')}</p>
                  </div>
                )}

                {sortedVehicles.length > 0 && (
                  <div>
                    <p className="text-[13px] font-semibold text-gray-700">{t('tourDetailPg.vehicleCatalog')}</p>
                    <p className="text-[11px] text-brand mt-0.5 mb-2">{t('tourDetailPg.buildCombo')}</p>
                    <div className="space-y-2">
                      {sortedVehicles.map(v => (
                        <VehicleCard
                          key={v.id}
                          vehicle={v}
                          qty={cart[v.id] || 0}
                          onAdd={() => setCart(c => ({ ...c, [v.id]: (c[v.id] || 0) + 1 }))}
                          onRemove={() => setCart(c => ({ ...c, [v.id]: Math.max(0, (c[v.id] || 1) - 1) }))}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {sortedVehicles.length > 0 && (
                  <ServicosAdicionais
                    lista={servicos.map(s => ({ ...s, price: priceOf(s) }))}
                    escolhido={sid => cart[sid] > 0}
                    onToggle={s => setCart(c => ({ ...c, [s.id]: c[s.id] ? 0 : 1 }))}
                  />
                )}

                <VeiculosSobCotacao lista={semValor} onCotar={cotar} />

                {cartHasItems && (
                  <div className={`rounded-xl p-3 border ${cartCapacity >= people ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'}`}>
                    <p className="text-[12px] font-bold text-gray-700 mb-1">
                      {cartItems.map(({ vehicle, qty }) => (vehicle.is_transport === false ? vehicle.name : `${qty}x ${vehicle.name}`)).join(' + ')}
                    </p>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1">
                        <Users size={11} className={cartCapacity >= people ? 'text-green-600' : 'text-red-500'} />
                        <span className={`text-[11px] font-medium ${cartCapacity >= people ? 'text-green-600' : 'text-red-500'}`}>
                          {t('tourDetailPg.paxCount', { capacity: cartCapacity, people })}
                        </span>
                      </div>
                      <span className="text-[16px] font-extrabold text-brand text-right">
                        R$ {cartTotal.toLocaleString('pt-BR')}
                        {aprox(cartTotal) && <span className="block text-[10px] font-medium text-gray-400">{aprox(cartTotal)}</span>}
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* CTA */}
            <button
              onClick={(canContinueShared || canContinuePrivate) ? handleContinue : undefined}
              className={`w-full py-3 rounded-xl font-bold text-[14px] transition-all ${
                (canContinueShared || canContinuePrivate)
                  ? 'bg-brand text-white shadow-md active:scale-[0.98] cursor-pointer'
                  : 'bg-gray-200 text-gray-400 cursor-not-allowed'
              }`}
            >
              {mode === 'private' && !cartHasItems
                ? t('tourDetailPg.selectVehicles')
                : mode === 'private' && cartCapacity < people
                  ? t('tourDetailPg.insufficientCapacity')
                  : t('tourDetailPg.continueLabel')}
            </button>
          </Card>
        </div>
      </div>

      <OriginPicker
        open={showOriginPicker}
        onClose={() => setShowOriginPicker(false)}
        onSelect={setOrigin}
        region={region}
        userCoords={userCoords}
      />
    </div>
  )
}

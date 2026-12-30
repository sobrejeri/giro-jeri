import DevolucaoCliente from '../components/DevolucaoCliente'
import FalhaAoCarregar from '../components/FalhaAoCarregar'
import { createPortal } from 'react-dom'
import { useState, useEffect } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { SinalExterno, useSinalExterno } from '../components/SinalExterno'
import { FaixaDeSituacao, DadosDoServico, tomDaSituacao } from '../components/ResumoDaReserva'
import { linhasDeValor } from '../lib/valoresDaReserva'
import VerifiedBadge from '../components/VerifiedBadge'
import { api } from '../lib/api'
import { useLoja } from '../loja/LojaContext'
import { waSupportLink } from '../lib/support'
import { resolveStatusReserva, podeAvaliarServico } from '../lib/statusReserva'
import { sinalDe, restanteDe, pctSinal, pagaTudo } from '../lib/sinal'
import { PageSpinner } from '../components/ui/Spinner'
import ReviewSheet from '../components/ReviewSheet'
import ChatReserva from '../components/ChatReserva'
import OsDaReserva from '../components/OsDaReserva'
import AluguelDaReserva, { VALORES_ALUGUEL, periodoTexto, quandoBR } from '../components/AluguelDaReserva'
import {
  ChevronLeft, ChevronRight, ChevronDown, Clock, Car, Compass, Shield,
  MessageCircle, CheckCircle, Check, AlertTriangle, Phone, Copy,
  XCircle, Loader2, Star, ShieldCheck, User,
} from 'lucide-react'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { linkDoMapa } from '../lib/embarqueFixo'

const PHONE_NUMBER    = '(88) 9 8158-1999'

function WhatsAppIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" />
      <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.477 2 12c0 1.89.525 3.66 1.438 5.168L2.546 20.2A1 1 0 0 0 3.8 21.454l3.032-.892A9.957 9.957 0 0 0 12 22c5.523 0 10-4.477 10-10S17.523 2 12 2zm0 18a7.966 7.966 0 0 1-4.229-1.206l-.294-.18-2.456.722.722-2.456-.18-.294A7.966 7.966 0 0 1 4.357 12c0-4.271 3.372-7.643 7.643-7.643S19.643 7.729 19.643 12 16.271 19.643 12 19.643z" />
    </svg>
  )
}

// A regra vive em lib/statusReserva.js e é COMPARTILHADA com a lista de
// reservas. Duas cópias da mesma regra foi o que deixou as telas discordando.
const resolveStatus = resolveStatusReserva

const linkZap = (fone) => { const d = String(fone).replace(/\D/g, ''); return `https://wa.me/${d.length <= 11 ? '55' + d : d}` }

function fmt(v) {
  return `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
}

// ── Cancel Dialog ────────────────────────────────────────────────
function CancelDialog({ bookingId, bookingCode, onConfirm, onClose, loading, error, paga }) {
  const consulta=useQuery({queryKey:['controle-sinal',bookingId],queryFn:()=>api.consultarSinal(bookingId),gcTime:0,retry:1})
  const plano=consulta.data?.item
  const aviso=consulta.isError?'Consulta indisponível. Reabra a reserva.':!consulta.data?'Consultando reserva…':plano?.decisao==='recusar'?'O pedido foi recusado. Entre em contato com o suporte.':plano?.pedido?'Pedido em revisão. A reserva continua ativa.':'Nossa equipe vai analisar o pedido. A reserva permanece ativa até a aprovação. Não há estorno automático.'
  const { t } = useTranslation()
  // No <body>: dentro da página, um ancestral com transform prende o `fixed` e a
  // janela abria cortada no topo quando a tela estava rolada.
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white rounded-3xl p-6 w-full max-w-sm shadow-2xl">
        <div className="w-14 h-14 bg-red-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
          <AlertTriangle size={28} className="text-red-500" />
        </div>
        <h3 className="font-bold text-gray-900 text-lg text-center mb-2">{t('bookingDetailPg.cancelDialog.title')}</h3>
        <p className="text-sm text-gray-500 text-center mb-1">
          {t('bookingDetailPg.cancelDialog.reservationLabel')} <span className="font-semibold text-gray-700">{bookingCode}</span>
        </p>
        <p className="text-xs text-gray-400 text-center mb-3">
          {plano||!consulta.data||consulta.isError ? aviso : t('bookingDetailPg.cancelDialog.warning')}
        </p>

        {/* Aviso brando — sem cobrança automática por enquanto. */}
        <div className="rounded-xl px-3 py-2.5 mb-4 text-center bg-gray-50">
          <p className="text-[12.5px] text-gray-600">
            {plano||!consulta.data ? '' : paga ? 'Sujeito à política de cancelamento.' : 'Reserva ainda não paga — cancelamento sem custo.'}
          </p>
          <Link to="/cancelamento" className="text-[11px] font-bold text-brand underline mt-1 inline-block">
            Ver política de cancelamento
          </Link>
        </div>
        {error && (
          <p className="text-xs text-red-500 bg-red-50 rounded-xl px-3 py-2 text-center mb-4">{error}</p>
        )}
        <div className="flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 h-12 border-2 border-gray-200 rounded-2xl text-sm font-bold text-gray-600 active:scale-95 transition-transform"
          >
            {t('bookingDetailPg.actions.back')}
          </button>
          <button
            onClick={onConfirm}
            disabled={loading||!consulta.data||consulta.isError||!!plano?.pedido}
            className="flex-1 h-12 bg-red-500 text-white rounded-2xl text-sm font-bold flex items-center justify-center gap-2 active:scale-95 transition-transform disabled:opacity-60"
          >
            {loading ? <><Loader2 size={16} className="animate-spin" />{t('bookingDetailPg.cancelDialog.cancelling')}</> : plano?'Solicitar análise':t('bookingDetailPg.cancelDialog.confirm')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

// ── Main Page ────────────────────────────────────────────────────
export default function BookingDetail() {
  const loja = useLoja() // aberta dentro da loja de uma agência
  const { t }        = useTranslation()
  const { id }       = useParams()
  const navigate     = useNavigate()
  const queryClient  = useQueryClient()

  // Ordem do fluxo: solicitar → (operador aceita) → pagar → confirmada → ...
  const TIMELINE = [
    { key: 'waiting_acceptance', label: t('bookingDetailPg.timeline.waitingAcceptance'), feito: t('bookingDetailPg.timeline.accepted') },
    { key: 'waiting_payment',    label: t('bookingDetailPg.timeline.payment')            },
    { key: 'confirmed',          label: t('bookingDetailPg.timeline.confirmed')          },
    { key: 'in_progress',        label: t('bookingDetailPg.timeline.inProgress')         },
    { key: 'completed',          label: t('bookingDetailPg.timeline.completed')          },
  ]

  const STATUS_META = {
    waiting_payment:    { label: t('bookingDetailPg.statusMeta.waitingPayment'),    tom: 'espera',    icon: Clock       },
    waiting_acceptance: { label: t('bookingDetailPg.statusMeta.waitingAcceptance'), tom: 'espera',    icon: Clock       },
    confirmed:          { label: t('bookingDetailPg.timeline.confirmed'),           tom: 'ok',        icon: CheckCircle },
    in_progress:        { label: t('bookingDetailPg.timeline.inProgress'),          tom: 'andamento', icon: Car         },
    completed:          { label: t('bookingDetailPg.timeline.completed'),           tom: 'fim',       icon: CheckCircle },
    cancelled:          { label: t('bookingDetailPg.statusMeta.cancelled'),         tom: 'ruim',      icon: XCircle     },
    expired:            { label: t('bookingDetailPg.statusMeta.expired'),           tom: 'fim',       icon: Clock       },
  }

  const [copied,          setCopied]          = useState(false)
  const [chatOpen,        setChatOpen]        = useState(false)
  const [verEtapas,       setVerEtapas]       = useState(false)
  const [showCancel,      setShowCancel]      = useState(false)
  const [cancelLoading,   setCancelLoading]   = useState(false)
  const [cancelError,     setCancelError]     = useState(null)
  const [checkoutLoading, setCheckoutLoading] = useState(false)
  const [checkoutError,   setCheckoutError]   = useState(null)
  const [nowTs,           setNowTs]           = useState(() => Date.now())

  // Relógio para a contagem regressiva do prazo de pagamento (checkout parcial).
  useEffect(() => {
    const t = setInterval(() => setNowTs(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])


  const { data, isLoading, error: erroDaReserva, refetch: relerReserva, isFetching: lendoReserva } = useQuery({
    queryKey:        ['booking', id],
    queryFn:         () => api.getBooking(id),
    enabled:         !!id,
    // `waiting_payment` FALTAVA aqui — e é justamente o estado em que a tela
    // mais precisa se atualizar: o cliente acabou de pagar e está esperando a
    // confirmação. Sem ele, a tela congelava no estado em que carregou e
    // continuava oferecendo "Pagar agora" numa reserva já paga.
    refetchInterval: (q) => {
      const s = resolveStatus(q.state.data)
      return ['waiting_acceptance', 'waiting_payment', 'confirmed', 'in_progress'].includes(s) ? 8000 : false
    },
    // Ao voltar para a aba (é exatamente o que acontece na volta do Mercado
    // Pago), relê em vez de mostrar o que estava em cache.
    refetchOnWindowFocus: true,
  })

  const {data:planoSinal}=useQuery({queryKey:['sinal-detalhe',id],enabled:!!id&&(data?.payment_model==='deposit'||!!data?.saldo_whatsapp),queryFn:()=>api.consultarSinal(id),retry:false,gcTime:0})
  const booking = data
  const externo = useSinalExterno(id, !!booking)

  // ── Avaliação ───────────────────────────────────────────────────────────
  // A nota do cliente é o que forma a reputação do operador na plataforma, e
  // até agora só dava para avaliar pela LISTA de reservas. Quem terminava o
  // passeio e abria o detalhe via "Finalizada" e mais nada — nenhum caminho
  // para avaliar, justamente no momento em que a experiência está fresca.
  const [avaliando, setAvaliando] = useState(0) // estrela tocada (0 = fechado)
  const { data: minhasAvaliacoes } = useQuery({
    queryKey: ['my-coop-reviews'],   // MESMA chave da lista de reservas
    queryFn:  () => api.getMyCoopReviews(),
    staleTime: 60_000,
  })
  const jaAvaliou = (Array.isArray(minhasAvaliacoes) ? minhasAvaliacoes : [])
    .some((r) => r.booking_id === id)

  // Mesma regra da lista: serviço pago e já realizado (concluído pelo operador,
  // ou com a data no passado — nem todo operador marca "concluir").
  const podeAvaliar = podeAvaliarServico(booking) && booking.status_operational !== 'cancelled'

  async function handleConfirmCancel() {
    setCancelLoading(true)
    setCancelError(null)
    try {
      const resposta=await api.cancelBooking(id, { reason: 'Cancelado pelo cliente' })
      if(resposta?.estado==='em_revisao')window.alert('Pedido enviado para revisão. A reserva continua ativa. Nenhum estorno foi realizado.')
      queryClient.invalidateQueries({ queryKey: ['my-bookings'] })
      queryClient.invalidateQueries({ queryKey: ['booking', id] })
      setShowCancel(false)
    } catch (err) {
      setCancelError(err.message || t('bookingDetailPg.errors.cancelFailed'))
    } finally {
      setCancelLoading(false)
    }
  }

  function handleCopy() {
    if (!booking?.booking_code) return
    navigator.clipboard.writeText(booking.booking_code).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  // Pagamento pós-aceite: leva à tela de pagamento usando a reserva existente.
  // totalOverride: usado no checkout parcial (paga só o total das pernas aceitas).
  function handlePay(totalOverride) {
    if (!booking) return
    // `onClick={handlePay}` entrega o EVENTO do clique como primeiro argumento.
    // Sem esta guarda ele virava `totalOverride`, e o total da reserva era
    // substituído por um objeto de evento: o checkout abria com um valor
    // inválido e o pagamento morria ali. O botão simplesmente "não funcionava".
    //
    // A guarda fica aqui, e não só no onClick, porque protege qualquer
    // chamador futuro que cometa o mesmo engano.
    const total = typeof totalOverride === 'number' && Number.isFinite(totalOverride)
      ? totalOverride
      : null
    let dStr = '—'
    if (booking.service_date) {
      try { dStr = format(new Date(booking.service_date + 'T00:00:00'), "d MMM", { locale: ptBR }) } catch {}
    }
    // Aluguel: já está reservado, falta só o Pix do sinal.
    if (booking.service_type === 'rental') { navigate(`/checkout/sinal/${booking.id}`); return }
    navigate('/checkout/pagamento', {
      state: {
        service_name:        booking.booking_items?.[0]?.title_snapshot || booking.service_name
          || `${booking.service_type === 'tour' ? t('bookingDetailPg.service.tour') : t('bookingDetailPg.service.transfer')} · ${booking.booking_code}`,
        service_type:        booking.service_type,
        booking_mode:        booking.booking_mode || 'private',
        service_date:        dStr,
        service_date_iso:    booking.service_date,
        service_time:        booking.service_time,
        people_count:        booking.people_count,
        total_price:         total != null ? total : booking.total_amount,
        origin_text:         booking.origin_text || booking.pickup_place_name || null,
        destination_text:    booking.destination_text || booking.destination_place_name || null,
        cover_image_url:     booking.cover_image_url || null,
        existing_booking_id: booking.id,
      },
    })
  }

  // Checkout parcial (R3): confirma pagando só o(s) veículo(s) aceito(s); as
  // pernas ainda pendentes são canceladas no servidor. Depois segue ao pagamento
  // com o total dinâmico retornado.
  async function handleConfirmPartial() {
    setCheckoutLoading(true)
    setCheckoutError(null)
    try {
      const r = await api.checkoutAccepted(id)
      await queryClient.invalidateQueries({ queryKey: ['booking', id] })
      handlePay(r?.dynamic_total)
    } catch (err) {
      setCheckoutError(err.message || t('bookingDetailPg.errors.checkoutFailed'))
    } finally {
      setCheckoutLoading(false)
    }
  }

  if (isLoading) return (
    <div className="min-h-screen flex items-center justify-center">
      <PageSpinner />
    </div>
  )

  // Só é "não encontrada" quando o servidor respondeu isso; sem resposta, falhou.
  const semResposta = erroDaReserva && !(erroDaReserva.status >= 400 && erroDaReserva.status < 500)
  if (!booking && semResposta) return (
    <div className="mx-auto flex min-h-screen max-w-[430px] flex-col items-center justify-center gap-4 px-4">
      <FalhaAoCarregar aoTentar={relerReserva} lendo={lendoReserva} />
      <button onClick={() => navigate('/minhas-reservas')} className="h-11 px-4 text-sm font-semibold text-brand">{t('bookingDetailPg.actions.back')}</button>
    </div>
  )

  if (!booking) return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 text-gray-400">
      <XCircle size={48} className="text-gray-200" />
      <p className="text-sm">{t('bookingDetailPg.notFound.message')}</p>
      <button onClick={() => navigate('/minhas-reservas')} className="text-brand text-sm font-semibold">
        {t('bookingDetailPg.actions.back')}
      </button>
    </div>
  )

  const status      = resolveStatus(booking)
  const meta        = STATUS_META[status] || STATUS_META.waiting_payment
  const StatusIcon  = meta.icon
  const currentIdx  = TIMELINE.findIndex((s) => s.key === status)
  const concluida   = status === 'completed'   // serviço finalizado pelo operador
  const encerrada   = status === 'cancelled' || status === 'expired'
  const isCancellable = ['waiting_payment', 'waiting_acceptance', 'confirmed'].includes(status)

  // ── Aceite parcial (R3): alguma perna aceita, mas ainda há pendentes ──────
  const ls          = booking.legs_summary
  const isPartial   = !!ls && ls.accepted_count > 0 && ls.pending_count > 0 && status === 'waiting_acceptance'
  const acceptedTot = ls?.dynamic_total_accepted ?? 0
  // Contagem regressiva do prazo de pagamento
  const deadlineMs  = booking.payment_deadline_at ? new Date(booking.payment_deadline_at).getTime() : null
  const msLeft      = deadlineMs != null ? deadlineMs - nowTs : null
  const mmss        = msLeft != null && msLeft > 0
    ? `${String(Math.floor(msLeft / 60000)).padStart(2, '0')}:${String(Math.floor((msLeft % 60000) / 1000)).padStart(2, '0')}`
    : null

  let dateStr = '—'
  if (booking.service_date) {
    try { dateStr = format(new Date(booking.service_date + 'T00:00:00'), 'd MMM yyyy', { locale: ptBR }) } catch {}
  }
  const timeStr = booking.service_time ? booking.service_time.slice(0, 5) : '—'
  const isPrivate = booking.booking_mode === 'private'
  const ehPasseio    = booking.service_type === 'tour'
  // Aluguel: quem dirige é o cliente. Tem retirada, devolução, termo e código de entrega.
  const aluguel      = booking.aluguel || null, ehAluguel = booking.service_type === 'rental'
  const typeLabel    = ehAluguel ? t('aluguelPg.reserva.tipo') : t(`bookingDetailPg.service.${ehPasseio ? 'tour' : 'transfer'}`)
  const etapas       = !ehAluguel ? TIMELINE : [['waiting_acceptance', 'aceite', 'aceito'], ['waiting_payment', 'pagamento'], ['confirmed', 'confirmado'], ['in_progress', 'comVoce'], ['completed', 'devolvido']].map(([key, k, f]) => ({ key, label: t(`aluguelPg.reserva.etapas.${k}`), ...(f ? { feito: t(`aluguelPg.reserva.etapas.${f}`) } : {}) }))
  const etapaAtual   = etapas.findIndex((s) => s.key === status)
  const pessoasDaReserva = booking.people_count || '—'

  const origem  = booking.pickup_place_name || booking.origin_text
  // Reservas antigas de cotação guardavam o embarque repetido no roteiro.
  const destinoCru = booking.destination_place_name || booking.destination_text || ''
  const destino = origem && destinoCru.startsWith(`${origem} → `) ? destinoCru.slice(origem.length + 3) : destinoCru
  const trajeto = aluguel ? [
    { rotulo: t('aluguelPg.reserva.retirar'), valor: quandoBR(aluguel.inicio), nota: aluguel.local?.nome || (!encerrada && aluguel.cidade ? t('aluguelPg.reserva.localDepois', { cidade: aluguel.cidade }) : aluguel.cidade), mapa: linkDoMapa(aluguel.local) },
    { rotulo: t('aluguelPg.reserva.devolver'), valor: quandoBR(aluguel.fim) },
  ] : [
    // Local do cadastro do passeio: com a orientação e o ponto no mapa.
    ...(origem  ? [booking.embarque
      ? { rotulo: t('bookingDetailPg.details.boarding'), valor: booking.embarque.nome, nota: booking.embarque.orientacao, mapa: linkDoMapa(booking.embarque) }
      : { rotulo: t('bookingDetailPg.details.origin'), valor: origem }] : []),
    ...(destino ? [{ rotulo: t(ehPasseio ? 'bookingDetailPg.details.itinerary' : 'bookingDetailPg.details.destination'), valor: destino }] : []),
  ]
  // Translado chamado "A → B" repetia o trajeto que já vem logo abaixo.
  const nomeRepeteTrajeto = !!booking.service_name && !!origem && !!destino && booking.service_name === `${origem} → ${destino}`
  const titulo   = nomeRepeteTrajeto ? typeLabel : (booking.service_name || typeLabel)
  const modo     = isPrivate ? t('bookingDetailPg.mode.private') : t('bookingDetailPg.mode.shared')
  const tipo     = ehAluguel ? typeLabel : titulo === typeLabel ? modo : ehPasseio ? `${typeLabel} · ${modo}` : typeLabel

  const saldoWhats = booking.saldo_whatsapp || null
  const linhas     = linhasDeValor({ saldoWhats, externo, plano: planoSinal?.item, encerrada })
  const cancelamentoEmRevisao = !encerrada && !!planoSinal?.item?.pedido && !planoSinal.item.decisao
    && (!!saldoWhats || externo.estado === 'interno')
  const mostraOperador = status === 'confirmed' && !!booking.operator
  const podeConversar  = booking.status_commercial === 'paid'
  const papel = booking.dispatch?.title || t(`bookingDetailPg.dispatchCard.${{ pilot: 'pilot', guide: 'guide' }[booking.dispatch?.role] || 'title'}`)

  // Texto de apoio da situação (o prazo de pagamento conta até o cliente perder a vaga).
  const prazo = status === 'waiting_payment' && deadlineMs && !isNaN(deadlineMs) ? (() => {
    if (msLeft <= 0) return <span className="font-semibold text-red-600">Prazo de pagamento vencido</span>
    const min = Math.round(msLeft / 60000), h = Math.floor(min / 60), m = min % 60
    const hhmm = new Date(deadlineMs).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    return <span className={`font-semibold ${msLeft <= 30 * 60000 ? 'text-red-600' : ''}`}>Pague até {hhmm} · faltam {h > 0 ? `${h}h ${m}min` : `${m} min`} para garantir {booking.service_type === 'rental' ? 'o veículo' : 'a vaga'}</span>
  })() : null
  const apoio = {
    waiting_acceptance: aluguel ? t(`aluguelPg.reserva.${aluguel.agencia ? 'esperandoAgencia' : 'esperando'}`, { agencia: aluguel.agencia?.nome, cidade: aluguel.cidade || '', quando: quandoBR(aluguel.aceite_ate) }) : t(`bookingDetailPg.statusBanner.${podeConversar ? 'paidWaiting' : 'waitingAcceptance'}`),
    waiting_payment:    <>{t(ehAluguel ? 'aluguelPg.reserva.aguardando' : 'bookingDetailPg.statusBanner.waitingPayment')}{prazo && <span className="block">{prazo}</span>}</>,
    cancelled:          t('bookingDetailPg.statusBanner.cancelled'),
    expired:            t(aluguel?.sem_aceite ? 'aluguelPg.reserva.semAceite' : 'bookingDetailPg.statusBanner.expired'),
  }[status]
  const cartao = 'rounded-2xl bg-white p-4 shadow-sm'

  return (
    <div className="min-h-[100dvh] bg-gray-50">
      {/* Header */}
      <header className="bg-white px-4 py-3 sticky top-0 lg:top-[57px] z-40 border-b border-gray-100">
        <div className="flex items-center gap-2 max-w-5xl mx-auto">
          <button
            onClick={() => navigate(-1)}
            aria-label={t('bookingDetailPg.actions.back')}
            className="w-10 h-10 shrink-0 rounded-full bg-gray-50 flex items-center justify-center active:scale-95 transition-transform"
          >
            <ChevronLeft size={20} className="text-gray-700" />
          </button>
          <h1 className="min-w-0 flex-1 whitespace-nowrap text-center font-giro font-semibold text-[18px] sm:text-[20px] text-gray-900 tracking-wide">{t('bookingDetailPg.header.title')}</h1>
          <span className="w-10 shrink-0" aria-hidden="true" />
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-4 pb-10 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-5">
        <div className="space-y-3">
          {/* Situação + serviço, num cartão só */}
          <section className="overflow-hidden rounded-2xl bg-white shadow-sm">
            <FaixaDeSituacao tom={meta.tom} Icone={StatusIcon} titulo={ehAluguel && status === 'waiting_acceptance' ? t('aluguelPg.reserva.etapas.aceite') : meta.label} texto={apoio} pulsa={status === 'waiting_acceptance'}>
              {!encerrada && (
                <div className="mt-3">
                  <div className="flex items-center gap-3">
                    <div className="flex flex-1 gap-1" aria-hidden="true">
                      {etapas.map((step, i) => <span key={step.key} className={`h-1.5 flex-1 rounded-full ${i <= etapaAtual ? tomDaSituacao(meta.tom).barra : 'bg-black/10'}`} />)}
                    </div>
                    <button type="button" onClick={() => setVerEtapas((v) => !v)} aria-expanded={verEtapas}
                      className={`-my-2 flex h-9 shrink-0 items-center gap-0.5 text-[13px] font-semibold ${tomDaSituacao(meta.tom).titulo}`}>
                      {t(verEtapas ? 'bookingDetailPg.steps.hide' : 'bookingDetailPg.steps.show')}
                      <ChevronDown size={15} className={`transition-transform ${verEtapas ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                  {verEtapas && (
                    <ol className="mt-3 space-y-2.5" aria-label={t('bookingDetailPg.timelineSection.title')}>
                      {/* Na finalizada, o último passo também conta como feito. */}
                      {etapas.map((step, i) => {
                        const feito = i < etapaAtual || (i === etapaAtual && concluida)
                        const agora = i === etapaAtual && !concluida
                        return (
                          <li key={step.key} className="flex items-center gap-2.5">
                            <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${feito ? 'bg-emerald-500 text-white' : agora ? 'bg-brand' : 'bg-black/10'}`}>
                              {feito ? <Check size={12} strokeWidth={3} /> : agora ? <span className="h-2 w-2 rounded-full bg-white" /> : null}
                            </span>
                            <span className={`text-[13px] ${agora ? 'font-bold text-gray-900' : feito ? 'text-gray-700' : 'text-gray-500'}`}>{feito && step.feito ? step.feito : step.label}</span>
                          </li>
                        )
                      })}
                    </ol>
                  )}
                </div>
              )}
            </FaixaDeSituacao>

            <DadosDoServico foto={booking.cover_image_url} Icone={ehPasseio ? Compass : Car} tipo={tipo} titulo={titulo}
              campos={aluguel ? [[t('aluguelPg.reserva.periodo'), periodoTexto(t, aluguel)], ...(aluguel.agencia ? [[t('aluguelPg.alugadoPor'), aluguel.agencia.nome]] : [])] : undefined}
              data={dateStr} hora={timeStr} pessoas={pessoasDaReserva} trajeto={trajeto} />

            <div className="flex items-center justify-between gap-3 border-t border-gray-100 py-1.5 pl-4 pr-2">
              <p className="min-w-0 text-[13px] text-gray-500">{t('bookingDetailPg.code.label')}
                <strong className="block whitespace-nowrap text-[14px] font-bold text-gray-900">{booking.booking_code}</strong></p>
              <button type="button" onClick={handleCopy} className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl px-3 text-[13px] font-bold text-brand active:scale-95 transition-transform">
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {t(copied ? 'bookingDetailPg.header.copied' : 'bookingDetailPg.code.copy')}
              </button>
            </div>
          </section>

          {cancelamentoEmRevisao && (
            <p role="status" className="rounded-2xl bg-amber-50 px-4 py-3 text-[13px] text-amber-900">{t('bookingDetailPg.cancelReview')}</p>
          )}

          {aluguel && !encerrada && <AluguelDaReserva booking={booking} />}

          {status === 'cancelled' && <DevolucaoCliente devolucao={booking.devolucao} />}

          {encerrada && (
            <button type="button" onClick={() => navigate(ehAluguel ? '/aluguel' : ehPasseio ? '/passeios' : '/transfers')}
              className="flex h-12 w-full items-center justify-center rounded-xl bg-brand text-[15px] font-bold text-white active:scale-[0.98] transition-transform">
              {t(ehAluguel ? 'aluguelPg.reserva.novo' : `bookingDetailPg.newBooking.${ehPasseio ? 'tour' : 'transfer'}`)}
            </button>
          )}

          {/* PIN de conclusão (096) — em andamento: o cliente informa este código
              ao motorista para que a corrida seja encerrada com segurança. */}
          {booking.status_operational === 'in_progress' && booking.completion_pin && (
            <div className="bg-white rounded-2xl p-4 shadow-sm border-2 border-brand/30">
              <div className="flex items-center gap-2 mb-2">
                <ShieldCheck size={18} className="text-brand" />
                <p className="text-sm font-bold text-gray-900">{t('bookingDetailPg.completionPin.title')}</p>
              </div>
              <p className="text-xs text-gray-500 mb-3">{t('bookingDetailPg.completionPin.hint')}</p>
              <div className="flex items-center justify-center gap-2">
                {String(booking.completion_pin).split('').map((d, i) => (
                  <span key={i} className="w-12 h-14 rounded-xl bg-brand/10 border border-brand/30 flex items-center justify-center text-3xl font-bold font-mono text-brand">{d}</span>
                ))}
              </div>
              <div className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2">
                <AlertTriangle size={15} className="text-red-500 shrink-0 mt-0.5" />
                <p className="text-[12px] font-medium text-red-700 leading-snug">{t('bookingDetailPg.completionPin.warning')}</p>
              </div>
            </div>
          )}

          {/* Aceite parcial (R3) — 1+ veículo aceito, ainda há pendentes.
              O cliente confirma e paga só o aceito, ou cancela a corrida. */}
          {isPartial && externo.estado === 'interno' && (
            <div className="bg-white rounded-2xl p-4 shadow-sm border border-amber-200">
              <div className="flex items-start gap-3 mb-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center shrink-0">
                  <CheckCircle size={20} className="text-amber-600" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-gray-900">
                    {t('bookingDetailPg.partial.acceptedCount', { accepted: ls.accepted_count, total: ls.total_legs })}
                  </p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {t('bookingDetailPg.partial.confirmPrompt')} {ls.pending_count > 0 && (
                      <span className="text-amber-700">
                        {ls.pending_count > 1
                          ? t('bookingDetailPg.partial.pendingWarningPlural', { count: ls.pending_count })
                          : t('bookingDetailPg.partial.pendingWarningSingular', { count: ls.pending_count })}
                      </span>
                    )}
                  </p>
                </div>
              </div>

              {mmss ? (
                <div className="flex items-center justify-center gap-1.5 mb-3 text-amber-700">
                  <Clock size={14} />
                  <span className="text-sm font-bold tabular-nums">{mmss}</span>
                  <span className="text-xs">{t('bookingDetailPg.partial.toConfirm')}</span>
                </div>
              ) : (
                <p className="text-center text-xs text-red-500 mb-3">{t('bookingDetailPg.partial.expired')}</p>
              )}

              {checkoutError && (
                <p className="text-xs text-red-500 text-center mb-2">{checkoutError}</p>
              )}

              <button
                onClick={handleConfirmPartial}
                disabled={checkoutLoading || !mmss}
                className="w-full bg-brand text-white font-bold rounded-2xl py-3.5 text-[15px] active:scale-[0.98] transition-transform disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {checkoutLoading
                  ? <><Loader2 size={16} className="animate-spin" /> {t('bookingDetailPg.partial.confirming')}</>
                  : <>{t('bookingDetailPg.partial.confirmAndPay', { amount: fmt(sinalDe(acceptedTot, pctSinal(booking))) })}</>}
              </button>
              <button
                onClick={() => setShowCancel(true)}
                disabled={checkoutLoading}
                className="w-full mt-2 text-gray-500 font-semibold rounded-2xl py-2.5 text-sm active:scale-[0.98] transition-transform disabled:opacity-50"
              >
                {t('bookingDetailPg.partial.cancelRide')}
              </button>
            </div>
          )}

          {/* Pay CTA — operador aceitou, falta pagar */}
          {status === 'waiting_payment' && externo.estado === 'interno' && (
            <div className="bg-white rounded-2xl p-4 shadow-sm border border-brand/20">
              <div className="flex items-start gap-3 mb-3">
                <div className="w-10 h-10 rounded-xl bg-brand/10 flex items-center justify-center shrink-0">
                  <CheckCircle size={20} className="text-brand" />
                </div>
                <div>
                  <p className="text-sm font-bold text-gray-900">{t(ehAluguel ? 'aluguelPg.reserva.pagarTitulo' : 'bookingDetailPg.payCta.title')}</p>
                  <p className="text-xs text-gray-500 mt-0.5">{ehAluguel ? `${t('aluguelPg.reserva.pagarTexto')} ${pagaTudo(booking) ? t('aluguelPg.reserva.pagarNada') : t('aluguelPg.reserva.pagarResto', { valor: fmt(restanteDe(booking.total_amount, pctSinal(booking))) })}` : <>{t('bookingDetailPg.payCta.subtitle')} {pagaTudo(booking) ? t('bookingDetailPg.payCta.restFull') : t('bookingDetailPg.payCta.rest', { amount: fmt(restanteDe(booking.total_amount, pctSinal(booking))) })}</>}</p>
                </div>
              </div>
              <button
                onClick={() => handlePay()}
                className="w-full bg-brand text-white font-bold rounded-2xl py-3.5 text-[15px] active:scale-[0.98] transition-transform"
              >
                {t(pagaTudo(booking) ? 'bookingDetailPg.payCta.buttonFull' : 'bookingDetailPg.payCta.button', { amount: fmt(sinalDe(booking.total_amount, pctSinal(booking))) })}
              </button>
            </div>
          )}

          {/* ── Avaliação ── só depois de o serviço ter acontecido: a estrela
              tocada já abre a avaliação com a nota escolhida. */}
          {podeAvaliar && (jaAvaliou ? (
            <div className="flex items-center gap-3 rounded-2xl bg-emerald-50 p-4">
              <CheckCircle size={18} className="shrink-0 text-emerald-600" />
              <p className="text-[13px] font-semibold text-emerald-900">{t('bookingDetailPg.review.done')}</p>
            </div>
          ) : (
            <section className={cartao}>
              <h2 className="text-[16px] font-bold text-gray-900">{t(ehAluguel ? 'aluguelPg.reserva.avaliar' : ehPasseio ? 'bookingDetailPg.review.title' : 'bookingDetailPg.review.titleTransfer')}</h2>
              <p className="mt-0.5 text-[13px] leading-snug text-gray-500">{t('bookingDetailPg.review.subtitle')}</p>
              <div className="mt-2 flex justify-between sm:justify-start sm:gap-3">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" onClick={() => setAvaliando(n)} aria-label={t('bookingDetailPg.review.star', { n })}
                    className="flex h-12 w-12 items-center justify-center rounded-xl active:scale-90 transition-transform">
                    <Star size={32} strokeWidth={1.6} className="fill-amber-50 text-amber-500" />
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>

        <div className="mt-3 space-y-3 lg:mt-0">
          {/* ── Quem atende: operador, motorista designado e a conversa ── */}
          {(mostraOperador || booking.dispatch || podeConversar) && (
            <section className={cartao}>
              {(mostraOperador || booking.dispatch) && <>
                <h2 className="text-[16px] font-bold text-gray-900">{t(concluida ? 'bookingDetailPg.team.titleDone' : 'bookingDetailPg.team.title')}</h2>
                <ul className="mb-3 divide-y divide-gray-100">
                  {[
                    mostraOperador && { papel: t('bookingDetailPg.operatorCard.title'), nome: booking.operator.full_name, selo: true, fone: booking.operator.phone, extra: booking.operator.phone, Icone: User },
                    booking.dispatch && { papel, nome: booking.dispatch.driver_name, extra: booking.dispatch.vehicle_text, fone: booking.dispatch.driver_phone, Icone: booking.dispatch.role === 'guide' ? User : Car },
                  ].filter(Boolean).map((p) => (
                    <li key={p.papel} className="flex items-center gap-3 py-3">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand"><p.Icone size={19} /></span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[12px] text-gray-500">{p.papel}</p>
                        {p.nome && <p className="break-words text-[15px] font-bold leading-snug text-gray-900">{p.nome}{p.selo && <VerifiedBadge tipo="agencia" size={15} className="ml-1 inline-block align-[-2px]" />}</p>}
                        {p.extra && <p className="break-words text-[13px] text-gray-600">{p.extra}</p>}
                      </div>
                      {p.fone && (
                        <a href={linkZap(p.fone)} target="_blank" rel="noreferrer" aria-label={t('bookingDetailPg.team.whatsapp', { name: p.nome || p.papel })}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#25D366] text-white active:scale-95 transition-transform">
                          <WhatsAppIcon size={22} />
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </>}
              {/* Chat só depois do pagamento: antes, a identidade do operador segue oculta. */}
              {podeConversar && (
                <button type="button" onClick={() => setChatOpen(true)}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand/10 text-[15px] font-bold text-brand active:scale-[0.98] transition-transform">
                  <MessageCircle size={18} /> {t('bookingDetailPg.chat.open')}
                </button>
              )}
            </section>
          )}

          {/* Ordem de Serviço — o servidor libera com a reserva finalizada. */}
          {concluida && booking.os_disponivel && <OsDaReserva booking={booking} />}

          {/* ── Valores: total, sinal e saldo no mesmo lugar ── */}
          <section className={cartao}>
            <p className="text-[13px] text-gray-500">{t('bookingDetailPg.values.total')}</p>
            <p className="whitespace-nowrap text-[26px] font-bold leading-tight text-gray-900">{fmt(booking.total_amount)}</p>
            {externo.estado === 'erro' && !saldoWhats && <div className="mt-2 text-[13px] text-gray-600"><SinalExterno consulta={externo} /></div>}
            {linhas.length > 0 && (
              <ul className="mt-3 space-y-2.5 border-t border-gray-100 pt-3">
                {linhas.map((l) => (
                  <li key={l.chave} className="flex items-start gap-2 text-[14px]">
                    {l.ok ? <CheckCircle size={17} className="mt-0.5 shrink-0 text-emerald-600" /> : <Clock size={17} className="mt-0.5 shrink-0 text-amber-600" />}
                    <span className="min-w-0 flex-1 text-gray-700">{t((ehAluguel && VALORES_ALUGUEL[l.chave]) || `bookingDetailPg.values.${l.chave}`)}</span>
                    {l.centavos != null && <strong className="whitespace-nowrap font-bold text-gray-900">{fmt(l.centavos / 100)}</strong>}
                  </li>
                ))}
              </ul>
            )}
            {externo.estado === 'pendente' && !encerrada && (
              <a href={waSupportLink(`Olá! Quero enviar o comprovante do sinal da reserva ${booking.booking_code}.`)} target="_blank" rel="noreferrer"
                className="mt-3 flex h-12 items-center justify-center gap-2 rounded-xl bg-brand text-[15px] font-bold text-white active:scale-[0.98] transition-transform">
                <WhatsAppIcon size={18} /> {t('bookingDetailPg.values.receipt')}
              </a>
            )}
            {booking.booking_vehicles?.length > 0 && (
              <div className="mt-3 border-t border-gray-100 pt-3">
                <h2 className="text-[13px] text-gray-500">{t('bookingDetailPg.vehiclesSection.title')}</h2>
                {booking.booking_vehicles.map((bv, i) => (
                  <p key={i} className="mt-1 flex items-baseline justify-between gap-3 text-[14px]">
                    <span className="min-w-0 break-words font-semibold text-gray-900">{bv.vehicle_name_snapshot || t('bookingDetailPg.vehiclesSection.defaultName')}</span>
                    <span className="shrink-0 whitespace-nowrap text-gray-600">{Number(bv.unit_price) > 0 ? t('bookingDetailPg.vehiclesSection.qtyPrice', { qty: bv.quantity, price: fmt(bv.unit_price) }) : `${bv.quantity}×`}</span>
                  </p>
                ))}
              </div>
            )}
          </section>

          {booking.special_notes && (
            <section className={cartao}>
              <h2 className="text-[13px] text-gray-500">{t('bookingDetailPg.notes.title')}</h2>
              <p className="mt-0.5 whitespace-pre-line break-words text-[14px] text-gray-900">{booking.special_notes}</p>
            </section>
          )}

          {/* ── Ajuda, política e cancelamento ── */}
          <section className="overflow-hidden rounded-2xl bg-white shadow-sm">
            <h2 className="px-4 pt-4 text-[16px] font-bold text-gray-900">{t('bookingDetailPg.help')}</h2>
            <div className="divide-y divide-gray-100 px-4 pb-1">
              <a href={loja?.zap() || waSupportLink()} target="_blank" rel="noreferrer" className="flex min-h-14 items-center gap-3 py-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E8F8EE] text-[#1da851]"><WhatsAppIcon size={18} /></span>
                <span className="min-w-0 flex-1"><span className="block text-[14px] font-semibold text-gray-900">{t('bookingDetailPg.support.whatsappTitle')}</span>
                  <span className="block text-[12px] text-gray-500">{t('bookingDetailPg.support.whatsappSubtitle')}</span></span>
                <ChevronRight size={17} className="shrink-0 text-gray-300" />
              </a>
              {!loja && (
                <a href={`tel:${PHONE_NUMBER.replace(/\D/g, '')}`} className="flex min-h-14 items-center gap-3 py-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-600"><Phone size={16} /></span>
                  <span className="min-w-0 flex-1"><span className="block text-[14px] font-semibold text-gray-900">{t('bookingDetailPg.support.phoneTitle')}</span>
                    <span className="block text-[12px] text-gray-500">{PHONE_NUMBER}</span></span>
                  <ChevronRight size={17} className="shrink-0 text-gray-300" />
                </a>
              )}
              {isCancellable && <>
                <div className="flex gap-3 py-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-600"><Shield size={16} /></span>
                  <p className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-gray-500">
                    <span className="block text-[14px] font-semibold text-gray-900">{t('bookingDetailPg.policy.title')}</span>
                    {t('policy.cancel')}
                  </p>
                </div>
                <button type="button" onClick={() => setShowCancel(true)}
                  className="flex min-h-14 w-full items-center justify-center text-[14px] font-bold text-red-600 active:text-red-800 transition-colors">
                  {t('bookingDetailPg.actions.cancelReservation')}
                </button>
              </>}
            </div>
          </section>
        </div>
      </main>

      <ChatReserva bookingId={booking.id} open={chatOpen} onClose={() => setChatOpen(false)} meuPapel="tourist" />

      {/* Cancel Dialog */}
      {avaliando > 0 && (
        <ReviewSheet
          booking={booking}
          nota={avaliando}
          onClose={() => setAvaliando(0)}
          onDone={() => {
            setAvaliando(0)
            // Uma chave só, compartilhada com a lista: o "Avaliado" aparece
            // aqui E lá sem cada tela ter o próprio cache do mesmo dado.
            queryClient.invalidateQueries({ queryKey: ['my-coop-reviews'] })
          }}
        />
      )}

      {showCancel && (
        <CancelDialog bookingId={id}
          bookingCode={booking.booking_code}
          paga={booking.status_commercial === 'paid'}
          onConfirm={handleConfirmCancel}
          onClose={() => { setShowCancel(false); setCancelError(null) }}
          loading={cancelLoading}
          error={cancelError}
        />
      )}
    </div>
  )
}


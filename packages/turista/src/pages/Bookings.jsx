import { VALORES_ALUGUEL, periodoTexto, quandoBR } from '../components/AluguelDaReserva'
import DevolucaoCliente from '../components/DevolucaoCliente'
import FalhaAoCarregar from '../components/FalhaAoCarregar'
import { pilotoEstacionamentoNoHistorico, reservasEstacionamentoDaAba } from '../lib/estacionamentoPilotoHistorico.mjs'
import { isSinalPixPrivado } from '../lib/sinalPixPrivado.js'
import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useNavigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useSinalExterno } from '../components/SinalExterno'
import { linhasDeValor } from '../lib/valoresDaReserva'
import Miniatura from '../components/Miniatura'
import { waSupportLink } from '../lib/support'
import { api } from '../lib/api'
import { useLoja } from '../loja/LojaContext'
import { resolveStatusReserva, rotuloDoTotal, sinalEmAberto, podeAvaliarServico } from '../lib/statusReserva'
import { reais, pagaTudo, pctSinal, sinalDe, textoPct } from '../lib/sinal'
import ReviewSheet from '../components/ReviewSheet'
import { COTACAO_ATIVA, COTACAO_ENCERRADA, cotacoesDaAba, cotacoesSemReserva, reservasDaAba } from '../lib/abasReservas'
import CartaoReserva, { Botao } from '../components/CartaoReserva'
import { FaixaDeSituacao, DadosDoServico } from '../components/ResumoDaReserva'
import { aceitaCotacao, telasDaqui } from '../lib/lojaAberta'
import { PageSpinner } from '../components/ui/Spinner'
import {
  Clock, Car, Search, Compass, Star, AlertTriangle, Loader2,
  ChevronLeft, CalendarCheck, Check, X, MessageSquare, Package,
  CheckCircle2, XCircle, ParkingSquare, KeyRound, LogIn,
} from 'lucide-react'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import './ToursVisual2026.css'

/* ── Status helpers ─────────────────────────────────────────── */
// A regra vive em lib/statusReserva.js e é COMPARTILHADA com o detalhe da
// reserva. Havia duas cópias, elas divergiram, e uma reserva com pagamento
// recusado aparecia "Confirmado · Total pago" aqui e "Aguardando pagamento" lá.
const resolveStatus = resolveStatusReserva

const TOM_DO_STATUS = { waiting_payment: 'espera', waiting_acceptance: 'espera', confirmed: 'ok', in_progress: 'andamento', completed: 'fim', cancelled: 'ruim', expired: 'fim' }
const statusConhecido = (s) => (TOM_DO_STATUS[s] ? s : 'waiting_payment')

// A lista vem inteira, mas aparece de 20 em 20 (cada cartão faz a sua consulta).
const POR_VEZ = 20

// Pode avaliar? Espelha a regra do backend (lib/statusReserva).
const canReview = podeAvaliarServico

const VAGA_ENCERRADA = ['expired_no_payment', 'expired_no_answer', 'rejected', 'cancelled']

const fmt = reais
// "17 dez · 08:00 · 2 pessoas"
const dadosDe = (x, t) => (x.aluguel && t ? [[t('aluguelPg.reserva.retirar'), quandoBR(x.aluguel.inicio)], [t('aluguelPg.reserva.periodo'), periodoTexto(t, x.aluguel)]] : [['Data', fmtDate(x.service_date)], ['Horário', x.service_time?.slice(0, 5)], ['Pessoas', x.people_count ? String(x.people_count) : null]])

/* ── Overlay ────────────────────────────────────────────────────
 * Portal para o <body> + trava do scroll da página de trás.
 *
 * Sem o portal, um ancestral com transform/filter (o wrapper do app tem) vira
 * o bloco de contenção do `position: fixed` — o painel ia parar abaixo da
 * dobra e só o desfoque aparecia, dando a impressão de que o toque falhou.
 * A trava do scroll evita que a lista atrás role junto e leve o painel embora.
 */
function Overlay({ children }) {
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])
  return createPortal(children, document.body)
}

/* ── Cancel Dialog ──────────────────────────────────────────── */
function CancelDialog({ booking, onConfirm, onClose, loading, error }) {
  const consulta=useQuery({queryKey:['controle-sinal',booking.id],queryFn:()=>api.consultarSinal(booking.id),gcTime:0,retry:1})
  const plano=consulta.data?.item
  const aviso=consulta.isError?'Consulta indisponível. Reabra a reserva.':!consulta.data?'Consultando reserva…':plano?.decisao==='recusar'?'O pedido foi recusado. Entre em contato com o suporte.':plano?.pedido?'Pedido em revisão. A reserva continua ativa.':'Nossa equipe vai analisar o pedido. A reserva permanece ativa até a aprovação. Não há estorno automático.'
  const { t } = useTranslation()
  return (
    <Overlay>
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white rounded-3xl p-6 w-full max-w-sm shadow-2xl">
        <div className="w-14 h-14 bg-red-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
          <AlertTriangle size={28} className="text-red-500" />
        </div>
        <h3 className="font-bold text-gray-900 text-lg text-center mb-2">{t('bookings.cancel')}</h3>
        <p className="text-sm text-gray-500 text-center mb-1">
          {booking.booking_code}
        </p>
        <p className="text-xs text-gray-400 text-center mb-4">{plano||!consulta.data||consulta.isError ? aviso : t('bookings.cancelConfirm')}</p>
        {error && (
          <p className="text-xs text-red-500 bg-red-50 rounded-xl px-3 py-2 text-center mb-4">{error}</p>
        )}
        <div className="flex gap-3">
          <button onClick={onClose}
            className="flex-1 h-12 border-2 border-gray-200 rounded-2xl text-sm font-bold text-gray-600 active:scale-95 transition-transform"
          >{t('bookings.cancelClose')}</button>
          <button onClick={onConfirm} disabled={loading||!consulta.data||consulta.isError||!!plano?.pedido}
            className="flex-1 h-12 bg-red-500 text-white rounded-2xl text-sm font-bold flex items-center justify-center gap-2 active:scale-95 transition-transform disabled:opacity-60"
          >
            {loading ? <><Loader2 size={16} className="animate-spin" />{t('bookings.cancelling')}</> : plano?'Solicitar análise':t('bookings.cancelBtn')}
          </button>
        </div>
      </div>
    </div>
    </Overlay>
  )
}

const sinalVisivel = (externo) => externo.estado === 'pendente' || externo.estado === 'confirmado'

// Os valores do cartão saem da mesma conta do detalhe (lib/valoresDaReserva).
function linhasDoCartao(t, valores, piloto = false, aluguel = false) {
  return linhasDeValor(valores).map((l) => ({
    rotulo: piloto && l.chave === 'saldoDireto' ? 'Saldo demonstrativo' : t((aluguel && VALORES_ALUGUEL[l.chave]) || `bookingDetailPg.values.${l.chave}`),
    valor: l.centavos == null ? null : reais(l.centavos / 100), ok: l.ok,
  }))
}
const doTestePeloWhats = (codigo) => !!codigo?.startsWith('TESTE-WA-')

function EnviarComprovante({ codigo }) {
  const mensagem = codigo
    ? `Olá! Quero enviar o comprovante do sinal da reserva ${codigo}.`
    : 'Olá! Quero enviar o comprovante do sinal da minha reserva.'
  return <Botao tipo="cheio" href={waSupportLink(mensagem)}><MessageSquare size={14} className="shrink-0" /> Enviar comprovante</Botao>
}

/* ── Booking Card ───────────────────────────────────────────── */
function BookingCard({ booking, onCancel, onDetail, onPay, onReview, reviewed = false, groupSize = 0 }) {
  const { t } = useTranslation()
  const status  = statusConhecido(resolveStatus(booking))
  const encerrada = ['cancelled', 'expired'].includes(status)
  // Uma consulta por cartão: só nas abertas. Na concluída vale a situação dela.
  const emAberto = !encerrada && status !== 'completed'
  const externo = useSinalExterno(booking.id, emAberto && (status === 'waiting_payment' || booking.payment_model === 'deposit'))
  const mostraSinal = emAberto && sinalVisivel(externo)
  const isTour  = booking.service_type === 'tour', ehAluguel = booking.service_type === 'rental'

  const route   = booking.pickup_place_name && booking.destination_place_name
    ? `${booking.pickup_place_name} → ${booking.destination_place_name}`
    : booking.pickup_place_name || null

  // Nome real do serviço quando o backend consegue resolvê-lo; o código da
  // reserva vira a linha de apoio (identifica sem roubar o lugar do nome).
  const pilotoPix = isSinalPixPrivado(booking)
  const categoria = ehAluguel ? t('aluguelPg.reserva.tipo') : isTour ? t('checkout.tour') : t('checkout.transfer')
  const serviceName = pilotoPix ? 'Pix privado de teste' : (booking.service_name || route || categoria)

  const acoes = encerrada ? [] : [
    !pilotoPix && ['waiting_payment', 'waiting_acceptance', 'confirmed'].includes(status) && (
      <Botao key="cancelar" tipo="perigo" onClick={() => onCancel?.(booking)}>Cancelar</Botao>
    ),
    canReview(booking) && (reviewed
      ? <span key="avaliado" className="inline-flex h-11 items-center justify-center gap-1.5 text-[14px] font-semibold text-emerald-700"><Star size={15} className="fill-emerald-600 text-emerald-600" /> Avaliado</span>
      : <Botao key="avaliar" tipo="estrela" onClick={() => onReview?.(booking)}><Star size={15} className="fill-amber-500 text-amber-500" /> Avaliar</Botao>
    ),
    status === 'waiting_payment' && externo.estado === 'interno' && (
      <Botao key="pagar" tipo="cheio" onClick={() => onPay?.(booking)}>{pilotoPix ? 'Abrir Pix de R$ 1,00' : pagaTudo(booking) ? 'Pagar' : 'Pagar o sinal'}</Botao>
    ),
    !booking.saldo_whatsapp && mostraSinal && externo.estado === 'pendente' && <EnviarComprovante key="zap" codigo={externo.dados.codigo} />,
  ]
  const linhas = encerrada ? [] : linhasDoCartao(t, {
    saldoWhats: booking.saldo_whatsapp, externo: mostraSinal ? externo : { estado: 'interno' },
    plano: !pilotoPix && booking.sinal && sinalEmAberto(booking) ? { sinal: booking.sinal.sinal_centavos, saldo: booking.sinal.saldo_centavos, pago: true } : null,
  }, doTestePeloWhats(booking.booking_code), ehAluguel)
  return (
    <CartaoReserva onAbrir={() => (pilotoPix ? onPay?.(booking) : onDetail?.(booking.id))}
      tom={TOM_DO_STATUS[status]} IconeSituacao={status === 'expired' ? Clock : undefined}
      situacao={mostraSinal ? (externo.estado === 'confirmado' ? 'Sinal confirmado' : 'Sinal pendente') : t(`bookings.status.${status}`)} codigo={booking.booking_code}
      foto={booking.cover_image_url} Icone={isTour ? Compass : Car} apagado={encerrada} tipo={categoria} titulo={serviceName} dados={dadosDe(booking, t)}
      linhas={linhas} rotuloValor={pilotoPix ? 'Sinal de teste' : rotuloDoTotal(status, booking)} valor={fmt(pilotoPix ? 1 : booking.total_amount)} acoes={acoes}>
      {status === 'cancelled' && <DevolucaoCliente devolucao={booking.devolucao} />}
      {groupSize >= 2 && status === 'waiting_payment' && <p className="flex items-start gap-1.5 text-[13px] leading-snug text-gray-600"><Package size={15} className="mt-px shrink-0 text-brand" /> Faz parte de um pedido com {groupSize} serviços: dá para pagar todos juntos.</p>}
    </CartaoReserva>
  )
}

/* ── Ícone de status por serviço (perna) — em frente ao nome ───── */
const SERVICE_STATUS = {
  waiting_acceptance: { Icon: Clock,        color: 'text-amber-700',   label: 'Aguardando' },
  waiting_payment:    { Icon: CheckCircle2, color: 'text-emerald-700', label: 'Aceito'      },
  confirmed:          { Icon: CheckCircle2, color: 'text-emerald-700',  label: 'Confirmado'  },
  in_progress:        { Icon: CheckCircle2, color: 'text-blue-700',     label: 'Em andamento'},
  completed:          { Icon: CheckCircle2, color: 'text-gray-600',     label: 'Concluído'   },
  cancelled:          { Icon: XCircle,      color: 'text-red-700',      label: 'Cancelado'   },
  expired:            { Icon: XCircle,      color: 'text-gray-600',     label: 'Expirado'    },
}
function serviceStatusOf(b) {
  return SERVICE_STATUS[resolveStatus(b)] || SERVICE_STATUS.waiting_acceptance
}

/* ── Resumo de um pedido (grupo de reservas do carrinho) ───────── */
function groupSummary(bookings) {
  // Itens cancelados NÃO contam no total nem no status do pedido — senão o
  // valor fica "preso" no antigo e o status vira "Em andamento" por engano.
  const cancelado = (b) => resolveStatus(b) === 'cancelled'
  const ativos = bookings.filter((b) => !cancelado(b))
  const base   = ativos.length ? ativos : bookings   // tudo cancelado → mostra estado cancelado
  const statuses = base.map(resolveStatus)
  const total = base.reduce((s, b) => s + Number(b.total_amount || 0), 0)
  const allCancelled = ativos.length === 0
  const allPay       = statuses.length > 0 && statuses.every((s) => s === 'waiting_payment')
  const allDone      = statuses.length > 0 && statuses.every((s) => ['confirmed', 'completed'].includes(s))
  const anyWaitAcc   = statuses.some((s) => s === 'waiting_acceptance')
  const payableCount = statuses.filter((s) => s === 'waiting_payment').length
  // Total que será realmente cobrado: só os itens aguardando pagamento
  let label = 'Em andamento', tom = 'andamento'
  if (allCancelled)    { label = 'Cancelado';           tom = 'ruim'   }
  else if (allPay)     { label = 'Pronto para pagar';   tom = 'espera' }
  else if (allDone)    { label = 'Confirmado';          tom = 'ok'     }
  else if (anyWaitAcc) { label = 'Aguardando operador'; tom = 'espera' }
  else if (payableCount > 0) { label = 'Aguardando pagamento'; tom = 'espera' }
  return { total, label, tom, count: bookings.length, payableCount }
}

// Botão do pedido: "o sinal", ou só "Pagar" quando a loja pede o valor completo.
function textoPagar(bookings, n) {
  const tudo = bookings.filter((b) => resolveStatus(b) === 'waiting_payment').every(pagaTudo)
  return n >= 2 ? `Pagar ${tudo ? 'os' : 'o sinal dos'} ${n} serviços` : tudo ? 'Pagar' : 'Pagar o sinal'
}

/* ── Card-resumo do pedido (grupo) — abre o detalhe ao tocar ───── */
function GroupCard({ bookings, onOpen, onPayGroup }) {
  const { t } = useTranslation()
  const { total, label, tom, count, payableCount } = groupSummary(bookings)
  // Sinais já pagos do pedido (os concluídos não devem mais nada).
  const comSinal = bookings.filter((b) => b.sinal && sinalEmAberto(b))
  const soma = (campo) => comSinal.reduce((s, b) => s + b.sinal[campo], 0)
  const datas = [...new Set(bookings.map((b) => b.service_date).filter(Boolean))].sort()
  return (
    <CartaoReserva onAbrir={onOpen} Icone={Package} tom={tom} situacao={label} apagado={tom === 'ruim'} tipo="Carrinho" titulo={`Pedido com ${count} serviços`}
      dados={[[datas.length > 1 ? 'Datas' : 'Data', datas.length > 1 ? `${fmtDate(datas[0])} a ${fmtDate(datas[datas.length - 1])}` : fmtDate(datas[0])]]}
      linhas={comSinal.length > 0 ? linhasDoCartao(t, { externo: { estado: 'interno' }, plano: { sinal: soma('sinal_centavos'), saldo: soma('saldo_centavos'), pago: true } }) : []}
      rotuloValor="Total do pedido" valor={fmt(total)} acoesLargas
      acoes={payableCount >= 1 && onPayGroup ? [<Botao key="pagar" tipo="cheio" onClick={onPayGroup}>{textoPagar(bookings, payableCount)}</Botao>] : []}>
      <ul className="divide-y divide-gray-200 border-t border-gray-200">
        {bookings.slice(0, 3).map((b) => {
          const st = serviceStatusOf(b)
          return (
            <li key={b.id} className="flex items-center gap-2.5 py-2.5 text-[13px]">
              <Miniatura foto={b.cover_image_url} Icone={b.service_type === 'tour' ? Compass : Car} tamanho="h-9 w-9 rounded-lg" icone={16} />
              <span className="min-w-0 flex-1 truncate font-medium text-gray-900">{b.service_name || (b.service_type === 'tour' ? 'Passeio' : 'Translado')}</span>
              <span className={`inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold ${st.color}`}><st.Icon size={14} aria-hidden="true" />{st.label}</span>
            </li>
          )
        })}
        {count > 3 && <li className="py-2 text-[12px] text-gray-500">e mais {count - 3} {count - 3 === 1 ? 'serviço' : 'serviços'}</li>}
      </ul>
    </CartaoReserva>
  )
}

/* ── Painel com as reservas que compõem o pedido ───────────────── */
function GroupDetailSheet({ bookings, onClose, onPay, onPayGroup, onCancel, onDetail, onReview, reviewedIds }) {
  const { count, payableCount } = groupSummary(bookings)
  return (
    <Overlay>
    {/* Painel de tela cheia no celular: abre já no topo da viewport, com o
        cabeçalho e o primeiro serviço visíveis sem rolar. Em telas maiores
        vira um cartão centralizado. `dvh` acompanha a barra do navegador — com
        `vh` a parte de baixo ficava fora da tela no iOS. */}
    <div className="fixed inset-0 h-[100dvh] z-[90] flex items-stretch sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-gray-50 w-full h-full sm:h-auto sm:max-w-md sm:rounded-3xl sm:max-h-[86dvh] flex flex-col shadow-2xl">
        <div
          className="flex items-center justify-between px-5 pb-4 bg-white sm:rounded-t-3xl border-b border-gray-100 shrink-0"
          style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}
        >
          <div className="flex items-center gap-2">
            <Package size={16} className="text-brand" />
            <h3 className="font-bold text-gray-900">Pedido · {count} serviços</h3>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center active:scale-95 transition-transform">
            <X size={15} className="text-gray-500" />
          </button>
        </div>
        <div
          className="overflow-y-auto px-4 py-4 space-y-3 flex-1"
          style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
        >
          {bookings.map((b) => (
            <BookingCard key={b.id} booking={b} onCancel={onCancel} onDetail={onDetail} onPay={onPay}
              onReview={onReview} reviewed={reviewedIds?.has(b.id)} />
          ))}
        </div>
        {payableCount >= 1 && (
          <div
            className="px-4 pt-4 bg-white border-t border-gray-100 shrink-0"
            style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
          >
            <button
              onClick={onPayGroup}
              className="w-full bg-brand text-white font-bold rounded-2xl py-3.5 text-[14px] active:scale-[0.98] transition-transform"
            >
              {textoPagar(bookings, payableCount)}
            </button>
          </div>
        )}
      </div>
    </div>
    </Overlay>
  )
}

/* ── Situação da cotação → rótulo, tom e o que está acontecendo ── */
const QUOTE_BADGE = {
  pending_quote: { label: 'Aguardando preço',     tom: 'espera',    Icone: Clock        },
  quoted:        { label: 'Proposta recebida',    tom: 'andamento', Icone: MessageSquare },
  accepted:      { label: 'Aguardando pagamento', tom: 'espera',    Icone: Clock        },
  paid:          { label: 'Paga',                 tom: 'ok',        Icone: CheckCircle2 },
  rejected:      { label: 'Recusada',             tom: 'ruim',      Icone: XCircle      },
  cancelled:     { label: 'Cancelada',            tom: 'ruim',      Icone: XCircle      },
  expired:       { label: 'Expirada',             tom: 'fim',       Icone: Clock        },
}
function quoteTexto(q) {
  switch (q.status) {
    case 'pending_quote': return 'Aguardando o operador enviar o valor.'
    case 'quoted':        return 'O operador enviou o valor. Aceite para reservar.'
    case 'accepted':      return 'Você aceitou o valor. Falta pagar para confirmar.'
    case 'cancelled':     return q.client_responded_at ? 'Você cancelou esta solicitação.' : 'Esta solicitação foi cancelada.'
    case 'rejected':      return 'Você recusou esta proposta.'
    case 'expired':       return q.quoted_price != null ? 'O prazo para aceitar o valor terminou.' : 'O prazo terminou sem uma proposta.'
    default:              return null
  }
}

function fmtDate(d) {
  if (!d) return '—'
  try { return format(new Date(d + 'T12:00:00'), "d MMM", { locale: ptBR }) } catch { return d }
}

// Cotação é de passeio personalizado (roteiro origem → paradas) ou de translado
// (origem → destino). O rótulo e a rota mudam conforme o tipo.
const quoteIsTour = (q) => q?._kind === 'tour'
// Nome da cotação: o passeio/rota da vitrine de onde ela nasceu (sob cotação,
// migração 128), senão o tipo — "Passeio personalizado" / "Translado personalizado".
const quoteTitulo = (q) => (quoteIsTour(q)
  ? (q?.tour_name || 'Passeio personalizado')
  : (q?.route_label ? 'Translado sob cotação' : 'Translado personalizado'))
function quoteRouteText(q) {
  if (quoteIsTour(q)) {
    const stops = Array.isArray(q.stops) ? q.stops.map((s) => s?.name).filter(Boolean) : []
    return [q.origin_place_name, ...stops].join(' → ')
  }
  return `${q.origin_place_name} → ${q.destination_place_name}`
}
// Passeio da vitrine: o nome dele diz mais que "Ponto de partida a combinar".
const quoteNome = (q) => (quoteIsTour(q) && q?.tour_name) || quoteRouteText(q)
const quoteTag  = (q) => (quoteIsTour(q) && q?.tour_name ? 'Passeio sob cotação' : quoteTitulo(q))

// Repetir um pedido que não deu certo: volta ao mesmo serviço, já com o trajeto.
function pedirDeNovo(q) {
  if (quoteIsTour(q)) return q.tour_id ? [`/passeios/${q.tour_id}`, { people: q.people_count }] : [aceitaCotacao() ? '/passeio-personalizado' : '/passeios']
  if (q.route_id) return [`/transfers?rota=${q.route_id}`]
  return ['/transfers', { cotar: {
    origem: q.origin_place_name, destino: q.destination_place_name, pessoas: q.people_count,
    origemMeta:  q.origin_latitude != null ? { place_id: q.origin_place_id || undefined, lat: Number(q.origin_latitude), lon: Number(q.origin_longitude), address: q.origin_address_text || undefined } : null,
    destinoMeta: q.destination_latitude != null ? { place_id: q.destination_place_id || undefined, lat: Number(q.destination_latitude), lon: Number(q.destination_longitude), address: q.destination_address_text || undefined } : null,
  } }]
}
const quoteTrajeto = (q) => {
  if (!quoteIsTour(q)) return [{ rotulo: 'Origem', valor: q.origin_place_name }, { rotulo: 'Destino', valor: q.destination_place_name }]
  const paradas = (Array.isArray(q.stops) ? q.stops : []).map((s) => s?.name).filter(Boolean)
  return [{ rotulo: 'Embarque', valor: q.origin_place_name }, ...(paradas.length ? [{ rotulo: paradas.length > 1 ? 'Paradas' : 'Parada', valor: paradas.join(' → ') }] : [])]
}
const diaEHora = (iso) => { try { return format(new Date(iso), "d MMM 'às' HH:mm", { locale: ptBR }) } catch { return null } }

/* ── Janela da cotação ──────────────────────────────────────── */
function QuoteDetailDialog({ quote, onClose, onAccept, onPay, onCancel, onRepetir, ocupado }) {
  const externo = useSinalExterno(quote.booking_id, quote.status === 'accepted')
  const badge = QUOTE_BADGE[quote.status] || QUOTE_BADGE.pending_quote
  const isTour = quoteIsTour(quote)
  const nomeProprio = isTour ? quote.tour_name : quote.route_label
  const encerrada = COTACAO_ENCERRADA.includes(quote.status)
  const prazo = quote.status === 'quoted' && quote.expires_at && new Date(quote.expires_at) > new Date() ? diaEHora(quote.expires_at) : null
  const linhas = [
    quote.vehicle_type && ['Veículo', quote.vehicle_type],
    ['Pedido feito em', diaEHora(quote.created_at)],
    ['cancelled', 'rejected'].includes(quote.status) && quote.client_responded_at && [quote.status === 'rejected' ? 'Recusada em' : 'Cancelada em', diaEHora(quote.client_responded_at)],
    prazo && ['Aceite até', prazo],
  ].filter((l) => l && l[1])
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [onClose])
  return (
    <Overlay>
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-cotacao" className="relative flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="min-h-0 overflow-y-auto overscroll-contain">
          <FaixaDeSituacao tom={badge.tom} Icone={badge.Icone} titulo={badge.label} texto={quoteTexto(quote)}
            acao={<button type="button" onClick={onClose} aria-label="Fechar" className="flex h-10 w-10 shrink-0 items-center justify-center self-start rounded-full bg-white/70 active:scale-95 transition-transform"><X size={18} className="text-gray-600" /></button>} />
          <DadosDoServico id="titulo-cotacao" foto={quote.cover_image_url} Icone={isTour ? Compass : Car} tipo={nomeProprio ? quoteTag(quote) : null} titulo={nomeProprio || quoteTag(quote)}
            data={fmtDate(quote.service_date)} hora={quote.service_time ? quote.service_time.slice(0, 5) : '—'} pessoas={String(quote.people_count || 1)} trajeto={quoteTrajeto(quote)} />
          <div className="px-4 pb-4">
            <dl className="space-y-2 border-t border-gray-100 pt-3">
              {linhas.map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-4 text-[13px]">
                  <dt className="shrink-0 text-gray-500">{k}</dt>
                  <dd className="min-w-0 break-words text-right font-semibold text-gray-900 first-letter:uppercase">{v}</dd>
                </div>
              ))}
              {quote.quoted_price != null && (
                <div className="flex items-baseline justify-between gap-4 pt-1">
                  <dt className="text-[13px] text-gray-500">Valor</dt>
                  <dd className={`whitespace-nowrap text-[20px] font-bold ${encerrada ? 'text-gray-500' : 'text-gray-900'}`}>{fmt(quote.quoted_price)}</dd>
                </div>
              )}
            </dl>
            {quote.quote_notes && (
              <div className="mt-3 rounded-2xl bg-gray-50 px-3.5 py-3">
                <p className="text-[12px] text-gray-500">Observação do operador</p>
                <p className="whitespace-pre-line break-words text-[14px] text-gray-900">{quote.quote_notes}</p>
              </div>
            )}
            {encerrada && !quote.booking_id && <p className="mt-3 text-[13px] text-gray-500">Nada foi cobrado por este pedido.</p>}
          </div>
        </div>
        <footer className="flex gap-2 border-t border-gray-100 p-4">
          {encerrada ? <>
            <button type="button" onClick={onClose} className="h-12 flex-1 rounded-xl bg-gray-100 text-[15px] font-bold text-gray-700 active:scale-[0.98] transition-transform">Fechar</button>
            <button type="button" onClick={() => onRepetir(quote)} className="h-12 flex-1 rounded-xl bg-brand text-[15px] font-bold text-white active:scale-[0.98] transition-transform">Pedir de novo</button>
          </> : <>
            <button type="button" onClick={() => (COTACAO_ATIVA.includes(quote.status) ? onCancel(quote) : onClose())} disabled={ocupado} className="h-12 flex-1 rounded-xl bg-red-50 text-[15px] font-bold text-red-600 active:scale-[0.98] transition-transform disabled:opacity-60">{COTACAO_ATIVA.includes(quote.status) ? 'Cancelar pedido' : 'Fechar'}</button>
            {quote.status === 'quoted' && <button type="button" onClick={() => onAccept(quote)} disabled={ocupado} className="h-12 flex-1 rounded-xl bg-emerald-600 text-[15px] font-bold text-white active:scale-[0.98] transition-transform disabled:opacity-60">Aceitar</button>}
            {quote.status === 'accepted' && externo.estado === 'interno' && <button type="button" onClick={() => onPay(quote)} className="h-12 flex-1 rounded-xl bg-brand text-[15px] font-bold text-white active:scale-[0.98] transition-transform">{pagaTudo(quote) ? 'Pagar' : 'Pagar o sinal'}</button>}
          </>}
        </footer>
      </div>
    </div>
    </Overlay>
  )
}

/* ── Quote Card — mesmo formato das reservas (categoria "Translado") ── */
function QuoteCard({ quote, onAccept, onCancel, onPay, onDetail, acceptLoading, rejectLoading }) {
  const { t } = useTranslation()
  const externo = useSinalExterno(quote.booking_id, ['accepted', 'paid'].includes(quote.status))
  const mostraSinal = sinalVisivel(externo)
  const badge = QUOTE_BADGE[quote.status] || QUOTE_BADGE.pending_quote
  const isTour   = quoteIsTour(quote)
  const hasPrice = quote.quoted_price != null
  const encerrada = COTACAO_ENCERRADA.includes(quote.status)

  const avisos = [
    quote.status === 'quoted' && quote.quote_notes && (
      <p key="obs" className="flex items-start gap-2 rounded-xl bg-blue-50 px-3 py-2 text-[13px] text-gray-700"><MessageSquare size={14} className="mt-0.5 shrink-0 text-blue-600" />{quote.quote_notes}</p>),
    quote.status === 'pending_quote' && <p key="sit" className="text-[13px] leading-snug text-gray-600">{quoteTexto(quote)}</p>,
    // Antes de aceitar o preço, quanto a loja pede para confirmar.
    quote.sinal_pct && hasPrice && !mostraSinal && ['quoted', 'accepted'].includes(quote.status) && (
      <p key="pct" className="text-[13px] leading-snug text-gray-600">
        {pagaTudo(quote) ? 'Para confirmar, você paga o valor completo no Pix. Nada a pagar no embarque.'
          : <>Para confirmar, você paga <strong>{fmt(sinalDe(quote.quoted_price, pctSinal(quote)))}</strong> ({textoPct(quote.sinal_pct)}) no Pix. O restante é no embarque.</>}
      </p>),
  ].filter(Boolean)
  const acoes = encerrada ? [] : [
    COTACAO_ATIVA.includes(quote.status) && <Botao key="cancelar" tipo="perigo" disabled={rejectLoading} onClick={() => onCancel?.(quote)}>Cancelar</Botao>,
    quote.status === 'quoted' && <Botao key="aceitar" tipo="verde" disabled={acceptLoading} onClick={() => onAccept?.(quote)}>{acceptLoading ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Aceitar</Botao>,
    quote.status === 'accepted' && externo.estado === 'interno' && <Botao key="pagar" tipo="cheio" onClick={() => onPay?.(quote)}>{pagaTudo(quote) ? 'Pagar' : 'Pagar o sinal'}</Botao>,
    mostraSinal && externo.estado === 'pendente' && <EnviarComprovante key="zap" codigo={externo.dados.codigo} />,
  ]

  return (
    <CartaoReserva onAbrir={() => onDetail?.(quote)} foto={quote.cover_image_url} Icone={isTour ? Compass : Car} tom={badge.tom} IconeSituacao={badge.Icone} situacao={badge.label} apagado={encerrada}
      tipo={quoteTag(quote)} titulo={quoteNome(quote)} dados={dadosDe(quote)}
      linhas={mostraSinal ? linhasDoCartao(t, { externo }, doTestePeloWhats(externo.dados.codigo)) : []}
      rotuloValor={mostraSinal ? 'Total da reserva' : quote.status === 'accepted' ? 'Total a pagar' : (isTour ? 'Valor do passeio' : 'Valor do translado')}
      valor={hasPrice ? fmt(quote.quoted_price) : encerrada ? null : 'A definir'} acoes={acoes}>
      {avisos.length > 0 && avisos}
    </CartaoReserva>
  )
}

/* ── Main Page ──────────────────────────────────────────────── */
// ── Reservas de estacionamento (vertical própria) ────────────────────────────
const PARK_STATUS = {
  awaiting_partner:          { label: 'Aguardando o estacionamento', tom: 'espera'    },
  accepted_awaiting_payment: { label: 'Pague para confirmar',        tom: 'espera'    },
  confirmed:                 { label: 'Confirmada',                  tom: 'ok'        },
  in_lot:                    { label: 'No pátio',                    tom: 'andamento' },
  withdrawal_requested:      { label: 'Retirada solicitada',         tom: 'andamento' },
  withdrawal_authorized:     { label: 'Retirada autorizada',         tom: 'andamento' },
  completed:                 { label: 'Concluída',                   tom: 'fim'       },
  rejected:                  { label: 'Recusada',                    tom: 'ruim'      },
  expired_no_answer:         { label: 'Expirada',                    tom: 'fim'       },
  expired_no_payment:        { label: 'Expirou sem pagamento',       tom: 'fim'       },
  cancelled:                 { label: 'Cancelada',                   tom: 'ruim'      },
}
// O que a aba mostra de estacionamento — a mesma conta vale para o número dela.
const vagasDaAba = (todas, tab) => ({
  ativas: reservasEstacionamentoDaAba(todas, tab),
  // Concluídas e ainda sem avaliação (fecha o ciclo de reputação).
  aAvaliar: tab === 'todos' || tab === 'concluidos' ? todas.filter((r) => r.status === 'completed' && r.reviewed === false) : [],
  // Encerradas sem sucesso (expirou/recusada/cancelada) — só na aba Canceladas.
  encerradas: tab === 'cancelados' ? todas.filter((r) => VAGA_ENCERRADA.includes(r.status)).slice(0, 10) : [],
})
const quantasVagas = (v) => v.ativas.length + v.aAvaliar.length + v.encerradas.length
const useVagas = (enabled) => useQuery({ queryKey: ['parking-my'], queryFn: () => api.parkingMyReservations(), refetchInterval: 15000, refetchOnMount: 'always', enabled }).data?.data || []

function ParkingReservas({ ativas, aAvaliar, encerradas }) {
  const navigate = useNavigate()
  const [pinModal, setPinModal] = useState(null) // { code, pin, expires_at }
  const queryClient = useQueryClient()
  const [cancelTarget, setCancelTarget] = useState(null)
  const [qrModal, setQrModal] = useState(null)

  const pedirRetirada = useMutation({
    mutationFn: (id) => api.parkingWithdrawal(id),
    onSuccess: (res, id) => {
      const r = ativas.find((x) => x.id === id)
      setPinModal({ code: r?.code, pin: res.pin, expires_at: res.expires_at })
    },
  })

  const dt = (s) => { try { return new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) } catch { return s } }
  const money = (v) => `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
  return (
    <div className="t2026-bookings-list lg:grid lg:grid-cols-2 lg:gap-4">
      {ativas.map((r) => {
        const pilotoNoHistorico = pilotoEstacionamentoNoHistorico(r)
        const st = pilotoNoHistorico
          ? { label: 'Teste arquivado', tom: 'fim' }
          : PARK_STATUS[r.status] || { label: r.status, tom: 'fim' }
        const mostraEntrada = !pilotoNoHistorico && r.entry_code && ['confirmed', 'in_lot', 'withdrawal_requested'].includes(r.status)
        const podeRetirar = !pilotoNoHistorico && ['in_lot', 'withdrawal_requested'].includes(r.status)
        const podeEstender = !pilotoNoHistorico && ['confirmed', 'in_lot'].includes(r.status) && r.payment_status === 'paid'
        const podeCancelar = !pilotoNoHistorico && ['awaiting_partner', 'accepted_awaiting_payment', 'confirmed'].includes(r.status)
        return (
          <CartaoReserva key={r.id} onAbrir={() => navigate(`/estacionamento/reserva/${r.id}`)} foto={r.lot_photo} Icone={ParkingSquare}
            tom={st.tom} situacao={st.label} codigo={r.code} tipo="Estacionamento" titulo={r.lot_name || 'Estacionamento'} dados={[['Entrada', dt(r.start_at)], ['Saída', dt(r.end_at)]]}
            rotuloValor="Total" valor={money(r.total_amount)}
            acoes={[
              podeCancelar && <Botao key="cancelar" tipo="perigo" onClick={() => setCancelTarget(r)}>Cancelar</Botao>,
              podeEstender && <Botao key="estender" onClick={() => navigate(`/estacionamento/${r.id}/estender`)}>Estender</Botao>,
              r.status === 'accepted_awaiting_payment' && <Botao key="pagar" tipo="cheio" onClick={() => navigate(`/estacionamento/${r.id}/pagar`)}>Pagar {reais(r.total_amount)}</Botao>,
            ]}>
            {(mostraEntrada || podeRetirar || ['confirmed', 'in_lot', 'accepted_awaiting_payment', 'awaiting_partner'].includes(r.status)) && !pilotoNoHistorico && <>
              {mostraEntrada && (
                <button type="button" onClick={() => setQrModal({ code: r.entry_code, reserva: r.code })}
                  className="flex min-h-12 w-full items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 py-2 active:scale-[0.99]">
                  <span className="flex items-center gap-1.5 text-left text-[12px] font-semibold text-emerald-800"><LogIn size={14} className="shrink-0" /> Código de entrada · toque para o QR</span>
                  <span className="font-mono text-[16px] font-extrabold tracking-[0.2em] text-emerald-900">{r.entry_code}</span>
                </button>
              )}
              {r.status === 'accepted_awaiting_payment' && <Contagem until={r.payment_deadline_at} prefixo="Pague em" expirado="Prazo de pagamento expirado" />}
              {r.status === 'awaiting_partner' && r.acceptance_expires_at && (
                <Contagem until={r.acceptance_expires_at} prefixo="Aguardando aceite · expira em" expirado="Sem resposta no prazo" />
              )}
              {podeRetirar && (
                <Botao tipo="cheio" largo disabled={pedirRetirada.isPending} onClick={() => pedirRetirada.mutate(r.id)}>
                  {pedirRetirada.isPending ? <Loader2 size={15} className="animate-spin" /> : <KeyRound size={15} />}
                  {r.status === 'withdrawal_requested' ? 'Ver PIN de retirada' : 'Pedir retirada'}
                </Botao>
              )}
              {/* Translado sugerido (spec 3.4): leva ao fluxo de transfer existente. */}
              {['confirmed', 'in_lot'].includes(r.status) && telasDaqui()?.includes('transfers') !== false && (
                <Botao largo onClick={() => navigate('/transfers')}><Car size={15} /> Precisa de translado até o pátio?</Botao>
              )}
            </>}
          </CartaoReserva>
        )
      })}
      {aAvaliar.map((r) => (
        <ParkingReviewCard key={`rev-${r.id}`} reserva={r}
          onDone={() => queryClient.invalidateQueries({ queryKey: ['parking-my'] })} />
      ))}

      {encerradas.map((r) => (
        <CartaoReserva key={`exp-${r.id}`} Icone={ParkingSquare} foto={r.lot_photo} apagado tom={PARK_STATUS[r.status].tom} IconeSituacao={r.status.startsWith('expired') ? Clock : undefined} situacao={PARK_STATUS[r.status].label} codigo={r.code}
          tipo="Estacionamento" titulo={r.lot_name || 'Estacionamento'} dados={r.start_at ? [['Entrada', dt(r.start_at)], ['Saída', dt(r.end_at)]] : []}
          acoes={[<Botao key="denovo" onClick={() => navigate(`/estacionamento/${r.lot_id}`)}>Pedir de novo</Botao>]}>
          <p className="text-[13px] text-gray-500">{{ rejected: 'O estacionamento não aceitou.', expired_no_answer: 'Não houve resposta a tempo.', cancelled: 'Esta reserva foi cancelada.' }[r.status] || 'O prazo de pagamento terminou e a vaga foi liberada.'}</p>
        </CartaoReserva>
      ))}

      {qrModal && <EntryQrModal data={qrModal} onClose={() => setQrModal(null)} />}
      {pinModal && <WithdrawalPinModal data={pinModal} onClose={() => setPinModal(null)} />}
      {cancelTarget && (
        <ParkingCancelModal reserva={cancelTarget} onClose={() => setCancelTarget(null)}
          onDone={() => { setCancelTarget(null); queryClient.invalidateQueries({ queryKey: ['parking-my'] }) }} />
      )}
    </div>
  )
}

// ── Cancelamento com prévia da política de reembolso ──────────────────────────
function ParkingCancelModal({ reserva, onClose, onDone }) {
  const money = (v) => `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
  const { data: prev, isLoading } = useQuery({
    queryKey: ['parking-refund', reserva.id],
    queryFn: () => api.parkingRefundPreview(reserva.id),
  })
  const cancelar = useMutation({
    mutationFn: () => api.parkingCancel(reserva.id),
    onSuccess: () => onDone?.(),
  })
  return createPortal(
    <div className="fixed inset-0 z-[100] bg-black/60 flex items-end sm:items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl w-full max-w-sm p-6" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-[16px] font-extrabold text-gray-900">Cancelar reserva?</h3>
        <p className="text-[12px] text-gray-500 font-mono mt-0.5">{reserva.code}</p>

        <div className="my-4 rounded-2xl bg-gray-50 p-3 text-[13px]">
          {isLoading ? (
            <p className="text-gray-400 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Calculando reembolso…</p>
          ) : !prev?.pago ? (
            <p className="text-gray-600">Esta reserva ainda não foi paga — o cancelamento é gratuito.</p>
          ) : prev.elegivel ? (
            <p className="text-emerald-700">Você está dentro do prazo: reembolso de <strong>{money(prev.valor)}</strong> será processado.</p>
          ) : (
            <p className="text-amber-700">Fora do prazo de reembolso. O cancelamento libera a vaga, mas <strong>sem devolução</strong> do valor pago.</p>
          )}
        </div>

        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 border border-gray-200 text-gray-700 font-semibold rounded-xl py-3 text-[14px]">Voltar</button>
          <button onClick={() => cancelar.mutate()} disabled={cancelar.isPending}
            className="flex-1 flex items-center justify-center gap-2 bg-red-500 text-white font-bold rounded-xl py-3 text-[14px] disabled:opacity-60">
            {cancelar.isPending ? <Loader2 size={15} className="animate-spin" /> : null} Cancelar
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

// ── Cartão de avaliação do estacionamento (pós-conclusão) ─────────────────────
function ParkingReviewCard({ reserva, onDone }) {
  const [nota, setNota] = useState(0)
  const [comentario, setComentario] = useState('')
  const enviar = useMutation({
    mutationFn: () => api.parkingReview(reserva.id, { rating: nota, comment: comentario.trim() || null }),
    onSuccess: () => onDone?.(),
  })
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
      <p className="text-[13px] font-semibold text-gray-900 flex items-center gap-1.5">
        <ParkingSquare size={14} className="text-brand" /> Como foi o estacionamento?
      </p>
      <p className="text-[11px] text-gray-400 font-mono mt-0.5">{reserva.code}</p>
      <div className="flex items-center gap-1.5 my-3">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} onClick={() => setNota(n)} aria-label={`${n} estrela(s)`}>
            <Star size={28} className={n <= nota ? 'fill-amber-400 text-amber-400' : 'text-gray-300'} />
          </button>
        ))}
      </div>
      <textarea value={comentario} onChange={(e) => setComentario(e.target.value)} rows={2} maxLength={500}
        placeholder="Deixe um comentário (opcional)"
        className="w-full rounded-xl border border-gray-200 px-3 py-2 text-[13px] focus:border-brand focus:ring-1 focus:ring-brand outline-none resize-none" />
      <button onClick={() => enviar.mutate()} disabled={nota === 0 || enviar.isPending}
        className="mt-2 w-full flex items-center justify-center gap-2 bg-brand text-white font-bold rounded-xl py-2.5 text-[13px] active:scale-[0.98] disabled:opacity-50">
        {enviar.isPending ? <Loader2 size={14} className="animate-spin" /> : <Star size={14} />} Enviar avaliação
      </button>
    </div>
  )
}

// ── Cronômetro de prazo (pagamento/aceite) ────────────────────────────────────
function Contagem({ until, prefixo, expirado }) {
  const [, tick] = useState(0)
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(id) }, [])
  if (!until) return null
  const ms = new Date(until).getTime() - Date.now()
  if (isNaN(ms)) return null
  if (ms <= 0) return (
    <p className="mt-2 text-[11px] font-semibold text-red-500 text-center">{expirado}</p>
  )
  const totalS = Math.floor(ms / 1000)
  const h = Math.floor(totalS / 3600), m = Math.floor((totalS % 3600) / 60), s = totalS % 60
  const txt = h > 0 ? `${h}h ${String(m).padStart(2, '0')}min` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  const urgente = ms < 5 * 60_000
  return (
    <div className={`mt-2 flex items-center justify-center gap-1.5 text-[11px] font-bold rounded-lg py-1.5 ${urgente ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-700'}`}>
      <Clock size={12} /> {prefixo} <span className="font-mono tabular-nums">{txt}</span>
    </div>
  )
}

// ── QR do código de entrada — o parceiro escaneia para dar entrada ────────────
function EntryQrModal({ data, onClose }) {
  const [img, setImg] = useState('')
  useEffect(() => {
    let vivo = true
    import('qrcode').then((m) => (m.default || m).toDataURL(String(data.code), { width: 320, margin: 1 }))
      .then((url) => { if (vivo) setImg(url) }).catch(() => {})
    return () => { vivo = false }
  }, [data.code])
  return createPortal(
    <div className="fixed inset-0 z-[100] bg-black/60 flex items-end sm:items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl w-full max-w-sm p-6 text-center" onClick={(e) => e.stopPropagation()}>
        <div className="w-12 h-12 rounded-full bg-emerald-500 text-white flex items-center justify-center mx-auto mb-3"><LogIn size={22} /></div>
        <h3 className="text-[16px] font-extrabold text-gray-900">Código de entrada</h3>
        <p className="text-[12px] text-gray-500 mt-1">Apresente este QR (ou o código) ao atendente para dar entrada no pátio.</p>
        {img ? <img src={img} alt="QR do código de entrada" className="mx-auto my-4 w-52 h-52" /> : <div className="my-4 h-52 flex items-center justify-center text-gray-300"><Loader2 size={28} className="animate-spin" /></div>}
        <div className="font-mono text-[28px] font-black tracking-[0.3em] text-emerald-700">{data.code}</div>
        {data.reserva && <p className="font-mono text-[11px] text-gray-400 mt-1 mb-3">Reserva {data.reserva}</p>}
        <button onClick={onClose} className="mt-2 w-full bg-gray-900 text-white font-bold rounded-xl py-3 text-[14px]">Fechar</button>
      </div>
    </div>,
    document.body,
  )
}

// ── Flutuante do PIN de retirada — segredo mostrado só ao cliente, uma vez ─────
function WithdrawalPinModal({ data, onClose }) {
  const [restante, setRestante] = useState('')
  useEffect(() => {
    const alvo = data.expires_at ? new Date(data.expires_at).getTime() : 0
    const tick = () => {
      if (!alvo) return setRestante('')
      const s = Math.max(0, Math.round((alvo - Date.now()) / 1000))
      const mm = String(Math.floor(s / 60)).padStart(2, '0')
      const ss = String(s % 60).padStart(2, '0')
      setRestante(`${mm}:${ss}`)
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [data.expires_at])

  return createPortal(
    <div className="fixed inset-0 z-[100] bg-black/60 flex items-end sm:items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl w-full max-w-sm p-6 text-center" onClick={(e) => e.stopPropagation()}>
        <div className="w-12 h-12 rounded-full bg-gray-900 text-white flex items-center justify-center mx-auto mb-3">
          <KeyRound size={22} />
        </div>
        <h3 className="text-[16px] font-extrabold text-gray-900">PIN de retirada</h3>
        <p className="text-[12px] text-gray-500 mt-1">Mostre este PIN ao atendente do estacionamento. Ele é de uso único{restante ? ` e expira em ${restante}` : ''}.</p>
        <div className="my-5 font-mono text-[40px] font-black tracking-[0.3em] text-gray-900">{data.pin}</div>
        {data.code && <p className="font-mono text-[11px] text-gray-400 -mt-3 mb-3">Reserva {data.code}</p>}
        <button onClick={onClose} className="w-full bg-gray-900 text-white font-bold rounded-xl py-3 text-[14px] active:scale-[0.99]">Fechar</button>
      </div>
    </div>,
    document.body,
  )
}

export default function Bookings() {
  const queryClient = useQueryClient()
  const navigate    = useNavigate()
  const { t }       = useTranslation()

  const TABS = [
    { id: 'todos',      label: t('bookings.all')       },
    { id: 'ativos',     label: t('bookings.active')    },
    { id: 'concluidos', label: t('bookings.completed') },
    { id: 'cancelados', label: t('bookings.cancelled') },
  ]

  const location = useLocation()
  const loja = useLoja() // dentro da loja de uma agência, só o que é com ela
  const [tab,           setTab]           = useState('todos')
  const [showSearch,    setShowSearch]    = useState(!!location.state?.q)
  const [searchTerm,    setSearchTerm]    = useState(location.state?.q || '')
  const [cancelTarget,  setCancelTarget]  = useState(null)
  const [cancelLoading, setCancelLoading] = useState(false)
  const [cancelError,   setCancelError]   = useState(null)
  const [quoteActing,   setQuoteActing]   = useState(null) // quote id being accepted/rejected
  const [quoteDetail,   setQuoteDetail]   = useState(null) // cotação aberta em "Detalhes"
  const [groupOpen,     setGroupOpen]     = useState(null) // pedido (grupo) aberto no painel
  const [quantos,       setQuantos]       = useState(POR_VEZ)
  useEffect(() => { setQuantos(POR_VEZ) }, [tab, searchTerm])

  const { data, isLoading, isError, refetch: relerReservas, isFetching: lendoReservas } = useQuery({
    queryKey: ['my-bookings'],
    queryFn:  () => api.getMyBookings(),
    // Quem acabou de pedir ou pagar chega aqui em segundos: sempre confere.
    refetchOnMount: 'always',
    // Com reserva em aberto a lista se atualiza sozinha: o operador aceita, o
    // sinal cai e o serviço começa sem o cliente precisar recarregar.
    refetchInterval: (q) => {
      const cru = q.state?.data, lista = Array.isArray(cru) ? cru : (cru?.data || [])
      return lista.some((b) => ['waiting_acceptance', 'waiting_payment', 'confirmed', 'in_progress'].includes(resolveStatus(b))) ? 15_000 : false
    },
  })

  // Atualiza enquanto houver cotação aguardando preço/proposta, para o cliente
  // ver a oferta do operador sem precisar atualizar a tela.
  const quoteRefetch = (query) => {
    const list = Array.isArray(query.state.data) ? query.state.data : []
    return list.some(qq => qq.status === 'pending_quote' || qq.status === 'quoted') ? 12000 : false
  }
  const { data: quotesData, isLoading: quotesLoading, isError: erroCotacoes, refetch: relerCotacoes } = useQuery({
    queryKey: ['my-quotes'],
    queryFn:  () => api.getMyQuotes(),
    refetchOnMount: 'always',
    refetchInterval: quoteRefetch,
  })
  // Cotações de passeio personalizado — mesmo fluxo, entram na mesma lista.
  const { data: tourQuotesData, isError: erroPasseios, refetch: relerPasseios } = useQuery({
    queryKey: ['my-tour-quotes'],
    queryFn:  () => api.getMyTourQuotes(),
    refetchOnMount: 'always',
    refetchInterval: quoteRefetch,
  })

  const quotes = [
    ...(Array.isArray(quotesData) ? quotesData : []).map((q) => ({ ...q, _kind: 'transfer' })),
    ...(Array.isArray(tourQuotesData) ? tourQuotesData : []).map((q) => ({ ...q, _kind: 'tour' })),
  ]

  // Reservas que EU já avaliei — some o botão "Avaliar" / vira "Avaliado".
  const { data: myReviews } = useQuery({
    queryKey: ['my-coop-reviews'],
    queryFn:  () => api.getMyCoopReviews(),
  })
  const reviewedIds = new Set((Array.isArray(myReviews) ? myReviews : []).map((r) => r.booking_id))
  const [reviewTarget, setReviewTarget] = useState(null) // reserva sendo avaliada

  const all = (
    Array.isArray(data?.data) ? data.data :
    Array.isArray(data) ? data : []
  ).map(b => ({ ...b, _status: resolveStatus(b) }))

  // Quantas reservas cada pedido (order_group_id) tem — para o selo de grupo.
  const groupSizes = (() => {
    const m = new Map()
    for (const b of all) if (b.order_group_id) m.set(b.order_group_id, (m.get(b.order_group_id) || 0) + 1)
    return m
  })()

  // Estacionamento da Turiva: na loja simples de uma agência não aparece.
  const mostraVagas = !loja || loja.personalizada
  const minhasVagas = useVagas(mostraVagas)

  const cotacoes = cotacoesSemReserva(quotes, all)
  const carregando = isLoading || quotesLoading
  // Lista e número da aba pela mesma regra (lib/abasReservas).
  const contar = (id) => (carregando ? 0 : reservasDaAba(all, id).length + cotacoesDaAba(cotacoes, id).length + quantasVagas(vagasDaAba(minhasVagas, id)))

  const q = searchTerm.trim().toLowerCase()
  const filtered = reservasDaAba(all, tab).filter((b) => !q
    || `${b.booking_code || ''} ${b.service_name || ''} ${b.origin_text || ''} ${b.destination_text || ''}`.toLowerCase().includes(q))

  const counts = { ativos: contar('ativos'), concluidos: contar('concluidos'), cancelados: contar('cancelados') }
  const vagas = vagasDaAba(minhasVagas, tab)
  const temVaga = quantasVagas(vagas) > 0
  // Falha de rede não é lista vazia: quem já pagou não pode ler "nenhuma reserva".
  const falhou = (isError && !data) || (erroCotacoes && !quotesData) || (erroPasseios && !tourQuotesData)
  const relerTudo = () => { relerReservas(); relerCotacoes(); relerPasseios() }
  const semNada = all.length === 0 && cotacoes.length === 0 && minhasVagas.length === 0

  async function handleCancelConfirm() {
    if (!cancelTarget) return
    setCancelLoading(true)
    setCancelError(null)
    try {
      const resposta=await api.cancelBooking(cancelTarget.id, { reason: 'Cancelado pelo cliente' })
      if(resposta?.estado==='em_revisao')window.alert('Pedido enviado para revisão. A reserva continua ativa. Nenhum estorno foi realizado.')
      queryClient.invalidateQueries({ queryKey: ['my-bookings'] })
      setCancelTarget(null)
    } catch (err) {
      setCancelError(err.message || 'Erro ao cancelar reserva')
    } finally {
      setCancelLoading(false)
    }
  }

  async function handleAcceptQuote(quote) {
    setQuoteActing(quote.id)
    try {
      const isTour = quoteIsTour(quote)
      const result = await (isTour ? api.acceptTourQuote(quote.id) : api.acceptQuote(quote.id))
      const routeText = quoteRouteText(quote)
      // A cotação aceita já criou a reserva (atribuída ao operador que cotou) —
      // paga direto via existing_booking_id, sem reentrar na fila de solicitação.
      navigate('/checkout/pagamento', {
        state: {
          service_name:        quoteNome(quote),
          service_type:        isTour ? 'tour' : 'transfer',
          booking_mode:        'private',
          service_date:        fmtDate(quote.service_date),
          service_date_iso:    quote.service_date,
          service_time:        quote.service_time,
          people_count:        quote.people_count,
          total_price:         result.quoted_price,
          origin_text:         quote.origin_place_name,
          destination_text:    isTour ? routeText : quote.destination_place_name,
          cover_image_url:     quote.cover_image_url || null,
          existing_booking_id: result.booking_id,
        },
      })
    } catch (err) {
      alert(err.message || 'Erro ao aceitar cotação')
    } finally {
      setQuoteActing(null)
    }
  }

  async function handleRejectQuote(quote) {
    const q = typeof quote === 'object' ? quote : { id: quote }
    setQuoteActing(q.id)
    try {
      await (quoteIsTour(q) ? api.rejectTourQuote(q.id, { rejection_reason: 'Recusado pelo cliente' })
                            : api.rejectQuote(q.id, { rejection_reason: 'Recusado pelo cliente' }))
      queryClient.invalidateQueries({ queryKey: ['my-quotes'] })
      queryClient.invalidateQueries({ queryKey: ['my-tour-quotes'] })
    } catch (err) {
      alert(err.message || 'Erro ao recusar cotação')
    } finally {
      setQuoteActing(null)
    }
  }

  async function handleCancelQuote(quote) {
    const isTour = quoteIsTour(quote)
    if (!confirm(`Cancelar esta solicitação de ${isTour ? 'passeio' : 'translado'} personalizado?`)) return
    setQuoteActing(quote.id)
    try {
      await (isTour ? api.cancelTourQuote(quote.id) : api.cancelQuote(quote.id))
      queryClient.invalidateQueries({ queryKey: ['my-quotes'] })
      queryClient.invalidateQueries({ queryKey: ['my-tour-quotes'] })
    } catch (err) {
      alert(err.message || 'Erro ao cancelar a solicitação')
    } finally {
      setQuoteActing(null)
    }
  }

  function handlePay(booking) {
    if (isSinalPixPrivado(booking)) {
      navigate(`/piloto-pix?reserva=${encodeURIComponent(booking.id)}`)
      return
    }
    if (booking.service_type === 'rental') { navigate(`/checkout/sinal/${booking.id}`); return }
    let dateStr = '—'
    if (booking.service_date) {
      try { dateStr = format(new Date(booking.service_date + 'T00:00:00'), "d MMM", { locale: ptBR }) } catch {}
    }
    navigate('/checkout/pagamento', {
      state: {
        service_name:        booking.service_name || `${booking.service_type === 'tour' ? 'Passeio' : 'Transfer'} · ${booking.booking_code}`,
        service_type:        booking.service_type,
        booking_mode:        booking.booking_mode || 'private',
        service_date:        dateStr,
        service_date_iso:    booking.service_date,
        service_time:        booking.service_time,
        people_count:        booking.people_count,
        total_price:         booking.total_amount,
        origin_text:         booking.origin_text || booking.pickup_place_name || null,
        destination_text:    booking.destination_text || booking.destination_place_name || null,
        cover_image_url:     booking.cover_image_url || null,
        existing_booking_id: booking.id,
      },
    })
  }

  // Carrinho universal: paga TODAS as reservas prontas do grupo num pagamento só.
  // (Só entram as 'aguardando pagamento'; o servidor recalcula o total.)
  function handlePayGroup(group) {
    const payable = group.bookings.filter((b) => resolveStatus(b) === 'waiting_payment')
    const list = payable.length ? payable : group.bookings
    navigate('/checkout/pagamento', {
      state: {
        service_name:   `${list.length} serviços`,
        service_type:   'tour',
        booking_mode:   'private',
        people_count:   list.reduce((s, b) => s + Number(b.people_count || 0), 0),
        total_price:    list.reduce((s, b) => s + Number(b.total_amount || 0), 0),
        order_group_id: group.gid,
        // Nomes/tags de cada serviço do pedido — o checkout lista item a item
        // em vez de mostrar só "N serviços".
        group_items:    list.map((b) => ({
          id:   b.id,
          name: b.service_name || (b.service_type === 'tour' ? 'Passeio' : 'Transfer'),
          type: b.service_type,
          amount: Number(b.total_amount || 0),
          sinal_pct: b.sinal_pct,
          cover_image_url: b.cover_image_url || null,
        })),
      },
    })
  }

  // Retoma o pagamento de uma cotação já aceita (sem reaceitar)
  function handlePayQuote(quote) {
    const isTour = quoteIsTour(quote)
    const routeText = quoteRouteText(quote)
    navigate('/checkout/pagamento', {
      state: {
        service_name:        quoteNome(quote),
        service_type:        isTour ? 'tour' : 'transfer',
        booking_mode:        'private',
        service_date:        fmtDate(quote.service_date),
        service_date_iso:    quote.service_date,
        service_time:        quote.service_time,
        people_count:        quote.people_count,
        total_price:         quote.quoted_price,
        origin_text:         quote.origin_place_name,
        destination_text:    isTour ? routeText : quote.destination_place_name,
        cover_image_url:     quote.cover_image_url || null,
        existing_booking_id: quote.booking_id,
      },
    })
  }

  const quotesForTab = cotacoesDaAba(cotacoes, tab).filter((qq) => !q || `${quoteNome(qq)} ${quoteRouteText(qq)}`.toLowerCase().includes(q))

  // Reservas do mesmo pedido (order_group_id) viram UM card-resumo; ao tocar,
  // abre o painel com as reservas que compõem o grupo. Grupo de 1 (visível na
  // aba) cai como card normal.
  const bookingItems = (() => {
    const groups = new Map()
    const singles = []
    for (const b of filtered) {
      if (b.order_group_id) {
        if (!groups.has(b.order_group_id)) groups.set(b.order_group_id, [])
        groups.get(b.order_group_id).push(b)
      } else singles.push(b)
    }
    const items = []
    for (const [gid, arr] of groups.entries()) {
      if (arr.length >= 2) {
        const ts = arr.map(b => b.created_at || '').sort().slice(-1)[0] || ''
        items.push({ kind: 'group', id: `g-${gid}`, gid, data: arr, ts })
      } else {
        items.push({ kind: 'booking', id: arr[0].id, data: arr[0], ts: arr[0].created_at || arr[0].service_date || '' })
      }
    }
    for (const b of singles) items.push({ kind: 'booking', id: b.id, data: b, ts: b.created_at || b.service_date || '' })
    return items
  })()

  // Lista unificada: reservas/grupos + cotações (cada uma com seu card/rótulo)
  const listItems = [
    ...bookingItems,
    ...quotesForTab.map(qq => ({ kind: 'quote', id: `q-${qq.id}`, data: qq, ts: qq.created_at || qq.service_date || '' })),
  ].sort((a, b) => String(b.ts).localeCompare(String(a.ts)))

  return (
    // `turiva-tours-visual2026 t2026-bookings`: visual novo, só no celular (as
    // regras ficam num @media; o PC continua como estava).
    <div className="min-h-full pb-4 turiva-tours-visual2026 t2026-bookings">
      {/* Header */}
      <header className="t2026-bookings-header bg-white px-4 pt-5 pb-0 sticky top-0 lg:top-[57px] z-40 shadow-[0_1px_0_rgba(0,0,0,0.06)] lg:max-w-[2000px] lg:mx-auto">
        <div className="relative flex items-center justify-center min-h-[32px] mb-1">
          <button
            onClick={() => navigate(-1)}
            className="absolute left-0 w-8 h-8 rounded-full bg-gray-50 flex items-center justify-center active:scale-95 transition-transform"
            aria-label="Voltar"
          >
            <ChevronLeft size={20} className="text-gray-700" />
          </button>
          <h1 className="font-giro font-semibold text-[22px] text-gray-900 tracking-wide">{t('bookings.title')}</h1>
          <div className="absolute right-0 flex items-center gap-1.5">
            <button
              onClick={() => { setShowSearch((s) => !s); if (showSearch) setSearchTerm('') }}
              className={`w-8 h-8 rounded-xl flex items-center justify-center active:scale-95 transition-transform ${showSearch ? 'bg-brand text-white' : 'bg-gray-100 text-gray-600'}`}
            >
              <Search size={15} />
            </button>
          </div>
        </div>
        <p className="text-[12px] text-gray-400 text-center pb-2">
          {counts.ativos > 0
            ? <><span className="font-semibold text-brand">{counts.ativos}</span> reserva{counts.ativos !== 1 ? 's' : ''} ativa{counts.ativos !== 1 ? 's' : ''}</>
            : carregando ? 'Carregando…' : falhou ? '\u00A0' : 'Nenhuma reserva ativa'}
        </p>

        {showSearch && (
          <div className="mb-3 relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              autoFocus
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por código, serviço ou local…"
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-gray-200 bg-gray-50 text-[13px] text-gray-900 placeholder-gray-400 focus:outline-none focus:border-brand focus:bg-white"
            />
          </div>
        )}

        {/* Tabs */}
        <div className="t2026-bookings-tabs flex overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
          {TABS.map((t) => {
            const count  = t.id !== 'todos' ? counts[t.id] : null
            const active = tab === t.id
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`relative shrink-0 grow whitespace-nowrap pb-3 px-2 text-[12px] font-semibold transition-colors ${active ? 'text-brand' : 'text-gray-400'}`}
              >
                {t.label}
                {count > 0 && (
                  <span className={`ml-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full ${active ? 'bg-brand text-white' : 'bg-gray-200 text-gray-500'}`}>
                    {count}
                  </span>
                )}
                {active && <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full bg-brand" />}
              </button>
            )
          })}
        </div>
      </header>


      {/* List */}
      <main className="px-4 lg:pt-4 lg:space-y-4 lg:max-w-[2000px] lg:mx-auto">
        {falhou && !carregando && <FalhaAoCarregar className="mt-4 mb-4 lg:mt-0" aoTentar={relerTudo} lendo={lendoReservas} />}
        {mostraVagas && temVaga && <ParkingReservas {...vagas} />}
        {carregando ? (
          <div className="py-16"><PageSpinner /></div>
        ) : listItems.length === 0 ? (temVaga || falhou ? null :
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-16 h-16 rounded-2xl bg-white border border-gray-200 flex items-center justify-center mb-4">
              <CalendarCheck size={28} className="text-gray-300" />
            </div>
            <p className="text-[14px] font-semibold text-gray-500 mb-1">
              {semNada ? 'Nenhuma reserva ainda.' : q ? 'Nada encontrado com essa busca.' : 'Nenhuma reserva aqui.'}
            </p>
            <p className="text-[12px] text-gray-400">
              {semNada && loja ? `O que você pedir a ${loja.nome} aparece aqui.` : semNada ? 'Faça sua primeira reserva de passeio ou transfer!' : 'Suas reservas aparecerão aqui.'}
            </p>
          </div>
        ) : (
          <div className="t2026-bookings-list lg:grid lg:grid-cols-2 lg:gap-4">
            {listItems.slice(0, quantos).map((it) => it.kind === 'quote' ? (
              <QuoteCard
                key={it.id}
                quote={it.data}
                onAccept={handleAcceptQuote}
                onCancel={handleCancelQuote}
                onPay={handlePayQuote}
                onDetail={(qq) => setQuoteDetail(qq)}
                acceptLoading={quoteActing === it.data.id}
                rejectLoading={quoteActing === it.data.id}
              />
            ) : it.kind === 'group' ? (
              <GroupCard
                key={it.id}
                bookings={it.data}
                onOpen={() => setGroupOpen({ gid: it.gid, bookings: it.data })}
                onPayGroup={() => handlePayGroup({ gid: it.gid, bookings: it.data })}
              />
            ) : (
              <BookingCard
                key={it.id}
                booking={it.data}
                onCancel={setCancelTarget}
                onDetail={(id) => navigate(`/minhas-reservas/${id}`)}
                onPay={handlePay}
                onReview={setReviewTarget}
                reviewed={reviewedIds.has(it.data.id)}
                groupSize={it.data.order_group_id ? (groupSizes.get(it.data.order_group_id) || 0) : 0}
              />
            ))}
          </div>
        )}
        {!carregando && listItems.length > quantos && (
          <button type="button" onClick={() => setQuantos((n) => n + POR_VEZ)}
            className="my-4 h-12 w-full rounded-xl border border-gray-200 bg-white text-[14px] font-bold text-gray-800 active:scale-[0.98] transition-transform">
            Mostrar mais ({listItems.length - quantos})
          </button>
        )}
      </main>

      {cancelTarget && (
        <CancelDialog
          booking={cancelTarget}
          onConfirm={handleCancelConfirm}
          onClose={() => { setCancelTarget(null); setCancelError(null) }}
          loading={cancelLoading}
          error={cancelError}
        />
      )}

      {quoteDetail && (
        <QuoteDetailDialog quote={quoteDetail} ocupado={quoteActing === quoteDetail.id} onClose={() => setQuoteDetail(null)}
          onAccept={handleAcceptQuote} onPay={handlePayQuote}
          onCancel={(qq) => { setQuoteDetail(null); handleCancelQuote(qq) }}
          onRepetir={(qq) => { const [para, state] = pedirDeNovo(qq); navigate(para, state ? { state } : undefined) }} />
      )}

      {groupOpen && (
        <GroupDetailSheet
          bookings={groupOpen.bookings}
          onClose={() => setGroupOpen(null)}
          onPay={(b) => { setGroupOpen(null); handlePay(b) }}
          onPayGroup={() => { setGroupOpen(null); handlePayGroup(groupOpen) }}
          onCancel={(b) => { setGroupOpen(null); setCancelTarget(b) }}
          onDetail={(id) => { setGroupOpen(null); navigate(`/minhas-reservas/${id}`) }}
          onReview={(b) => { setGroupOpen(null); setReviewTarget(b) }}
          reviewedIds={reviewedIds}
        />
      )}

      {reviewTarget && (
        <ReviewSheet
          booking={reviewTarget}
          onClose={() => setReviewTarget(null)}
          onDone={() => {
            setReviewTarget(null)
            queryClient.invalidateQueries({ queryKey: ['my-coop-reviews'] })
          }}
        />
      )}
    </div>
  )
}


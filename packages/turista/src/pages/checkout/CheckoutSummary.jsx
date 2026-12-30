import { useState, useRef, useEffect, useMemo } from 'react'
import SharedPassengerInput, { nextSharedPassengerCount } from '../../components/tours/SharedPassengerInput'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, consultaTemporadas } from '../../lib/api'
import { diaFechado, temDiaFechado, AVISO_FECHADO } from '../../lib/lojaAberta'
import { restanteDe, sinalDe } from '../../lib/sinal'
import { useSinal } from '../../lib/useSinal'
import Miniatura from '../../components/Miniatura'
import { BOTAO_CHEIO, CARTAO, COLUNAS_PC, LATERAL_PC, TopoCheckout, Valores, moeda } from './pecas'
import { lerOferta } from '../../lib/oferta'
import { useCart } from '../../contexts/CartContext'
import { checkoutStateFor } from '../../lib/cartCheckout'
import { dentroDaJanela, horasDeAntecedencia, primeiroHorario, primeiroReservavel } from '../../lib/antecedencia'
import { capacidadeDaCombinacao, somenteServicos, somenteTransporte } from '../../lib/transporte'
import ServicosAdicionais from '../../components/ServicosAdicionais'
import { getPartner as getPartnerAttribution } from '../../lib/partner'
import { getPreferredOp } from '../../lib/preferredOp'
import { getAffiliate as getAffiliateAttribution } from '../../lib/affiliate'
import { indicarPorCodigo } from '../../lib/indicacao'
import { lojaAtual } from '../../lib/lojaAtual'
import {
  ChevronLeft, ChevronRight, MapPin, Calendar, Clock, Users, Car,
  AlertCircle, Compass, Pen, Plus, Minus, Check,
} from 'lucide-react'
import {
  format, startOfDay, startOfMonth, endOfMonth, eachDayOfInterval,
  isSameDay, isBefore, addMonths, subMonths, getDay, isToday, addDays,
} from 'date-fns'
import { ptBR } from 'date-fns/locale'
import PontoDeEmbarque from '../../components/PontoDeEmbarque'
import PedidoDividido from '../../components/PedidoDividido'
import { divisaoDoErro, emPartes } from '../../lib/pedidoDividido'

const ROTULO = 'mb-1.5 text-[13px] font-semibold text-gray-700'
const CAMPO  = 'flex min-h-[50px] w-full items-center gap-3 rounded-xl border border-gray-300 px-3.5 text-left active:bg-gray-50'

/** Aviso no alto da tela: o que está errado e o que fazer. */
function Alerta({ titulo, children }) {
  return (
    <div role="status" className="flex items-start gap-2.5 rounded-2xl bg-amber-50 px-4 py-3 text-amber-900">
      <Clock size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div><p className="text-[14px] font-bold leading-snug">{titulo}</p><p className="mt-0.5 text-[13px] leading-snug">{children}</p></div>
    </div>
  )
}

/** Um dado do pedido. Com onClick, a linha inteira abre a troca. */
function Linha({ Icone, rotulo, children, onClick, falta = false }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag {...(onClick ? { type: 'button', onClick } : {})} className={`flex min-h-[56px] w-full items-center gap-3 py-2 text-left ${onClick ? 'active:bg-gray-50' : ''}`}>
      <Icone size={18} className={`shrink-0 ${falta ? 'text-amber-700' : 'text-gray-600'}`} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] leading-tight text-gray-600">{rotulo}</span>
        <span className={`block break-words text-[15px] font-semibold leading-snug ${falta ? 'text-amber-800' : 'text-gray-900'}`}>{children}</span>
      </span>
      {onClick && <ChevronRight size={17} className="shrink-0 text-gray-500" aria-hidden="true" />}
    </Tag>
  )
}

function fmt(v) { return Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) }

/* ── Date picker ────────────────────────────────────────────── */
function DatePickerSheet({ value, onChange, onClose, minDate: minDateProp, regras }) {
  const { t } = useTranslation()
  const today = minDateProp || startOfDay(new Date())
  const [view, setView] = useState(startOfMonth(value))
  const days   = eachDayOfInterval({ start: startOfMonth(view), end: endOfMonth(view) })
  const offset = getDay(startOfMonth(view))
  const canPrev = !isBefore(subMonths(view, 1), startOfMonth(today))
  const weekdayLabels = [
    t('checkoutPg.weekday.sun'), t('checkoutPg.weekday.mon'), t('checkoutPg.weekday.tue'),
    t('checkoutPg.weekday.wed'), t('checkoutPg.weekday.thu'), t('checkoutPg.weekday.fri'),
    t('checkoutPg.weekday.sat'),
  ]
  return (
    <>
      <div className="fixed inset-0 bg-black/40 z-50" onClick={onClose} />
      <div className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] bg-white rounded-t-3xl z-50 lg:bottom-auto lg:top-1/2 lg:-translate-y-1/2 lg:rounded-3xl">
        <div className="flex justify-center pt-3 pb-1"><div className="w-10 h-1 bg-gray-200 rounded-full" /></div>
        <div className="flex items-center justify-between px-5 py-3">
          <p className="text-[16px] font-bold text-gray-900">{t('checkoutPg.datePicker.title')}</p>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 font-bold text-lg leading-none">×</button>
        </div>
        <div className="flex items-center justify-between px-5 mb-3">
          <button disabled={!canPrev} onClick={() => setView(m => subMonths(m, 1))}
            className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center disabled:opacity-30 active:scale-95">
            <ChevronLeft size={16} className="text-gray-600" />
          </button>
          <p className="text-[14px] font-semibold text-gray-900 capitalize">{format(view, 'MMMM yyyy', { locale: ptBR })}</p>
          <button onClick={() => setView(m => addMonths(m, 1))} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center active:scale-95">
            <ChevronRight size={16} className="text-gray-600" />
          </button>
        </div>
        <div className="grid grid-cols-7 px-4 mb-1">
          {weekdayLabels.map((d,i) => <div key={i} className="text-center text-[11px] font-semibold text-gray-400 py-1">{d}</div>)}
        </div>
        <div className="grid grid-cols-7 px-4 gap-y-0.5 mb-4">
          {Array.from({ length: offset }).map((_,i) => <div key={`e${i}`} />)}
          {days.map(day => {
            const past = isBefore(day, today) || diaFechado(format(day, 'yyyy-MM-dd'), regras)
            const sel  = isSameDay(day, value)
            const tod  = isToday(day)
            return (
              <button key={day.toISOString()} disabled={past} onClick={() => { onChange(day); onClose() }}
                className={`aspect-square flex items-center justify-center rounded-full text-[13px] transition-all
                  ${sel ? 'bg-brand text-white font-bold' : ''}
                  ${!sel && tod ? 'text-brand font-bold' : ''}
                  ${!sel && !tod && !past ? 'text-gray-800 active:bg-gray-100 font-medium' : ''}
                  ${past ? 'text-gray-300 cursor-not-allowed' : ''}`}>
                {format(day, 'd')}
              </button>
            )
          })}
        </div>
        {temDiaFechado(regras) && <p className="px-5 pb-2 text-[11px] text-gray-500">{AVISO_FECHADO}</p>}
        <div className="px-4 pb-8">
          <button onClick={onClose} className="w-full bg-brand text-white font-bold rounded-2xl py-3.5 text-[14px] active:scale-[0.98] transition-transform">{t('checkoutPg.datePicker.confirm')}</button>
        </div>
      </div>
    </>
  )
}

/* ── Vehicle row with +/- ───────────────────────────────────── */
function VehicleRow({ vehicle, qty, unitPrice, onAdd, onRemove }) {
  const { t } = useTranslation()
  return (
    <div className={`flex items-center gap-3 p-3 rounded-2xl border transition-all ${
      qty > 0 ? 'border-brand bg-brand/5' : 'border-gray-100'
    }`}>
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${qty > 0 ? 'bg-brand' : 'bg-gray-100'}`}>
        <Car size={18} className={qty > 0 ? 'text-white' : 'text-gray-400'} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-bold text-gray-900 truncate">{vehicle.name}</p>
        <div className="flex items-center gap-1 mt-0.5">
          <Users size={10} className="text-gray-400" />
          <span className="text-[11px] text-gray-400">{t('checkoutPg.vehicleRow.capacity', { count: vehicle.seat_capacity })}</span>
        </div>
        {unitPrice && (
          <p className="text-[11px] text-gray-500 mt-0.5">R$ {Number(unitPrice).toLocaleString('pt-BR')}<span className="text-gray-400">{t('checkoutPg.vehicleRow.perVehicle')}</span></p>
        )}
      </div>
      {qty === 0 ? (
        <button onClick={onAdd} className="w-8 h-8 rounded-full bg-brand flex items-center justify-center active:scale-95 transition-transform shrink-0">
          <Plus size={14} className="text-white" />
        </button>
      ) : (
        <div className="flex items-center gap-2 shrink-0">
          <button onClick={onRemove} className="w-7 h-7 rounded-full border border-gray-200 flex items-center justify-center active:scale-95 transition-transform">
            <Minus size={11} className="text-gray-600" />
          </button>
          <span className="text-[14px] font-bold text-gray-900 w-4 text-center tabular-nums">{qty}</span>
          <button onClick={onAdd} className="w-7 h-7 rounded-full bg-brand flex items-center justify-center active:scale-95 transition-transform">
            <Plus size={11} className="text-white" />
          </button>
        </div>
      )}
    </div>
  )
}

/* ── Main ───────────────────────────────────────────────────── */
// Wrapper: no fluxo "Solicitar tudo" a mesma rota recebe itens diferentes em
// sequência — a key força o React a remontar o formulário para cada item
// (todos os useState inicializam do location.state).
export default function CheckoutSummary() {
  const { state } = useLocation()
  const k = state?.cartBatch ? `lote-${state.cartBatch.index}-${state?.service_id}` : (state?.service_id || 'unico')
  return <CheckoutSummaryInner key={k} />
}

function CheckoutSummaryInner() {
  const { t }          = useTranslation()
  const navigate       = useNavigate()
  const { state: ls }  = useLocation()
  const { removeItem: removeCartItem } = useCart()
  const timeRef        = useRef(null)

  const isPrivateTour  = ls?.service_type === 'tour' && ls?.booking_mode === 'private'
  const isSharedTour   = ls?.service_type === 'tour' && ls?.booking_mode !== 'private'
  const isTransfer     = ls?.service_type === 'transfer'
  const hasVehicles    = isPrivateTour || isTransfer

  // ── Cutoff: passeios têm horário limite de solicitação ──
  const cutoffMins = (() => {
    if (!ls?.booking_cutoff_time) return null
    const p = ls.booking_cutoff_time.split(':')
    return parseInt(p[0]) * 60 + parseInt(p[1])
  })()
  const nowMins       = new Date().getHours() * 60 + new Date().getMinutes()
  const isAfterCutoff = cutoffMins !== null && nowMins >= cutoffMins
  const cutoffLabel   = ls?.booking_cutoff_time
    ? `${ls.booking_cutoff_time.slice(0, 2)}h${ls.booking_cutoff_time.slice(3, 5)}`
    : null

  // ── Antecedência mínima ──────────────────────────────────
  // Esta tela é a ÚLTIMA antes de solicitar, e é aqui que a data e o horário
  // podem ser trocados. Mesmo assim ela só olhava o cutoff, que restringe a
  // DATA — o horário passava sem conferência nenhuma, e dava para pedir para
  // hoje às 21:30 às 20h. A regra mora em lib/antecedencia.js, a mesma que as
  // telas de translado consultam.
  const horasAntecedencia = horasDeAntecedencia(ls?.service_type, ls?.min_advance_hours)
  const minReservavel = useMemo(
    () => primeiroReservavel(horasAntecedencia),
    // Recalcula quando as horas mudam; o relógio andando não precisa re-render.
    [horasAntecedencia],
  )
  // A data mínima é a mais restritiva entre o cutoff e a antecedência.
  const minDatePorCutoff = isAfterCutoff ? addDays(startOfDay(new Date()), 1) : startOfDay(new Date())
  const minDatePorHoras  = startOfDay(minReservavel)
  const minDate = isBefore(minDatePorCutoff, minDatePorHoras) ? minDatePorHoras : minDatePorCutoff

  /* ── All hooks unconditionally ──────────────────────────── */
  const [editing,       setEditing]  = useState(ls?.open_editing === true)
  const [showDatePicker, setShowDP]  = useState(false)
  // Dias em que a agência que criou o serviço não atende.
  const { data: regrasDaData } = useQuery({
    ...consultaTemporadas(ls?.region_id, ls?.service_type === 'transfer' ? 'transfer' : 'tour', ls?.service_id, { conferir: true }),
    staleTime: 10 * 60 * 1000,
  })
  const [requesting,    setRequesting] = useState(false)
  const [reqError,      setReqError]   = useState('')
  const [divisao,       setDivisao]    = useState(null) // veículos de agências diferentes: as partes do pedido
  const [people,   setPeople]        = useState(ls?.people_count || 2)
  // Chegou sem horário (página do passeio): já abre no primeiro que vale, dentro
  // da janela de saída do serviço. Passeio sem janela sai de dia, como no carrinho.
  const janela = [ls?.service_window_start || null, ls?.service_window_end || null]
  const semHorario = !/^\d{2}:\d{2}/.test(ls?.service_time || '')
  const [primeiro] = useState(() => {
    // Sem antecedência definida, meia hora de folga: ninguém reserva para já.
    const folga = primeiroReservavel(0); folga.setMinutes(folga.getMinutes() + 30)
    return primeiroHorario(new Date(Math.max(minDate, minReservavel, folga)),
      janela[0] || (isTransfer ? null : '05:00'), janela[1] || (isTransfer ? null : '18:00'))
  })
  const [date,     setDate]          = useState(() => {
    if (semHorario) return primeiro.dia
    if (ls?.service_date_iso) {
      const d = new Date(ls.service_date_iso + 'T12:00:00')
      return isBefore(d, minDate) ? minDate : d
    }
    return minDate
  })
  const [time,     setTime]          = useState(() => {
    return semHorario ? primeiro.hora : ls.service_time
  })
  const [cart,     setCart]          = useState(() => {
    const c = {}
    for (const v of ls?.vehicles || []) {
      const id = v.vehicle_id || v.vehicleId
      if (id) c[id] = (c[id] || 0) + (v.qty || 1)
    }
    return c
  })

  const { data: tourVehiclesData, isLoading: tvLoading } = useQuery({
    queryKey: ['tour-vehicles-edit', ls?.service_id],
    queryFn:  () => api.getTourVehicles(ls.service_id),
    enabled:  !!(isPrivateTour && ls?.service_id),
  })
  const { data: allVehiclesData } = useQuery({
    queryKey: ['all-vehicles'],
    queryFn:  () => api.getVehicles(),
    enabled:  isTransfer && editing,
  })

  // Recálculo autoritativo no servidor (alta temporada / feriado) — só para
  // EXIBIR exatamente o que será cobrado. Veículos vêm do estado `cart`.
  const calcVehicles = Object.entries(cart).filter(([, q]) => q > 0).map(([id, q]) => ({ vehicleId: id, quantity: q }))
  const dateISO = format(date, 'yyyy-MM-dd')
  const { data: tourCalc } = useQuery({
    queryKey: ['checkout-calc', ls?.service_id, isPrivateTour ? 'private' : 'shared', dateISO, people, JSON.stringify(calcVehicles)],
    queryFn:  () => api.calculateTour(ls.service_id, {
      region_id:    ls.region_id,
      mode:         isPrivateTour ? 'private' : 'shared',
      service_date: dateISO,
      people_count: people,
      vehicles:     calcVehicles,
    }),
    enabled:   (isPrivateTour || isSharedTour) && !!ls?.service_id && !!ls?.region_id && (isSharedTour || calcVehicles.length > 0),
    staleTime: 30_000,
    retry:     false,
  })

  // Translado tabelado: alta temporada/feriado calculado sobre o subtotal real
  // (preço da rota × veículos). Translado personalizado (vem com quote_id) já
  // tem preço fechado pelo operador, então não recebe acréscimo automático.
  const transferQty      = calcVehicles.reduce((s, v) => s + v.quantity, 0)
  const transferSubtotal = isTransfer
    ? Math.round(Number(ls?.transfer_unit_price || 0) * transferQty * 100) / 100
    : 0
  const { data: transferCalc } = useQuery({
    queryKey: ['checkout-surcharge-transfer', ls?.region_id, dateISO, transferSubtotal, ls?.service_id],
    queryFn:  () => api.transferSurcharge({
      region_id:    ls.region_id,
      service_date: dateISO,
      subtotal:     transferSubtotal,
      service_id:   ls.service_id || undefined,
    }),
    enabled:   isTransfer && !ls?.quote_id && !!ls?.region_id && transferSubtotal > 0,
    staleTime: 30_000,
    retry:     false,
  })

  const serverCalc = tourCalc || transferCalc

  /* ── Cupom de desconto (criado pelo admin) ──────────────────
     Valida no servidor para mostrar o desconto na hora; a aplicação
     autoritativa acontece de novo na criação da reserva. */
  const [couponInput,   setCouponInput]   = useState('')
  const vezDoCupom = useRef(0)
  const [appliedCoupon, setAppliedCoupon] = useState(null) // { code, discount }
  const [couponErr,     setCouponErr]     = useState('')
  const [couponBusy,    setCouponBusy]    = useState(false)
  const [indicadoPor,   setIndicadoPor]   = useState('') // código de afiliado digitado no campo de cupom

  // Cupom que chegou por WhatsApp: já vem preenchido, senão o cliente teria de
  // decorar o código da mensagem e digitar na mão — é aí que a oferta se perde.
  useEffect(() => {
    const guardado = lerOferta()
    if (guardado) setCouponInput(guardado)
  }, [])

  // Quanto se paga para confirmar: { min, max } enquanto ninguém aceitou.
  const noCarrinho = Object.entries(cart).filter(([, q]) => q > 0).map(([id]) => ({ vehicle_id: id }))
  const sinal = useSinal(ls?.service_id ? [{ ...ls, vehicles: noCarrinho.length ? noCarrinho : ls.vehicles }] : [])

  /* ── Early return after hooks ────────────────────────────── */
  if (!ls) { navigate(-1); return null }

  /* ── Derived ─────────────────────────────────────────────── */
  const tourVehicleOptions = tourVehiclesData || []
  const transferVehicleOptions = (
    Array.isArray(allVehiclesData) ? allVehiclesData : allVehiclesData?.vehicles || []
  ).filter(v => v.is_transfer_allowed)
  const vehicleOptions  = isPrivateTour ? tourVehicleOptions : isTransfer ? transferVehicleOptions : []
  const vehiclesLoading = isPrivateTour && tvLoading

  const cartItems = Object.entries(cart)
    .filter(([, q]) => q > 0)
    .map(([id, qty]) => {
      const vehicle = vehicleOptions.find(v => v.id === id)
      return vehicle ? { vehicle, qty } : null
    })
    .filter(Boolean)

  // Serviço adicional (guia, fotógrafo) não leva ninguém: não conta lugar nem
  // supre a escolha do veículo.
  const servicos      = isPrivateTour ? somenteServicos(vehicleOptions).filter(s => Number(s.base_price) > 0) : []
  const nomeDoItem    = ({ vehicle, qty }) => (vehicle.is_transport === false ? vehicle.name : `${qty}x ${vehicle.name}`)
  const cartCapacity  = capacidadeDaCombinacao(cartItems)
  const cartHasItems  = cartItems.some(({ vehicle }) => vehicle.is_transport !== false)

  const unitPriceFor = (vehicle) => {
    if (isPrivateTour)                       return vehicle.base_price ?? null
    if (isTransfer && ls.transfer_unit_price) return ls.transfer_unit_price
    return null
  }

  const hasPricing = !isPrivateTour || !cartHasItems ||
    cartItems.every(({ vehicle }) => vehicle.base_price != null && !isNaN(Number(vehicle.base_price)))

  const activeTotal = (() => {
    if (isPrivateTour && cartHasItems)
      return cartItems.reduce((s, { vehicle, qty }) => s + (Number(vehicle.base_price) || 0) * qty, 0)
    if (isSharedTour && ls.price_per_person)
      return Number(ls.price_per_person) * people
    if (isTransfer && ls.transfer_unit_price && cartHasItems)
      return Number(ls.transfer_unit_price) * cartItems.reduce((s, { qty }) => s + qty, 0)
    return ls.total_price
  })()

  // Acréscimo de data (do recálculo do servidor) e total a exibir/cobrar.
  // Passeios trazem `totalAmount` já fechado; translado tabelado soma o
  // acréscimo ao subtotal exibido.
  const dateSurcharge = Number(serverCalc?.seasonAdditional) || 0
  const baseDisplayTotal = (serverCalc && typeof serverCalc.totalAmount === 'number')
    ? serverCalc.totalAmount
    : activeTotal + dateSurcharge
  const couponDiscount = Math.min(Number(appliedCoupon?.discount) || 0, baseDisplayTotal)
  const displayTotal   = Math.round((baseDisplayTotal - couponDiscount) * 100) / 100

  // Mudou pessoas, veículo ou data: o desconto é refeito sobre o valor novo.
  useEffect(() => { if (appliedCoupon) applyCouponCode(appliedCoupon.code) }, [baseDisplayTotal]) // eslint-disable-line react-hooks/exhaustive-deps

  const rotuloCupom = lojaAtual() ? t('checkoutPg.coupon.placeholder') : t('miscPg.affiliateLink.couponOrCode')

  async function applyCouponCode(refazer) {
    const refaz = typeof refazer === 'string'
    const code = refaz ? refazer : couponInput.trim()
    if (!code || (couponBusy && !refaz)) return
    const vez = ++vezDoCupom.current // só a última resposta conta
    setCouponBusy(true); setCouponErr('')
    try {
      const r = await api.validateCoupon({
        coupon_code:  code,
        service_type: ls.service_type,
        region_id:    ls.region_id || undefined,
        subtotal:     baseDisplayTotal,
        itens:        [{ id: ls.service_id, tipo: ls.service_type, subtotal: baseDisplayTotal }],
      })
      if (vez !== vezDoCupom.current) return
      setAppliedCoupon({ code: code.toUpperCase(), discount: Number(r?.discount) || 0 })
    } catch (err) {
      const quem = refaz ? null : await indicarPorCodigo(code)
      if (vez !== vezDoCupom.current) return
      setAppliedCoupon(null)
      if (quem?.nome) { setIndicadoPor(quem.nome); setCouponInput(''); return }
      setCouponErr(quem ? t('miscPg.affiliateLink.ownCode') : err?.message || t('checkoutPg.coupon.invalid'))
    } finally {
      if (vez === vezDoCupom.current) setCouponBusy(false)
    }
  }

  const capacityOk  = !hasVehicles || (cartHasItems && cartCapacity >= people)
  const canSave     = capacityOk

  // Data + horário escolhidos como relógio de parede, para comparar com o
  // mínimo. Só o horário não basta: "amanhã 06:00" é válido e "hoje 06:00"
  // pode não ser.
  const escolhido = (() => {
    if (!time) return null
    const [h, m] = time.split(':').map(Number)
    const d = new Date(date)
    d.setHours(h || 0, m || 0, 0, 0)
    return d
  })()
  const antecedenciaOk = horasAntecedencia <= 0 || !escolhido || !isBefore(escolhido, minReservavel)
  const minReservavelLabel = `${format(minReservavel, 'dd/MM')} ${t('checkoutPg.advance.at')} ${format(minReservavel, 'HH:mm')}`

  const janelaOk    = dentroDaJanela(time, ...janela)
  const janelaTexto = t(janela[0] && janela[1] ? 'checkoutPg.window.between' : janela[0] ? 'checkoutPg.window.from' : 'checkoutPg.window.until',
    { start: janela[0]?.slice(0, 5), end: janela[1]?.slice(0, 5) })
  const canProceed  = hasPricing && !!time && antecedenciaOk && janelaOk

  const dateLabel = isToday(date) ? t('checkoutPg.date.today')
    : isSameDay(date, addDays(startOfDay(new Date()), 1)) ? t('checkoutPg.date.tomorrow')
    : format(date, "d 'de' MMMM", { locale: ptBR })

  const vehicleLabel = cartHasItems
    ? cartItems.map(nomeDoItem).join(' + ')
    : ls.vehicle_name

  const details = [
    ...(ls.origin_text      ? [{ icon: MapPin,    label: t('checkoutPg.labels.origin'),      value: ls.origin_text }]      : []),
    ...(ls.destination_text ? [{ icon: MapPin,    label: t('checkoutPg.labels.destination'), value: ls.destination_text }] : []),
    { icon: Calendar, label: t('checkoutPg.labels.date'), value: dateLabel },
    { icon: Clock,    label: t('checkoutPg.labels.time'), value: time || 'A confirmar' },
    { icon: Users,    label: t('checkoutPg.labels.people'), value: t('checkoutPg.peopleCount', { count: people }) },
    ...(hasVehicles && vehicleLabel ? [{ icon: Car, label: t('checkoutPg.labels.vehicle'), value: vehicleLabel }] : []),
  ]

  const paymentState = {
    region_id:       ls.region_id,
    service_type:    ls.service_type,
    service_id:      ls.service_id,
    booking_mode:    ls.booking_mode,
    service_date:    dateLabel,
    service_date_iso: format(date, 'yyyy-MM-dd'),
    service_time:    time || 'A confirmar',
    people_count:    people,
    // Ponto de embarque (texto) + coordenadas quando o cliente escolheu um lugar
    // da lista — as coordenadas viram o pin de localização do motorista.
    origin_text:       ls.origin_text || undefined,
    pickup_latitude:   ls.pickup_latitude ?? undefined,
    pickup_longitude:  ls.pickup_longitude ?? undefined,
    pickup_place_name: ls.pickup_place_name || undefined,
    vehicles:        cartHasItems
      ? cartItems.map(({ vehicle, qty }) => ({ vehicle_id: vehicle.id, qty, unit_price: Number(unitPriceFor(vehicle)) || 0 }))
      : ls.vehicles,
    // Cupom validado: o servidor reaplica e desconta do total autoritativo.
    coupon_code:     appliedCoupon?.code || undefined,
    // `total_price` é a BASE que o servidor usa para cobrar. Em translado é o
    // subtotal CRU (sem acréscimo) — o servidor soma a alta temporada uma única
    // vez. `display_total` é só para exibição (já com o acréscimo).
    total_price:     isTransfer ? activeTotal : baseDisplayTotal,
    display_total:   displayTotal,
    service_name:    ls.service_name,
    cover_image_url: ls.cover_image_url || undefined,
    // Venda direta (link /c/<slug>): a reserva nasce atribuída ao operador
    // e pronta para pagar — o servidor valida o slug.
    partner_slug:    getPartnerAttribution()?.slug || undefined,
    // Prioridade da lojinha do operador (janela de 45s): a reserva segue o
    // fluxo normal, mas fica exclusiva desse operador por alguns segundos.
    preferred_operator_id: getPreferredOp()?.id || undefined,
    // Indicação de afiliado (/a/<código>): 5% de comissão quando a reserva
    // indicada é paga — o servidor resolve o código e trava autoindicação.
    affiliate_code:  getAffiliateAttribution()?.code || undefined,
  }

  // Solicita a reserva (SEM pagar). A reserva fica aguardando um operador
  // aceitar; o pagamento acontece depois, em Minhas Reservas.
  async function handleRequest(partes = null) {
    if (requesting || !canProceed) return
    setRequesting(true)
    setReqError('')
    try {
      const enviados = partes ? emPartes([paymentState], partes) : null
      const criadas = enviados ? (await api.cartRequest(enviados.map((e) => e.payload), { affiliate_code: paymentState.affiliate_code }))?.bookings || [] : null
      const result = criadas ? criadas[0] : await api.requestBooking(paymentState)
      setDivisao(null)
      const feitas = !criadas ? [{ name: ls.service_name, booking_code: result.booking_code }]
        : criadas.map((b, i) => ({
          name: [ls.service_name, enviados[b.item ?? i]?.rotulo].filter(Boolean).join(' · '), booking_code: b.booking_code, booking_id: b.booking_id,
          order_group_id: b.order_group_id, amount: Number(b.amount) || 0, quando: [dateLabel, time].filter(Boolean).join(' às '),
        }))
      // Solicitação enviada: tira o rascunho deste serviço do carrinho flutuante
      if (ls?.service_id) removeCartItem(ls.service_id)

      // Fluxo "Solicitar tudo": há mais itens na fila → próximo Resumo.
      const cb = ls?.cartBatch
      const doneResults = cb ? [...(cb.results || []), ...feitas] : criadas ? feitas : null
      if (cb && cb.index + 1 < cb.queue.length) {
        const next = cb.queue[cb.index + 1]
        navigate('/checkout/resumo', {
          replace: true,
          state: {
            ...checkoutStateFor(next),
            cartBatch: { ...cb, index: cb.index + 1, results: doneResults },
          },
        })
        return
      }

      // Venda direta (link do operador): a reserva já nasce aceita — vai
      // direto para o pagamento, sem passar pela tela "aguardando aceite".
      if (result.status_commercial === 'awaiting_payment' && !doneResults) {
        navigate('/checkout/pagamento', {
          replace: true,
          state: {
            ...paymentState,
            total_price:         result.amount,
            existing_booking_id: result.booking_id,
            booking_code:        result.booking_code,
          },
        })
        return
      }

      navigate('/checkout/solicitado', {
        state: {
          ...paymentState,
          booking_id:   result.booking_id,
          booking_code: result.booking_code,
          amount:       result.amount,
          ...(criadas ? { order_group_id: result.order_group_id } : {}),
          ...(doneResults ? { batchResults: doneResults } : {}),
        },
      })
    } catch (err) {
      const nova = divisaoDoErro(err)
      if (nova) { setDivisao(nova); return }
      setReqError(err?.message || t('checkoutPg.error.requestFailed'))
    } finally {
      setRequesting(false)
    }
  }

  const umSo = sinal.min === sinal.max
  const faixa = (de, ate) => (de === ate ? moeda(de) : t('checkoutPg.pagar.deAte', { de: moeda(de), ate: moeda(ate) }))
  const abrirHora = () => timeRef.current?.showPicker?.() || timeRef.current?.focus()
  const campoHora = (
    <input ref={timeRef} type="time" value={time} aria-label={t('checkoutPg.labels.time')} onChange={e => setTime(e.target.value)}
      className="absolute inset-0 w-full cursor-pointer opacity-0" />
  )

  return (
    <div className="min-h-screen">
      <TopoCheckout
        passo={editing ? 0 : 1}
        onVoltar={() => editing ? setEditing(false) : navigate(-1)}
        titulo={editing
          ? t('checkoutPg.header.editTitle')
          : (ls?.cartBatch
              ? t('checkoutPg.header.confirmProgress', { current: ls.cartBatch.index + 1, total: ls.cartBatch.queue.length })
              : t('checkoutPg.header.summaryTitle'))}
      />

      <main className={`${COLUNAS_PC} pb-32 lg:pb-12`}>
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-4">
        {isAfterCutoff && cutoffLabel && (
          <Alerta titulo={t('checkoutPg.cutoff.title')}>{t('checkoutPg.cutoff.description', { time: cutoffLabel })}</Alerta>
        )}
        {/* Antecedência mínima: diz o que fazer, não só que está errado. */}
        {!antecedenciaOk && (
          <Alerta titulo={t('checkoutPg.advance.title')}>{t('checkoutPg.advance.description', { hours: horasAntecedencia, datetime: minReservavelLabel })}</Alerta>
        )}
        {!janelaOk && <Alerta titulo={t('checkoutPg.window.title')}>{janelaTexto}</Alerta>}

        <section className={CARTAO}>
          {/* O serviço */}
          <div className="p-4">
            <div className="flex items-center gap-3">
              <Miniatura foto={ls.cover_image_url} Icone={isTransfer ? Car : Compass} tamanho="h-[68px] w-[68px] rounded-xl" icone={26} />
              <div className="min-w-0 flex-1">
                <p className="text-[12px] leading-tight text-gray-600">
                  {isTransfer ? t('checkoutPg.serviceType.transfer') : `${t('checkoutPg.serviceType.tour')} · ${isPrivateTour ? t('checkoutPg.bookingMode.private') : t('checkoutPg.bookingMode.shared')}`}
                </p>
                <h2 className="mt-0.5 break-words text-[17px] font-bold leading-snug text-gray-900">{ls.service_name}</h2>
              </div>
            </div>
            {ls.short_description && !editing && <p className="mt-3 text-[13px] leading-relaxed text-gray-700">{ls.short_description}</p>}
          </div>

          {/* ── Conferência ─────────────────────────────────── */}
          {!editing && (
            <div className="border-t border-gray-200 px-4">
              <div className="flex items-center justify-between pt-2">
                <h3 className="text-[15px] font-bold text-gray-900">{t('checkoutPg.details.title')}</h3>
                <button type="button" onClick={() => setEditing(true)} className="-mr-2 flex min-h-[44px] items-center gap-1.5 px-2 text-[14px] font-semibold text-brand active:opacity-70">
                  <Pen size={14} aria-hidden="true" /> {t('checkoutPg.common.edit')}
                </button>
              </div>
              <div className="divide-y divide-gray-100 pb-1">
                {ls.embarque ? <PontoDeEmbarque embarque={ls.embarque} className="my-2" />
                  : ls.origin_text && <Linha Icone={MapPin} rotulo={t('checkoutPg.labels.origin')}>{ls.origin_text}</Linha>}
                {ls.destination_text && <Linha Icone={MapPin} rotulo={t('checkoutPg.labels.destination')}>{ls.destination_text}</Linha>}
                <Linha Icone={Calendar} rotulo={t('checkoutPg.labels.date')} onClick={() => setShowDP(true)}>{dateLabel}</Linha>
                <div className="relative">
                  <Linha Icone={Clock} rotulo={t('checkoutPg.labels.time')} onClick={abrirHora} falta={!time}>{time || t('checkoutPg.time.select')}</Linha>
                  {campoHora}
                </div>
                <Linha Icone={Users} rotulo={t('checkoutPg.labels.people')}>{t('checkoutPg.peopleCount', { count: people })}</Linha>
                {hasVehicles && vehicleLabel && <Linha Icone={Car} rotulo={t('checkoutPg.labels.vehicle')}>{vehicleLabel}</Linha>}
              </div>
              {!time && (
                <p className="mb-4 flex items-center gap-2 rounded-xl bg-amber-50 px-3.5 py-3 text-[13px] font-semibold text-amber-900">
                  <AlertCircle size={15} className="shrink-0" aria-hidden="true" />{t('checkoutPg.hint.selectTime')}
                </p>
              )}
            </div>
          )}

          {/* ── Edição ──────────────────────────────────────── */}
          {editing && (
          <div className="space-y-4 border-t border-gray-200 p-4">
            <PontoDeEmbarque embarque={ls.embarque} />
            {/* Date */}
            <div>
              <p className={ROTULO}>{t('checkoutPg.labels.date')}</p>
              <button type="button" onClick={() => setShowDP(true)} className={CAMPO}>
                <Calendar size={18} className="shrink-0 text-gray-600" aria-hidden="true" />
                <span className="text-[15px] font-semibold text-gray-900">{dateLabel}</span>
              </button>
            </div>

            {/* Time — todos os tipos */}
            <div>
              <p className={ROTULO}>{t('checkoutPg.labels.time')}</p>
              <div className="relative">
                <button type="button" onClick={abrirHora} className={CAMPO}>
                  <Clock size={18} className="shrink-0 text-gray-600" aria-hidden="true" />
                  <span className={`text-[15px] font-semibold ${time ? 'text-gray-900' : 'text-amber-800'}`}>{time || t('checkoutPg.time.select')}</span>
                </button>
                {campoHora}
              </div>
            </div>

            {/* People */}
            <div>
              <p className={ROTULO}>{t('checkoutPg.labels.passengers')}</p>
              <div className="flex min-h-[50px] items-center justify-between gap-3 rounded-xl border border-gray-300 px-3.5 py-1.5">
                <div className="flex min-w-0 items-center gap-3">
                  <Users size={18} className="shrink-0 text-gray-600" aria-hidden="true" />
                  <span className="hidden text-[15px] font-semibold text-gray-900 min-[360px]:inline">{t('checkoutPg.labels.people')}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button type="button" aria-label={t('checkoutPg.common.less')} onClick={() => setPeople(p => Math.max(1, p - 1))}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-gray-100 transition-transform active:scale-95">
                    <Minus size={15} className="text-gray-800" />
                  </button>
                  {isSharedTour ? (
                    <SharedPassengerInput value={people} onChange={setPeople} label={t('checkoutPg.labels.passengers')} />
                  ) : (
                    <span className="w-6 text-center text-[16px] font-bold tabular-nums text-gray-900">{people}</span>
                  )}
                  <button type="button" aria-label={t('checkoutPg.common.more')} onClick={() => setPeople(p => isSharedTour ? nextSharedPassengerCount(p) : Math.min(20, p + 1))}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-brand transition-transform active:scale-95">
                    <Plus size={15} className="text-white" />
                  </button>
                </div>
              </div>
            </div>

            {/* Vehicles */}
            {hasVehicles && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <p className="text-[13px] font-semibold text-gray-700">{t('checkoutPg.labels.vehicles')}</p>
                  <div className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[12px] font-bold ${
                    capacityOk ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'
                  }`}>
                    {capacityOk
                      ? <><Check size={10} /> {cartCapacity}/{people} pax</>
                      : <><AlertCircle size={10} /> {cartCapacity}/{people} pax</>
                    }
                  </div>
                </div>

                {!capacityOk && (
                  <div className="mb-2 flex items-start gap-2 rounded-xl bg-red-50 px-3.5 py-3">
                    <AlertCircle size={15} className="mt-px shrink-0 text-red-700" />
                    <p className="text-[13px] leading-snug text-red-800">
                      {t('checkoutPg.capacityInsufficient', { count: people })}
                    </p>
                  </div>
                )}

                {vehiclesLoading ? (
                  <div className="flex justify-center py-6">
                    <div className="w-5 h-5 border-2 border-brand border-t-transparent rounded-full animate-spin" />
                  </div>
                ) : vehicleOptions.length > 0 ? (
                  <div className="space-y-2">
                    {somenteTransporte(vehicleOptions).map(v => (
                      <VehicleRow
                        key={v.id}
                        vehicle={v}
                        qty={cart[v.id] || 0}
                        unitPrice={unitPriceFor(v)}
                        onAdd={()    => setCart(c => ({ ...c, [v.id]: (c[v.id] || 0) + 1 }))}
                        onRemove={() => setCart(c => ({ ...c, [v.id]: Math.max(0, (c[v.id] || 1) - 1) }))}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="py-3 text-center text-[13px] text-gray-600">{t('checkoutPg.vehicles.empty')}</p>
                )}
                {servicos.length > 0 && (
                  <div className="mt-4">
                    <ServicosAdicionais
                      lista={servicos.map(s => ({ ...s, price: Number(s.base_price) }))}
                      escolhido={id => cart[id] > 0}
                      onToggle={s => setCart(c => ({ ...c, [s.id]: c[s.id] ? 0 : 1 }))}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        </section>

        {/* No celular vem depois dos valores; no computador fica embaixo do serviço. */}
        {/* Quando e quanto sai do bolso: é a dúvida de quem nunca reservou aqui. */}
        <section className={`${CARTAO} order-2 p-4`}>
          <h2 className="mb-3 text-[15px] font-bold text-gray-900">{t('checkoutPg.pagar.titulo')}</h2>
          {hasPricing && displayTotal > 0 && (
            <Valores className="mb-3" linhas={[
              { rotulo: t('checkoutPg.pagar.agora'), valor: t('checkoutPg.pagar.nada') },
              ...(sinal.carregando ? [] : [
                { rotulo: sinal.min === 100 ? t('checkoutPg.pagar.completo') : umSo ? t('checkoutPg.pagar.sinal', { pct: sinal.max }) : t('checkoutPg.pagar.sinalFaixa', sinal), valor: faixa(sinalDe(displayTotal, sinal.min), sinalDe(displayTotal, sinal.max)) },
                sinal.min < 100 && { rotulo: t('checkoutPg.pagar.embarque'), valor: faixa(restanteDe(displayTotal, sinal.max), restanteDe(displayTotal, sinal.min)) },
              ]),
            ]} />
          )}
          <div className="space-y-2 border-t border-gray-100 pt-3 text-[12px] leading-relaxed text-gray-600">
            <p>{t('checkoutPg.notice.sentToCoops')}</p>
            {!umSo && !sinal.carregando && <p><strong className="font-semibold text-gray-800">{t('checkoutPg.pagar.dependeTitulo')}</strong> {t('checkoutPg.pagar.depende')}</p>}
            <p><strong className="font-semibold text-gray-800">{t('checkoutPg.policy.title')}.</strong> {t('policy.cancel')}</p>
          </div>
        </section>
        </div>

        <aside className={`${LATERAL_PC} lg:top-6`}>
        {/* Valores */}
        <section className={`${CARTAO} order-1 p-4`}>
          <h2 className="mb-3 text-[15px] font-bold text-gray-900">{t('checkoutPg.price.title')}</h2>
          {!hasPricing && (
            <p className="mb-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3.5 py-3 text-[13px] leading-snug text-amber-900">
              <AlertCircle size={15} className="mt-px shrink-0" aria-hidden="true" />{t('checkoutPg.price.notConfigured')}
            </p>
          )}
          <Valores linhas={[
            ...(isPrivateTour && cartHasItems
              ? cartItems.map(({ vehicle, qty }) => ({ rotulo: nomeDoItem({ vehicle, qty }), valor: vehicle.base_price != null ? `R$ ${fmt(Number(vehicle.base_price) * qty)}` : '—' }))
              : [{ rotulo: isSharedTour ? t('checkoutPg.price.perPerson', { count: people }) : isTransfer ? t('checkoutPg.serviceType.transfer') : t('checkoutPg.labels.vehicles'), valor: `R$ ${fmt(activeTotal)}` }]),
            dateSurcharge > 0 && { rotulo: t('checkoutPg.price.surcharge'), valor: `+ R$ ${fmt(dateSurcharge)}` },
          ]} />

          {/* Cupom de desconto */}
          {appliedCoupon ? (
            <div className="mt-2 flex items-baseline justify-between gap-3 text-[14px]">
              <span className="min-w-0 font-semibold text-emerald-700">
                {t('checkoutPg.coupon.applied', { code: appliedCoupon.code })}
                <button type="button"
                  onClick={() => { vezDoCupom.current++; setCouponBusy(false); setAppliedCoupon(null); setCouponInput('') }}
                  className="ml-1 px-1.5 py-2 text-[13px] font-normal text-gray-600 underline">
                  {t('checkoutPg.common.remove')}
                </button>
              </span>
              <span className="shrink-0 font-bold text-emerald-700">− R$ {fmt(couponDiscount)}</span>
            </div>
          ) : (
            <div className="mt-3">
              <div className="flex items-center gap-2">
                <input value={couponInput} aria-label={rotuloCupom} placeholder={rotuloCupom}
                  onChange={(e) => { setCouponInput(e.target.value.toUpperCase()); setCouponErr('') }}
                  className="h-11 min-w-0 flex-1 rounded-xl border border-gray-300 px-3.5 text-[14px] uppercase tracking-wide text-gray-900 outline-none placeholder:normal-case placeholder:tracking-normal placeholder:text-gray-500 focus:border-brand focus:ring-2 focus:ring-brand/20" />
                <button type="button" onClick={applyCouponCode} disabled={!couponInput.trim() || couponBusy}
                  className="h-11 shrink-0 rounded-xl bg-brand/10 px-4 text-[14px] font-bold text-brand active:scale-95 disabled:bg-gray-100 disabled:text-gray-500">
                  {couponBusy ? t('checkoutPg.coupon.validating') : t('checkoutPg.coupon.apply')}
                </button>
              </div>
              {couponErr && <p role="alert" className="mt-1.5 text-[13px] text-red-700">{couponErr}</p>}
              {indicadoPor && !couponErr && <p role="status" className="mt-1.5 text-[13px] font-semibold text-emerald-700">{t('miscPg.affiliateLink.registered', { name: indicadoPor })}</p>}
            </div>
          )}

          <Valores className="mt-3 border-t border-gray-200 pt-3" linhas={[{ rotulo: t('checkoutPg.price.total'), valor: hasPricing ? `R$ ${fmt(displayTotal)}` : t('checkoutPg.price.toBeConfirmed'), forte: true }]} />
        </section>

        {reqError && (
          <p role="alert" className="order-3 flex items-start gap-2.5 rounded-xl bg-red-50 px-3.5 py-3 text-[14px] leading-snug text-red-800">
            <AlertCircle size={17} className="mt-px shrink-0" aria-hidden="true" />{reqError}
          </p>
        )}

      {/* Total e a ação da vez: barra fixa no celular, botão embaixo dos valores no computador. */}
      <div className="fixed bottom-0 left-1/2 z-30 flex w-full max-w-[430px] -translate-x-1/2 items-center gap-4 border-t border-gray-200 bg-white px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 lg:static lg:order-4 lg:max-w-none lg:translate-x-0 lg:border-0 lg:bg-transparent lg:p-0">
        <div className="shrink-0 lg:hidden">
          <p className="text-[12px] leading-tight text-gray-600">{t('checkoutPg.footer.total')}</p>
          {hasPricing
            ? <p className="whitespace-nowrap text-[19px] font-bold leading-tight text-gray-900">R$ {fmt(displayTotal)}</p>
            : <p className="text-[14px] font-semibold leading-tight text-amber-800">{t('checkoutPg.footer.priceToConfirm')}</p>}
        </div>
        {editing ? (
          <button type="button" disabled={!canSave} onClick={() => setEditing(false)} className={BOTAO_CHEIO}>
            {t('checkoutPg.editMode.save')}
          </button>
        ) : (
          <button type="button" onClick={canProceed ? () => handleRequest() : undefined} disabled={!canProceed || requesting} className={BOTAO_CHEIO}>
            {requesting ? t('checkoutPg.common.sending')
              : !hasPricing ? t('checkoutPg.footer.noPriceConfigured')
              : !time ? t('checkoutPg.footer.selectTime')
              : !antecedenciaOk || !janelaOk ? t('checkoutPg.footer.adjustTime')
              : t('checkoutPg.footer.requestBooking')}
          </button>
        )}
      </div>
        </aside>
      </main>

      {divisao && (
        <PedidoDividido grupos={divisao.map((d) => ({ nome: ls.service_name, partes: d.partes }))}
          total={divisao[0].partes.every((p) => p.valor > 0) ? divisao[0].partes.reduce((s, p) => s + p.valor, 0) : null}
          cupom={appliedCoupon?.code} enviando={requesting} erro={reqError}
          onConfirmar={() => handleRequest(divisao)} onMudar={() => { setDivisao(null); setReqError('') }} />
      )}
      {showDatePicker && (
        <DatePickerSheet value={date} onChange={setDate} onClose={() => setShowDP(false)} minDate={minDate} regras={regrasDaData} />
      )}
    </div>
  )
}

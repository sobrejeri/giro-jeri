import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { CarFront, CheckCircle2, Compass, Hourglass, XCircle } from 'lucide-react'
import Miniatura from '../../components/Miniatura'
import { DadosDoServico, FaixaDeSituacao } from '../../components/ResumoDaReserva'
import { SinalExterno, useSinalExterno } from '../../components/SinalExterno'
import { sinalDe, restanteDe, pctSinal, pagaTudo } from '../../lib/sinal'
import { api } from '../../lib/api'
import { useLoja } from '../../loja/LojaContext'
import { resolveStatusReserva } from '../../lib/statusReserva'
import { BOTAO_CHEIO, BOTAO_CLARO, CARTAO, COLUNA_UNICA_PC, TopoCheckout, Valores, moeda } from './pecas'

/**
 * CheckoutSolicitado — tela exibida logo após o cliente SOLICITAR a reserva
 * (fluxo solicitar → operador aceita → pagar).
 *
 * A tela NÃO é mais estática: enquanto a reserva espera aceite, relê o status
 * sozinha. Assim que o operador aceita (status vira `waiting_payment`), o
 * passo a passo avança e aparece aqui mesmo um botão "Pagar agora" — antes o
 * cliente ficava preso em "aguardando aceite" e só conseguia pagar entrando
 * em Minhas Reservas.
 */
export default function CheckoutSolicitado() {
  const { t }     = useTranslation()
  const navigate  = useNavigate()
  const { state } = useLocation()
  // Pedido feito na loja vai para a agência dela: o texto diz o nome, não "os operadores".
  const nome = useLoja()?.nome

  const booking_id     = state?.booking_id
  const batchResults   = state?.batchResults
  const order_group_id = state?.order_group_id
  const isBatch        = Array.isArray(batchResults) && batchResults.length > 1
  // O carrinho pode virar mais de um pedido (serviço criado por uma agência vai
  // para ela): a tela acompanha as reservas, não um grupo só.
  const idsDoLote = new Set((batchResults || []).map((r) => r.booking_id).filter(Boolean))
  const doLote    = (b) => idsDoLote.has(b.id) || (!!order_group_id && b.order_group_id === order_group_id)
  const separados = new Set((batchResults || []).map((r) => r.order_group_id).filter(Boolean)).size > 1

  // Acompanha o status real da reserva. Enquanto ninguém aceitou, relê a cada
  // 6s; ao aceitar (waiting_payment) ou em qualquer estado final, para de pollar.
  const { data: live } = useQuery({
    queryKey: ['booking', booking_id],
    queryFn:  () => api.getBooking(booking_id),
    enabled:  !!booking_id && !isBatch,
    refetchInterval:      (q) => (resolveStatusReserva(q.state.data) === 'waiting_acceptance' ? 6000 : false),
    refetchOnWindowFocus: true,
  })

  // Pedido em grupo (carrinho): acompanha TODAS as reservas que saíram dele.
  // Assim a tela reage quando os operadores aceitam e libera o "Pagar tudo" —
  // antes o combo ficava travado em "aguardando aceite" para sempre.
  const { data: groupList } = useQuery({
    queryKey: ['group-bookings', order_group_id],
    queryFn:  () => api.getMyBookings(),
    enabled:  !!order_group_id && isBatch,
    select:   (r) => (r?.data || []).filter(doLote),
    refetchInterval: (q) => {
      // `q.state.data` é o dado CRU (o select não altera o state.data no v5):
      // pode ser { data: [...] } ou já um array. Normaliza antes de usar.
      const raw = q.state?.data
      const lista = Array.isArray(raw) ? raw : (raw?.data || [])
      const mine = lista.filter(doLote)
      const anyWaiting = mine.some((b) => resolveStatusReserva(b) === 'waiting_acceptance')
      // Ainda montando (lista vazia) ou algum item sem aceite → continua pollando.
      return (mine.length === 0 || anyWaiting) ? 6000 : false
    },
    refetchOnWindowFocus: true,
  })

  if (!state) { navigate('/'); return null }

  // Estado agregado do pedido em grupo.
  const groupBookings = Array.isArray(groupList) ? groupList : []
  const groupActive   = groupBookings.filter((b) => !['cancelled', 'expired'].includes(resolveStatusReserva(b)))
  const paraPagar     = groupActive.filter((b) => resolveStatusReserva(b) === 'waiting_payment')
  // Cada serviço paga o próprio sinal: aceito um, ele já pode ser pago sem
  // esperar os outros.
  const groupPayId    = paraPagar[0]?.order_group_id || order_group_id
  const groupPayable  = paraPagar
  const groupAllDone  = groupActive.length > 0 && groupActive.every((b) => ['confirmed', 'in_progress', 'completed'].includes(resolveStatusReserva(b)))
  const groupPayTotal = groupPayable.reduce((s, b) => s + Number(b.total_amount || 0), 0)
  const groupItems    = groupPayable.map((b) => ({
    id:   b.id,
    name: b.service_name || (b.service_type === 'tour' ? t('checkoutPg.solicitado.serviceTour') : t('checkoutPg.solicitado.serviceTransfer')),
    type: b.service_type,
    amount: Number(b.total_amount || 0),
    sinal_pct: b.sinal_pct,
    cover_image_url: b.cover_image_url || null,
  }))

  const {
    service_name, service_type, service_date, service_time, people_count,
    total_price, display_total, amount, booking_code, cover_image_url,
  } = state

  // Status agregado: no pedido em grupo, "aceito" = há pelo menos 1 item pronto
  // para pagar; "concluído" = todos os ativos já confirmados.
  const status    = isBatch
    ? (groupBookings.length > 0 && groupActive.length === 0 ? 'cancelled' : groupAllDone ? 'confirmed' : groupPayable.length > 0 ? 'waiting_payment' : 'waiting_acceptance')
    : (booking_id ? resolveStatusReserva(live) : 'waiting_acceptance')
  const accepted  = status === 'waiting_payment'                          // operador aceitou; falta pagar
  const done      = ['confirmed', 'in_progress', 'completed'].includes(status)
  const cancelled = status === 'cancelled' || status === 'expired'
  // Pode pagar agora nesta tela? (grupo com itens pagáveis OU reserva única aceita)
  const externo = useSinalExterno(booking_id, !isBatch && !!live)
  const canPay    = isBatch ? groupPayable.length > 0 : accepted && externo.estado === 'interno'

  // Estimativa inicial (antes do grupo carregar) = soma dos itens do lote.
  const batchEstimate = Array.isArray(batchResults)
    ? batchResults.reduce((s, r) => s + Number(r.amount || 0), 0) : 0
  const value     = isBatch
    ? (groupPayTotal || groupActive.reduce((s, b) => s + Number(b.total_amount || 0), 0) || batchEstimate)
    : (live?.total_amount ?? amount ?? display_total ?? total_price)
  // Na loja da agência, a porcentagem do sinal é a que ela pediu no dia do pedido.
  const pct = pctSinal(isBatch ? paraPagar[0] : live)
  const tudo = pct === 100 && (!isBatch || paraPagar.every(pagaTudo))
  // O que sai agora e o que fica para o embarque, somando serviço por serviço: num
  // pedido com agências diferentes, cada uma pode pedir a sua porcentagem.
  const aPagar = isBatch ? paraPagar.map((b) => [b.total_amount, pctSinal(b)]) : [[value, pct]]
  const agora = aPagar.reduce((s, [v, p]) => s + sinalDe(v, p), 0)
  const depois = aPagar.reduce((s, [v, p]) => s + restanteDe(v, p), 0)
  const mesmoPct = aPagar.every(([, p]) => p === pct)
  // Enquanto só parte do pedido foi aceita, o valor é o dessa parte, não o do pedido todo.
  const parcial = isBatch && groupPayable.length < groupActive.length

  // Mesmo fluxo de pagamento do detalhe da reserva (BookingDetail.handlePay):
  // leva à tela de pagamento reaproveitando a reserva já criada.
  function handlePay() {
    // Pedido em grupo: paga TODOS os itens pagáveis de uma vez (order_group_id).
    if (isBatch) {
      if (groupPayable.length === 0) return
      navigate('/checkout/pagamento', {
        state: {
          service_name:   groupPayable.length > 1 ? `${groupPayable.length} serviços` : groupItems[0].name,
          service_type:   'tour',
          booking_mode:   'private',
          people_count:   groupPayable.reduce((s, b) => s + Number(b.people_count || 0), 0),
          total_price:    groupPayTotal,
          order_group_id: groupPayId,
          group_items:    groupItems,
        },
      })
      return
    }
    const b = live
    if (!b) return
    let dStr = service_date || '—'
    if (b.service_date) { try { dStr = format(new Date(b.service_date + 'T00:00:00'), 'd MMM', { locale: ptBR }) } catch {} }
    navigate('/checkout/pagamento', {
      state: {
        service_name:        b.booking_items?.[0]?.title_snapshot
          || service_name
          || `${b.service_type === 'tour' ? t('checkoutPg.solicitado.serviceTour') : t('checkoutPg.solicitado.serviceTransfer')} · ${b.booking_code}`,
        service_type:        b.service_type,
        booking_mode:        b.booking_mode || 'private',
        service_date:        dStr,
        service_date_iso:    b.service_date,
        service_time:        b.service_time,
        people_count:        b.people_count,
        total_price:         b.total_amount,
        origin_text:         b.origin_text || b.pickup_place_name || null,
        destination_text:    b.destination_text || b.destination_place_name || null,
        cover_image_url:     cover_image_url || b.cover_image_url || null,
        existing_booking_id: b.id,
      },
    })
  }

  const title = accepted ? (nome ? t('checkoutPg.step.acceptedLoja', { nome }) : t('checkoutPg.step.accepted'))
    : done ? t('checkoutPg.solicitado.confirmedTitle')
    : cancelled ? t('checkoutPg.solicitado.cancelledTitle')
    : t('checkoutPg.solicitado.title')
  const subtitle = accepted ? t(tudo ? 'checkoutPg.solicitado.acceptedSubtitleFull' : 'checkoutPg.solicitado.acceptedSubtitle')
    : done ? t('checkoutPg.solicitado.confirmedSubtitle')
    : cancelled ? t('checkoutPg.solicitado.cancelledSubtitle')
    : nome ? t('checkoutPg.solicitado.subtitleLoja', { nome }) : t('checkoutPg.solicitado.subtitle')
  const [tom, IconeDaFaixa] = accepted || done ? ['ok', CheckCircle2] : cancelled ? ['ruim', XCircle] : ['espera', Hourglass]

  // Cada serviço do pedido com a situação dele: um pode ser aceito antes do outro.
  const SITUACAO = {
    waiting_acceptance: [t('checkoutPg.badge.waitingAcceptance'), 'text-amber-800'],
    waiting_payment:    [t('checkoutPg.badge.accepted'), 'text-brand'],
    cancelled:          [t('checkoutPg.badge.cancelled'), 'text-red-700'],
    expired:            [t('checkoutPg.badge.cancelled'), 'text-red-700'],
  }
  const servicos = !isBatch ? [] : batchResults.map((r) => {
    const b = groupBookings.find((x) => x.id === r.booking_id || x.booking_code === r.booking_code)
    const [texto, cor] = SITUACAO[b ? resolveStatusReserva(b) : 'waiting_acceptance'] || [t('checkoutPg.badge.confirmed'), 'text-emerald-700']
    return { ...r, texto, cor, foto: b?.cover_image_url, tipo: b?.service_type }
  })
  const acompanhar = () => navigate(booking_id && !isBatch ? `/minhas-reservas/${booking_id}` : '/minhas-reservas')

  return (
    <div className="min-h-screen">
      <TopoCheckout titulo={t('checkoutPg.solicitado.topo')} passo={done ? 4 : accepted ? 3 : cancelled ? 0 : 2} largura="lg:max-w-[728px]" />

      <main className={`space-y-3 px-4 pt-4 lg:pt-6 ${COLUNA_UNICA_PC}`}>
        <section className={CARTAO}>
          <FaixaDeSituacao tom={tom} Icone={IconeDaFaixa} titulo={title} texto={subtitle} pulsa={!accepted && !done && !cancelled} />

          {isBatch ? (
            <div className="p-4">
              <h2 className="text-[16px] font-bold leading-tight text-gray-900">{t('checkoutPg.solicitado.servicos', { count: servicos.length })}</h2>
              <ul className="mt-1 divide-y divide-gray-200">
                {servicos.map((r) => (
                  <li key={r.booking_code} className="flex items-center gap-3 py-3">
                    <Miniatura foto={r.foto} Icone={r.tipo === 'transfer' ? CarFront : Compass} tamanho="h-12 w-12 rounded-xl" icone={20} />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 break-words text-[15px] font-bold leading-snug text-gray-900">{r.name}</p>
                      <p className="text-[12px] leading-snug text-gray-600">{[r.quando, r.booking_code].filter(Boolean).join(' · ')}</p>
                      <p className={`text-[13px] font-semibold leading-snug ${r.cor}`}>{r.texto}</p>
                    </div>
                  </li>
                ))}
              </ul>
              {separados && <p className="rounded-xl bg-gray-50 px-3.5 py-3 text-[13px] leading-snug text-gray-700">{t('checkoutPg.batch.separate')}</p>}
            </div>
          ) : (
            <DadosDoServico
              foto={cover_image_url || live?.cover_image_url}
              Icone={service_type === 'transfer' ? CarFront : Compass}
              tipo={[t((live?.service_type || service_type) === 'transfer' ? 'checkoutPg.solicitado.serviceTransfer' : 'checkoutPg.solicitado.serviceTour'), booking_code].filter(Boolean).join(' · ')}
              titulo={service_name}
              data={service_date}
              hora={service_time?.slice(0, 5)}
              pessoas={people_count}
            />
          )}

          {value > 0 && !cancelled && (
            <div className="border-t border-gray-200 p-4">
              <Valores linhas={accepted && canPay ? [
                { rotulo: parcial ? t('checkoutPg.value.toPayPart') : t('checkoutPg.value.toPay'), valor: moeda(value) },
                depois > 0 && { rotulo: t('checkoutPg.pagar.embarque'), valor: moeda(depois) },
                { rotulo: tudo ? t('checkoutPg.pagar.completoAgora') : mesmoPct ? t('checkoutPg.pagar.sinalAgora', { pct }) : t('checkoutPg.pagar.sinalMisto'), valor: moeda(agora), forte: true },
              ] : [{ rotulo: done || accepted ? t('checkoutPg.value.toPay') : t('checkoutPg.value.estimated'), valor: moeda(value), forte: true }]} />
            </div>
          )}
        </section>

        {!isBatch && live && externo.estado !== 'interno' && <SinalExterno consulta={externo} />}
        {!accepted && !done && !cancelled && (
          <p className="px-1 text-[13px] leading-snug text-gray-700">{nome ? t('checkoutPg.footer.noteLoja', { nome }) : t('checkoutPg.footer.note')}</p>
        )}
      </main>

      <div className={`sticky bottom-0 mt-1 flex flex-col gap-2 bg-[#f1f2f4] px-4 pt-3 lg:static lg:flex-row-reverse lg:gap-3 ${COLUNA_UNICA_PC}`} style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
        {canPay ? (
          <>
            <button type="button" onClick={handlePay} disabled={!isBatch && !live} className={BOTAO_CHEIO}>
              {tudo ? t('checkoutPg.button.payFull') : mesmoPct ? t('checkoutPg.button.payNow', { pct }) : t('checkoutPg.pagar.sinalMisto')}{(!isBatch || paraPagar.length === 1) && agora > 0 && ` · ${moeda(agora)}`}
            </button>
            <button type="button" onClick={acompanhar} className={BOTAO_CLARO}>{t('checkoutPg.button.track')}</button>
          </>
        ) : (
          <>
            <button type="button" onClick={acompanhar} className={cancelled ? BOTAO_CLARO : BOTAO_CHEIO}>{t('checkoutPg.button.track')}</button>
            <button type="button" onClick={() => navigate('/')} className={cancelled ? `${BOTAO_CHEIO} order-first` : BOTAO_CLARO}>{t('checkoutPg.button.backHome')}</button>
          </>
        )}
      </div>
    </div>
  )
}

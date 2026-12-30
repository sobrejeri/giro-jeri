import { trechosSolicitados } from '../lib/trechosCotacao.mjs'
import { horarioCotacao } from '../lib/cotacaoHorario.mjs'
import { useAgoraCotacoes } from '../lib/useAgoraCotacoes'
import { operatorQuoteRows, transferLegLabel, completeTransferGroup } from '../lib/operatorQuoteGroups.mjs'
import { montarPropostaGrupoWhatsapp, valorPropostaCentavos, percentualReservaBps, abrirPropostaWhatsappUrl } from '../lib/propostaWhatsapp.mjs'
import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Store,
  CalendarCheck, Users, MapPin, Car, CheckCircle2, Compass,
  RefreshCw, AlertCircle, Zap, PhoneCall, MessageCircle,
  DollarSign, Send, Clock, ShieldAlert, Package, ChevronRight, X, Truck, Lock, Undo2 } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { rotuloServicoProprio, temPrioridade } from '../lib/servicoProprio'
import { api } from '../lib/api'
import { pessoas, quandoBR, tipoServico } from '../lib/textos'
import { quando } from '../lib/aluguel'
import { useAuth } from '../contexts/AuthContext'
import { assinaturaZap, ehVendedor } from '../lib/vendedores'
import ChatReserva from '../components/ChatReserva'
import Modal from '../components/ui/Modal'
import InputDinheiro from '../components/ui/InputDinheiro'
import Input, { Textarea } from '../components/ui/Input'
import { elevatedModeCopy } from '../copy/fleet'
import ConfirmarExecutor from '../components/ConfirmarExecutor'
import FecharPeloWhatsapp from '../components/FecharPeloWhatsapp'
import TempoServico, { PrazoAceite } from '../components/TempoServico'
import { BotaoRecusar, FaixaDaFila, podeAceitar, textoAceite, useRecusar } from '../components/fila/NaFila'
import { casa, filaDoPedido } from '../lib/cooperativa'

function fmt(v) { return `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` }

function fmtQuoteDate(s) {
  try { return format(parseISO(s), "dd/MM 'às' HH:mm", { locale: ptBR }) } catch { return s }
}

function timeAgo(isoDate) {
  const diff = Math.floor((Date.now() - new Date(isoDate)) / 1000)
  if (diff < 60)  return `${diff}s atrás`
  if (diff < 3600) return `${Math.floor(diff / 60)}min atrás`
  return `${Math.floor(diff / 3600)}h atrás`
}

function WhatsAppIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" />
      <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.477 2 12c0 1.89.525 3.66 1.438 5.168L2.546 20.2A1 1 0 0 0 3.8 21.454l3.032-.892A9.957 9.957 0 0 0 12 22c5.523 0 10-4.477 10-10S17.523 2 12 2zm0 18a7.966 7.966 0 0 1-4.229-1.206l-.294-.18-2.456.722.722-2.456-.18-.294A7.966 7.966 0 0 1 4.357 12c0-4.271 3.372-7.643 7.643-7.643S19.643 7.729 19.643 12 16.271 19.643 12 19.643z" />
    </svg>
  )
}

// `assina`: quando quem escreve é o vendedor, a mensagem diz quem é e de qual agência.
function buildConfirmMsg(b, assina) {
  const name = b.users?.full_name?.split(' ')[0] || 'Cliente'
  const type = b.service_type === 'tour' ? 'Passeio' : 'Transfer'
  const mode = b.booking_mode === 'private' ? 'Privativo' : 'Compartilhado'
  const date = b.service_date
    ? new Date(b.service_date + 'T00:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
    : '—'
  const time  = b.service_time ? b.service_time.slice(0, 5) : '—'
  const local = b.origin_text || b.pickup_place_name || ''
  const dest  = b.destination_text || b.destination_place_name || ''

  const lines = [
    `🌴 *Olá, ${name}! Sua reserva foi confirmada!*`,
    assina ? `Aqui é ${assina}.` : null,
    ``,
    `📋 *Código:* ${b.booking_code}`,
    `🚗 *Serviço:* ${type} ${mode}`,
    `📅 *Data:* ${date} às ${time}`,
    `👥 *Pessoas:* ${b.people_count}`,
    local ? `📍 *Embarque:* ${local}` : null,
    dest  ? `🏁 *Destino:* ${dest}`  : null,
    `💰 *Valor:* ${fmt(b.total_amount)} ✅ PAGO`,
    ``,
    `Em breve enviaremos os dados do veículo e motorista. Qualquer dúvida estamos à disposição! 😊`,
    `_Turiva — Passeios & Transfers_`,
  ].filter(Boolean).join('\n')

  return encodeURIComponent(lines)
}

function buildWhatsAppMsg(b) {
  return buildConfirmMsg(b)
}

// Mensagem de "Solicitar informações" (item 8): a coop pede ao cliente os
// dados que faltam para organizar o despacho — sem mudar o status da reserva.
function buildRequestInfoMsg(b, assina) {
  const name = b.users?.full_name?.split(' ')[0] || 'Cliente'
  const type = b.service_type === 'tour' ? 'passeio' : 'transfer'
  return encodeURIComponent([
    `🌴 *Olá, ${name}!* ${assina ? `Aqui é ${assina}. Vou cuidar do seu` : 'Aqui é do operador que vai realizar o seu'} ${type} (${b.booking_code}).`,
    ``,
    `Para deixar tudo certo, você poderia confirmar:`,
    `📍 Local de embarque (hotel/pousada + ponto de referência)`,
    `⏰ Horário de preferência`,
    `📞 Um contato para o dia`,
    ``,
    `Assim já deixamos o veículo e o motorista prontos. Obrigado! 😊`,
    `_Turiva — Passeios & Transfers_`,
  ].join('\n'))
}

// ── Toast simples ─────────────────────────────────────────
function Toast({ message, type = 'info', onClose }) {
  useEffect(() => {
    const t = setTimeout(onClose, 4000)
    return () => clearTimeout(t)
  }, [onClose])

  const bg = type === 'error' ? 'bg-red-500' : type === 'success' ? 'bg-emerald-500' : 'bg-gray-800'

  return (
    <div className={`fixed bottom-6 inset-x-4 mx-auto w-fit max-w-md z-50 ${bg} text-white text-sm font-semibold px-5 py-3 rounded-2xl shadow-xl flex items-center gap-2 text-center`}>
      {type === 'error' && <AlertCircle size={15} className="shrink-0" />}
      {type === 'success' && <CheckCircle2 size={15} className="shrink-0" />}
      {message}
    </div>
  )
}

// ── Card de corrida disponível ────────────────────────────
// Aceita tanto o item legado (kind:'booking') quanto a PERNA do motor de pernas
// (kind:'leg') — a coop enxerga só a própria perna (veículo/pax/valor da perna).
// Pedido feito na loja da agência, ou de um serviço que ela criou e só ela
// atende: ninguém mais recebeu, então ela pode recusar. Serviço dela na fila de
// todos: mostra até quando ela tem prioridade.
function PedidoDaLoja({ booking, onRecusar, ocupado }) {
  const { user } = useAuth(), vendedor = ehVendedor(user) // recusar é decisão da agência
  const [certeza, setCerteza] = useState(false)
  if (temPrioridade(booking) && !booking.exclusivo) {
    return <p className="flex items-center gap-1.5 rounded-xl bg-gray-50 px-3 py-2.5 text-[12px] font-semibold text-gray-600"><Store size={13} className="shrink-0 text-brand" /> {rotuloServicoProprio(booking)}</p>
  }
  if (!booking?.da_loja && !booking?.exclusivo) return null
  if (booking.fila?.minha) return null // na fila, quem recusa só passa a vez
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-gray-50 px-3 py-1.5 text-[12px] text-gray-600">
      <span className="flex items-center gap-1.5 font-semibold"><Store size={13} className="shrink-0 text-brand" /> {booking.da_loja ? (vendedor ? `Pedido da loja da ${casa(user)}` : 'Pedido da sua loja') : rotuloServicoProprio(booking)}</span>
      {!vendedor && <button type="button" disabled={ocupado} onBlur={() => setCerteza(false)} onClick={() => (certeza ? onRecusar(booking) : setCerteza(true))}
        className={'min-h-9 px-2 font-bold ' + (certeza ? 'text-red-600' : 'text-gray-500')}>{certeza ? 'Confirmar recusa' : 'Não posso atender'}</button>}
    </div>
  )
}

// Cooperativa: de quem é a vez, e o botão de passar o pedido adiante.
const PassarAVez = ({ fila, recusar, ocupado }) => <BotaoRecusar fila={fila} recusar={recusar} ocupado={ocupado} className="w-full rounded-xl border border-gray-200 text-[14px] text-gray-700" />

function PendingCard({ booking, onAccept, onRecusar, accepting, recusarFila }) {
  const isLeg  = booking.kind === 'leg'
  const aluguel = booking.aluguel || null
  const type   = tipoServico(booking)
  const mode   = aluguel ? 'Quem aluga dirige' : isLeg
    ? (booking.vehicle_name || 'Privativo')
    : (booking.booking_mode === 'private' ? 'Privativo' : 'Compartilhado')
  const people = isLeg ? booking.pax_count   : booking.people_count
  const price  = isLeg ? booking.leg_price   : booking.total_amount
  // Pernas sempre aguardam aceite (pagamento vem depois); só o item legado
  // já-pago mostra "pagamento realizado".
  const alreadyPaid = !isLeg && booking.status_commercial !== 'awaiting_acceptance'

  return (
    <div className="bg-white rounded-2xl border-2 border-brand/20 shadow-sm overflow-hidden">
      {/* Header urgência */}
      <div className="bg-brand/5 px-4 py-2 flex items-center justify-between border-b border-brand/10">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-brand animate-pulse" />
          <span className="text-[11px] font-bold text-brand uppercase tracking-wide">Nova solicitação</span>
        </div>
        <span className="text-[11px] text-gray-400">{timeAgo(booking.created_at)}</span>
      </div>

      <div className="p-4 space-y-3">
        {/* Tipo + modo + código (item 16) */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="bg-brand/10 text-brand text-[11px] font-bold px-2 py-0.5 rounded-full">{type}</span>
          <span className="bg-gray-100 text-gray-600 text-[11px] font-semibold px-2 py-0.5 rounded-full">{mode}</span>
          {booking.booking_code && (
            <span className="ml-auto font-mono text-[11px] font-bold text-gray-400">{booking.booking_code}</span>
          )}
        </div>

        {/* QUAL serviço foi pedido. Sem isto a coop aceitava às cegas — via só
            "Passeio · Privativo" e não sabia se era buggy ou helicóptero. */}
        {(booking.service_name || booking.vehicle_name) && (
          <p className="text-[15px] font-bold text-gray-900 leading-snug">
            {booking.service_name || booking.vehicle_name}
          </p>
        )}

        {/* Detalhes */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[13px] text-gray-700">
            <CalendarCheck size={13} className="text-gray-400 shrink-0" />
            <span className="font-semibold">
              {booking.service_date
                ? new Date(booking.service_date + 'T00:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
                : '—'}
              {booking.service_time ? ` às ${booking.service_time.slice(0, 5)}` : ''}
            </span>
          </div>
          {/* Quanto falta até o serviço + prazo para aceitar (só enquanto a
              solicitação ainda aguarda aceite — item já pago não tem prazo). */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <TempoServico date={booking.service_date} time={booking.service_time} />
            {!alreadyPaid && !booking.fila?.minha && <PrazoAceite expiresAt={booking.acceptance_expires_at} />}
          </div>
          {aluguel ? <p className="flex items-start gap-2 text-[13px] text-gray-700"><Undo2 size={13} className="mt-0.5 shrink-0 text-gray-400" />{booking.veiculos_pedidos}, devolve {quando(aluguel.fim)}</p>
          : <div className="flex items-center gap-2 text-[13px] text-gray-700">
            <Users size={13} className="text-gray-400 shrink-0" />
            <span>{people ?? '—'} {people === 1 ? 'pessoa' : 'pessoas'}</span>
          </div>}
          {booking.origin_text && (
            <div className="flex items-start gap-2 text-[13px] text-gray-700">
              <MapPin size={13} className="text-gray-400 shrink-0 mt-0.5" />
              <span className="truncate">
                {booking.origin_text}
                {booking.destination_text ? ` → ${booking.destination_text}` : ''}
              </span>
            </div>
          )}
        </div>

        <FaixaDaFila fila={booking.fila} />
        {/* Valor + botão */}
        <div className="flex items-center justify-between pt-1 border-t border-gray-100 gap-3">
          <div>
            <p className="text-[11px] text-gray-400">{isLeg ? 'Valor da perna' : aluguel ? 'Valor do aluguel' : 'Valor da reserva'}</p>
            <p className="text-[20px] font-extrabold text-brand">{fmt(price)}</p>
          </div>
          {!booking.fila?.garantida && <button
            onClick={() => onAccept(booking)}
            disabled={accepting}
            className="flex items-center gap-2 bg-brand text-white font-bold px-5 py-3 rounded-2xl text-[14px] active:scale-95 transition-all disabled:opacity-60 shadow-md shadow-brand/30"
          >
            {accepting
              ? <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Aceitando…</>
              : <><Zap size={15} /> Aceitar</>}
          </button>}
        </div>
        <PassarAVez fila={booking.fila} recusar={recusarFila} ocupado={accepting} />
        <PedidoDaLoja booking={booking} onRecusar={onRecusar} ocupado={accepting} />
        {alreadyPaid ? (
          <p className="text-[11px] text-emerald-600 flex items-center gap-1.5">
            <CheckCircle2 size={11} className="shrink-0" /> Pagamento já realizado pelo cliente.
          </p>
        ) : (
          <p className="text-[11px] text-gray-400 flex items-center gap-1.5">
            <AlertCircle size={11} className="shrink-0" /> O cliente paga depois que você aceitar.
          </p>
        )}
      </div>
    </div>
  )
}

// ── Combo do carrinho: solicitações do mesmo pedido, do mesmo cliente ──
// Agrupa os serviços/pernas do mesmo order_group_id num bloco só, com "Aceitar
// todos". A coop só vê os itens que pode operar (o filtro de frota já removeu
// veículos de uso exclusivo antes de chegar aqui), então o combo pode vir
// parcial — e tudo bem.
function comboItemId(it) { return it.kind === 'leg' ? it.leg_id : it.id }
function comboItemPrice(it) { return Number(it.kind === 'leg' ? it.leg_price : it.total_amount) || 0 }

function ComboCard({ items, onAccept, onAcceptAll, onRecusar, accepting, acceptingCombo, recusarFila }) {
  const fila = filaDoPedido(items)
  const withName = items.find((i) => i.customer?.full_name || i.users?.full_name)
  const name  = withName?.customer?.full_name || withName?.users?.full_name || 'Cliente'
  const total = items.reduce((s, i) => s + comboItemPrice(i), 0)
  const gid   = items[0]?.order_group_id
  const busy  = acceptingCombo === gid

  return (
    <div className="bg-white rounded-2xl border-2 border-brand/20 shadow-sm overflow-hidden">
      <div className="bg-brand/5 px-4 py-2.5 flex items-center justify-between border-b border-brand/10">
        <div className="flex items-center gap-2">
          <Package size={15} className="text-brand shrink-0" />
          <span className="text-[12px] font-bold text-brand uppercase tracking-wide">Pedido · {items.length} serviços</span>
        </div>
        <span className="text-[11px] text-gray-500 font-semibold truncate max-w-[45%]">{name}</span>
      </div>

      <div className="p-4 space-y-2.5">
        {items.map((it) => {
          const rowId  = comboItemId(it)
          const isTour = it.service_type === 'tour'
          const dateStr = it.service_date
            ? new Date(it.service_date + 'T00:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
            : '—'
          return (
            <div key={rowId} className="flex items-center gap-2">
              {isTour ? <Compass size={15} className="text-gray-400 shrink-0" /> : <Car size={15} className="text-gray-400 shrink-0" />}
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-semibold text-gray-800 truncate">
                  {it.service_name || it.vehicle_name || (isTour ? 'Passeio' : 'Transfer')}
                </p>
                <p className="text-[10.5px] text-gray-400 leading-tight">
                  {isTour ? 'Passeio' : 'Transfer'}{it.vehicle_name && it.service_name ? ` · ${it.vehicle_name}` : ''}
                </p>
                <p className="text-[11px] text-gray-400">
                  {dateStr}{it.service_time ? ` ${it.service_time.slice(0, 5)}` : ''} · {fmt(comboItemPrice(it))}
                </p>
              </div>
              {/* Sem aceite por item: o pedido é uma solicitação só (tudo-ou-nada) */}
            </div>
          )
        })}

        <FaixaDaFila fila={fila} />
        <div className="flex items-center justify-between pt-2 border-t border-gray-100 gap-3">
          <div>
            <p className="text-[11px] text-gray-400">Total do pedido</p>
            <p className="text-[18px] font-extrabold text-brand">{fmt(total)}</p>
          </div>
          {!fila?.garantida && <button
            onClick={() => onAcceptAll(items)}
            disabled={busy || !!accepting}
            className="flex items-center gap-2 bg-brand text-white font-bold px-5 py-3 rounded-2xl text-[14px] active:scale-95 transition-all disabled:opacity-60 shadow-md shadow-brand/30"
          >
            {busy
              ? <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Aceitando…</>
              : <><Zap size={15} /> Aceitar pedido</>}
          </button>}
        </div>
        <PassarAVez fila={fila} recusar={recusarFila} ocupado={busy || !!accepting} />
        <PedidoDaLoja booking={items[0]} onRecusar={onRecusar} ocupado={busy || !!accepting} />
        <p className="text-[11px] text-gray-400 flex items-center gap-1.5">
          <AlertCircle size={11} className="shrink-0" /> O cliente paga tudo junto depois que você aceitar.
        </p>
      </div>
    </div>
  )
}

// ── Card de corrida aceita (minhas) ───────────────────────
function MyCard({ booking, onConfirm, onRequestInfo, onStart, onComplete, onDispatch, busy }) {
  const [chatOpen, setChatOpen] = useState(false)
  const type = booking.service_type === 'tour' ? 'Passeio' : 'Transfer'
  const mode = booking.booking_mode === 'private' ? 'Privativo' : 'Compartilhado'
  const clientPhone = booking.users?.phone
  const clientName  = booking.users?.full_name || 'Cliente'
  // Telefones novos já vêm com +55; só prefixa quando faltar (≤11 dígitos).
  const waDigits    = clientPhone ? clientPhone.replace(/\D/g, '') : ''
  const waNumber    = waDigits ? (waDigits.length <= 11 ? `55${waDigits}` : waDigits) : null
  const isSending   = busy
  const isPaid      = booking.status_commercial === 'paid'

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
      {/* Status badge */}
      <div className={`px-4 py-2 flex items-center gap-2 border-b ${isPaid ? 'bg-emerald-50 border-emerald-100' : 'bg-amber-50 border-amber-100'}`}>
        {isPaid
          ? <CheckCircle2 size={13} className="text-emerald-500" />
          : <Clock size={13} className="text-amber-500" />}
        <span className={`text-[11px] font-bold uppercase tracking-wide ${isPaid ? 'text-emerald-700' : 'text-amber-700'}`}>
          {booking.status_operational === 'in_progress'
            ? 'Em andamento'
            : isPaid ? 'Aceita · paga' : 'Aguardando pagamento'}
        </span>
        <span className="ml-auto text-[11px] font-mono text-gray-400">{booking.booking_code}</span>
      </div>

      <div className="p-4 space-y-3">
        {/* Tipo */}
        <div className="flex items-center gap-2">
          <span className="bg-brand/10 text-brand text-[11px] font-bold px-2 py-0.5 rounded-full">{type}</span>
          <span className="bg-gray-100 text-gray-600 text-[11px] font-semibold px-2 py-0.5 rounded-full">{mode}</span>
        </div>

        {/* Qual serviço — a coop precisa saber o que vai executar */}
        {booking.service_name && (
          <p className="text-[15px] font-bold text-gray-900 leading-snug">{booking.service_name}</p>
        )}

        {/* Cliente — os dados só chegam da API depois do pagamento
            confirmado. Aqui a tela explica a ausência, em vez de mostrar um
            traço que pareceria cadastro incompleto. */}
        {booking.customer_locked ? (
          <div className="bg-gray-50 rounded-xl px-3 py-2.5 flex items-center gap-2.5">
            <Lock size={14} className="text-gray-400 shrink-0" />
            <div>
              <p className="text-[12px] font-semibold text-gray-600">Dados do cliente</p>
              <p className="text-[11px] text-gray-400 leading-snug">
                Liberados assim que o pagamento for confirmado.
              </p>
            </div>
          </div>
        ) : (
          <div className="bg-gray-50 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] text-gray-400">Cliente</p>
              <p className="text-[14px] font-bold text-gray-900">{clientName}</p>
              {clientPhone && <p className="text-[12px] text-gray-500">{clientPhone}</p>}
            </div>
            {clientPhone && (
              <a
                href={`tel:${clientPhone.replace(/\D/g, '')}`}
                className="w-9 h-9 rounded-full bg-blue-50 flex items-center justify-center text-blue-600 active:scale-95 transition-transform"
              >
                <PhoneCall size={16} />
              </a>
            )}
          </div>
        )}

        {/* Detalhes */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[13px] text-gray-700">
            <CalendarCheck size={13} className="text-gray-400 shrink-0" />
            <span className="font-semibold">
              {booking.service_date
                ? new Date(booking.service_date + 'T00:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
                : '—'}
              {booking.service_time ? ` às ${booking.service_time.slice(0, 5)}` : ''}
            </span>
          </div>
          <div>
            <TempoServico date={booking.service_date} time={booking.service_time}
              oculto={booking.status_operational === 'completed' || booking.status_commercial === 'cancelled'} />
          </div>
          <div className="flex items-center gap-2 text-[13px] text-gray-700">
            <Users size={13} className="text-gray-400 shrink-0" />
            <span>{booking.people_count} {booking.people_count === 1 ? 'pessoa' : 'pessoas'}</span>
          </div>
          {(booking.origin_text || booking.pickup_place_name) && (
            <div className="flex items-start gap-2 text-[13px] text-gray-700">
              <MapPin size={13} className="text-gray-400 shrink-0 mt-0.5" />
              <span>
                {booking.origin_text || booking.pickup_place_name}
                {(booking.destination_text || booking.destination_place_name)
                  ? ` → ${booking.destination_text || booking.destination_place_name}` : ''}
              </span>
            </div>
          )}
          {booking.special_notes && (
            <p className="whitespace-pre-line break-words rounded-xl bg-amber-50 px-3 py-2 text-[13px] leading-snug text-amber-900">
              <span className="font-semibold">Pedido do cliente:</span> {booking.special_notes}
            </p>
          )}
          {/* Quando a solicitação foi feita (created_at) — não confundir com a
              data do passeio acima. Ajuda a coop a saber há quanto tempo o
              pedido está na mão dela. */}
          {booking.created_at && (
            <div className="flex items-center gap-2 text-[12px] text-gray-400">
              <Clock size={12} className="text-gray-400 shrink-0" />
              <span>
                Solicitado em {new Date(booking.created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                {` às ${new Date(booking.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between text-[13px]">
          <span className="text-gray-400">Valor</span>
          <span className="font-bold text-brand">{fmt(booking.total_amount)}</span>
        </div>

        {/* Ações da corrida */}
        <div className="pt-1 border-t border-gray-100 space-y-2">
          {!isPaid ? (
            <div className="flex items-center gap-2.5 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2.5">
              <div className="relative shrink-0">
                <div className="w-5 h-5 rounded-full bg-amber-300 animate-ping absolute inset-0 opacity-50" />
                <div className="relative w-5 h-5 rounded-full bg-amber-400 flex items-center justify-center">
                  <Clock size={11} className="text-white" />
                </div>
              </div>
              <p className="text-[12px] font-semibold text-amber-700">
                Aguardando o cliente pagar para liberar o atendimento.
              </p>
            </div>
          ) : booking.status_operational === 'in_progress' ? (
            <button
              onClick={() => onComplete(booking)}
              disabled={isSending}
              className="w-full flex items-center justify-center gap-2 bg-gray-900 hover:bg-black text-white font-bold py-3 rounded-xl text-[14px] active:scale-95 transition-all disabled:opacity-60"
            >
              {isSending
                ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                : <><CheckCircle2 size={16} /> Concluir corrida</>}
            </button>
          ) : (
            <>
              <button
                onClick={() => onRequestInfo?.(booking)}
                className="w-full flex items-center justify-center gap-2 bg-[#25D366] hover:bg-[#20BA5A] text-white font-bold py-3 rounded-xl text-[14px] active:scale-95 transition-all shadow-md shadow-green-500/20"
              >
                <MessageCircle size={16} /> Solicitar informações
              </button>
              {/* Item 7: quando pago, a ação é ir para o Despacho (preencher a OS
                  com veículo/motorista); iniciar a corrida acontece lá. */}
              <button
                onClick={() => onDispatch?.(booking)}
                className="w-full flex items-center justify-center gap-2 bg-brand hover:bg-brand-600 text-white font-bold py-2.5 rounded-xl text-[13px] active:scale-95 transition-all shadow-md shadow-brand/20"
              >
                <Truck size={15} /> Despacho
              </button>
            </>
          )}
          {/* Chat da reserva (in-app, com o cliente) — só depois do pagamento.
              Antes disso o atendimento fica bloqueado e os dados do cliente
              seguem ocultos, então não há com quem/por que conversar. */}
          {isPaid && (
            <button
              onClick={() => setChatOpen(true)}
              className="w-full flex items-center justify-center gap-2 border border-brand/30 text-brand font-bold py-2.5 rounded-xl text-[13px] active:scale-95 transition-all"
            >
              <MessageCircle size={15} /> Chat com o cliente
            </button>
          )}
        </div>
        <ChatReserva bookingId={booking.id} open={chatOpen} onClose={() => setChatOpen(false)} />
      </div>
    </div>
  )
}

// ── Status de um serviço do pedido (na visão da coop) ─────
function myServiceStatus(b) {
  const paid = b.status_commercial === 'paid'
  const o = b.status_operational
  if (o === 'completed')   return { Icon: CheckCircle2, color: 'text-gray-400',    label: 'Concluído' }
  if (o === 'in_progress') return { Icon: Zap,          color: 'text-blue-500',    label: 'Em andamento' }
  if (!paid)               return { Icon: Clock,        color: 'text-amber-500',   label: 'Aguard. pgto.' }
  return { Icon: CheckCircle2, color: 'text-emerald-500', label: 'Pago' }
}

function myGroupSummary(bookings) {
  const total = bookings.reduce((s, b) => s + Number(b.total_amount || 0), 0)
  const anyUnpaid   = bookings.some((b) => b.status_commercial !== 'paid')
  const anyProgress = bookings.some((b) => b.status_operational === 'in_progress')
  let label = 'Pronto para atender', bg = 'bg-emerald-500'
  if (anyUnpaid)        { label = 'Aguardando pagamento'; bg = 'bg-amber-500' }
  else if (anyProgress) { label = 'Em andamento';         bg = 'bg-blue-500'  }
  return { total, label, bg }
}

// ── Card-resumo do pedido (carrinho) — abre o detalhe ao tocar ────
function MyGroupCard({ bookings, onOpen }) {
  const count = bookings.length
  const { total, label, bg } = myGroupSummary(bookings)
  const client = bookings.find((b) => b.users?.full_name)?.users?.full_name || 'Cliente'
  return (
    <div onClick={onOpen} className="bg-white rounded-2xl overflow-hidden shadow-sm border border-brand/20 active:scale-[0.99] transition-transform cursor-pointer">
      <div className="bg-brand/5 px-4 py-2.5 flex items-center justify-between border-b border-brand/10">
        <div className="flex items-center gap-2">
          <Package size={15} className="text-brand shrink-0" />
          <span className="text-[13px] font-bold text-gray-900">Pedido · {count} serviços</span>
        </div>
        <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full text-white ${bg}`}>{label}</span>
      </div>
      <div className="px-4 py-3 space-y-2">
        <p className="text-[11px] text-gray-400">Cliente: <span className="font-semibold text-gray-600">{client}</span></p>
        {bookings.slice(0, 4).map((b) => {
          const st = myServiceStatus(b)
          const isTour = b.service_type === 'tour'
          let d = ''
          if (b.service_date) { try { d = format(new Date(b.service_date + 'T00:00:00'), 'd MMM', { locale: ptBR }) } catch {} }
          return (
            <div key={b.id} className="flex items-center gap-2 text-[12px] text-gray-600">
              <st.Icon size={14} className={`${st.color} shrink-0`} title={st.label} />
              <span className="truncate flex-1">{isTour ? 'Passeio' : 'Transfer'} · {b.booking_code}</span>
              <span className={`text-[10px] font-bold shrink-0 ${st.color}`}>{st.label}</span>
              <span className="text-gray-400 shrink-0 w-12 text-right">{d}</span>
            </div>
          )
        })}
        {count > 4 && <p className="text-[11px] text-gray-400">+{count - 4} serviço(s)</p>}
        <div className="flex items-center justify-between pt-2 border-t border-gray-100">
          <div>
            <p className="text-[10px] text-gray-400 leading-none">Total do pedido</p>
            <p className="text-[16px] font-extrabold text-gray-900 leading-none mt-0.5">{fmt(total)}</p>
          </div>
          <span className="flex items-center gap-1 text-[12px] font-bold text-brand">Ver detalhes <ChevronRight size={16} /></span>
        </div>
      </div>
    </div>
  )
}

// ── Folha com os serviços do pedido (cada um com suas ações) ──────
function MyGroupSheet({ bookings, onClose, onConfirm, onRequestInfo, onStart, onComplete, onDispatch, busyId }) {
  const count = bookings.length
  const { total } = myGroupSummary(bookings)
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-gray-50 w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl max-h-[86vh] flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 bg-white rounded-t-3xl border-b border-gray-100">
          <div className="flex items-center gap-2">
            <Package size={16} className="text-brand" />
            <h3 className="font-bold text-gray-900">Pedido · {count} serviços</h3>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center active:scale-95 transition-transform">
            <X size={15} className="text-gray-500" />
          </button>
        </div>
        <div className="overflow-y-auto px-4 py-4 space-y-3 flex-1">
          {bookings.map((b) => (
            <MyCard key={b.id} booking={b} onConfirm={onConfirm} onRequestInfo={onRequestInfo} onStart={onStart} onComplete={onComplete} onDispatch={onDispatch} busy={busyId === b.id} />
          ))}
        </div>
        <div className="px-5 py-3 bg-white border-t border-gray-100 text-center">
          <span className="text-[12px] text-gray-400">Total do pedido: </span>
          <span className="text-[14px] font-extrabold text-gray-900">{fmt(total)}</span>
        </div>
      </div>
    </div>
  )
}

// ── Card de cotação (rota personalizada) ──────────────────
// Parada do passeio personalizado: a da lista do admin vai pelo nome; a que o
// cliente escreveu ("Outro destino") vem marcada — é ela que pede avaliação.
const nomeDaParada = (s) => (s?.outro ? `${s.name} (outro destino)` : s?.name)
const temOutroDestino = (q) => Array.isArray(q?.stops) && q.stops.some((s) => s?.outro && s?.name)

function TrechosSolicitados({ trechos }) {
  const dataHora = ({ data, hora }) => data.split('-').reverse().join('/') + ' às ' + hora
  return (
    <div aria-label="Dois trechos solicitados" className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-gray-800">
      <p className="font-bold text-amber-900">Ida e volta solicitadas · 2 trechos</p>
      <p><strong>Ida:</strong> {trechos.ida.origem} → {trechos.ida.destino} · {dataHora(trechos.ida)}</p>
      <p><strong>Volta:</strong> {trechos.volta.origem} → {trechos.volta.destino} · {dataHora(trechos.volta)}</p>
      <p className="text-amber-900">A volta é um pedido do cliente, não uma reserva confirmada. O aceite desta cotação gera apenas a reserva da ida.</p>
    </div>
  )
}

function QuoteRequestCard({ quote, onQuote, onFecharWhatsapp, somenteConsulta = false, recusarFila }) {
  const { user } = useAuth(), vendedor = ehVendedor(user)
  const isTour = quote._kind === 'tour'
  const name   = quote.client_name || quote.users?.full_name || quote.user_name || 'Cliente'
  const origin = quote.origin_place_name || quote.origin_description || '—'
  const dest   = quote.destination_place_name || quote.destination_description || '—'
  // Passeio personalizado: o roteiro é origem → paradas (sem destino único).
  const stops  = Array.isArray(quote.stops) ? quote.stops.filter((s) => s?.name).map(nomeDaParada) : []
  const routeText = isTour ? [origin, ...stops].join(' → ') : `${origin} → ${dest}`
  const legLabel = transferLegLabel(quote)
  const trechos = legLabel ? null : trechosSolicitados(quote)
  const notes  = trechos?.notas ?? (quote.special_notes || quote.client_notes)
  const ppl    = quote.people_count || quote.passengers
  const enviadaWhatsapp = quote.proposta_whatsapp
  const isQuoted = quote.status === 'quoted' || !!enviadaWhatsapp

  return (
    <div className={`bg-white rounded-2xl border-2 shadow-sm overflow-hidden ${isQuoted ? 'border-blue-100' : 'border-brand/20'}`}>
      <div className={`px-4 py-2 flex items-center justify-between border-b ${isQuoted ? 'bg-blue-50 border-blue-100' : 'bg-brand/5 border-brand/10'}`}>
        <div className="flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full ${isQuoted ? 'bg-blue-400' : 'bg-brand animate-pulse'}`} />
          <span className={`text-[11px] font-bold uppercase tracking-wide ${isQuoted ? 'text-blue-600' : 'text-brand'}`}>
            {somenteConsulta ? (quote._horario === 'passado' ? 'Horário passado' : 'Horário indisponível') : enviadaWhatsapp ? 'Proposta enviada' : isQuoted ? 'Aguardando cliente' : 'Nova cotação'}
          </span>
        </div>
        <span className="text-[11px] text-gray-400">{timeAgo(quote.created_at)}</span>
      </div>

      <div className="p-4 space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          {quote.da_loja && <span className="rounded-full bg-gray-900 px-2 py-0.5 text-[11px] font-bold text-white">{vendedor ? `Da loja da ${casa(user)}` : 'Da sua loja'}</span>}
          {legLabel && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-sky-800">{legLabel}</span>}
          {isTour ? (
            <>
              <span className="bg-emerald-100 text-emerald-700 text-[11px] font-bold px-2 py-0.5 rounded-full">Passeio</span>
              {/* Etiqueta do passeio da vitrine (sob cotação): diz QUAL passeio
                  o cliente escolheu — o roteiro abaixo pode ter sido ajustado. */}
              {quote.tour_name ? (
                <span className="bg-sky-100 text-sky-700 text-[11px] font-bold px-2 py-0.5 rounded-full max-w-full">Passeio: {quote.tour_name}</span>
              ) : (
                <span className="bg-gray-100 text-gray-600 text-[11px] font-semibold px-2 py-0.5 rounded-full">Passeio personalizado</span>
              )}
              {temOutroDestino(quote) && (
                <span className="bg-amber-100 text-amber-700 text-[11px] font-bold px-2 py-0.5 rounded-full">Destino fora da lista</span>
              )}
              {quote.vehicle_type && (
                // Pode vir longo ("2× Buggy + 1× Quadriciclo"): quebra linha em vez de estourar o card.
                <span className="bg-gray-100 text-gray-600 text-[11px] font-semibold px-2 py-0.5 rounded-lg flex items-center gap-1 max-w-full">
                  <Car size={11} className="shrink-0" /> <span className="min-w-0">{quote.vehicle_type}</span>
                </span>
              )}
            </>
          ) : (
            <>
              <span className="bg-brand/10 text-brand text-[11px] font-bold px-2 py-0.5 rounded-full">Transfer</span>
              {quote.route_label ? (
                <span className="bg-sky-100 text-sky-700 text-[11px] font-bold px-2 py-0.5 rounded-full max-w-full">Rota da vitrine (sob cotação)</span>
              ) : (
                <span className="bg-gray-100 text-gray-600 text-[11px] font-semibold px-2 py-0.5 rounded-full">Translado personalizado</span>
              )}
            </>
          )}
        </div>

        <div className="bg-gray-50 rounded-xl px-3 py-2">
          <p className="text-[11px] text-gray-400">Cliente</p>
          <p className="text-[14px] font-bold text-gray-900">{name}</p>
          {quote.customer_locked && <p className="mt-1 text-[11px] text-gray-500">Contato protegido até o pagamento confirmado. Responda pela Turiva.</p>}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-start gap-2 text-[13px] text-gray-700">
            <MapPin size={13} className="text-gray-400 shrink-0 mt-0.5" />
            <span>{routeText}</span>
          </div>
          <div className="flex items-center gap-4 text-[13px] text-gray-700">
            <span className="flex items-center gap-1.5">
              <CalendarCheck size={13} className="text-gray-400" />
              {quandoBR(quote.service_date, quote.service_time)}
            </span>
            <span className="flex items-center gap-1.5">
              <Users size={13} className="text-gray-400" />
              {pessoas(ppl)}
            </span>
          </div>
        </div>

        {trechos && <TrechosSolicitados trechos={trechos} />}

        {notes && (
          <p className="whitespace-pre-line break-words text-[12px] text-gray-500 italic bg-gray-50 rounded-lg px-3 py-2">“{notes}”</p>
        )}

        <div className="pt-1 border-t border-gray-100">
          {isQuoted ? (
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] text-gray-400">Valor enviado</p>
                <p className="text-[18px] font-extrabold text-blue-600">{fmt(enviadaWhatsapp ? enviadaWhatsapp.total_centavos / 100 : quote.quoted_price)}</p>
              </div>
              {!enviadaWhatsapp && quote.expires_at && (
                <div className="text-right text-[11px] text-gray-400">
                  <p>Expira</p>
                  <p>{fmtQuoteDate(quote.expires_at)}</p>
                </div>
              )}
            </div>
          ) : !somenteConsulta && onQuote ? (<>
            <FaixaDaFila fila={quote.fila} className="mb-2 mt-1" />
            <button
              onClick={() => onQuote(quote)}
              className="w-full flex items-center justify-center gap-2 bg-brand text-white font-bold py-3 rounded-xl text-[14px] active:scale-95 transition-all shadow-md shadow-brand/30"
            >
              <DollarSign size={16} /> {isTour ? 'Enviar valor do passeio' : 'Enviar valor da corrida'}
            </button>
            <div className="mt-2"><PassarAVez fila={quote.fila} recusar={recusarFila} /></div></>
          ) : null}
          {/* Negociado no WhatsApp oficial: registra valor cobrado/pago e
              passageiros; vira reserva paga e vai para o Despacho, sem o
              cliente precisar aceitar no app. */}
          {!somenteConsulta && onFecharWhatsapp && (
            <button
              onClick={() => onFecharWhatsapp(quote)}
              className="mt-2 w-full flex items-center justify-center gap-2 border-2 border-[#25D366] text-[#128C7E] bg-[#25D366]/5 font-bold py-2.5 rounded-xl text-[13px] active:scale-95 transition-all"
            >
              <MessageCircle size={15} /> Fechar pelo WhatsApp
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function QuoteRequestRows({ quotes, onQuote, onQuoteGroup, onFecharWhatsapp, somenteConsulta = false, recusarFila }) {
  return operatorQuoteRows(quotes).map((row) => row.groupId ? (
    <section key={row.key} aria-label="Pedido de transfer de ida e volta" className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/50 p-3">
      <div className="space-y-1">
        <p className="text-sm font-bold text-sky-900">Transfer de ida e volta · mesmo pedido</p>
        <p className="text-xs text-sky-800">Cada trecho tem sua própria cotação, aceite e pagamento.</p>
        {completeTransferGroup(row) && row.quotes.every(q => q.proposta_whatsapp?.total_centavos != null || q.quoted_price != null) && <p className="text-sm font-bold text-sky-900">Total dos dois serviços: {fmt(row.quotes.reduce((s,q)=>s+(q.proposta_whatsapp ? q.proposta_whatsapp.total_centavos/100 : Number(q.quoted_price)),0))}</p>}
        {row.quotes.length === 1 && <p className="text-xs text-gray-600">Só um trecho está visível nesta lista.</p>}
      </div>
      {completeTransferGroup(row) && row.quotes.every(q => q.status === 'pending_quote' && !q.proposta_whatsapp && q._horario === 'futuro') && !somenteConsulta && onQuoteGroup ? <>
        {row.quotes.map(q => <div key={q.id} className="rounded-xl bg-white p-3 text-sm">
          <p className="font-bold text-gray-900">{transferLegLabel(q)} · {q.origin_place_name} → {q.destination_place_name}</p>
          <p className="text-gray-600">{quandoBR(q.service_date, q.service_time)} · {pessoas(q.people_count)}</p>
          {q.special_notes && <p className="mt-1 whitespace-pre-line text-xs text-gray-500">{q.special_notes}</p>}
        </div>)}
        <FaixaDaFila fila={filaDoPedido(row.quotes)} className="!bg-white" />
        <button type="button" onClick={() => onQuoteGroup(row)} className="w-full rounded-xl bg-brand px-3 py-3 text-sm font-bold text-white">Definir os dois valores</button>
        <PassarAVez fila={row.quotes.find((q) => q.fila?.minha)?.fila} recusar={recusarFila} />
      </> : row.quotes.map((q) => <QuoteRequestCard key={q.id} quote={q} recusarFila={recusarFila} onQuote={onQuote} onFecharWhatsapp={onFecharWhatsapp} somenteConsulta={somenteConsulta} />)}
    </section>
  ) : (
    <QuoteRequestCard key={row.key} quote={row.quotes[0]} recusarFila={recusarFila} onQuote={onQuote} onFecharWhatsapp={onFecharWhatsapp} somenteConsulta={somenteConsulta} />
  ))
}

function GroupQuoteModal({ row, isAdmin, onClose, onDone }) {
  const [ida, setIda] = useState('')
  const [volta, setVolta] = useState('')
  const [taxa, setTaxa] = useState('')
  const [notes, setNotes] = useState('')
  const [manual, setManual] = useState(false)
  const [busy, setBusy] = useState(false)
  const [erro, setErro] = useState('')
  const quotes = row.quotes
  const valores = { ida: valorPropostaCentavos(ida), volta: valorPropostaCentavos(volta) }
  const bps = percentualReservaBps(taxa)
  const texto = montarPropostaGrupoWhatsapp(quotes, valores, isAdmin ? bps : null, notes)
  const contato = useQuery({
    queryKey: ['contato-proposta-grupo', row.groupId], queryFn: () => api.contatoPropostaWhatsapp('transfer', quotes[0].id),
    enabled: isAdmin, staleTime: 0, gcTime: 0, retry: false,
  })
  const link = isAdmin && contato.data?.estado === 'contato_verificado' && !contato.isFetching
    ? abrirPropostaWhatsappUrl(contato.data.numero, texto) : null
  async function salvar(e) {
    e.preventDefault()
    if (!texto || busy) return
    setBusy(true); setErro('')
    try {
      await api.setQuoteGroupPrice(row.groupId, {
        ida_centavos: valores.ida, volta_centavos: valores.volta, quote_notes: notes || null,
        ...(manual && isAdmin ? { entrega_whatsapp_manual: true, taxa_bps: bps, envio_confirmado: true } : {}),
      })
      onDone(manual && isAdmin)
    } catch (e) { setErro(e.message || 'Não foi possível salvar os dois valores.') }
    finally { setBusy(false) }
  }
  return <Modal open onClose={busy ? () => {} : onClose} title="Cotação · ida e volta" size="sm">
    <form onSubmit={salvar} className="space-y-4">
      {quotes.map(q => <div key={q.id} className="space-y-2 rounded-xl border border-gray-200 p-3">
        <p className="text-sm font-bold">{transferLegLabel(q)} · {q.origin_place_name} → {q.destination_place_name}</p>
        <p className="text-xs text-gray-600">{quandoBR(q.service_date,q.service_time)} · {pessoas(q.people_count)}</p>
        <InputDinheiro label={'Valor da ' + q.group_leg} required value={q.group_leg === 'ida' ? ida : volta} onChange={q.group_leg === 'ida' ? setIda : setVolta} />
      </div>)}
      <p className="rounded-xl bg-orange-50 p-3 text-sm font-bold text-brand">Total dos dois serviços: {fmt((Number(valores.ida || 0) + Number(valores.volta || 0))/100)}</p>
      {quotes.some(q=>q.customer_locked) && <p className="rounded-xl bg-blue-50 p-3 text-sm text-blue-800">A Turiva envia os dois valores ao cliente pelo WhatsApp, com link para aceitar e pagar. O contato fica protegido até a confirmação do pagamento.</p>}
      <Textarea label="Observações para o cliente" rows={2} value={notes} onChange={e=>setNotes(e.target.value)} />
      {isAdmin && <div className="space-y-3 rounded-xl border p-3">
        <Input label="Taxa de Reserva (%) para proposta pelo WhatsApp" value={taxa} onChange={e=>setTaxa(e.target.value)} placeholder="Ex.: 15" />
        {texto && <div className="space-y-2">
          <pre className="whitespace-pre-wrap break-words rounded-lg bg-gray-50 p-2 text-xs">{texto}</pre>
          <button type="button" className="text-sm font-bold text-emerald-700" onClick={async()=>{try{await navigator.clipboard.writeText(texto);setErro('Proposta copiada. Revise antes de enviar.')}catch{setErro('Copie o texto da prévia.')}}}>Copiar proposta completa</button>
          {link && <a href={link} target="_blank" rel="noopener noreferrer" className="block text-sm font-bold text-emerald-700">Abrir WhatsApp do cliente</a>}
        </div>}
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={manual} onChange={e=>setManual(e.target.checked)}/>Já enviei a proposta agrupada pelo WhatsApp. Registrar sem reenviar.</label>
        <p className="text-xs text-gray-500">O percentual só se aplica à proposta manual. A baixa e o despacho continuam por trecho.</p>
      </div>}
      {erro && <p role="status" className="text-sm text-gray-700">{erro}</p>}
      <button disabled={!texto || busy} className="w-full rounded-xl bg-brand py-3 font-bold text-white disabled:opacity-50">{busy ? 'Salvando…' : manual && isAdmin ? 'Registrar proposta enviada' : 'Enviar os dois valores ao cliente'}</button>
    </form>
  </Modal>
}

// ── Página principal ──────────────────────────────────────
// `soNovas`: quando embutido na aba "Novas" do painel Operações, mostra APENAS
// as solicitações disponíveis + cotações (sem "Minhas corridas", sem cabeçalho
// nem abas próprias — o cockpit já tem tudo isso). As "minhas" viraram o
// pipeline do próprio Operações (Aguardando/Em andamento/…).
const valorPrevia=centavos=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(centavos/100)
export function PreviaOrdemPixPrivado({id,adminId,semAvisoIndisponivel=false}){
  const q=useQuery({queryKey:['previa-ordem-pix-privado',adminId,id],queryFn:()=>api.previaOrdemPixPrivado(id),retry:false,gcTime:0,staleTime:0})
  const despacho=useQuery({queryKey:['previa-despacho-pix-privado',adminId,id],queryFn:()=>api.previaDespachoPixPrivado(id),enabled:false,retry:false,gcTime:0})
  if(q.isPending)return <p role="status" className="p-3">Conferindo a ordem de teste…</p>
  const dados=q.data?.resumo
  if(q.isError||dados?.tipo!=='previa_ordem_servico')return semAvisoIndisponivel?null:<p role="status" className="p-3">Prévia de ordem indisponível.</p>
  return <section className="mb-4 space-y-3 rounded-xl border bg-white p-4" aria-label="Prévia da ordem de serviço">
    <h2 className="font-bold">Prévia da ordem de serviço</h2>
    <p>Teste privado. Não autoriza cobrança, embarque nem despacho.</p>
    <dl className="space-y-2">
      <div><dt>Total simulado</dt><dd>{valorPrevia(dados.totalCentavos)}</dd></div>
      <div><dt>Sinal online ao Turiva</dt><dd>{valorPrevia(dados.sinal.centavos)} · {dados.sinal.estado==='confirmado'?'Confirmado':'Não confirmado'}</dd></div>
      <div><dt>Saldo direto ao executador no embarque</dt><dd>{valorPrevia(dados.saldo.centavos)} · Demonstrativo, não cobrar</dd></div>
    </dl>
    <button type="button" className="rounded border px-4 py-2" disabled={despacho.isFetching} onClick={()=>despacho.refetch()}>Conferir prontidão do despacho</button>
    {despacho.isError && <p role="status">A verificação está indisponível.</p>}
    {!despacho.isError && despacho.data?.estado==='sinal_nao_confirmado' && <p role="status">Não apto: falta confirmar o sinal.</p>}
    {!despacho.isError && despacho.data?.estado==='agenda_sem_garantia' && <p role="status">Não apto: falta garantir motorista e veículo na agenda.</p>}
    {!despacho.isError && despacho.data?.estado==='apto_para_simular' && <p role="status">Sinal e agenda conferidos. Nenhum despacho foi realizado.</p>}
  </section>
}
export default function Reservas({ soNovas = false, cotacaoDoLink = null, onFecharDoLink }) {
  const { user }    = useAuth()
  const navigate    = useNavigate()
  const isElevated  = user?.user_type === 'admin'
  // Aba inicial pode vir da navegação (?tab=mine) — é assim que o pop-up de
  // nova solicitação, depois de Aceitar, cai direto em "Minhas corridas".
  const [searchParams, setSearchParams] = useSearchParams()
  const abaValida = ['pending', 'cotacoes', 'mine']
  const [tab, setTab] = useState(() => {
    if (soNovas) return 'pending'
    const t = searchParams.get('tab')
    return abaValida.includes(t) ? t : 'pending'
  })

  // Honra o ?tab= a CADA mudança — não só na montagem. Isso é o que faz o
  // pop-up de nova solicitação levar para "Minhas" mesmo quando o operador JÁ
  // está nesta tela (navegar para /reservas?tab=mine não remonta o componente,
  // então o useState inicial sozinho não trocaria a aba). Depois de aplicar,
  // limpa o ?tab da URL para não "grudar" num reload ou ao voltar no histórico.
  useEffect(() => {
    if (soNovas) return
    const t = searchParams.get('tab')
    if (!t) return
    if (abaValida.includes(t)) setTab(t)
    const p = new URLSearchParams(searchParams)
    p.delete('tab')
    setSearchParams(p, { replace: true })
  }, [searchParams]) // eslint-disable-line react-hooks/exhaustive-deps
  const [toast,      setToast]     = useState(null)
  const [accepting,  setAccepting] = useState(null)
  const [acceptingCombo, setAcceptingCombo] = useState(null)
  const [confirming, setConfirming]= useState(null)
  // Corrida esperando a confirmação de quem executou, antes de concluir (081).
  const [concluindo, setConcluindo] = useState(null)
  const [myGroupGid, setMyGroupGid]= useState(null) // pedido (grupo) aberto em "Minhas corridas"
  const [quoteModal, setQuoteModal]= useState(null)
  const [quoteGroupModal, setQuoteGroupModal] = useState(null)
  const [price,      setPrice]     = useState('')
  const [notes,      setNotes]     = useState('')
  const [propostaManual, setPropostaManual] = useState(false)
  const [fecharZap, setFecharZap] = useState(null) // cotação sendo fechada pelo WhatsApp
  const queryClient = useQueryClient()
  const recusarFila = useRecusar({ onFeito: (message) => setToast({ message, type: 'success' }), onErro: (message) => setToast({ message, type: 'error' }) })

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey:        ['operator-bookings'],
    queryFn:         () => api.getOperatorBookings(),
    refetchInterval: 6000,
    staleTime:       3000,
  })

  // Quem este operador já mandou a campo, para preencher a confirmação de
  // executor sem redigitar chave PIX. Falha vira lista vazia — nunca atrapalha.
  const { data: executoresData } = useQuery({
    queryKey:  ['executores'],
    queryFn:   () => api.getExecutores(),
    staleTime: 5 * 60_000,
    retry:     false,
  })
  const executores = Array.isArray(executoresData) ? executoresData : []

  // Cotações de rota personalizada (mesma tela das corridas) —
  // a view v_quotes_dashboard já traz todas as cotações ativas (não pagas/canceladas)
  const { data: pendingQuotesRaw } = useQuery({
    queryKey:        ['quotes-pending'],
    queryFn:         () => api.getPendingQuotes(),
    refetchInterval: 20000,
  })
  const { data: quotesHistoryRaw } = useQuery({
    queryKey: ['quotes-history'],
    queryFn:  () => api.getQuotesHistory(),
  })
  // Cotações de PASSEIO personalizado — a view v_tour_quotes_dashboard já traz
  // pendentes (pending_quote) E as já cotadas (quoted) num só endpoint.
  const { data: tourQuotesRaw } = useQuery({
    queryKey:        ['tour-quotes-pending'],
    queryFn:         () => api.getPendingTourQuotes(),
    refetchInterval: 20000,
  })

  const pending = data?.pending || []
  const mine    = data?.mine    || []

  // Reserva que já foi para o Despacho sai desta tela. O trabalho dela continua
  // lá — veículo, motorista, iniciar e concluir — e vê-la nos dois lugares, com
  // ações diferentes em cada um, era a confusão que esta lista causava.
  // A concluída volta a aparecer aqui, como histórico: o Despacho só mostra o
  // que ainda está em aberto.
  // Só some daqui o que está PAGO **e** já está no Despacho. Como o filtro é
  // gatilhado por `paid`, incluir 'assigned' é seguro: a reserva aceita que
  // AINDA aguarda pagamento (assigned + não paga) continua aparecendo aqui; a
  // paga vai direto para a aba Despacho. (No backend, pagar já promove para
  // 'awaiting_dispatch'; manter 'assigned' aqui cobre reservas pagas antigas.)
  const NO_DESPACHO = ['assigned', 'awaiting_dispatch', 'confirmed', 'en_route', 'in_progress']
  const mineAtivas = mine.filter(
    (b) => !(b.status_commercial === 'paid' && NO_DESPACHO.includes(b.status_operational)),
  )
  // A view /quotes/pending traz TODAS as cotações não-pagas (pending, quoted,
  // accepted...). Aqui mantemos só as que o operador ainda precisa cotar —
  // senão as já respondidas/aceitas reaparecem com o botão (duplicando e dando
  // erro "já respondida"). As 'quoted' vêm da seção de histórico abaixo.
  // Translados (rota personalizada) + passeios personalizados entram juntos na
  // mesma lista de cotações — cada item marcado com _kind para o card/modal
  // saberem como mostrar o roteiro e qual API chamar ao precificar.
  const tourQuotesArr = (Array.isArray(tourQuotesRaw) ? tourQuotesRaw : (tourQuotesRaw?.data || []))
    .map((q) => ({ ...q, _kind: 'tour' }))
  const todosPendentes = [
    ...(Array.isArray(pendingQuotesRaw) ? pendingQuotesRaw : (pendingQuotesRaw?.data || []))
      .filter((q) => q.status === 'pending_quote')
      .map((q) => ({ ...q, _kind: 'transfer' })),
    ...tourQuotesArr.filter((q) => q.status === 'pending_quote'),
  ]
  const todosCotados  = [
    ...(Array.isArray(quotesHistoryRaw) ? quotesHistoryRaw : (quotesHistoryRaw?.data || []))
      .filter((q) => q.status === 'quoted')
      .map((q) => ({ ...q, _kind: 'transfer' })),
    ...tourQuotesArr.filter((q) => q.status === 'quoted'),
  ]

  const agoraCotacoes = useAgoraCotacoes()
  const classificarHorario = q => ({ ...q, _horario: horarioCotacao(q, agoraCotacoes) })
  const pendentesPorHorario = todosPendentes.map(classificarHorario)
  const cotadosPorHorario = todosCotados.map(classificarHorario)
  const pendingQuotes = pendentesPorHorario.filter(q => q._horario === 'futuro' && !q.proposta_whatsapp)
  const quotedQuotes = cotadosPorHorario.filter(q => q._horario === 'futuro' && !q.proposta_whatsapp)
  const transferDoPainel = (Array.isArray(pendingQuotesRaw) ? pendingQuotesRaw : pendingQuotesRaw?.data || [])
  const transferEnviadas = [...new Map([...transferDoPainel, ...todosCotados.filter(q => q._kind === 'transfer')]
    .filter(q => q.proposta_whatsapp && ['pending_quote', 'quoted'].includes(q.status)).map(q => [q.id, { ...q, _kind: 'transfer' }])).values()]
  const propostasEnviadas = [
    ...transferEnviadas,
    ...tourQuotesArr.filter(q => q.proposta_whatsapp && ['pending_quote', 'quoted'].includes(q.status)),
  ].map(classificarHorario).filter(q => q._horario === 'futuro')
  const idsPropostas = new Set(propostasEnviadas.map(q => q.id))
  const cotadasNoApp = quotedQuotes.filter(q => !idsPropostas.has(q.id))
  const secaoPropostasEnviadas = isElevated && propostasEnviadas.length > 0 && (
    <section className="space-y-3" aria-label="Propostas enviadas">
      <h3 className="text-sm font-bold text-blue-800">Propostas enviadas ({operatorQuoteRows(propostasEnviadas).length})</h3>
      <QuoteRequestRows quotes={propostasEnviadas} onFecharWhatsapp={isElevated ? setFecharZap : undefined} />
    </section>
  )
  const foraDaFila = [...pendentesPorHorario, ...cotadosPorHorario].filter(q => q._horario !== 'futuro')

  const setQuoteMut = useMutation({
    // Passeio personalizado usa /tour-quotes; translado usa /transfers/quotes.
    mutationFn: ({ id, quoted_price, quote_notes, kind, manual }) =>
      (kind === 'tour' ? api.setTourQuotePrice : api.setQuotePrice)(id, {
        quoted_price: Number(quoted_price), quote_notes,
        ...(manual ? { entrega_whatsapp_manual: true } : {}),
      }),
    onSuccess: (_data, { manual }) => {
      queryClient.invalidateQueries({ queryKey: ['quotes-pending'] })
      queryClient.invalidateQueries({ queryKey: ['tour-quotes-pending'] })
      setQuoteModal(null); setPrice(''); setNotes('')
      setToast({ message: manual ? 'Proposta registrada, sem reenviar ao cliente.' : 'Cotação enviada ao cliente!', type: 'success' })
    },
    onError: (err) => setToast({ message: err.message || 'Erro ao enviar cotação', type: 'error' }),
  })

  const trechoCotacaoAberta = transferLegLabel(quoteModal)
  const trechosCotacaoAberta = trechoCotacaoAberta ? null : trechosSolicitados(quoteModal)

  function openQuoteModal(quote) { setQuoteModal(quote); setPrice(''); setNotes(''); setPropostaManual(false) }

  // Link do WhatsApp: abre direto o valor da cotação pedida, uma vez.
  const [abertaDoLink, setAbertaDoLink] = useState(null)
  const linhaDoLink = cotacaoDoLink && abertaDoLink !== cotacaoDoLink ? operatorQuoteRows(pendingQuotes).find((r) => r.quotes.some((q) => q.id === cotacaoDoLink)) : null
  useEffect(() => {
    if (!linhaDoLink) return
    setAbertaDoLink(cotacaoDoLink)
    if (completeTransferGroup(linhaDoLink)) setQuoteGroupModal(linhaDoLink)
    else openQuoteModal(linhaDoLink.quotes.find((q) => q.id === cotacaoDoLink))
  }, [!!linhaDoLink, cotacaoDoLink]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (cotacaoDoLink && abertaDoLink === cotacaoDoLink && !quoteModal && !quoteGroupModal) onFecharDoLink?.()
  }, [cotacaoDoLink, abertaDoLink, quoteModal, quoteGroupModal]) // eslint-disable-line react-hooks/exhaustive-deps

  function submitQuote(e) {
    e.preventDefault()
    if (!Number.isFinite(Number(price)) || Number(price) <= 0) return
    setQuoteMut.mutate({ id: quoteModal.id, quoted_price: price, quote_notes: notes, kind: quoteModal._kind, manual: isElevated && propostaManual })
  }

  async function copiarPropostaWhatsApp() {
    if (!isElevated || !quoteModal || !Number.isFinite(Number(price)) || Number(price) <= 0) return
    const q = quoteModal
    const tipo = q._kind === 'tour' ? 'Passeio' : 'Translado'
    const trecho = q._kind === 'tour' ? (q.tour_name || q.origin_place_name) : [q.origin_place_name, q.destination_place_name].filter(Boolean).join(' → ')
    const agendamento = [String(q.service_date || '').split('-').reverse().join('/'), q.service_time?.slice(0, 5)].filter(Boolean).join(' às ')
    const mensagem = [
      `Olá! Aqui é da Turiva Brasil. Segue sua proposta de ${tipo.toLowerCase()}.`,
      trecho,
      agendamento,
      trechosCotacaoAberta ? `Valor da ida: ${fmt(price)}. A volta solicitada precisa de confirmação separada.` : `Valor da proposta: ${fmt(price)}.`,
      notes.trim(),
      'Se estiver de acordo, me avise por aqui para seguirmos com a reserva.',
    ].filter(Boolean).join('\n')
    try {
      await navigator.clipboard.writeText(mensagem)
      setToast({ message: 'Proposta copiada. Abra o WhatsApp para revisar e enviar.', type: 'success' })
    } catch {
      setToast({ message: 'Não foi possível copiar a proposta neste navegador.', type: 'error' })
    }
  }

  async function handleAccept(item) {
    if (accepting || !podeAceitar(item.fila)) return
    const isLeg = item.kind === 'leg'
    const id    = isLeg ? item.leg_id : item.id
    setAccepting(id)
    try {
      const r = await (isLeg ? api.acceptLeg(id) : api.acceptBooking(id))
      queryClient.invalidateQueries({ queryKey: ['operator-bookings'] })
      if (soNovas) queryClient.invalidateQueries({ queryKey: ['operational'] })
      setToast({ message: r?.aluguel ? 'Aluguel aceito! Ele está na aba Aluguel, esperando o cliente pagar o sinal.' : textoAceite(r, 'Reserva aceita! Aguardando o cliente pagar.'), type: 'success' })
      if (!soNovas) setTab('mine')
    } catch (err) {
      if (err.message?.includes('já foi aceita')) {
        queryClient.invalidateQueries({ queryKey: ['operator-bookings'] })
        setToast({ message: 'Alguém aceitou essa corrida antes de você', type: 'error' })
      } else {
        setToast({ message: err.message || 'Erro ao aceitar corrida', type: 'error' })
      }
    } finally {
      setAccepting(null)
    }
  }

  async function handleRecusar(item) {
    if (accepting || acceptingCombo) return
    setAccepting(item.id)
    try {
      await api.recusarPedidoLoja(item.id)
      setToast({ message: 'Pedido recusado. O cliente foi avisado e nada foi cobrado.', type: 'success' })
    } catch (err) {
      setToast({ message: err.message || 'Não foi possível recusar o pedido', type: 'error' })
    } finally {
      queryClient.invalidateQueries({ queryKey: ['operator-bookings'] })
      setAccepting(null)
    }
  }

  // Aceita o PEDIDO inteiro do carrinho de uma vez (atômico, tudo-ou-nada): uma
  // única chamada atribui todos os serviços do grupo a esta coop. Sem aceite
  // parcial — o pedido é uma solicitação só, e a coop executa tudo.
  async function handleAcceptCombo(items) {
    if (accepting || acceptingCombo) return
    const gid = items[0]?.order_group_id
    if (!gid || !podeAceitar(filaDoPedido(items))) return
    setAcceptingCombo(gid)
    try {
      const r = await api.acceptGroup(gid)
      queryClient.invalidateQueries({ queryKey: ['operator-bookings'] })
      if (soNovas) queryClient.invalidateQueries({ queryKey: ['operational'] })
      setToast({
        message: textoAceite(r, `Pedido aceito (${r?.accepted_count ?? items.length} serviços)! Aguardando o cliente pagar tudo.`),
        type: 'success',
      })
      if (!soNovas) setTab('mine')
    } catch (err) {
      queryClient.invalidateQueries({ queryKey: ['operator-bookings'] })
      setToast({ message: err.message || 'Não foi possível aceitar o pedido', type: 'error' })
    } finally {
      setAcceptingCombo(null)
    }
  }

  // Agrupa as solicitações disponíveis por pedido (order_group_id): 2+ itens do
  // mesmo pedido viram um combo; o resto fica avulso.
  const pendingGroups = (() => {
    const groups = new Map()
    const singles = []
    for (const it of pending) {
      if (it.order_group_id) {
        if (!groups.has(it.order_group_id)) groups.set(it.order_group_id, [])
        groups.get(it.order_group_id).push(it)
      } else singles.push(it)
    }
    const out = []
    for (const [gid, items] of groups.entries()) {
      if (items.length >= 2) out.push({ type: 'combo', gid, items })
      else out.push({ type: 'single', item: items[0] })
    }
    for (const it of singles) out.push({ type: 'single', item: it })
    return out
  })()

  // "Minhas corridas": reservas do mesmo pedido (order_group_id) viram UM
  // card-resumo; ao tocar, abre a folha com cada serviço e suas ações. Pedido
  // de 1 serviço cai como card normal.
  const mineItems = (() => {
    const groups = new Map()
    const singles = []
    for (const b of mineAtivas) {
      if (b.order_group_id) {
        if (!groups.has(b.order_group_id)) groups.set(b.order_group_id, [])
        groups.get(b.order_group_id).push(b)
      } else singles.push(b)
    }
    const out = []
    for (const [gid, arr] of groups.entries()) {
      if (arr.length >= 2) out.push({ type: 'group', gid, bookings: arr })
      else out.push({ type: 'single', booking: arr[0] })
    }
    for (const b of singles) out.push({ type: 'single', booking: b })

    // Ordena por DATA DE SOLICITAÇÃO (created_at), mais recente primeiro. Antes
    // a ordem era a de inserção (grupos, depois avulsas) — sem relação com
    // quando o cliente pediu. Um pedido agrupado usa a data mais recente entre
    // os seus serviços.
    const solicitadoEm = (it) => {
      const bs = it.type === 'group' ? it.bookings : [it.booking]
      return Math.max(...bs.map((b) => new Date(b?.created_at || 0).getTime()))
    }
    out.sort((a, b) => solicitadoEm(b) - solicitadoEm(a))
    return out
  })()

  // Serviços do pedido aberto — derivados do `mine` vivo, para a folha
  // refletir a mudança de status na hora (aceitar/iniciar/concluir).
  const openGroupBookings = myGroupGid ? mineAtivas.filter((b) => b.order_group_id === myGroupGid) : []

  // Item 8: abre o WhatsApp para PEDIR informações ao cliente (não confirma nem
  // muda status). O despacho/confirmação de dados acontece na tela de Despacho.
  function handleRequestInfo(booking) {
    const phone = booking.users?.phone
    if (!phone) { setToast({ message: 'Cliente sem WhatsApp cadastrado.', type: 'error' }); return }
    const d = phone.replace(/\D/g, '')
    const intl = d.length <= 11 ? `55${d}` : d
    window.open(`https://wa.me/${intl}?text=${buildRequestInfoMsg(booking, assinaturaZap(user))}`, '_blank')
  }

  async function handleConfirm(booking) {
    if (confirming) return
    setConfirming(booking.id)
    try {
      // 1. Muda status para aguardar despacho
      await api.confirmBooking(booking.id)
      queryClient.invalidateQueries({ queryKey: ['operator-bookings'] })

      // 2. Abre WhatsApp com os dados da reserva (se cliente tem telefone)
      const phone = booking.users?.phone
      if (phone) {
        const d = phone.replace(/\D/g, '')
        const intl = d.length <= 11 ? `55${d}` : d
        window.open(`https://wa.me/${intl}?text=${buildConfirmMsg(booking, assinaturaZap(user))}`, '_blank')
      }

      setToast({ message: 'Reserva enviada para despacho! WhatsApp aberto.', type: 'success' })
    } catch (err) {
      setToast({ message: err.message || 'Erro ao confirmar', type: 'error' })
    } finally {
      setConfirming(null)
    }
  }

  // Despacho: marca a reserva como enviada ao despacho e abre a tela. É essa
  // marcação que a faz sumir daqui — sem ela, o botão só trocava de tela e a
  // corrida continuava nas duas listas.
  async function handleDispatch(booking) {
    try {
      // Marca como despachada sempre que ainda NÃO estiver num estado de despacho.
      // Ao aceitar+pagar a reserva fica 'assigned' (não 'new'), então o guard
      // antigo (=== 'new') nunca disparava e a corrida continuava aqui mesmo
      // depois de ir ao Despacho. `confirmBooking` leva qualquer reserva paga
      // para 'awaiting_dispatch', que é o que a remove desta lista.
      const jaDespachada = ['awaiting_dispatch', 'confirmed', 'en_route', 'in_progress', 'completed']
        .includes(booking?.status_operational)
      if (!jaDespachada) {
        await api.confirmBooking(booking.id)
        queryClient.invalidateQueries({ queryKey: ['operator-bookings'] })
      }
    } catch (err) {
      // Falha aqui não pode impedir de abrir o Despacho: a reserva aparece lá
      // de qualquer forma por estar paga, e o operador segue o trabalho.
      setToast({ message: err.message || 'Não foi possível marcar como despachada', type: 'error' })
    }
    // Leva a reserva junto: o botão diz "Despacho" DESTA corrida, e largar o
    // operador numa lista para procurar de novo parece que o clique não fez nada.
    navigate('/despacho', { state: { bookingId: booking?.id } })
  }

  async function handleStart(booking) {
    if (confirming) return
    setConfirming(booking.id)
    try {
      await api.startBooking(booking.id)
      queryClient.invalidateQueries({ queryKey: ['operator-bookings'] })
      setToast({ message: 'Corrida iniciada!', type: 'success' })
    } catch (err) {
      setToast({ message: err.message || 'Erro ao iniciar corrida', type: 'error' })
    } finally {
      setConfirming(null)
    }
  }

  // Concluir abre a confirmação de quem executou (081): é o dado que a tela de
  // repasses do admin usa para saber a quem pagar.
  function handleComplete(booking) {
    if (confirming) return
    setConcluindo(booking)
  }

  async function confirmarConclusao(executor) {
    const booking = concluindo
    if (!booking || confirming) return
    setConfirming(booking.id)
    try {
      await api.completeBooking(booking.id, executor)
      queryClient.invalidateQueries({ queryKey: ['operator-bookings'] })
      queryClient.invalidateQueries({ queryKey: ['executores'] })
      setConcluindo(null)
      setToast({ message: 'Corrida concluída! 🎉', type: 'success' })
    } catch (err) {
      setToast({ message: err.message || 'Erro ao concluir corrida', type: 'error' })
    } finally {
      setConfirming(null)
    }
  }

  return (
    <div className={soNovas ? '' : 'p-4 sm:p-6 max-w-2xl mx-auto'}>
      {/* Header — some quando embutido no cockpit (Operações já tem o seu). */}
      {!soNovas && (
      <div className="flex items-center justify-between mb-5">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Solicitações</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            {pending.length === 0 && pendingQuotes.length === 0
              ? 'Nenhuma solicitação no momento'
              : [
                  pending.length > 0 ? `${pending.length} corrida${pending.length > 1 ? 's' : ''} disponível${pending.length > 1 ? 'is' : ''}` : null,
                  pendingQuotes.length > 0 ? `${operatorQuoteRows(pendingQuotes).length} cotaç${operatorQuoteRows(pendingQuotes).length > 1 ? 'ões' : 'ão'} a responder` : null,
                ].filter(Boolean).join(' · ')}
          </p>
        </div>
        <button
          onClick={() => {
            refetch()
            queryClient.invalidateQueries({ queryKey: ['quotes-pending'] })
          }}
          disabled={isFetching}
          className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 hover:bg-gray-200 transition-colors active:scale-95"
        >
          <RefreshCw size={16} className={isFetching ? 'animate-spin' : ''} />
        </button>
      </div>
      )}

      {/* Faixa modo administrador — visível só quando o usuário logado é admin */}
      {!soNovas && isElevated && (
        <div
          role="status"
          className="flex items-start gap-2.5 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3 mb-5"
        >
          <ShieldAlert size={16} className="text-amber-500 shrink-0 mt-0.5" />
          <div>
            <p className="text-[13px] font-bold text-amber-800">{elevatedModeCopy.badge}</p>
            <p className="text-xs text-amber-700 mt-0.5">{elevatedModeCopy.desc}</p>
          </div>
        </div>
      )}

      {/* Tabs — ocultas no cockpit (Operações só mostra "Novas"; as "minhas"
          viraram o pipeline do próprio painel). */}
      {!soNovas && (
      <div className="flex bg-gray-100 rounded-xl p-1 mb-5">
        {[
          // Disponíveis soma corridas (passeio/translado fixo) + cotações pendentes —
          // qualquer solicitação nova, de qualquer serviço, conta como disponível.
          { key: 'pending',  label: 'Disponíveis',     short: 'Disponíveis', count: pending.length + operatorQuoteRows(pendingQuotes).length },
          { key: 'cotacoes', label: 'Cotações',        short: 'Cotações',    count: operatorQuoteRows(pendingQuotes).length },
          { key: 'mine',     label: 'Minhas corridas', short: 'Minhas',      count: mineAtivas.length + cotadasNoApp.length },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-1 rounded-lg text-[13px] font-semibold whitespace-nowrap transition-all ${
              tab === t.key
                ? 'bg-white shadow-sm text-gray-900'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <span className="sm:hidden">{t.short}</span>
            <span className="hidden sm:inline">{t.label}</span>
            {t.count > 0 && (
              <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded-full ${
                tab === t.key
                  ? t.key === 'mine' ? 'bg-emerald-500 text-white' : 'bg-brand text-white'
                  : 'bg-gray-300 text-gray-600'
              }`}>
                {t.count}
              </span>
            )}
          </button>
        ))}
      </div>
      )}

      {/* Conteúdo */}
      {isError ? (
        <div className="text-center py-16 text-red-500">
          <CalendarCheck size={40} className="mx-auto mb-3 opacity-30" />
          <p className="text-sm font-medium">Erro ao carregar corridas</p>
          <p className="text-xs mt-1 text-red-400">{error?.message || 'Tente novamente em alguns segundos'}</p>
          <button onClick={() => refetch()} className="mt-3 text-xs font-bold text-brand underline">
            Tentar de novo
          </button>
        </div>
      ) : isLoading ? (
        <div className="flex items-center justify-center py-16 text-gray-400">
          <RefreshCw size={24} className="animate-spin" />
        </div>
      ) : tab === 'pending' ? (
        // No cockpit ("Novas"), cotações já enviadas (aguardando cliente) também
        // contam — senão a tela diria "vazio" escondendo cotação em aberto.
        pending.length === 0 && pendingQuotes.length === 0 && !(soNovas && (cotadasNoApp.length > 0 || propostasEnviadas.length > 0)) ? (
          <div className="text-center py-16 text-gray-400">
            <CalendarCheck size={40} className="mx-auto mb-3 opacity-30" />
            <p className="text-sm font-medium">Sem solicitações disponíveis</p>
            <p className="text-xs mt-1">Novas corridas aparecerão aqui automaticamente</p>
          </div>
        ) : (
          // Disponíveis = corridas (passeio/translado fixo) + cotações pendentes.
          // Mantém os dois tipos de card lado a lado pra operador não precisar
          // pular de aba pra ver tudo que tem em aberto. No PC, duas colunas.
          <div className={'space-y-4 ' + (soNovas ? 'lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:space-y-0 [&>section]:lg:col-span-2' : '')}>
            {pendingGroups.map((g) => g.type === 'combo' ? (
              <ComboCard
                key={`combo-${g.gid}`}
                items={g.items}
                onAccept={handleAccept}
                onAcceptAll={handleAcceptCombo}
                onRecusar={handleRecusar}
                recusarFila={recusarFila}
                accepting={accepting}
                acceptingCombo={acceptingCombo}
              />
            ) : (
              <PendingCard
                key={g.item.kind === 'leg' ? g.item.leg_id : g.item.id}
                booking={g.item}
                onAccept={handleAccept}
                onRecusar={handleRecusar}
                recusarFila={recusarFila}
                accepting={accepting === (g.item.kind === 'leg' ? g.item.leg_id : g.item.id)}
              />
            ))}
            <QuoteRequestRows quotes={soNovas ? [...pendingQuotes, ...cotadasNoApp] : pendingQuotes} recusarFila={recusarFila} onQuote={openQuoteModal} onQuoteGroup={setQuoteGroupModal} onFecharWhatsapp={isElevated ? setFecharZap : undefined} />
            {soNovas && secaoPropostasEnviadas}
          </div>
        )
      ) : tab === 'cotacoes' ? (
        pendingQuotes.length === 0 && cotadasNoApp.length === 0 && propostasEnviadas.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <DollarSign size={40} className="mx-auto mb-3 opacity-30" />
            <p className="text-sm font-medium">Nenhuma cotação no momento</p>
            <p className="text-xs mt-1">Pedidos de translado ou passeio personalizado aparecerão aqui</p>
          </div>
        ) : (
          <div className="space-y-4">
            <QuoteRequestRows quotes={[...pendingQuotes, ...cotadasNoApp]} recusarFila={recusarFila} onQuote={openQuoteModal} onQuoteGroup={setQuoteGroupModal} onFecharWhatsapp={isElevated ? setFecharZap : undefined} />
            {secaoPropostasEnviadas}
          </div>
        )
      ) : (
        (mine.length === 0 && cotadasNoApp.length === 0) ? (
          <div className="text-center py-16 text-gray-400">
            <Car size={40} className="mx-auto mb-3 opacity-30" />
            <p className="text-sm font-medium">Nenhuma corrida ativa</p>
            <p className="text-xs mt-1">As corridas que você aceitar aparecem aqui até irem para o Despacho</p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Item 6: translados personalizados aguardando o cliente aceitar —
                status sempre visível em Minhas Corridas (aguardando aceite →
                aguardando pagamento → pago). */}
            {cotadasNoApp.length > 0 && (
              <>
                <p className="text-[12px] font-bold text-gray-400 uppercase tracking-wide">
                  Translados personalizados · aguardando aceite
                </p>
                <QuoteRequestRows quotes={cotadasNoApp} recusarFila={recusarFila} onQuote={openQuoteModal} onQuoteGroup={setQuoteGroupModal} onFecharWhatsapp={isElevated ? setFecharZap : undefined} />
                {mineItems.length > 0 && (
                  <p className="text-[12px] font-bold text-gray-400 uppercase tracking-wide pt-2">Corridas aceitas</p>
                )}
              </>
            )}
            {mineItems.map((it) => it.type === 'group' ? (
              <MyGroupCard
                key={it.gid}
                bookings={it.bookings}
                onOpen={() => setMyGroupGid(it.gid)}
              />
            ) : (
              <MyCard
                key={it.booking.id}
                booking={it.booking}
                onConfirm={handleConfirm}
                onRequestInfo={handleRequestInfo}
                onStart={handleStart}
                onComplete={handleComplete}
                onDispatch={handleDispatch}
                busy={confirming === it.booking.id}
              />
            ))}
          </div>
        )
      )}

      {/* Toast */}
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

      {/* Folha de detalhe do pedido (carrinho) */}
      {myGroupGid && openGroupBookings.length > 0 && (
        <MyGroupSheet
          bookings={openGroupBookings}
          onClose={() => setMyGroupGid(null)}
          onConfirm={handleConfirm}
          onRequestInfo={handleRequestInfo}
          onStart={handleStart}
          onComplete={handleComplete}
          onDispatch={(b) => { setMyGroupGid(null); handleDispatch(b) }}
          busyId={confirming}
        />
      )}

      {/* Modal: definir valor da cotação */}
      {(tab === 'pending' || tab === 'cotacoes') && foraDaFila.length > 0 && (
        <details className="rounded-2xl border border-gray-200 bg-white p-3">
          <summary className="cursor-pointer text-sm font-semibold text-gray-700">
            Cotações fora da fila ({foraDaFila.length})
          </summary>
          <p className="my-2 text-xs text-gray-500">Horário passado ou indisponível. Consulte o histórico ou peça uma nova cotação para outra data.</p>
          <div className="space-y-3">
            <QuoteRequestRows quotes={foraDaFila} somenteConsulta />
          </div>
        </details>
      )}

      {quoteGroupModal && <GroupQuoteModal key={quoteGroupModal.groupId} row={quoteGroupModal} isAdmin={isElevated}
        onClose={()=>setQuoteGroupModal(null)} onDone={manual => {
          setQuoteGroupModal(null)
          queryClient.invalidateQueries({queryKey: ['quotes-pending']})
          queryClient.invalidateQueries({queryKey: ['quotes-history']})
          setToast({message: manual ? 'Proposta de ida e volta registrada.' : 'Cotação de ida e volta enviada!', type:'success'})
        }} />}
      {isElevated && <FecharPeloWhatsapp
        quote={fecharZap}
        isAdmin={isElevated}
        onClose={() => setFecharZap(null)}
        onPropostaEnviada={() => {
          setFecharZap(null)
          queryClient.invalidateQueries({ queryKey: ['quotes-pending'] })
          queryClient.invalidateQueries({ queryKey: ['tour-quotes-pending'] })
          queryClient.invalidateQueries({ queryKey: ['quotes-history'] })
          setToast({ message: 'Proposta marcada como enviada. Nenhuma cobrança foi registrada.', type: 'success' })
        }}
        onDone={(r) => {
          setFecharZap(null)
          queryClient.invalidateQueries({ queryKey: ['quotes-pending'] })
          queryClient.invalidateQueries({ queryKey: ['quotes-history'] })
          queryClient.invalidateQueries({ queryKey: ['tour-quotes-pending'] })
          queryClient.invalidateQueries({ queryKey: ['operator-bookings'] })
          queryClient.invalidateQueries({ queryKey: ['dispatch'] })
          setToast({ message: `Reserva ${r?.booking_code || ''} criada e enviada para o Despacho.`, type: 'success' })
        }}
      />}

      <Modal open={!!quoteModal} onClose={() => setQuoteModal(null)} title={quoteModal?._kind === 'tour' ? 'Definir valor do passeio' : (trechoCotacaoAberta ? `Definir valor · ${trechoCotacaoAberta}` : 'Definir valor da corrida')} size="sm">
        {quoteModal && (
          <div className="space-y-4">
            <div className="bg-gray-50 rounded-lg p-3 text-sm space-y-1">
              <p className="font-medium text-gray-900">
                {quoteModal.client_name || quoteModal.users?.full_name || quoteModal.user_name || 'Cliente'}
              </p>
              {/* Etiqueta do item da vitrine (sob cotação) de onde a cotação nasceu. */}
              {quoteModal._kind === 'tour' && quoteModal.tour_name && (
                <p className="text-sky-700 font-semibold">Passeio: {quoteModal.tour_name}</p>
              )}
              {quoteModal._kind !== 'tour' && quoteModal.route_label && (
                <p className="text-sky-700 font-semibold">Rota da vitrine (sob cotação)</p>
              )}
              <p className="text-gray-500">
                {quoteModal._kind === 'tour'
                  ? [quoteModal.origin_place_name, ...(Array.isArray(quoteModal.stops) ? quoteModal.stops.filter((s) => s?.name).map(nomeDaParada) : [])].join(' → ')
                  : `${(quoteModal.origin_place_name || quoteModal.origin_description)} → ${(quoteModal.destination_place_name || quoteModal.destination_description)}`}
              </p>
              <p className="text-gray-500">
                {quandoBR(quoteModal.service_date, quoteModal.service_time)} · {pessoas(quoteModal.people_count || quoteModal.passengers)}
              </p>
              {/* Passeio: os veículos pedidos entram no preço — mostra aqui também. */}
              {quoteModal._kind === 'tour' && quoteModal.vehicle_type && (
                <p className="text-gray-500">Veículos: <span className="font-medium text-gray-700">{quoteModal.vehicle_type}</span></p>
              )}
              {/* Observações do cliente — inclusive "Serviços: Guia turístico",
                  que também entra no valor. */}
              {trechosCotacaoAberta && <TrechosSolicitados trechos={trechosCotacaoAberta} />}
              {quoteModal.special_notes && (
                <p className="text-gray-500 whitespace-pre-line break-words">Observações: <span className="font-medium text-gray-700">{trechosCotacaoAberta?.notas ?? quoteModal.special_notes}</span></p>
              )}
            </div>

            <form onSubmit={submitQuote} className="space-y-3">
              {quoteModal.customer_locked && <p className="rounded-xl bg-blue-50 p-3 text-sm text-blue-800">A Turiva enviará a proposta pelo WhatsApp com link para aceitar e pagar. O contato fica protegido até a confirmação do pagamento.</p>}
              <InputDinheiro
                label={quoteModal._kind === 'tour' ? 'Valor do passeio' : 'Valor da corrida'}
                value={price}
                onChange={setPrice}
                required
                autoFocus
              />
              <Textarea
                label="Observações para o cliente"
                rows={2}
                placeholder="Inclui bagagem, ar-condicionado… (sem telefone ou links)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              {isElevated && (
                <fieldset className="space-y-2 rounded-xl border border-gray-200 p-3">
                  <legend className="px-1 text-sm font-semibold text-gray-700">Atendimento pelo WhatsApp</legend>
                  <button type="button" disabled={!Number.isFinite(Number(price)) || Number(price) <= 0} onClick={copiarPropostaWhatsApp}
                    className="text-sm font-bold text-emerald-700 disabled:opacity-50">
                    Copiar proposta para WhatsApp
                  </button>
                  <label className="flex items-start gap-2 text-sm text-gray-700">
                    <input type="checkbox" className="mt-1" checked={propostaManual} onChange={e => setPropostaManual(e.target.checked)} />
                    Já enviei a proposta pelo WhatsApp. Registrar sem reenviar.
                  </label>
                </fieldset>
              )}
              <button
                type="submit"
                disabled={setQuoteMut.isPending}
                className="w-full flex items-center justify-center gap-2 bg-brand text-white font-bold py-3 rounded-xl text-[14px] active:scale-95 transition-all disabled:opacity-60"
              >
                <Send size={16} /> {setQuoteMut.isPending ? 'Salvando…' : isElevated && propostaManual ? 'Registrar proposta enviada' : 'Enviar cotação ao cliente'}
              </button>
            </form>
          </div>
        )}
      </Modal>

      <ConfirmarExecutor
        booking={concluindo}
        executores={executores}
        isSending={!!confirming}
        onCancel={() => setConcluindo(null)}
        onConfirm={confirmarConclusao}
      />
    </div>
  )
}


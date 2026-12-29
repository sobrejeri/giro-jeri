import ControleSinaisExternos from '../components/ControleSinaisExternos'
import AgendaOperacao, { ALERTAS } from '../components/AgendaOperacao'
import { antesDaData, resumoAlertas } from '../lib/agendaOperacao'
import AtendidaPor from '../components/vendedores/AtendidaPor'
import { ehVendedor } from '../lib/vendedores'
import NovasSolicitacoes from '../components/NovasSolicitacoes'
import ResumoHoje from '../components/ResumoHoje'
import { useState, useMemo, useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import {
  AlertTriangle, ChevronLeft, ChevronRight, RefreshCw, Search, SlidersHorizontal,
  Clock, Users, MapPin, Car, Phone, UserCheck, Pencil, FileText,
  MessageCircle, Send, Download, ShoppingBag, Hourglass, Loader2,
  CheckCircle2, TrendingUp, TrendingDown, Star, Store, AlertCircle, XCircle, Package, Play,
} from 'lucide-react'
import { api } from '../lib/api'
import { pendenciasPasseios } from '../lib/pendencias'
import { nomeServico, pessoas, plural, quandoBR } from '../lib/textos'
import { useAgoraCotacoes } from '../lib/useAgoraCotacoes'
import { avisoDoPedido, situacaoDoPedido } from '../lib/pedidoDoLink.mjs'
import { downloadOrderPDF } from '../lib/orderPDF'
import SendOsButton from '../components/SendOsButton'
import DespacharModal from '../components/DespacharModal'
import ConfirmarExecutor from '../components/ConfirmarExecutor'
import TempoServico from '../components/TempoServico'
import { PageSpinner } from '../components/ui/Spinner'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import Input, { Textarea } from '../components/ui/Input'
// "Novas" (solicitações disponíveis + cotações) é a MESMA tela de antes,
// embutida aqui como aba do cockpit — reaproveita toda a lógica de aceitar/
// combo/perna/cotação sem duplicar nada.
import Reservas, { PreviaOrdemPixPrivado } from './Reservas'
import { useAuth } from '../contexts/AuthContext'
import { useMensalidade } from '../components/Mensalidade'
import PedidoCancelamentoSinalHml from '../components/PedidoCancelamentoSinalHml'
import OrdemDespachoSinalHml from '../components/OrdemDespachoSinalHml'
import SaldoWhatsapp from '../components/SaldoWhatsapp'
import { PILOTO_PRIVADO_PIX_ID, reservaRealNoPainel } from '../lib/pilotoPrivadoPainel.mjs'
import ReembolsoManual, { BotaoReembolso } from '../components/ReembolsoManual'

const fmt = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const diaDeHoje = () => format(new Date(), 'yyyy-MM-dd')

// Ordem do pipeline + estilos de status
const STATUS = {
  // Antes do pagamento a corrida não é despachável — este selo deixa isso
  // explícito na linha, no lugar de "Atribuído" (que sugeria pronta para sair).
  awaiting_payment:  { label: 'Aguardando pagamento', pct: 15, dot: 'bg-amber-500', chip: 'bg-amber-50 text-amber-600', bar: '#f59e0b' },
  // Ninguém aceitou ainda. Só o admin vê estas aqui (ele vê todas as reservas);
  // para o operador, elas ficam em "Novas".
  awaiting_acceptance: { label: 'Aguardando aceite', pct: 8, dot: 'bg-blue-500', chip: 'bg-blue-50 text-blue-600', bar: '#3b82f6' },
  new:               { label: 'Novo',         pct: 12,  dot: 'bg-blue-500',   chip: 'bg-blue-50 text-blue-600',     bar: '#3b82f6' },
  awaiting_dispatch: { label: 'Aguardando despacho', pct: 28,  dot: 'bg-amber-500',  chip: 'bg-amber-50 text-amber-600',   bar: '#f59e0b' },
  confirmed:         { label: 'Confirmado',   pct: 42,  dot: 'bg-teal-500',   chip: 'bg-teal-50 text-teal-600',     bar: '#14b8a6' },
  assigned:          { label: 'Atribuído',    pct: 58,  dot: 'bg-indigo-500', chip: 'bg-indigo-50 text-indigo-600', bar: '#6366f1' },
  // Derivado da OS, não existe no enum do banco — ver `andamentoDe` abaixo.
  dispatched:        { label: 'Despachado',   pct: 65,  dot: 'bg-blue-500',   chip: 'bg-blue-50 text-blue-600',     bar: '#3b82f6' },
  en_route:          { label: 'A Caminho',    pct: 72,  dot: 'bg-orange-500', chip: 'bg-orange-50 text-orange-600', bar: '#f97316' },
  in_progress:       { label: 'Em Andamento', pct: 88,  dot: 'bg-brand',      chip: 'bg-orange-50 text-orange-700', bar: '#ff6a00' },
  completed:         { label: 'Concluído',    pct: 100, dot: 'bg-green-500',  chip: 'bg-green-50 text-green-600',   bar: '#22c55e' },
  occurrence:        { label: 'Ocorrência',   pct: 100, dot: 'bg-red-500',    chip: 'bg-red-50 text-red-600',       bar: '#ef4444' },
  cancelled:         { label: 'Cancelado',    pct: 0,   dot: 'bg-gray-400',   chip: 'bg-gray-100 text-gray-500',    bar: '#9ca3af' },
}

// "Despachado" = OS preenchida (veículo/motorista atribuído) — não o status
// 'assigned' (que também vem do aceite). Alinha o painel com a tela de Despacho.
const hasOS = (b) => !!(b.operational_assignments?.[0]?.real_vehicle_text || b.operational_assignments?.[0]?.driver_name)

// Selo da linha. Os cartões do topo e as abas já contavam pela OS, mas o selo
// de cada reserva lia `status_operational` cru — e o despacho NÃO mexe nessa
// coluna. Resultado: o cartão dizia "Despachadas 1" e a linha logo abaixo dizia
// "Atribuído", na mesma tela. Uma regra só resolve.
//
// Estados posteriores mandam: uma corrida em andamento ou concluída não volta a
// "Despachado" só porque a OS existe.
const POSTERIORES = ['en_route', 'in_progress', 'completed', 'occurrence', 'cancelled']
function andamentoDe(b) {
  const s = b?.status_operational || 'new'
  if (POSTERIORES.includes(s)) return s
  // Paga e ainda sem motorista: é isso que falta, venha o status do banco como
  // vier. "Atribuído" ao lado do botão Despachar parecia que já estava pronta.
  return hasOS(b) ? 'dispatched' : 'awaiting_dispatch'
}

// Antes do pagamento o servidor não manda o nome nem o telefone do cliente.
const CONTATO_FECHADO = 'Contato liberado após o pagamento'

// Só reserva PAGA pode ser despachada. Antes do pagamento a tela mostrava
// "Atribuído" com botão Despachar — o operador despachava algo que o cliente
// ainda não pagou. A tela de Despacho já filtrava por isso; a de Operações não.
const estaPago = (b) => b?.status_commercial === 'paid'

// O selo da linha: sem pagamento (e não cancelada), é "Aguardando pagamento",
// não o estado operacional — que só passa a valer depois que a corrida é paga.
const aguardaAceite = (b) => b?.status_commercial === 'awaiting_acceptance' && b?.status_operational !== 'cancelled'
function seloDe(b) {
  if (cancelInfo(b).cancelada) return STATUS.cancelled
  // Antes de "Aguardando pagamento" vem o aceite: chamar de pagamento uma
  // reserva que ninguém aceitou escondia que faltava o aceite — e, sem ele, o
  // cliente nem tem a opção de pagar.
  if (aguardaAceite(b)) return STATUS.awaiting_acceptance
  if (!estaPago(b) && b?.status_operational !== 'cancelled') return STATUS.awaiting_payment
  return STATUS[andamentoDe(b)] || STATUS.new
}

// Identificador curto e legível do combo (pedido do carrinho). Reservas com o
// MESMO código pertencem ao MESMO pedido do cliente — é o que deixa o operador
// reconhecer um combo mesmo com os serviços em linhas separadas.
function comboShort(id) {
  const s = String(id || '').replace(/[^a-zA-Z0-9]/g, '')
  return s ? s.slice(-4).toUpperCase() : ''
}

// Reserva cancelada (pelo cliente ou pela operação) + quando. Usado para o
// operador identificar cancelamentos no painel — antes some da lista.
function cancelInfo(b) {
  const cancelada = b?.status_operational === 'cancelled' || b?.status_commercial === 'cancelled'
  let quando = null
  if (b?.cancelled_at) { try { quando = format(new Date(b.cancelled_at), 'dd MMM', { locale: ptBR }) } catch {} }
  return { cancelada, quando }
}

const AVATAR_COLORS = [
  'bg-blue-100 text-blue-600', 'bg-purple-100 text-purple-600',
  'bg-emerald-100 text-emerald-600', 'bg-orange-100 text-orange-600',
  'bg-pink-100 text-pink-600', 'bg-indigo-100 text-indigo-600',
  'bg-teal-100 text-teal-600',
]
function avatarColor(name = '') {
  let h = 0
  for (let i = 0; i < name.length; i++) h = name.charCodeAt(i) + ((h << 5) - h)
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length]
}

// ── Anel de progresso (SVG) ────────────────────────────
function Ring({ pct, color }) {
  const r = 15, c = 2 * Math.PI * r
  const off = c - (Math.min(pct, 100) / 100) * c
  return (
    <svg width="46" height="46" viewBox="0 0 46 46" className="shrink-0">
      <circle cx="23" cy="23" r={r} fill="none" stroke="#eef0f3" strokeWidth="4" />
      <circle
        cx="23" cy="23" r={r} fill="none" stroke={color} strokeWidth="4"
        strokeDasharray={c} strokeDashoffset={off} strokeLinecap="round"
        transform="rotate(-90 23 23)" style={{ transition: 'stroke-dashoffset .5s ease' }}
      />
      <text x="23" y="23.5" textAnchor="middle" dominantBaseline="central"
        fontSize="10" fontWeight="700" fill={color}>{Math.round(pct)}%</text>
    </svg>
  )
}

// ── Card de estatística (compacto: 2×2 no celular) ─────
// Antes cada card ocupava a largura toda e empilhava — 4 cards comiam a tela
// inteira antes de aparecer a lista. Agora é um bloco enxuto (ícone + número +
// rótulo); o anel de progresso só aparece no desktop largo, onde há espaço.
function StatCard({ icon: Icon, iconBg, value, label, pct, ringColor, trend }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-3 flex items-center gap-3">
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconBg}`}>
        <Icon size={18} className="text-white" />
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-[20px] font-black text-gray-900 leading-none">{value}</span>
          {trend != null && (
            <span className={`flex items-center gap-0.5 text-[10px] font-bold ${trend >= 0 ? 'text-green-500' : 'text-red-500'}`}>
              {trend >= 0 ? <TrendingUp size={10} /> : <TrendingDown size={10} />}
              {Math.abs(trend)}%
            </span>
          )}
        </div>
        <p className="text-[11px] text-gray-400 font-medium mt-1 truncate">{label}</p>
      </div>
      <div className="ml-auto hidden xl:block">
        <Ring pct={pct} color={ringColor} />
      </div>
    </div>
  )
}

// ── Linha da tabela ────────────────────────────────────
function BookingRow({ b, onAssign, onStart, onComplete, onAceitar, starting = false, operador, comboSize = 0, onReembolso, resumoReembolsos }) {
  const pago     = estaPago(b)
  const st       = seloDe(b)
  const name     = b.users?.full_name || (b.customer_locked ? 'Cliente' : '—')
  const initials = name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?'
  const dateStr  = b.service_date
    ? format(new Date(b.service_date + 'T12:00:00'), 'dd MMM yyyy', { locale: ptBR }) : '—'
  const timeStr  = b.service_time ? b.service_time.slice(0, 5) : null
  const local    = b.pickup_place_name || b.origin_text
  const dispatched = hasOS(b) || b.status_operational === 'completed'
  const assign     = b.operational_assignments?.[0]
  const formForOS  = {
    real_vehicle_text: assign?.real_vehicle_text || b.booking_vehicles?.[0]?.vehicle_name_snapshot || '',
    driver_name:       assign?.driver_name    || '',
    dispatch_notes:    assign?.dispatch_notes || '',
    driver_phone:      assign?.driver_phone   || '',
  }

  return (
    <tr className="border-t border-gray-50 hover:bg-gray-50/60 transition-colors group">
      {/* Cliente */}
      <td className="py-3 pl-5 pr-3">
        <div className="flex items-center gap-3">
          <div className={`w-9 h-9 rounded-full flex items-center justify-center text-[12px] font-bold shrink-0 ${avatarColor(name)}`}>
            {initials}
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-gray-900 truncate">{name}</p>
            {b.customer_locked && !cancelInfo(b).cancelada && <p className="text-[11px] text-gray-500">{CONTATO_FECHADO}</p>}
            <p className="text-[11px] text-gray-400 font-mono">{b.booking_code}</p>
            <AtendidaPor b={b} className="mt-1" />
            {comboSize >= 2 && (
              <span className="inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 rounded text-[10px] font-bold text-violet-600 bg-violet-50 w-fit">
                <Package size={10} /> Combo #{comboShort(b.order_group_id)} · {comboSize}
              </span>
            )}
          </div>
        </div>
      </td>

      {/* Status + progresso */}
      <td className="py-3 px-3 min-w-[150px]">
        <div className="space-y-1.5">
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${st.chip}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
            {st.label}
          </span>
          <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden">
            <div className="h-full rounded-full transition-all" style={{ width: `${st.pct}%`, backgroundColor: st.bar }} />
          </div>
        </div>
      </td>

      {/* Data */}
      <td className="py-3 px-3 whitespace-nowrap">
        <div className="flex items-center gap-1.5 text-[12px] text-gray-600">
          <Clock size={12} className="text-gray-400" />
          <span>{dateStr}{timeStr ? ` · ${timeStr}` : ''}</span>
        </div>
        {b.people_count && (
          <div className="flex items-center gap-1.5 text-[11px] text-gray-400 mt-1">
            <Users size={11} />{pessoas(b.people_count)}
          </div>
        )}
        {pago && (
          <div className="mt-1">
            <TempoServico date={b.service_date} time={b.service_time}
              oculto={b.status_operational === 'completed' || cancelInfo(b).cancelada} />
          </div>
        )}
      </td>

      {/* Serviço */}
      <td className="py-3 px-3">
        {b.service_name && <p className="mb-1 max-w-[220px] text-[12.5px] font-semibold leading-snug text-gray-800">{b.service_name}</p>}
        <div className="flex flex-wrap gap-1">
          <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
            b.service_type === 'tour' ? 'bg-orange-50 text-orange-600' : 'bg-blue-50 text-blue-600'
          }`}>
            {b.service_type === 'tour' ? 'Passeio' : 'Transfer'}
          </span>
          {local && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] text-gray-500 bg-gray-100 max-w-[140px]">
              <MapPin size={10} className="shrink-0" /><span className="truncate">{local}</span>
            </span>
          )}
        </div>
      </td>

      {/* Valor */}
      <td className="py-3 px-3 text-right whitespace-nowrap">
        <span className="text-[13px] font-extrabold text-gray-800">{fmt(b.total_amount)}</span>
      </td>

      {/* Ações — o status já aparece na coluna Status; aqui só as AÇÕES quando
          a reserva está paga e não cancelada (não repetimos "Aguardando
          pagamento"/"Cancelada"). */}
      <td className="py-3 pl-3 pr-5">
        <div className="flex items-center justify-end gap-1">
          {onReembolso && cancelInfo(b).cancelada && <BotaoReembolso resumo={resumoReembolsos?.[b.id]} onClick={() => onReembolso(b)} />}
          {aguardaAceite(b) && onAceitar && (
            <button
              onClick={() => onAceitar(b)}
              className="flex items-center gap-1 text-[12px] font-semibold rounded-lg px-2.5 py-1.5 text-white bg-brand hover:bg-brand/90 transition-colors"
              title="Aceitar na aba Novas"
            >
              <CheckCircle2 size={13} /> Aceitar
            </button>
          )}
          {pago && !cancelInfo(b).cancelada && (
            <>
              {dispatched && (
                <button
                  onClick={() => downloadOrderPDF(b, formForOS, operador)}
                  className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
                  title="Baixar OS em PDF"
                >
                  <FileText size={15} />
                </button>
              )}
              <button
                onClick={() => onAssign(b)}
                className={`flex items-center gap-1 text-[12px] font-semibold rounded-lg px-2.5 py-1.5 transition-colors ${
                  dispatched
                    ? 'text-gray-500 hover:bg-gray-100 border border-gray-200'
                    : 'text-white bg-brand hover:bg-brand/90'
                }`}
                title={dispatched ? 'Editar despacho' : 'Despachar'}
              >
                {dispatched ? <Pencil size={12} /> : <UserCheck size={13} />}
                {dispatched ? 'Editar' : 'Despachar'}
              </button>
              {/* Já despachada e ainda não iniciada: inicia o serviço aqui mesmo,
                  sem precisar abrir a tela de Despacho. */}
              {dispatched && b.status_operational !== 'in_progress' && b.status_operational !== 'completed' && (
                <button
                  onClick={() => onStart?.(b)}
                  disabled={starting}
                  className="flex items-center gap-1 text-[12px] font-semibold rounded-lg px-2.5 py-1.5 text-white bg-green-600 hover:bg-green-700 transition-colors disabled:opacity-60"
                  title="Iniciar serviço"
                >
                  <Play size={12} /> Iniciar
                </button>
              )}
              {/* Em andamento: concluir o serviço aqui mesmo. */}
              {b.status_operational === 'in_progress' && (
                <button
                  onClick={() => onComplete?.(b)}
                  className="flex items-center gap-1 text-[12px] font-semibold rounded-lg px-2.5 py-1.5 text-white bg-green-600 hover:bg-green-700 transition-colors"
                  title="Concluir serviço"
                >
                  <CheckCircle2 size={13} /> Concluir
                </button>
              )}
            </>
          )}
        </div>
        {pago && !cancelInfo(b).cancelada && <SaldoWhatsapp booking={b} />}
      </td>
    </tr>
  )
}

// ── Card mobile (mesma info da linha da tabela) ────────
function BookingCardMobile({ b, onAssign, onStart, onComplete, onAceitar, starting = false, operador, comboSize = 0, onReembolso, resumoReembolsos }) {
  const pago     = estaPago(b)
  const st       = seloDe(b)
  const name     = b.users?.full_name || (b.customer_locked ? 'Cliente' : '—')
  const dateStr  = b.service_date
    ? format(new Date(b.service_date + 'T12:00:00'), 'dd MMM', { locale: ptBR }) : '—'
  const timeStr  = b.service_time ? b.service_time.slice(0, 5) : null
  const local    = b.pickup_place_name || b.origin_text
  const dispatched = hasOS(b) || b.status_operational === 'completed'
  const assign     = b.operational_assignments?.[0]
  const formForOS  = {
    real_vehicle_text: assign?.real_vehicle_text || b.booking_vehicles?.[0]?.vehicle_name_snapshot || '',
    driver_name:       assign?.driver_name    || '',
    dispatch_notes:    assign?.dispatch_notes || '',
    driver_phone:      assign?.driver_phone   || '',
  }

  return (
    <div className="p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-gray-900 truncate">{name}</p>
          {b.service_name && <p className="text-[12.5px] text-gray-700 leading-snug">{b.service_name}</p>}
          <p className="text-[11px] text-gray-400 font-mono">{b.booking_code}</p>
          {comboSize >= 2 && (
            <span className="inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 rounded text-[10px] font-bold text-violet-600 bg-violet-50 w-fit">
              <Package size={10} /> Combo #{comboShort(b.order_group_id)} · {comboSize}
            </span>
          )}
        </div>
        <span className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${st.chip}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
          {st.label}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-gray-500">
        <span className={`px-2 py-0.5 rounded-md font-semibold ${
          b.service_type === 'tour' ? 'bg-orange-50 text-orange-600' : 'bg-blue-50 text-blue-600'
        }`}>
          {b.service_type === 'tour' ? 'Passeio' : 'Transfer'}
        </span>
        <span className="flex items-center gap-1"><Clock size={11} className="text-gray-400" />{dateStr}{timeStr ? ` · ${timeStr}` : ''}</span>
        {b.people_count && <span className="flex items-center gap-1"><Users size={11} />{pessoas(b.people_count)}</span>}
        {local && (
          <span className="flex items-center gap-1 max-w-full"><MapPin size={10} className="shrink-0" /><span className="truncate">{local}</span></span>
        )}
      </div>

      {b.customer_locked && !cancelInfo(b).cancelada && <p className="text-[11.5px] text-gray-500">{CONTATO_FECHADO}</p>}

      <AtendidaPor b={b} />

      {/* Quanto falta até a execução (Hoje / Em breve / Atrasado) */}
      {pago && (
        <TempoServico date={b.service_date} time={b.service_time}
          oculto={b.status_operational === 'completed' || cancelInfo(b).cancelada} />
      )}

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="text-[13px] font-extrabold text-gray-800">{fmt(b.total_amount)}</span>
        {aguardaAceite(b) && onAceitar && (
          <button
            onClick={() => onAceitar(b)}
            className="flex items-center gap-1 text-[12px] font-semibold rounded-lg px-2.5 py-1.5 text-white bg-brand hover:bg-brand/90 transition-colors"
          >
            <CheckCircle2 size={13} /> Aceitar
          </button>
        )}
        {onReembolso && cancelInfo(b).cancelada && <BotaoReembolso resumo={resumoReembolsos?.[b.id]} onClick={() => onReembolso(b)} />}
        {/* Sem pagamento/cancelada NÃO repete o status aqui — o selo no topo do
            card já informa. Só mostramos AÇÕES quando há o que fazer. */}
        {pago && !cancelInfo(b).cancelada && (
          <div className="flex items-center gap-1.5">
            {dispatched && (
              <button
                onClick={() => downloadOrderPDF(b, formForOS, operador)}
                className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
                title="Baixar OS em PDF"
              >
                <FileText size={15} />
              </button>
            )}
            <button
              onClick={() => onAssign(b)}
              className={`flex items-center gap-1 text-[12px] font-semibold rounded-lg px-2.5 py-1.5 transition-colors ${
                dispatched
                  ? 'text-gray-500 hover:bg-gray-100 border border-gray-200'
                  : 'text-white bg-brand hover:bg-brand/90'
              }`}
            >
              {dispatched ? <Pencil size={12} /> : <UserCheck size={13} />}
              {dispatched ? 'Editar' : 'Despachar'}
            </button>
            {/* Iniciar direto do painel (já despachada e não iniciada). */}
            {dispatched && b.status_operational !== 'in_progress' && b.status_operational !== 'completed' && (
              <button
                onClick={() => onStart?.(b)}
                disabled={starting}
                className="flex items-center gap-1 text-[12px] font-semibold rounded-lg px-2.5 py-1.5 text-white bg-green-600 hover:bg-green-700 transition-colors disabled:opacity-60"
              >
                <Play size={12} /> Iniciar
              </button>
            )}
            {b.status_operational === 'in_progress' && (
              <button
                onClick={() => onComplete?.(b)}
                className="flex items-center gap-1 text-[12px] font-semibold rounded-lg px-2.5 py-1.5 text-white bg-green-600 hover:bg-green-700 transition-colors"
              >
                <CheckCircle2 size={13} /> Concluir
              </button>
            )}
          </div>
        )}
      </div>
      {/* Fechada pelo WhatsApp: pago fora, saldo no embarque, passageiros */}
      {pago && !cancelInfo(b).cancelada && <SaldoWhatsapp booking={b} />}
    </div>
  )
}

const PER_PAGE = 8

// ── Página principal ───────────────────────────────────
// Sem Mercado Pago conectado o operador não consegue aceitar corridas — é por
// ele que o split manda a parte dele de cada reserva. O aviso explica o
// bloqueio antes da tentativa, em vez de deixar o erro aparecer só no clique.
export default function Dashboard() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { user } = useAuth()
  // Mensalidade vencida: só o que já foi assumido, sem solicitações novas.
  // Vendedor desativado também não recebe solicitação nova.
  const vendedor = ehVendedor(user)
  const vencida = !!useMensalidade().data?.bloqueada || !!user?.vendedor?.pausado
  const alvoOrdemHml=import.meta.env.DEV&&import.meta.env.VITE_TURIVA_ORDEM_SINAL_HML==='1'&&
    user?.user_type==='admin'?searchParams.get('verOrdemHml'):null
  const verOrdemHml=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(alvoOrdemHml??'')
  const alvoCancelamentoHml=import.meta.env.DEV && import.meta.env.VITE_TURIVA_CANCELAMENTO_SINAL_HML==='1' &&
    user?.user_type==='admin' ? searchParams.get('verCancelamentoHml') : null
  const verCancelamentoHml=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(alvoCancelamentoHml??'')
  const pedidoCancelamentoHml=useQuery({
    queryKey:['pedido-cancelamento-sinal-hml',user?.id,alvoCancelamentoHml],
    queryFn:()=>api.lerPedidoCancelamentoSinalHml(alvoCancelamentoHml),
    enabled:verCancelamentoHml,retry:false,gcTime:0,
  })

  const [date, setDate]        = useState('all')
  const [serviceType, setType] = useState('')
  // Abre direto em "Novas" quando vem do link do WhatsApp (/reservas →
  // /dashboard?tab=novas) ou do pop-up de nova solicitação.
  const [tab, setTab]          = useState(searchParams.get('tab') === 'novas' ? 'novas' : 'active')
  const [search, setSearch]    = useState('')
  const [page, setPage]        = useState(1)
  // "Aceitar" num card da lista (o admin vê também as que ninguém aceitou): o
  // aceite de verdade fica na aba Novas, com prazo, valor e confirmação.
  useEffect(() => { if (vencida && tab === 'novas') setTab('active') }, [vencida, tab])
  const abrirNovas = () => { setTab('novas'); setPage(1) }
  const [showMore, setShowMore] = useState(false) // painel "Mais filtros"
  // Visão da lista: calendário (padrão) ou lista. Guardada neste aparelho.
  const [visao, setVisaoState] = useState(() => { try { return localStorage.getItem('operacoes_visao') || 'agenda' } catch { return 'agenda' } })
  // Alerta escolhido na fileira de filtros (só no calendário).
  const [alerta, setAlerta] = useState(null)
  const setVisao = (v) => { setAlerta(null); setVisaoState(v); if (v === 'agenda') setDate('all'); try { localStorage.setItem('operacoes_visao', v) } catch { /* sem armazenamento */ } }

  const [reservaReembolso, setReservaReembolso] = useState(null)
  const [assignModal, setAssign]           = useState(null)
  const [dispatchedBooking, setDispatched] = useState(null)
  const [savedForm, setSavedForm]          = useState(null)
  const [form, setForm]                    = useState({ real_vehicle_text: '', driver_name: '', dispatch_notes: '', driver_phone: '', driver_payout_amount: '' })

  const qc = useQueryClient()

  const { data, isLoading, isFetching } = useQuery({
    queryKey:        ['operational', date, serviceType],
    queryFn:         () => api.getOperational({
      ...(date !== 'all' ? { date } : {}),
      ...(serviceType ? { service_type: serviceType } : {}),
    }),
    refetchInterval: 15_000,
    // Trocar a data ou o tipo mantém a lista na tela enquanto a nova chega; antes
    // a página inteira sumia e voltava para o topo.
    placeholderData: keepPreviousData,
  })

  // A fila de saídas não muda quando a lista abaixo é filtrada.
  const listaFiltrada = date !== 'all' || !!serviceType
  const { data: agendaInteira } = useQuery({
    queryKey: ['operational', 'all', ''],
    queryFn: () => api.getOperational(),
    enabled: listaFiltrada,
    refetchInterval: listaFiltrada ? 15_000 : false,
  })
  const filaSaidas = useMemo(() => Object.values(agendaInteira?.columns || {}).flat().filter(reservaRealNoPainel), [agendaInteira])

  const { data: profile } = useQuery({
    queryKey: ['operator-profile'],
    queryFn:  () => api.getProfile(),
    enabled:  !vendedor,
    staleTime: 5 * 60_000,
  })

  // Agência nova: diz se ela ainda não ligou nenhum serviço.
  const { data: frota } = useQuery({ queryKey: ['fleet-config'], queryFn: () => api.getFleetConfig(), enabled: user?.user_type === 'operator', staleTime: 60_000 })

  const { data: reputation } = useQuery({
    queryKey: ['operator-reviews'],
    queryFn:  () => api.getReviews(),
    enabled:  !vendedor,
    staleTime: 5 * 60_000,
  })
  const repSummary = reputation?.summary

  // Executores reaproveitáveis — pré-preenchem a confirmação de conclusão.
  const { data: executoresData } = useQuery({
    queryKey: ['executores'], queryFn: () => api.getExecutores(),
    staleTime: 5 * 60_000, retry: false,
  })
  const executores = Array.isArray(executoresData) ? executoresData : []

  // Contagem da aba "Novas" (solicitações disponíveis + cotações a responder).
  // Mesmas chaves de cache do componente embutido → sem chamadas a mais.
  const { data: obData } = useQuery({
    queryKey:        ['operator-bookings'],
    queryFn:         () => api.getOperatorBookings(),
    refetchInterval: 15_000,
  })
  const { data: quotesPendRaw } = useQuery({
    queryKey:        ['quotes-pending'],
    queryFn:         () => api.getPendingQuotes(),
    refetchInterval: 30_000,
  })
  // Passeio personalizado também espera valor — a aba "Novas" já mostra.
  const { data: tourQuotesPendRaw } = useQuery({
    queryKey:        ['tour-quotes-pending'],
    queryFn:         () => api.getPendingTourQuotes(),
    refetchInterval: 30_000,
  })
  const agoraCotacoes = useAgoraCotacoes()
  const novasCount = pendenciasPasseios({ bookings: obData, transferQuotes: quotesPendRaw, tourQuotes: tourQuotesPendRaw, agora: agoraCotacoes })

  const operador = profile ? {
    user_type:         user?.user_type,
    full_name:         profile.full_name,
    document_type:     profile.document_type,
    document_number:   profile.document_number,
    phone:             profile.phone,
    address:           profile.address,
    cep:               profile.cep,
    profile_photo_url: profile.profile_photo_url,
  } : vendedor && user.agencia ? { user_type: 'operator', full_name: user.agencia.nome, profile_photo_url: user.agencia.foto } : null

  const [toast, setToast] = useState(null)
  const [confirmStart, setConfirmStart]       = useState(null) // reserva aguardando confirmação de início
  const [confirmComplete, setConfirmComplete] = useState(null) // reserva aguardando confirmação de conclusão

  const assignMut = useMutation({
    mutationFn: ({ id, ...body }) => api.assignBooking(id, body),
    onSuccess:  () => {
      qc.invalidateQueries({ queryKey: ['operational'] })
      qc.invalidateQueries({queryKey:['sinais-admin',user.id]})
      setSavedForm({ ...form })
      setDispatched(assignModal)
      setAssign(null)
      setForm({ real_vehicle_text: '', driver_name: '', dispatch_notes: '', driver_phone: '', driver_payout_amount: '' })
    },
  })

  // Iniciar o serviço direto do painel (sem abrir a tela de Despacho).
  const startMut = useMutation({
    mutationFn: (id) => api.startBooking(id),
    onSuccess:  () => {
      qc.invalidateQueries({ queryKey: ['operational'] })
      qc.invalidateQueries({queryKey:['sinais-admin',user.id]})
      setConfirmStart(null)
      setToast({ type: 'ok', text: 'Serviço iniciado!' })
      setTimeout(() => setToast(null), 3000)
    },
    onError: (err) => {
      setConfirmStart(null)
      setToast({ type: 'err', text: err?.message || 'Não foi possível iniciar o serviço.' })
      setTimeout(() => setToast(null), 4000)
    },
  })

  // Concluir o serviço direto do painel — passa pela confirmação de quem
  // executou + PIN do cliente (mesmo fluxo da tela de Despacho). PIN errado
  // (422) mantém o modal aberto com a mensagem, para o operador tentar de novo.
  const completeMut = useMutation({
    mutationFn: ({ id, executor, pin }) => api.completeBooking(id, executor, pin),
    onSuccess:  () => {
      qc.invalidateQueries({ queryKey: ['operational'] })
      qc.invalidateQueries({ queryKey: ['executores'] })
      setConfirmComplete(null)
      setToast({ type: 'ok', text: 'Serviço concluído! 🎉' })
      setTimeout(() => setToast(null), 3000)
    },
  })

  function closeDispatch() {
    setDispatched(null)
    setSavedForm(null)
  }

  const columns = data?.columns
  const allBooks = useMemo(() => Object.values(columns || {}).flat().filter(reservaRealNoPainel), [columns])
  // A prévia histórica só aparece no link privado explícito; nunca na fila real.
  const podeMostrarPrevia = user?.user_type === 'admin' && searchParams.get('previaSinal') === PILOTO_PRIVADO_PIX_ID
  // ── Link do WhatsApp (?pedido=ID) ──
  // O endereço guarda o pedido até a pessoa responder ou fechar: recarregar a página
  // abre o mesmo. Reserva para aceitar é o pop-up do Layout que mostra.
  const pedidoDoLink = searchParams.get('pedido')
  const [doLink, setDoLink] = useState(null) // { id, tipo, ... }
  const [reconferido, setReconferido] = useState(null)
  const limparLink = () => { setDoLink(null); setSearchParams((p) => { p.delete('pedido'); return p }, { replace: true }) }
  const tudoLido = !!(obData && quotesPendRaw && tourQuotesPendRaw && data)
  useEffect(() => {
    if (!pedidoDoLink) { setDoLink(null); return }
    // Enquanto espera o aceite, outra agência pode pegar antes: só esse caso é revisto.
    if (!tudoLido || (doLink?.id === pedidoDoLink && doLink.tipo !== 'aceitar')) return
    const s = situacaoDoPedido(pedidoDoLink, { bookings: obData, translados: quotesPendRaw, passeios: tourQuotesPendRaw, reservas: allBooks, canceladas: data?.cancelled || [] })
    if (s.tipo === doLink?.tipo) return
    // A lista na memória pode ser de antes do pedido: confere no servidor uma vez.
    if (s.tipo === 'fora' && reconferido !== pedidoDoLink) {
      Promise.all(['operator-bookings', 'quotes-pending', 'tour-quotes-pending', 'operational'].map((k) => qc.refetchQueries({ queryKey: [k] }))).finally(() => setReconferido(pedidoDoLink))
      return
    }
    setDoLink({ id: pedidoDoLink, ...s })
    if (s.tipo === 'minha') {
      setVisaoState('lista'); setAlerta(null); setDate('all'); setType(''); setTab(s.aba); setPage(1); setSearch(s.codigo || '')
      setSearchParams((p) => { p.delete('pedido'); p.delete('tab'); return p }, { replace: true, state: { vendoPedido: pedidoDoLink } })
      setTimeout(() => document.getElementById('painel-reservas')?.scrollIntoView({ block: 'start' }), 150)
    } else if (!vencida) { setTab('novas'); setPage(1) }
  }, [pedidoDoLink, tudoLido, obData, quotesPendRaw, tourQuotesPendRaw, data, reconferido]) // eslint-disable-line react-hooks/exhaustive-deps
  // Respondeu (aceitou, recusou) ou navegou: o endereço muda e o aviso some junto.
  const avisoLink = pedidoDoLink && doLink?.id === pedidoDoLink ? avisoDoPedido(doLink) : null
  // Reservas canceladas vêm à parte (fora das colunas ativas) — o operador
  // acompanha aqui quando o cliente desiste, em vez de a reserva sumir.
  const cancelledBooks = useMemo(() => (Array.isArray(data?.cancelled) ? data.cancelled : []), [data])
  // Quantos serviços cada pedido (order_group_id) tem — conta ativas + canceladas
  // para o selo "Combo" refletir o pedido inteiro do cliente.
  const comboSizes = useMemo(() => {
    const m = new Map()
    for (const b of [...allBooks, ...cancelledBooks]) {
      if (b.order_group_id) m.set(b.order_group_id, (m.get(b.order_group_id) || 0) + 1)
    }
    return m
  }, [allBooks, cancelledBooks])

  // Stats por estado REAL (paga + OS): sem contar solicitações não aceitas nem
  // reservas de outras coops (item 14). Aguardando despacho = paga sem OS;
  // Despachadas = com OS (ou em andamento); Concluídas = completed.
  const paidBooks        = allBooks.filter((b) => b.status_commercial === 'paid')
  const awaitingDispatch = paidBooks.filter((b) => !hasOS(b) && b.status_operational !== 'in_progress' && b.status_operational !== 'completed')
  const dispatchedActive = paidBooks.filter((b) => (hasOS(b) || b.status_operational === 'in_progress') && b.status_operational !== 'completed')
  const inProgress       = paidBooks.filter((b) => b.status_operational === 'in_progress')
  const done             = paidBooks.filter((b) => b.status_operational === 'completed')
  const total            = paidBooks.length || 1
  const revenue          = paidBooks.reduce((s, b) => s + Number(b.total_amount || 0), 0)

  const stats = [
    { icon: Hourglass,   iconBg: 'bg-amber-500',  value: awaitingDispatch.length, label: 'Aguardando despacho', pct: (awaitingDispatch.length / total) * 100, ringColor: '#f59e0b' },
    { icon: ShoppingBag, iconBg: 'bg-blue-500',   value: dispatchedActive.length, label: 'Despachadas',         pct: (dispatchedActive.length / total) * 100, ringColor: '#3b82f6' },
    { icon: Loader2,     iconBg: 'bg-brand',      value: inProgress.length,       label: 'Em andamento',        pct: (inProgress.length / total) * 100,       ringColor: '#ff6a00' },
    { icon: CheckCircle2,iconBg: 'bg-green-500',  value: done.length,             label: 'Concluídas',          pct: (done.length / total) * 100,             ringColor: '#22c55e' },
  ]

  // Filtro de aba + busca
  const filtered = useMemo(() => {
    let list = allBooks
    // "Ativas" (padrão) = tudo em aberto — exclui só concluídas (e canceladas,
    // que já vêm à parte). Concluídas/Canceladas ficam atrás de "Mais filtros".
    // No calendário as concluídas continuam no dia delas: sem isso o valor de
    // hoje aparecia no topo e o dia dizia "0 reservas".
    if (tab === 'active' && visao !== 'agenda') list = allBooks.filter((b) => b.status_operational !== 'completed')
    if (tab === 'pending')    list = paidBooks.filter((b) => !hasOS(b) && b.status_operational !== 'in_progress' && b.status_operational !== 'completed')
    if (tab === 'dispatched') list = paidBooks.filter((b) => hasOS(b) && b.status_operational !== 'in_progress' && b.status_operational !== 'completed')
    if (tab === 'started')    list = paidBooks.filter((b) => b.status_operational === 'in_progress')
    if (tab === 'done')       list = paidBooks.filter((b) => b.status_operational === 'completed')
    if (tab === 'cancelled')  list = cancelledBooks
    if (search.trim()) {
      const q = search.toLowerCase()
      list = list.filter((b) =>
        (b.users?.full_name || '').toLowerCase().includes(q) ||
        (b.booking_code || '').toLowerCase().includes(q),
      )
    }
    // Canceladas: mais recentes primeiro (pela data do cancelamento). As demais
    // seguem pela data/horário do serviço.
    if (tab === 'cancelled') {
      return [...list].sort((a, b) => String(b.cancelled_at || '').localeCompare(String(a.cancelled_at || '')))
    }
    return [...list].sort((a, b) => {
      const da = `${a.service_date || '9999'} ${a.service_time || '99'}`
      const db = `${b.service_date || '9999'} ${b.service_time || '99'}`
      return da.localeCompare(db)
    })
  }, [allBooks, cancelledBooks, tab, search, visao])

  const alertas = useMemo(() => resumoAlertas(filtered), [filtered])
  const pageCount  = Math.max(1, Math.ceil(filtered.length / PER_PAGE))
  const safePage   = Math.min(page, pageCount)
  const pageItems  = filtered.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE)

  // Unidades da lista (mobile e desktop): itens do mesmo pedido (order_group_id)
  // com 2+ serviços viram um bloco "Combo"; o resto fica avulso. Assim o combo
  // não aparece espalhado — nem em cards soltos nem em linhas soltas na tabela.
  const unidadesLista = (() => {
    const grupos = new Map()
    const ordem  = []
    for (const b of pageItems) {
      const gid = b.order_group_id
      const ehCombo = gid && (comboSizes.get(gid) || 0) >= 2
      if (ehCombo) {
        if (!grupos.has(gid)) { grupos.set(gid, []); ordem.push({ type: 'combo', gid }) }
        grupos.get(gid).push(b)
      } else {
        ordem.push({ type: 'single', b })
      }
    }
    return ordem.map((u) => u.type === 'combo' ? { ...u, items: grupos.get(u.gid) } : u)
  })()

  const idsReembolso = (tab === 'cancelled' && user?.user_type === 'admin'
    ? (visao === 'agenda' ? filtered : pageItems).slice(0, 100).map(b=>b.id) : [])
  const resumoReembolsos = useQuery({
    queryKey:['reembolsos-manuais-resumo', idsReembolso],
    queryFn:()=>api.resumoReembolsosManuais(idsReembolso),
    enabled:idsReembolso.length>0,
    retry:false,
  }).data
  const propsReembolso = user?.user_type === 'admin'
    ? { resumoReembolsos, onReembolso:setReservaReembolso } : {}

  // Despachadas (aba) = com OS e ainda NÃO iniciadas; as em andamento têm aba
  // própria ("Iniciadas").
  const dispatchedOnly = paidBooks.filter((b) => hasOS(b) && b.status_operational !== 'in_progress' && b.status_operational !== 'completed')

  const activeBooks = allBooks.filter((b) => b.status_operational !== 'completed')
  const TABS = [
    { key: 'novas',      label: 'Novas',        count: novasCount,             dot: 'bg-brand' },
    { key: 'active',     label: 'Ativas',       count: activeBooks.length,     dot: '' },
    { key: 'pending',    label: 'Sem despacho',   count: awaitingDispatch.length, dot: 'bg-amber-500' },
    { key: 'started',    label: 'Em andamento', count: inProgress.length,      dot: 'bg-orange-500' },
    { key: 'dispatched', label: 'Despachadas',  count: dispatchedOnly.length,  dot: 'bg-blue-500' },
    { key: 'done',       label: 'Concluídas',   count: done.length,            dot: 'bg-green-500' },
    { key: 'cancelled',  label: 'Canceladas',   count: cancelledBooks.length,  dot: 'bg-gray-400' },
    { key: 'all',        label: 'Todas',        count: allBooks.length,        dot: '' },
  ]
  // Abas primárias (visíveis) + as extras, atrás de "Mais filtros".
  const PRIMARY_KEYS = [...(vencida ? [] : ['novas']), 'active', 'pending', 'started']
  const primaryTabs  = TABS.filter((t) => PRIMARY_KEYS.includes(t.key))
  const moreTabs     = TABS.filter((t) => t.key !== 'novas' && !PRIMARY_KEYS.includes(t.key))
  const moreActive   = moreTabs.some((t) => t.key === tab)

  const TODAY = diaDeHoje() // a cada desenho: a tela aberta passa da meia-noite
  const antecipado = antesDaData(confirmStart, TODAY)
  function changeDate(days) {
    const base = date === 'all' ? TODAY : date
    const d    = new Date(base + 'T12:00:00')
    d.setDate(d.getDate() + days)
    setDate(format(d, 'yyyy-MM-dd')); setPage(1)
  }

  if (isLoading) return <PageSpinner />

  return (
    <div className="space-y-4">

      <Modal open={!!avisoLink} onClose={limparLink} title={avisoLink?.titulo} size="sm">
        <p className="text-[15px] leading-relaxed text-gray-700">{avisoLink?.texto}</p>
        <button type="button" onClick={limparLink} className="mt-5 h-12 w-full rounded-xl bg-brand text-[15px] font-bold text-white">Entendi</button>
      </Modal>
      {['admin','operator','seller'].includes(user?.user_type)&&<ControleSinais key={user.id} admin={user.id} operador={user.user_type!=='admin'}/>} 
      {verOrdemHml&&<OrdemDespachoSinalHml key={`${user.id}:${alvoOrdemHml}`} reservaId={alvoOrdemHml}/>}
      {verCancelamentoHml && !pedidoCancelamentoHml.isPending && <PedidoCancelamentoSinalHml key={`${user.id}:${alvoCancelamentoHml}`} pedido={pedidoCancelamentoHml.data} encaminhar={motivo=>api.encaminharCancelamentoSinalHml(alvoCancelamentoHml,motivo)} atualizar={()=>pedidoCancelamentoHml.refetch()}/>}
      {podeMostrarPrevia &&
        <PreviaOrdemPixPrivado key={`${user.id}:${PILOTO_PRIVADO_PIX_ID}`} id={PILOTO_PRIVADO_PIX_ID} adminId={user.id} semAvisoIndisponivel />}

      {/* ── Hoje + próxima saída (no lugar dos 4 cartões de contagem) ── */}
      {/* Novas solicitações em destaque no topo (aceitar sem precisar abrir a aba "Novas"). */}
      {frota?.sem_servico && <Link to="/loja" className="flex items-center gap-3 rounded-2xl bg-[#121214] p-4 text-white">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10"><Store size={19} className="text-brand" aria-hidden="true"/></span>
        <span className="min-w-0 flex-1"><span className="block text-[15px] font-bold">Escolha com o que a sua agência trabalha</span><span className="block text-[13px] text-white/65">Marque a frota e ligue os passeios e translados: só chegam pedidos do que você faz.</span></span>
        <ChevronRight size={18} className="shrink-0 text-white/50" aria-hidden="true"/>
      </Link>}
      {!vencida && <NovasSolicitacoes onAbrirNovas={() => { abrirNovas(); setTimeout(() => document.getElementById('painel-reservas')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }} />}
      <ResumoHoje reservas={listaFiltrada && agendaInteira ? filaSaidas : allBooks} reservasDaFila={listaFiltrada && agendaInteira ? filaSaidas : allBooks} onDespachar={setAssign} onIniciar={(bk) => setConfirmStart(bk)} onConcluir={(bk) => setConfirmComplete(bk)} soConcluir={vencida} reputacao={repSummary?.rating_count > 0 ? repSummary : null} />

      {/* ── Reputação (resumo) — no PC ela fica dentro do cartão do dia ── */}
      {repSummary?.rating_count > 0 && (
        <Link
          to="/reputacao"
          className="flex items-center gap-4 bg-white rounded-2xl border border-gray-100 shadow-sm px-5 py-4 hover:border-amber-200 transition-colors lg:hidden"
        >
          <div className="flex items-center gap-2">
            <span className="text-3xl font-extrabold text-gray-900 leading-none">{String(repSummary.rating_average).replace('.', ',')}</span>
            <div className="flex flex-col">
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star key={s} size={13}
                    className={s <= Math.round(repSummary.rating_average) ? 'fill-amber-400 text-amber-400' : 'text-gray-200'} />
                ))}
              </div>
              <span className="text-[11px] text-gray-400 mt-0.5">
                {plural(repSummary.rating_count, 'avaliação', 'avaliações')}
              </span>
            </div>
          </div>
          <p className="text-[13px] text-gray-500 hidden sm:block">Sua reputação</p>
          <span className="ml-auto text-[13px] font-semibold text-brand flex items-center gap-1">
            Ver avaliações <ChevronRight size={15} />
          </span>
        </Link>
      )}

      {/* ── Tabela de reservas ──────────────────────────── */}
      <div id="painel-reservas" className="scroll-mt-4 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        {/* Header da tabela */}
        <div className="px-5 pt-4 pb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold text-gray-900 flex items-center gap-2">
            Reservas
            <span className="shrink-0 whitespace-nowrap text-[11px] font-semibold text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">
              {allBooks.length} {allBooks.length === 1 ? 'reserva' : 'reservas'}
            </span>
          </h2>
          <div className="flex items-center gap-2">
            {isFetching && !isLoading && <Loader2 size={14} className="animate-spin text-gray-400" aria-label="Atualizando" />}
            {tab !== 'novas' && (
              <div className="flex rounded-full bg-gray-100 p-0.5" role="group" aria-label="Forma de ver as reservas">
                {[['agenda', 'Calendário'], ['lista', 'Lista']].map(([v, rotulo]) => (
                  <button key={v} type="button" aria-pressed={visao === v} onClick={() => setVisao(v)}
                    className={`rounded-full px-3 py-1.5 text-[12px] font-bold transition-colors ${visao === v ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>{rotulo}</button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Busca + botão de filtros — não aplica à aba "Novas". */}
        {tab !== 'novas' && (
        <div className="px-5 pb-3 flex items-center gap-2">
          <div className="flex-1 flex items-center gap-2 border border-gray-200 rounded-xl px-3 h-11 bg-white focus-within:border-brand">
            <Search size={16} className="text-gray-400 shrink-0" />
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1) }}
              placeholder="Buscar cliente ou código…"
              className="flex-1 text-sm text-gray-700 bg-transparent outline-none placeholder-gray-400"
            />
          </div>
          <button
            onClick={() => setShowMore((v) => !v)}
            className={`h-11 w-11 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
              showMore || moreActive ? 'border-brand text-brand bg-brand/5' : 'border-gray-200 text-gray-500 hover:bg-gray-50 bg-white'
            }`}
            title="Mais filtros"
            aria-label="Mais filtros"
          >
            <SlidersHorizontal size={18} />
          </button>
        </div>
        )}

        {/* Data (só na lista; o calendário já escolhe o dia) — junto da lista que ela filtra */}
        {visao !== 'agenda' && tab !== 'novas' && (
        <div className="px-5 pb-3 flex items-center flex-wrap gap-2">
          {[['all', 'Todas', 'Todas as datas'], [TODAY, 'Hoje', 'Só hoje']].map(([v, rotulo, dica]) => (
            <button key={rotulo} type="button" aria-label={dica} aria-pressed={date === v} onClick={() => { setDate(v); setPage(1) }}
              className={`h-9 px-3.5 rounded-full text-[13px] font-semibold border transition-colors ${
                date === v ? 'bg-[#121214] text-white border-[#121214]' : 'border-gray-200 text-gray-500 hover:bg-gray-50 bg-white'
              }`}>{rotulo}</button>
          ))}
          <div className="flex items-center border border-gray-200 rounded-full overflow-hidden bg-white">
            <button type="button" aria-label="Dia anterior" onClick={() => changeDate(-1)} className="p-2 hover:bg-gray-50 text-gray-500"><ChevronLeft size={16} /></button>
            <input
              type="date"
              aria-label="Escolher a data"
              value={date === 'all' ? TODAY : date}
              onChange={(e) => { setDate(e.target.value || 'all'); setPage(1) }}
              className={`px-1 text-[13px] font-medium bg-transparent focus:outline-none ${date === 'all' ? 'text-gray-400' : 'text-gray-700'}`}
            />
            <button type="button" aria-label="Próximo dia" onClick={() => changeDate(1)} className="p-2 hover:bg-gray-50 text-gray-500"><ChevronRight size={16} /></button>
          </div>
        </div>
        )}

        {/* Abas primárias + "Mais filtros" — uma linha só, rolável na horizontal */}
        <div className="px-5 pb-3 flex items-center gap-2 overflow-x-auto scrollbar-hide lg:flex-wrap lg:overflow-visible">
          {primaryTabs.map((t) => [(
            <button
              key={t.key}
              onClick={() => { setTab(t.key); setPage(1); setAlerta(null) }}
              className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-full text-[13px] font-semibold border transition-colors flex items-center gap-1.5 ${
                tab === t.key ? 'border-brand text-brand bg-brand/5' : 'border-gray-200 text-gray-500 hover:bg-gray-50 bg-white'
              }`}
            >
              {t.dot && <span className={`w-1.5 h-1.5 rounded-full ${t.dot}`} />}
              {t.label}
              {t.count > 0 && (
                <span className={`text-[10px] px-1.5 rounded-full ${tab === t.key ? 'bg-brand/10 text-brand' : 'bg-gray-100 text-gray-500'}`}>{t.count}</span>
              )}
            </button>
          ),
          // No calendário, os alertas entram logo depois de "Ativas": Vencidas,
          // Atenção (24h) e Pagamento — tocar mostra só essas reservas.
          t.key === 'active' && visao === 'agenda' && tab !== 'novas' && ALERTAS.map(({ nivel, rotulo, Icone, chip, chipAtivo }) => {
            const on = alerta === nivel
            const n = alertas[nivel]
            return (
              <button key={nivel} type="button" aria-pressed={on} disabled={!n && !on}
                onClick={() => setAlerta(on ? null : nivel)}
                className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-full text-[13px] font-semibold border transition-colors flex items-center gap-1.5 disabled:opacity-45 ${on ? chipAtivo : chip}`}>
                <Icone size={13} aria-hidden="true" />{rotulo}
                <span className={`text-[10px] px-1.5 rounded-full font-bold ${on ? 'bg-white/25' : 'bg-white/70'}`}>{n}</span>
              </button>
            )
          })])}
          {/* Tipo de serviço (antes era uma caixa de seleção em cima da tela) */}
          {tab !== 'novas' && [['tour', 'Passeios'], ['transfer', 'Transfers']].map(([v, rotulo]) => (
            <button key={v} type="button" aria-pressed={serviceType === v}
              onClick={() => setType(serviceType === v ? '' : v)}
              className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-full text-[13px] font-semibold border transition-colors ${
                serviceType === v ? (v === 'tour' ? 'border-orange-500 bg-orange-500 text-white' : 'border-blue-600 bg-blue-600 text-white')
                  : (v === 'tour' ? 'border-orange-200 bg-orange-50 text-orange-700' : 'border-blue-200 bg-blue-50 text-blue-700')}`}>
              {rotulo}
            </button>
          ))}
          <button
            onClick={() => setShowMore((v) => !v)}
            className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-full text-[13px] font-semibold border transition-colors flex items-center gap-1.5 ${
              moreActive ? 'border-brand text-brand bg-brand/5' : 'border-gray-200 text-gray-500 hover:bg-gray-50 bg-white'
            }`}
          >
            <SlidersHorizontal size={13} /> Mais filtros
            <ChevronRight size={14} className={`transition-transform ${showMore ? 'rotate-90' : ''}`} />
          </button>
        </div>

        {/* Painel de filtros extras */}
        {showMore && (
          <div className="px-5 pb-3 flex items-center gap-2 flex-wrap">
            {moreTabs.map((t) => (
              <button
                key={t.key}
                onClick={() => { setTab(t.key); setPage(1); if (t.key === 'cancelled') { setVisaoState('lista'); setDate('all'); setAlerta(null) } }}
                className={`px-3.5 py-2 rounded-full text-[13px] font-semibold border transition-colors flex items-center gap-1.5 ${
                  tab === t.key ? 'border-brand text-brand bg-brand/5' : 'border-gray-200 text-gray-500 hover:bg-gray-50 bg-white'
                }`}
              >
                {t.label}
                {t.count > 0 && (
                  <span className={`text-[10px] px-1.5 rounded-full ${tab === t.key ? 'bg-brand/10 text-brand' : 'bg-gray-100 text-gray-500'}`}>{t.count}</span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* Aba "Novas": reaproveita a tela de Solicitações embutida (aceitar +
            cotações). As demais abas mostram o pipeline (tabela/cards). */}
        {tab === 'novas' ? (
          <div className="p-3 sm:p-4 bg-gray-50/60">
            <Reservas soNovas cotacaoDoLink={doLink?.tipo === 'cotar' ? doLink.id : null} onFecharDoLink={limparLink} />
          </div>
        ) : visao === 'agenda' ? (
          <div className="p-3 sm:p-4 bg-gray-50/60">
            <AgendaOperacao
              reservas={filtered}
              filtro={alerta}
              onFiltro={setAlerta}
              busca={search.trim()}
              onLimparBusca={() => setSearch('')}
              renderReserva={(b) => (
                <BookingCardMobile {...propsReembolso} b={b} onAssign={setAssign} onStart={(bk) => setConfirmStart(bk)} onComplete={(bk) => setConfirmComplete(bk)}
                  onAceitar={abrirNovas} starting={startMut.isPending} operador={operador} comboSize={b.order_group_id ? (comboSizes.get(b.order_group_id) || 0) : 0} />
              )}
            />
          </div>
        ) : (
        <>
        {/* Cards (mobile) — cada reserva é um bloco separado; combos vêm juntos */}
        <div className="md:hidden p-3 space-y-3 bg-gray-50/60">
          {unidadesLista.map((u) => u.type === 'combo' ? (
            <div key={`g-${u.gid}`} className="rounded-2xl border border-violet-200 bg-white overflow-hidden shadow-sm">
              <div className="bg-violet-50 px-4 py-2 flex items-center gap-1.5 border-b border-violet-100">
                <Package size={13} className="text-violet-600" />
                <span className="text-[11px] font-bold text-violet-700">
                  Combo #{comboShort(u.gid)} · {comboSizes.get(u.gid) || u.items.length} serviços
                </span>
              </div>
              <div className="divide-y divide-gray-100">
                {u.items.map((b) => (
                  <BookingCardMobile {...propsReembolso} key={b.id} b={b} onAssign={setAssign} onStart={(bk) => setConfirmStart(bk)} onComplete={(bk) => setConfirmComplete(bk)} onAceitar={abrirNovas} starting={startMut.isPending} operador={operador} comboSize={0} />
                ))}
              </div>
            </div>
          ) : (
            <div key={u.b.id} className="rounded-2xl border border-gray-100 bg-white overflow-hidden shadow-sm">
              <BookingCardMobile {...propsReembolso} b={u.b} onAssign={setAssign} onStart={(bk) => setConfirmStart(bk)} onComplete={(bk) => setConfirmComplete(bk)} onAceitar={abrirNovas} starting={startMut.isPending} operador={operador} comboSize={0} />
            </div>
          ))}
          {pageItems.length === 0 && (
            <div className="py-16 text-center">
              <CheckCircle2 size={36} className="mx-auto text-gray-200 mb-2" />
              <p className="text-gray-400 text-sm">Nenhuma reserva nesta visão.</p>
            </div>
          )}
        </div>

        {/* Tabela (desktop) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="text-[11px] font-bold text-gray-400 uppercase tracking-wide">
                <th className="text-left py-2 pl-5 pr-3 font-bold">Cliente</th>
                <th className="text-left py-2 px-3 font-bold">Status</th>
                <th className="text-left py-2 px-3 font-bold">Data</th>
                <th className="text-left py-2 px-3 font-bold">Serviço</th>
                <th className="text-right py-2 px-3 font-bold">Valor</th>
                <th className="text-right py-2 pl-3 pr-5 font-bold">Ações</th>
              </tr>
            </thead>
            {/* Combos vêm juntos: um cabeçalho do pedido + as pernas (o badge
                por linha fica suprimido, comboSize=0, pois o cabeçalho já mostra). */}
            {unidadesLista.map((u) => u.type === 'combo' ? (
              <tbody key={`g-${u.gid}`}>
                <tr className="bg-violet-50/70">
                  <td colSpan={6} className="py-1.5 pl-5 pr-3">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-violet-700">
                      <Package size={12} /> Combo #{comboShort(u.gid)} · {comboSizes.get(u.gid) || u.items.length} serviços
                    </span>
                  </td>
                </tr>
                {u.items.map((b) => <BookingRow {...propsReembolso} key={b.id} b={b} onAssign={setAssign} onStart={(bk) => setConfirmStart(bk)} onComplete={(bk) => setConfirmComplete(bk)} onAceitar={abrirNovas} starting={startMut.isPending} operador={operador} comboSize={0} />)}
              </tbody>
            ) : (
              <tbody key={u.b.id}>
                <BookingRow {...propsReembolso} b={u.b} onAssign={setAssign} onStart={(bk) => setConfirmStart(bk)} onComplete={(bk) => setConfirmComplete(bk)} onAceitar={abrirNovas} starting={startMut.isPending} operador={operador} comboSize={0} />
              </tbody>
            ))}
          </table>

          {pageItems.length === 0 && (
            <div className="py-16 text-center">
              <CheckCircle2 size={36} className="mx-auto text-gray-200 mb-2" />
              <p className="text-gray-400 text-sm">Nenhuma reserva nesta visão.</p>
            </div>
          )}
        </div>

        {/* Paginação */}
        {filtered.length > PER_PAGE && (
          <div className="px-5 py-3 flex items-center justify-between border-t border-gray-50">
            <span className="text-[13px] text-gray-400">Página {safePage} de {pageCount}</span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="px-3 py-1.5 text-[13px] font-semibold border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Anterior
              </button>
              <button
                onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                disabled={safePage >= pageCount}
                className="px-3 py-1.5 text-[13px] font-semibold border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Próxima
              </button>
            </div>
          </div>
        )}
        </>
        )}
      </div>

      {reservaReembolso && user?.user_type === 'admin' && <ReembolsoManual key={reservaReembolso.id} reserva={reservaReembolso} onClose={()=>setReservaReembolso(null)} />}

      {/* ── Modal Ordem de Serviço (pós-despacho) ──────── */}
      <Modal open={!!dispatchedBooking} onClose={closeDispatch} title="Ordem de Serviço gerada" size="sm">
        {dispatchedBooking && savedForm && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 p-4 bg-green-50 border border-green-200 rounded-xl">
              <div className="w-10 h-10 bg-green-100 rounded-full flex items-center justify-center shrink-0">
                <FileText size={18} className="text-green-600" />
              </div>
              <div>
                <p className="font-bold text-green-800 text-sm">Despacho confirmado!</p>
                <p className="text-green-600 text-xs mt-0.5">
                  OS Nº {dispatchedBooking.booking_code} · {dispatchedBooking.users?.full_name}
                </p>
              </div>
            </div>

            <p className="text-sm text-gray-500 text-center">Ordem de Serviço</p>

            <button
              onClick={() => downloadOrderPDF(dispatchedBooking, savedForm, operador)}
              className="w-full flex items-center gap-3 p-3.5 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl transition-colors text-left"
            >
              <div className="w-9 h-9 bg-gray-200 rounded-lg flex items-center justify-center shrink-0">
                <Download size={16} className="text-gray-600" />
              </div>
              <div>
                <p className="text-sm font-semibold text-gray-800">Baixar PDF</p>
                <p className="text-xs text-gray-400">Salvar OS-{dispatchedBooking.booking_code}.pdf</p>
              </div>
            </button>

            {/* Um botão só: envia a OS em PDF ao cliente E ao motorista pelo
                Z-API. Os dois anteriores apenas abriam a conversa e exigiam
                anexar o arquivo à mão. */}
            <SendOsButton
              booking={dispatchedBooking}
              form={savedForm}
              operador={operador}
              variant="block"
            />

            <button onClick={closeDispatch} className="w-full text-sm text-gray-400 hover:text-gray-600 py-2 transition-colors">
              Fechar
            </button>
          </div>
        )}
      </Modal>

      {/* Modal de despacho — compartilhado com a tela Despacho */}
      <DespacharModal
        booking={assignModal}
        operador={operador}
        onClose={() => setAssign(null)}
        onDone={() => qc.invalidateQueries({ queryKey: ['operational'] })}
      />

      {/* Confirmação antes de iniciar a corrida (evita toque acidental) */}
      {confirmStart && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setConfirmStart(null)} />
          <div role="dialog" aria-modal="true" aria-labelledby="titulo-iniciar" className="relative bg-white rounded-2xl shadow-xl w-full max-w-xs p-5 text-center">
            <div className={`w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-3 ${antecipado ? 'bg-amber-100' : 'bg-green-100'}`}>
              {antecipado ? <AlertTriangle size={22} className="text-amber-600" /> : <Play size={22} className="text-green-600" />}
            </div>
            <h3 id="titulo-iniciar" className="text-[16px] font-bold text-gray-900">{antecipado ? 'Iniciar antes da data?' : 'Iniciar serviço?'}</h3>
            <p className="mt-1.5 text-[14px] font-semibold leading-snug text-gray-900">{nomeServico(confirmStart)}</p>
            <p className="text-[13px] text-gray-500 leading-snug">
              {confirmStart.users?.full_name || 'Cliente'} · {confirmStart.booking_code}
              <br />{quandoBR(confirmStart.service_date, confirmStart.service_time)}
            </p>
            {confirmStart.service_date && confirmStart.service_date !== TODAY && (
              <p role="alert" className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[13px] font-semibold leading-snug text-amber-900">
                Este serviço {antecipado ? <>é só <strong className="font-extrabold">{antecipado}</strong></> : 'era para outro dia'}. Ao iniciar, o cliente recebe o aviso de que começou.
              </p>
            )}
            {!antecipado && <p className="mt-3 text-[13px] text-gray-500 leading-snug">
              Confirme que o cliente embarcou. Quem executa não precisa acessar a plataforma.
            </p>}
            {/* Antes da data, o botão principal é voltar: iniciar pede um toque pensado. */}
            <div className={`mt-4 flex gap-2 ${antecipado ? 'flex-col-reverse' : 'flex-col'}`}>
              <button
                type="button"
                onClick={() => startMut.mutate(confirmStart.id)}
                disabled={startMut.isPending}
                className={`w-full font-bold rounded-xl py-3 text-[14px] active:scale-[0.98] transition-transform disabled:opacity-60 ${antecipado ? 'border border-amber-300 bg-white text-amber-800' : 'bg-green-600 text-white'}`}
              >
                {startMut.isPending ? 'Iniciando…' : antecipado ? 'Iniciar mesmo assim' : 'Iniciar serviço'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmStart(null)}
                disabled={startMut.isPending}
                className={`w-full rounded-xl text-[14px] active:scale-95 transition-transform disabled:opacity-60 ${antecipado ? 'bg-gray-900 py-3 font-bold text-white' : 'py-2.5 font-semibold text-gray-500'}`}
              >
                {antecipado ? 'Voltar' : 'Cancelar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Conclusão da corrida — PIN do cliente + confirmação de quem executou
          (mesmo modal da tela de Despacho). */}
      <ConfirmarExecutor
        booking={confirmComplete}
        executores={executores}
        isSending={completeMut.isPending}
        errorMsg={completeMut.isError ? (completeMut.error?.message || 'Não foi possível concluir.') : ''}
        onCancel={() => { setConfirmComplete(null); completeMut.reset() }}
        onConfirm={(executor, pin) => completeMut.mutate({ id: confirmComplete.id, executor, pin })}
      />

      {/* Toast de feedback (iniciar corrida) */}
      {toast && (
        <div className="fixed bottom-5 inset-x-0 z-[70] px-4 flex justify-center pointer-events-none">
          <div className={`rounded-xl px-4 py-3 text-[13px] font-semibold shadow-lg ${
            toast.type === 'ok' ? 'bg-green-600 text-white' : 'bg-red-600 text-white'
          }`}>
            {toast.text}
          </div>
        </div>
      )}
    </div>
  )
}

function ControleSinais({admin,operador}){
 const [erro,setErro]=useState('')
 const [filtro,setFiltro]=useState('')
 const [ocupado,setOcupado]=useState(false)
 const q=useQuery({queryKey:['sinais-admin',admin],queryFn:()=>api.sinaisAdmin(),refetchInterval:60000,retry:1,gcTime:0})
 // Pagou o valor completo pela loja: não há saldo a receber, só o Admin precisa ver.
 const lista=(Array.isArray(q.data?.lista)?q.data.lista:[]).filter(x=>!operador||x.saldo>0)
 const pendente=x=>x.pedido&&!x.decisao&&!x.cancelada
 const moeda=n=>(n/100).toLocaleString('pt-BR',{currency:'BRL',style:'currency'})
 const nomes={embarcar:'Confirmar embarque',concluir:'Concluir teste',pedir:'Abrir revisão',aprovar:'Aprovar cancelamento',recusar:'Recusar cancelamento',receber:'Confirmar saldo recebido'}
 async function agir(x,acao){
  const texto=x.teste&&acao==='embarcar'?'Simular embarque sem acionar motorista?':x.teste&&acao==='receber'?'Registrar saldo simulado, sem movimentar dinheiro?':acao==='embarcar'&&!x.teste?'Confirma que o cliente embarcou com o motorista designado?':acao==='receber'?'Conferi que o motorista recebeu '+moeda(x.saldo)+' presencialmente. Registrar sem cobrar novamente?':nomes[acao]+'? Nenhum valor será devolvido automaticamente.'
  if(ocupado||!window.confirm(x.codigo+' · '+texto))return
  setOcupado(true);setErro('')
  try{await api.decidirSinal(x.id,{acao,conferido:true,...(acao==='receber'?{centavos:x.saldo}:{})})}
  catch(e){setErro(e.message||'Confira a situação antes de repetir.')}
  finally{await q.refetch();setOcupado(false)}
 }
 // Operador sem nenhum saldo presencial: o quadro some, em vez de ocupar o topo
 // da tela dizendo "0 pendentes". Com um item na lista (ou erro), ele aparece.
 if(operador&&!lista.length&&!q.isError&&!erro)return null
 return <details className="rounded-2xl border bg-white p-4">
  <summary className="cursor-pointer font-bold">{operador?'Saldos presenciais · '+lista.filter(x=>x.saldo>0&&x.iniciado&&!x.recebido&&!x.cancelada&&!pendente(x)).length+' pendentes':'Sinais e cancelamentos · '+lista.filter(pendente).length+' em revisão'}</summary>
  <p className="my-2 text-sm">{operador?'Identifique o motorista no despacho. Após o embarque, inicie a corrida e confirme o saldo somente quando o recebimento for informado.':'A aprovação cancela a reserva. Confira a agenda e avise os envolvidos. Qualquer devolução exige análise separada.'}</p>
  {!operador&&<ControleSinaisExternos adminId={admin}/>}
  <input aria-label="Código da reserva" className="rounded-xl border p-2 w-full" placeholder="Buscar pelo código da reserva" value={filtro} onChange={e=>setFiltro(e.target.value)}/>
  <button type="button" className="my-2 text-sm font-bold" onClick={()=>q.refetch()}>Atualizar lista</button>
  {(erro||q.isError)&&<p role="alert" className="text-red-700">{erro||'Consulta indisponível. Atualize a lista.'}</p>}
  {q.isPending?'Consultando…':!lista.length&&!q.isError?'Nenhum plano de sinal.':null}
  <div className="max-h-96 overflow-auto">{lista.filter(x=>String(x.codigo).toLowerCase().includes(filtro.trim().toLowerCase())).map(x=>{
   const botao=a=><button type="button" disabled={ocupado||q.isError||q.isFetching} className="rounded-xl border px-3 py-2 font-semibold disabled:opacity-50" onClick={()=>agir(x,a)}>{a==='embarcar'&&x.teste?'Simular embarque':a==='receber'&&x.teste?'Simular saldo recebido':nomes[a]}</button>
   return <article key={x.id} className="border-t py-3 text-sm">
    <strong>{x.codigo} · {x.data?.split('-').reverse().join('/')}</strong>
    {x.whatsapp&&<p className="text-gray-600">Cotação fechada pelo WhatsApp</p>}
    {x.teste&&<p className="text-amber-800">Teste isolado · Pix real, saldo simulado{x.concluido?' · Concluído':''}</p>}
    {x.pendencia&&<p>Conferir pagamento no Mercado Pago.</p>}
    <p>{x.saldo===0?'Valor completo':'Sinal'} {moeda(x.sinal)} · {x.pago?'Confirmado':'Sem confirmação'}</p>
    <p>{x.saldo===0?'Sem saldo no embarque':<>Saldo {moeda(x.saldo)} · {x.recebido?'Recebido em '+new Date(x.recebido).toLocaleString('pt-BR'):x.cancelada?'Reserva cancelada':'Recebimento não registrado'}</>}</p>
    <p className="font-semibold">{x.cancelada?'Cancelada':pendente(x)?'Em revisão':x.decisao==='recusar'?'Cancelamento recusado':'Sem pedido'}</p>
    {!x.cancelada&&<div className="mt-2 flex flex-wrap gap-2">
     {operador?(pendente(x)?<span>Em análise pelo Admin</span>:x.pago&&!x.recebido&&!x.pendencia&&(x.iniciado?botao('receber'):<span>Aguardando início pelo operador.</span>)):pendente(x)?<>{!x.iniciado&&!x.recebido&&botao('aprovar')}{botao('recusar')}</>:<>
      {!x.pedido&&!x.iniciado&&botao('pedir')}
      {x.manual&&x.teste&&x.recebido&&!x.concluido&&botao('concluir')}
      {!x.whatsapp&&!x.recebido&&x.pago&&(x.iniciado?x.saldo>0&&botao('receber'):x.manual?botao('embarcar'):<span>Aguardando embarque ou início registrado.</span>)}
     </>}
    </div>}
   </article>
  })}</div>
 </details>
}

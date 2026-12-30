// Novas solicitações no topo da tela de Operações: um carrossel de cartões
// com o botão Aceitar. Antes elas ficavam escondidas na aba "Novas" e o
// operador só via se fosse procurar. Ao aceitar, o cartão sai do carrossel na
// hora e a reserva entra em Ativas (aguardando o cliente pagar).
// Pedido com vários serviços (combo) e cotação que precisa de valor abrem a
// aba "Novas", onde já existe o fluxo completo.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, CalendarCheck, Car, Users, MapPin, Check, Loader2, ChevronRight, Package, Calculator, Clock, Star } from 'lucide-react'
import { operatorQuoteRows, transferLegLabel } from '../lib/operatorQuoteGroups.mjs'
import { api } from '../lib/api'
import { horarioCotacao } from '../lib/cotacaoHorario.mjs'
import { useAgoraCotacoes } from '../lib/useAgoraCotacoes'
import { prioridade } from '../lib/servicoProprio'
import { pessoas as nPessoas, tipoServico } from '../lib/textos'
import { useCarrossel } from '../lib/useCarrossel'
import { useAuth } from '../contexts/AuthContext'
import { ehVendedor } from '../lib/vendedores'
import { Setas } from './Carrossel'
import { Avatar } from './vendedores/pecas'
import { BotaoRecusar, FaixaDaFila, podeAceitar, textoAceite, useRecusar } from './fila/NaFila'
import { casa, filaDoPedido } from '../lib/cooperativa'

const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const lista = (raw) => (Array.isArray(raw) ? raw : (raw?.data || []))
const quando = (d, t) => [d ? new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }) : null, t ? String(t).slice(0, 5) : null].filter(Boolean).join(' · ')
function prazo(expira, agora) {
  if (!expira) return null
  const min = Math.round((new Date(expira) - agora) / 60000)
  if (!Number.isFinite(min)) return null
  if (min <= 0) return 'prazo de aceite terminando'
  return min < 60 ? `aceite em até ${min} min` : `aceite em até ${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`
}

export default function NovasSolicitacoes({ onAbrirNovas }) {
  const qc = useQueryClient()
  const agora = useAgoraCotacoes()
  const { user } = useAuth(), vendedor = ehVendedor(user), daLoja = vendedor ? `Da loja da ${casa(user)}` : 'Da sua loja'
  const { data: ob } = useQuery({ queryKey: ['operator-bookings'], queryFn: () => api.getOperatorBookings(), refetchInterval: 8000, staleTime: 3000 })
  const { data: tq } = useQuery({ queryKey: ['quotes-pending'], queryFn: () => api.getPendingQuotes(), refetchInterval: 20000 })
  const { data: pq } = useQuery({ queryKey: ['tour-quotes-pending'], queryFn: () => api.getPendingTourQuotes(), refetchInterval: 20000 })
  const [saindo, setSaindo] = useState(() => new Set()) // aceitas agora: somem na hora
  const [aceitando, setAceitando] = useState(null)
  const [aviso, setAviso] = useState(null)
  const [indice, setIndice] = useState(0)
  const trilho = useRef(null)

  const recusar = useRecusar({ onFeito: (texto) => setAviso({ ok: true, texto }), onErro: (texto) => setAviso({ ok: false, texto }) })

  const cartoes = useMemo(() => {
    const pend = (ob?.pending || [])
    const grupos = new Map(), soltos = []
    for (const it of pend) {
      if (it.order_group_id) { if (!grupos.has(it.order_group_id)) grupos.set(it.order_group_id, []); grupos.get(it.order_group_id).push(it) }
      else soltos.push(it)
    }
    const out = []
    for (const [gid, itens] of grupos) {
      if (itens.length === 1) soltos.push(itens[0])
      else out.push({ tipo: 'combo', id: 'g-' + gid, itens })
    }
    for (const b of soltos) out.push({ tipo: 'reserva', id: b.kind === 'leg' ? 'l-' + b.leg_id : 'b-' + b.id, b })
    const cot = [...lista(tq).map((q) => ({ ...q, _kind: 'transfer' })), ...lista(pq).map((q) => ({ ...q, _kind: 'tour' }))]
      .filter((q) => q.status === 'pending_quote' && !q.proposta_whatsapp && horarioCotacao(q, agora) === 'futuro')
    for (const row of operatorQuoteRows(cot)) out.push({ tipo: 'cotacao', id: row.key, q: row.quotes[0], grupo: row.groupId ? row.quotes : null })
    // Na cooperativa cada cartão diz de quem é a vez.
    return out.filter((c) => !saindo.has(c.id)).map((c) => ({ ...c, fila: filaDoPedido(c.itens || c.grupo || [c.b || c.q]) }))
  }, [ob, tq, pq, agora, saindo])

  const { rola, ponta, andar, aoMexer } = useCarrossel(trilho, cartoes.map((c) => c.id).join())
  useEffect(() => { if (indice > Math.max(0, cartoes.length - 1)) setIndice(Math.max(0, cartoes.length - 1)) }, [cartoes.length, indice])
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 4000); return () => clearTimeout(t) }, [aviso])

  async function aceitar(c) {
    if (aceitando || !podeAceitar(c.fila)) return
    const b = c.b; const leg = b.kind === 'leg'
    setAceitando(c.id)
    try {
      const r = await (leg ? api.acceptLeg(b.leg_id) : api.acceptBooking(b.id))
      setSaindo((s) => new Set(s).add(c.id))
      setAviso({ ok: true, texto: r?.aluguel ? 'Aceito! O aluguel está na aba Aluguel, esperando o cliente pagar o sinal.' : textoAceite(r, 'Aceita! Foi para Ativas — aguardando o cliente pagar.') })
      qc.invalidateQueries({ queryKey: ['operator-bookings'] })
      qc.invalidateQueries({ queryKey: ['operational'] })
      qc.invalidateQueries({ queryKey: ['fila'] })
      if (r?.aluguel) qc.invalidateQueries({ queryKey: ['aluguel-agencia'] })
    } catch (e) {
      qc.invalidateQueries({ queryKey: ['operator-bookings'] })
      setAviso({ ok: false, texto: /já foi aceita/i.test(e.message || '') && !c.fila ? 'Outra agência aceitou antes de você.' : (e.message || 'Não foi possível aceitar.') })
    } finally { setAceitando(null) }
  }
  const aoRolar = () => {
    const el = trilho.current; if (!el?.firstElementChild) return
    const passo = el.firstElementChild.getBoundingClientRect().width + 8
    setIndice(Math.max(0, Math.min(cartoes.length - 1, Math.round(el.scrollLeft / passo))))
  }

  const colegas = <Colegas lista={ob?.colegas} />
  if (!cartoes.length) return <>{aviso ? <p role="status" className={`rounded-2xl px-4 py-3 text-sm font-semibold ${aviso.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{aviso.texto}</p> : null}{colegas}</>

  return (
    <section aria-label="Novas solicitações" className="min-w-0">
      <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
        <h2 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-gray-700">
          <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand opacity-60" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-brand" /></span>
          {cartoes.length === 1 ? 'Nova solicitação' : `${cartoes.length} novas solicitações`}
        </h2>
        {cartoes.length > 1 && rola && <div className="flex items-center gap-1.5">
          <span className="min-w-10 text-center text-xs font-bold tabular-nums text-gray-600 lg:hidden" aria-live="polite">{indice + 1} / {cartoes.length}</span>
          <Setas ponta={ponta} andar={andar} voltar="Solicitação anterior" avancar="Próxima solicitação" />
        </div>}
      </div>
      <div ref={trilho} onScroll={aoRolar} {...aoMexer} className="flex min-w-0 snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain pb-1 [overflow-anchor:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {cartoes.map((c) => (
          <article key={c.id} className={`relative flex shrink-0 flex-col snap-start overflow-hidden rounded-2xl bg-gradient-to-br from-[#ff7a1a] to-[#e24a00] p-3.5 text-white shadow-[0_14px_30px_-18px_rgba(226,68,0,.8)] ${cartoes.length === 1 ? 'w-full' : 'w-[calc(100%-1.25rem)]'} sm:w-[360px] lg:w-[calc((100%-0.5rem)/2)] xl:w-[calc((100%-1rem)/3)]`}>
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-white/85">
              {c.tipo === 'cotacao' ? <><Calculator size={13} aria-hidden="true" />{c.q.da_loja ? daLoja : 'Cotação'} · {c.grupo ? 'ida e volta' : 'defina o valor'}</> : c.tipo === 'combo' ? <><Package size={13} aria-hidden="true" />Pedido com {c.itens.length} serviços{c.itens[0].da_loja && (vendedor ? ' · da loja da agência' : ' · da sua loja')}{c.itens[0].servico_proprio && (vendedor ? ' · serviço da agência' : ' · serviço seu')}</> : <><Bell size={13} aria-hidden="true" />{c.b.da_loja ? daLoja : c.b.servico_proprio ? (vendedor ? 'Serviço da agência' : 'Serviço seu') : 'Nova solicitação'}</>}
            </p>
            {c.tipo === 'reserva' && <Reserva b={c.b} agora={agora} />}
            {c.tipo === 'combo' && <div className="mt-1.5 space-y-0.5">{c.itens.slice(0, 3).map((b) => <p key={b.id} className="truncate text-[14px] font-bold">{b.service_name || 'Serviço'}</p>)}
              <p className="text-[12px] text-white/85">{quando(c.itens[0].service_date, c.itens[0].service_time)} · {brl(c.itens.reduce((t, b) => t + Number(b.total_amount || 0), 0))}</p></div>}
            {c.tipo === 'cotacao' && c.grupo && <div className="mt-1.5 space-y-2">
              {c.grupo.map(q => <div key={q.id} className="rounded-xl bg-black/10 px-2.5 py-2">
                <p className="text-[13px] font-bold">{transferLegLabel(q)} · {q.origin_place_name} → {q.destination_place_name}</p>
                <p className="text-[12px] text-white/85">{quando(q.service_date, q.service_time)} · {nPessoas(q.people_count)}</p>
              </div>)}
              {c.grupo.length === 1 && <p className="text-xs">Outro trecho não está nesta fila.</p>}
            </div>}
            {c.tipo === 'cotacao' && !c.grupo && <div className="mt-1.5">
              <p className="truncate text-[15px] font-bold">{c.q._kind === 'tour' ? (c.q.tour_name || 'Passeio personalizado') : [c.q.origin_place_name, c.q.destination_place_name].filter(Boolean).join(' → ') || 'Translado personalizado'}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[12px] text-white/85"><span className="inline-flex items-center gap-1"><CalendarCheck size={12} aria-hidden="true" />{quando(c.q.service_date, c.q.service_time) || 'data a definir'}</span>{c.q.people_count ? <span className="inline-flex items-center gap-1"><Users size={12} aria-hidden="true" />{nPessoas(c.q.people_count)}</span> : null}</p></div>}
            <FaixaDaFila fila={c.fila} escuro className="mt-2.5" />
            <div className="mt-auto flex items-center justify-between gap-2 pt-3">
              {c.tipo === 'reserva' ? <>
                <p className="text-[20px] font-extrabold tabular-nums">{brl(c.b.kind === 'leg' ? c.b.leg_price : c.b.total_amount)}</p>
                {!c.fila?.garantida && <button type="button" onClick={() => aceitar(c)} disabled={!!aceitando}
                  className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-white px-5 text-[15px] font-extrabold text-brand shadow active:scale-95 disabled:opacity-70">
                  {aceitando === c.id ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}Aceitar</button>}
              </> : <button type="button" onClick={onAbrirNovas} className="ml-auto inline-flex h-11 items-center gap-1.5 rounded-xl bg-white px-5 text-[14px] font-extrabold text-brand shadow active:scale-95">
                {c.tipo === 'cotacao' ? (c.grupo?.length === 2 ? 'Definir os 2 valores' : 'Definir valor') : 'Ver pedido'}<ChevronRight size={17} aria-hidden="true" /></button>}
            </div>
            <BotaoRecusar fila={c.fila} recusar={recusar} ocupado={!!aceitando} className="-mb-1.5 mt-1 text-[13.5px] text-white underline underline-offset-2" />
          </article>
        ))}
      </div>
      {aviso && <p role="status" className={`mt-2 rounded-xl px-3 py-2 text-[13px] font-semibold ${aviso.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{aviso.texto}</p>}
      {colegas}
    </section>
  )
}

// Vendedor: o que os colegas acabaram de pegar, para ninguém atender dobrado.
function Colegas({ lista }) {
  if (!lista?.length) return null
  return <ul aria-label="Pedidos com colegas" className="mt-2 space-y-2">{lista.slice(0, 3).map((b) => <li key={b.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-gray-100">
    <Avatar pessoa={b.vendedor} tam="h-9 w-9 text-xs" />
    <div className="min-w-0"><p className="truncate text-[13px] font-semibold text-gray-900">{b.vendedor.nome} está atendendo</p>
      <p className="truncate text-[12px] text-gray-500">{[b.service_name || (b.service_type === 'transfer' ? 'Translado' : 'Passeio'), quando(b.service_date, b.service_time), b.people_count && nPessoas(b.people_count)].filter(Boolean).join(' · ')}</p></div>
  </li>)}</ul>
}

function Reserva({ b, agora }) {
  const leg = b.kind === 'leg'
  const pessoas = leg ? b.pax_count : b.people_count
  const p = prazo(b.acceptance_expires_at, agora)
  return <div className="mt-1.5">
    <p className="truncate text-[15px] font-bold">{b.service_name || b.vehicle_name || tipoServico(b)}</p>
    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-white/85">
      <span className="inline-flex items-center gap-1"><CalendarCheck size={12} aria-hidden="true" />{quando(b.service_date, b.service_time) || '—'}</span>
      {pessoas ? <span className="inline-flex items-center gap-1"><Users size={12} aria-hidden="true" />{nPessoas(pessoas)}</span> : null}
    </p>
    {b.veiculos_pedidos && <p className="mt-0.5 flex items-center gap-1 text-[12px] font-semibold"><Car size={12} className="shrink-0" aria-hidden="true" /><span className="truncate">{b.aluguel ? `Aluguel · ${b.veiculos_pedidos}` : b.veiculos_pedidos}</span></p>}
    {b.origin_text && <p className="mt-0.5 flex items-center gap-1 truncate text-[12px] text-white/85"><MapPin size={12} className="shrink-0" aria-hidden="true" /><span className="truncate">{b.origin_text}{b.destination_text ? ` → ${b.destination_text}` : ''}</span></p>}
    {b.prioridade_ate && !b.fila?.minha && <p className="mr-1.5 mt-1 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-bold text-brand"><Star size={11} aria-hidden="true" />{prioridade(b.prioridade_ate, agora, b.empate)}</p>}
    {p && !b.fila?.minha && <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-black/15 px-2 py-0.5 text-[11px] font-semibold"><Clock size={11} aria-hidden="true" />{p}</p>}
  </div>
}


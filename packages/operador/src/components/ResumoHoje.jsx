// Resumo do dia e próximas reservas, sem alterar o fluxo de despacho.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Truck, MapPin, Users, UserCheck, Play, Clock, ChevronRight, Eye, EyeOff, Tag, Receipt, Star, Store, ImagePlus, CheckCircle2 } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { proximasSaidas, resumoDoDia, quandoSai, emAndamento } from '../lib/agendaOperacao'
import { useAuth } from '../contexts/AuthContext'
import { ehVendedor } from '../lib/vendedores'
import Modal from './ui/Modal'
import { nomeServico as servico, pessoas, plural } from '../lib/textos'
import { useCarrossel } from '../lib/useCarrossel'
import { Setas } from './Carrossel'

const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const cliente = (b) => b.users?.full_name || 'Cliente'
const STATUS = { pagamento: 'Aguardando pagamento', despachar: 'Aguardando despacho', iniciar: 'Despachada' }

export default function ResumoHoje({ reservas = [], reservasDaFila = reservas, onDespachar, onIniciar, onConcluir, soConcluir = false, reputacao = null }) {
  const [agora, setAgora] = useState(() => new Date())
  const [indice, setIndice] = useState(0)
  const [aberta, setAberta] = useState(null)
  const trilho = useRef(null)
  const navigate = useNavigate()
  const vendedor = ehVendedor(useAuth().user) // loja e publicações são da agência
  const [oculto, setOculto] = useState(() => { try { return localStorage.getItem('pdv_ocultar') === '1' } catch { return false } })
  const alternarOculto = () => setOculto((o) => { try { localStorage.setItem('pdv_ocultar', o ? '0' : '1') } catch { /* sem armazenamento */ } return !o })
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 30_000); return () => clearInterval(t) }, [])
  const hoje = useMemo(() => resumoDoDia(reservas, agora), [reservas, agora])
  const fila = useMemo(() => proximasSaidas(reservasDaFila, agora), [reservasDaFila, agora])
  const andando = useMemo(() => emAndamento(reservasDaFila), [reservasDaFila])
  const atual = Math.min(indice, Math.max(0, fila.length - 1))
  const { rola, ponta, andar, aoMexer } = useCarrossel(trilho, fila.map(({ b }) => b.id).join())
  const detalhe = fila.find(({ b }) => b.id === aberta)

  function atualizarIndice() {
    const lista = trilho.current
    const primeiro = lista?.firstElementChild
    if (!primeiro) return
    let melhor = 0, distancia = Infinity
    for (const [i, card] of [...lista.children].entries()) {
      const delta = Math.abs(card.offsetLeft - primeiro.offsetLeft - lista.scrollLeft)
      if (delta < distancia) { melhor = i; distancia = delta }
    }
    if (lista.scrollLeft + lista.clientWidth >= lista.scrollWidth - 2 && lista.scrollLeft > 0) {
      melhor = lista.children.length - 1
    }
    setIndice(melhor)
  }

  return (
    <div className="space-y-3">
      {/* Resumo do dia no estilo dos apps de banco: cartão escuro, valor
          principal com olho para esconder e atalhos quadrados. */}
      <div className="rounded-3xl bg-[#121214] p-3 text-white lg:flex lg:gap-2" aria-label="Resumo de hoje">
        <div className={'grid grid-cols-[1.35fr_1fr] gap-2 lg:min-w-0 lg:flex-[3] ' + (reputacao ? 'lg:grid-cols-[1.35fr_1fr_1fr]' : '')}>
          <div className="rounded-2xl bg-white/[0.07] p-3.5">
            <div className="flex items-start justify-between"><p className="text-[12px] text-white/60">Pago · serviços de hoje</p>
              <button type="button" onClick={alternarOculto} aria-label={oculto ? 'Mostrar valores' : 'Esconder valores'} className="-m-1 p-1 text-white/70">{oculto ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>
            <p className="mt-1 truncate text-[22px] font-bold leading-tight tabular-nums">{oculto ? 'R$ ••••' : moeda(hoje.valor)}</p>
            <p className="mt-1 text-[12px] text-white/60">{hoje.servicos ? `${hoje.servicos} ${hoje.servicos === 1 ? 'reserva' : 'reservas'}${hoje.concluidos ? ` · ${hoje.concluidos} ${hoje.concluidos === 1 ? 'concluída' : 'concluídas'}` : ''}` : 'Nenhuma reserva hoje'}</p>
            {hoje.aReceber > 0 && <p className="mt-0.5 text-[12px] text-amber-300">{oculto ? 'R$ ••••' : moeda(hoje.aReceber)} a receber</p>}
          </div>
          <div className="flex flex-col justify-between rounded-2xl bg-white/[0.07] p-3.5">
            <p className="flex items-center gap-1.5 text-[12px] text-white/60"><Truck size={14} aria-hidden="true" />Sem despacho</p>
            <p className={`text-[22px] font-bold tabular-nums ${hoje.semDespacho ? 'text-amber-300' : ''}`}>{hoje.semDespacho}</p>
            <p className="text-[12px] text-white/60">{hoje.semDespacho ? 'para resolver' : hoje.servicos ? 'tudo despachado' : 'nada para hoje'}</p>
          </div>
          {/* Só no PC: no celular a reputação tem cartão próprio, logo abaixo. */}
          {reputacao && <Link to="/reputacao" className="hidden flex-col justify-between rounded-2xl bg-white/[0.07] p-3.5 hover:bg-white/15 lg:flex">
            <span className="flex items-center gap-1.5 text-[12px] text-white/60"><Star size={14} aria-hidden="true" />Sua reputação</span>
            <span className="text-[22px] font-bold tabular-nums">{String(reputacao.rating_average).replace('.', ',')}</span>
            <span className="text-[12px] text-white/60">{plural(reputacao.rating_count, 'avaliação', 'avaliações')}</span>
          </Link>}
        </div>
        <div className={'mt-2 grid gap-2 lg:mt-0 lg:flex-[2] ' + (soConcluir ? 'grid-cols-1' : vendedor ? 'grid-cols-2' : 'grid-cols-4')}>
          {[[Tag, 'Vender', '/caixa'], [Receipt, 'Extrato', '/caixa?aba=extrato'], [Store, 'Minha loja', '/loja'], [ImagePlus, 'Publicar', '/publicacoes']].filter(([, rot, to]) => (!soConcluir || rot === 'Extrato') && (!vendedor || to.startsWith('/caixa'))).map(([Ic, rot, to]) => (
            <button key={to} type="button" onClick={() => navigate(to, { replace: true })} className={'flex items-center justify-center gap-1.5 rounded-2xl bg-white/[0.07] text-[12px] font-semibold text-white/90 hover:bg-white/15 active:bg-white/15 ' + (soConcluir || vendedor ? 'h-12 lg:h-auto' : 'aspect-square flex-col sm:aspect-auto sm:h-16 lg:h-auto')}>
              <Ic size={20} aria-hidden="true" />{rot}
            </button>
          ))}
        </div>
      </div>

      {/* Começou o serviço, ele saía de "Próximas reservas" e o Concluir só
          existia lá embaixo, depois de filtrar a lista. */}
      {andando.length > 0 && (
        <section aria-label="Em andamento agora">
          <h2 className="mb-1.5 px-1 text-xs font-extrabold uppercase tracking-wide text-gray-600">Em andamento agora</h2>
          <ul className="space-y-2">
            {andando.map((b) => (
              <li key={b.id} className="flex items-center gap-3 rounded-2xl border border-green-200 bg-white p-3.5 shadow-sm">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-gray-900">{servico(b)}</span>
                  <span className="block truncate text-[13px] text-gray-600">{cliente(b)} · {b.booking_code}</span>
                </span>
                {onConcluir && <button type="button" onClick={() => onConcluir(b)} className="flex min-h-10 shrink-0 items-center gap-1 rounded-xl bg-green-600 px-3.5 text-[13px] font-bold text-white"><CheckCircle2 size={15} aria-hidden="true" />Concluir</button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {fila.length ? (
        <section aria-label="Próximas reservas" className="min-w-0">
          <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
            <h2 className="text-xs font-extrabold uppercase tracking-wide text-gray-600">Próximas reservas</h2>
            {fila.length > 1 && !rola && <span className="text-xs font-bold text-gray-600">{fila.length}</span>}
            {fila.length > 1 && rola && (
              <div className="flex items-center gap-1.5">
                <span className="min-w-10 text-center text-xs font-bold tabular-nums text-gray-600 lg:hidden" aria-live="polite">{atual + 1} / {fila.length}</span>
                <span className="mr-1 hidden text-xs font-bold text-gray-600 lg:inline">{fila.length}</span>
                <Setas ponta={ponta} andar={andar} voltar="Reserva anterior" avancar="Próxima reserva" />
              </div>
            )}
          </div>
          <div ref={trilho} onScroll={atualizarIndice} {...aoMexer}
            className="relative flex min-w-0 snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain rounded-2xl pb-1 [overflow-anchor:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {fila.map(({ b, acao }) => {
              const q = quandoSai(b, agora)
              return (
                <article key={b.id} className={`relative flex min-w-0 shrink-0 snap-start flex-col overflow-hidden rounded-2xl bg-gradient-to-br from-gray-900 to-gray-800 p-3.5 text-white shadow-sm ${fila.length === 1 ? 'w-full' : 'w-[calc(100%-1.25rem)]'} sm:w-[380px] lg:w-[calc((100%-0.5rem)/2)] xl:w-[calc((100%-1rem)/3)]`}>
                  <span aria-hidden="true" className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-brand/25 blur-2xl" />
                  <button type="button" onClick={() => setAberta(b.id)} aria-label={`Ver reserva ${b.booking_code || cliente(b)}`}
                    className="relative block w-full min-w-0 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">
                    <span className="flex items-start justify-between gap-2">
                      <span className={`flex min-w-0 items-center gap-1.5 text-base font-extrabold ${q.logo ? 'text-amber-300' : ''}`}>
                        <Clock size={16} aria-hidden="true" className="shrink-0" />{q.texto}
                      </span>
                      <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-white/70" />
                    </span>
                    <span className="mt-1 block truncate text-sm font-semibold">{servico(b)}</span>
                    <span className="block truncate text-[13px] text-white/75">{cliente(b)}</span>
                    <span className="mt-1 flex min-h-4 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-white/70">
                      {(b.pickup_place_name || b.origin_text) && <span className="flex min-w-0 items-center gap-1"><MapPin size={12} className="shrink-0" /><span className="truncate">{b.pickup_place_name || b.origin_text}</span></span>}
                      {!!b.people_count && <span className="flex items-center gap-1"><Users size={12} />{pessoas(b.people_count)}</span>}
                    </span>
                  </button>
                  <div className="relative mt-auto flex min-h-[46px] items-end justify-between gap-2 pt-2.5">
                    <span className="mb-1 rounded-lg bg-white/10 px-2 py-1 text-xs font-semibold text-sky-100">{STATUS[acao]}</span>
                    {acao === 'despachar' && onDespachar && <button type="button" onClick={() => onDespachar(b)} className="flex min-h-9 items-center gap-1 rounded-lg bg-brand px-3 text-xs font-bold"><UserCheck size={14} />Despachar</button>}
                    {acao === 'iniciar' && onIniciar && <button type="button" onClick={() => onIniciar(b)} className="flex min-h-9 items-center gap-1 rounded-lg bg-green-600 px-3 text-xs font-bold"><Play size={14} />Iniciar</button>}
                  </div>
                </article>
              )
            })}
          </div>
        </section>
      ) : (
        <div className="flex items-center gap-2 rounded-2xl bg-white px-4 py-3 text-sm text-gray-500 shadow-sm ring-1 ring-gray-100"><Clock size={16} className="text-gray-400" aria-hidden="true" />Nenhuma saída marcada daqui para frente.</div>
      )}

      <Modal open={!!detalhe} onClose={() => setAberta(null)} title="Detalhes da reserva" size="sm">
        {detalhe && (
          <dl className="grid gap-2 text-sm">
            {[
              ['Reserva', detalhe.b.booking_code],
              ['Cliente', cliente(detalhe.b)],
              ['Serviço', servico(detalhe.b)],
              ['Data', detalhe.b.service_date?.split('-').reverse().join('/')],
              ['Horário', detalhe.b.service_time?.slice(0, 5)],
              ['Embarque', detalhe.b.pickup_place_name || detalhe.b.origin_text],
              ['Destino', detalhe.b.destination_place_name || detalhe.b.destination_text],
              ['Passageiros', detalhe.b.people_count],
              ['Pedido do cliente', detalhe.b.special_notes],
              ['Situação', STATUS[detalhe.acao]],
            ].filter(([, valor]) => valor).map(([rotulo, valor]) => (
              <div key={rotulo} className="flex justify-between gap-3 rounded-xl bg-gray-50 px-3 py-2">
                <dt className="shrink-0 text-gray-600">{rotulo}</dt>
                <dd className="min-w-0 whitespace-pre-line break-words text-right font-semibold text-gray-900">{valor}</dd>
              </div>
            ))}
          </dl>
        )}
      </Modal>
    </div>
  )
}

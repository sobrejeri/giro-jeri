import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarCheck, Car, KeyRound, Users, MapPin, Check, X, BellRing } from 'lucide-react'
import { hora, rotuloServicoProprio, temPrioridade } from '../lib/servicoProprio'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { pessoas, tipoServico } from '../lib/textos'
import { quando } from '../lib/aluguel'
import TempoServico, { PrazoAceite } from './TempoServico'
import { BotaoRecusar, FaixaDaFila, textoAceite, useRecusar } from './fila/NaFila'
import { daEquipe, filaDoPedido, naFila } from '../lib/cooperativa'

// ── Pop-up flutuante de NOVA SOLICITAÇÃO ────────────────────────────────────
//
// Aparece em QUALQUER tela do operador (montado no Layout) quando entra uma
// solicitação aguardando aceite. "Recusar" NÃO cancela a corrida — o modelo é
// primeiro-a-aceitar, então recusar só some com o aviso PARA ESTE operador
// (guardado no localStorage, para não voltar a piscar a cada polling). Quem
// aceita de verdade é o botão Aceitar; se outro operador pegar antes, o item
// simplesmente sai do feed.
//
// Reusa a MESMA query da tela de Reservas (['operator-bookings']) — então não
// há polling em dobro: nas outras telas, este componente é quem mantém o feed
// atualizado; na de Reservas, os dois compartilham o cache.

const CHAVE_DISPENSADAS = 'girojeri_op_solicitacoes_dispensadas'
const CHAVE_AVISOS      = 'girojeri_op_avisos_vistos'

// Avisos INFORMATIVOS (venda direta, pagamento recebido): esses não passam por
// aceite — a reserva já é do operador e já paga —, então não entram no feed de
// `pending`. Por isso o pop-up também lê as notificações e flutua estes como
// aviso (com "Ver", sem aceitar/recusar). Detectados pelo início do título.
const ehAvisoInformativo = (n) =>
  /^Venda direta|^Pagamento recebido/.test(String(n?.title || ''))

// Só flutua notificação recente — senão, ao abrir o app, choveria histórico.
const JANELA_AVISO_MS = 20 * 60 * 1000

function idDoItem(it) {
  return it.kind === 'leg' ? it.leg_id : it.id
}

function lerLista(chave) {
  try {
    const arr = JSON.parse(localStorage.getItem(chave) || '[]')
    return Array.isArray(arr) ? arr : []
  } catch { return [] }
}

function gravarLista(chave, ids) {
  try {
    // Guarda só as últimas 200 — o localStorage não é um histórico.
    localStorage.setItem(chave, JSON.stringify(ids.slice(-200)))
  } catch { /* modo privado / bloqueado — o aviso só volta a aparecer, sem quebrar */ }
}

const listar = (r) => (Array.isArray(r) ? r : r?.data || [])
const lerDispensadas   = () => lerLista(CHAVE_DISPENSADAS)
const gravarDispensadas = (ids) => gravarLista(CHAVE_DISPENSADAS, ids)

const fmtBRL = (v) =>
  `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`

// Pedido do site oficial que esta agência recebe primeiro: ela criou o serviço ou tem o menor preço.
function AvisoServicoProprio({ item }) {
  if (!temPrioridade(item)) return null
  return <p className="rounded-xl bg-brand/10 px-3 py-2.5 text-center text-[13px] font-bold text-brand">{rotuloServicoProprio(item)}</p>
}

// Cooperativa: o pedido é de quem está na vez. Quem já garantiu a sua parte não é
// chamado de novo, e a conta da cooperativa só é avisada quando a fila acabou.
const ESPERA_DA_FILA_MS = 40_000
function chegouAVez(itens, pessoa) {
  const f = filaDoPedido(itens)
  if (pessoa) return !!f?.minha
  if (!f) return Date.now() - new Date(itens[0].created_at || 0).getTime() > ESPERA_DA_FILA_MS
  return !f.chamando && f.faltam > 0
}

export default function NovaSolicitacaoPopup() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  // Quem só opera estacionamento não faz passeio nem translado: para ele, só os
  // avisos (venda direta, pagamento), nunca "Novo passeio — Aceitar".
  const { user } = useAuth()
  const soVagas = user?.user_type === 'operator' && user?.operator_segment === 'parking'
  // Veio pelo link do WhatsApp: o pedido do link é o primeiro, mesmo que já tenha sido
  // dispensado; e nenhum outro aviso entra na frente do que a pessoa veio ver.
  const [params, setParams] = useSearchParams()
  const doLink = params.get('pedido')
  const [dispensadas, setDispensadas] = useState(lerDispensadas)
  const [avisosVistos, setAvisosVistos] = useState(() => lerLista(CHAVE_AVISOS))
  const pessoa = !!daEquipe(user), comFila = naFila(user)
  const recusar = useRecusar({ onFeito: (texto) => { setAviso({ tipo: 'ok', texto }); setTimeout(() => setAviso(null), 5000) }, onErro: (texto) => { setAviso({ tipo: 'erro', texto }); setTimeout(() => setAviso(null), 5000) } })
  const [acao, setAcao] = useState(null)   // { id, tipo:'aceitar' } enquanto processa
  const [aviso, setAviso] = useState(null) // mensagem curta após aceitar/erro

  const { data } = useQuery({
    queryKey:        ['operator-bookings'],
    queryFn:         () => api.getOperatorBookings(),
    refetchInterval: 6000,
    staleTime:       3000,
  })

  // Mesma query do sino (['notifications']); aqui num intervalo curto para o
  // aviso de venda direta aparecer logo. Observadores compartilham o cache.
  const { data: notifData } = useQuery({
    queryKey:        ['notifications'],
    queryFn:         () => api.getNotifications(),
    refetchInterval: 12000,
    staleTime:       6000,
  })

  // O link abriu uma reserva que já é da agência: o que já esperava na fila fica quieto
  // enquanto a pessoa olha para ela; só um pedido que chegar depois aparece na frente.
  const vendo = useLocation().state?.vendoPedido || null
  const [jaEsperavam, setJaEsperavam] = useState(null)
  useEffect(() => { setJaEsperavam(vendo && data ? new Set((data.pending || []).map(idDoItem)) : null) }, [vendo, !!data]) // eslint-disable-line react-hooks/exhaustive-deps

  // Unidades a exibir: itens do MESMO pedido (order_group_id) viram UM combo,
  // mostrado como uma solicitação só. Legs e itens sem grupo ficam avulsos.
  // Antes o combo pingava um card por serviço ("+1 na fila") — o operador via
  // dois avisos soltos em vez de um pedido.
  const unidades = useMemo(() => {
    const lista = soVagas ? [] : data?.pending || []
    const vistas = new Set(dispensadas)
    const alvo = doLink && lista.find((it) => it.id === doLink || it.booking_id === doLink)
    const ehDoLink = (it) => !!alvo && (it === alvo || (!!alvo.order_group_id && it.order_group_id === alvo.order_group_id) || (!!alvo.booking_id && it.booking_id === alvo.booking_id))
    if ((doLink && !alvo) || (vendo && !jaEsperavam)) return []
    const visiveis = lista.filter((it) => ehDoLink(it) || (!vistas.has(idDoItem(it)) && !(vendo && jaEsperavam.has(idDoItem(it)))))
    const groups = new Map()
    const singles = []
    for (const it of visiveis) {
      if (it.order_group_id && it.kind !== 'leg') {
        if (!groups.has(it.order_group_id)) groups.set(it.order_group_id, [])
        groups.get(it.order_group_id).push(it)
      } else singles.push(it)
    }
    const out = []
    for (const [gid, items] of groups.entries()) {
      if (items.length >= 2) out.push({ type: 'combo', id: `g-${gid}`, gid, items })
      else out.push({ type: 'single', id: idDoItem(items[0]), item: items[0] })
    }
    for (const it of singles) out.push({ type: 'single', id: idDoItem(it), item: it })
    if (comFila) for (let i = out.length - 1; i >= 0; i--) if (!chegouAVez(out[i].items || [out[i].item], pessoa) && !(!pessoa && ehDoLink(out[i].item || out[i].items[0]))) out.splice(i, 1)
    return alvo ? out.sort((a, b) => ehDoLink(b.item || b.items[0]) - ehDoLink(a.item || a.items[0])) : out
  }, [data, dispensadas, soVagas, doLink, vendo, jaEsperavam, comFila, pessoa])

  // Na vez para uma cotação: são só alguns minutos, então o aviso aparece em qualquer tela.
  const cotacoes = { refetchInterval: 8000, staleTime: 3000, enabled: pessoa }
  const { data: cotT } = useQuery({ queryKey: ['quotes-pending'], queryFn: () => api.getPendingQuotes(), ...cotacoes })
  const { data: cotP } = useQuery({ queryKey: ['tour-quotes-pending'], queryFn: () => api.getPendingTourQuotes(), ...cotacoes })
  const emNovas = useLocation().pathname === '/dashboard'
  const cotacao = pessoa && !doLink && !emNovas ? [...listar(cotT), ...listar(cotP)].find((q) => q.status === 'pending_quote' && q.fila?.minha && q.fila.vence_em && !dispensadas.includes(q.id)) : null

  const avisosInfo = useMemo(() => {
    const itens = notifData?.items || []
    const vistos = new Set(avisosVistos)
    const agora = Date.now()
    return itens.filter((n) =>
      ehAvisoInformativo(n) &&
      !n.read_at &&
      !vistos.has(n.id) &&
      (agora - new Date(n.created_at).getTime()) < JANELA_AVISO_MS,
    )
  }, [notifData, avisosVistos])

  const atual = unidades[0]
  const restantes = unidades.length - 1
  // Aceitar/recusar tem prioridade; o aviso informativo só aparece sem pendências.
  const avisoAtual = !atual && !doLink && !vendo ? avisosInfo[0] : null

  function dispensarAviso(n) {
    const nova = [...avisosVistos, n.id]
    setAvisosVistos(nova)
    gravarLista(CHAVE_AVISOS, nova)
  }

  // Dispensa uma unidade (combo = todos os seus itens de uma vez).
  function dispensarUnidade(u) {
    const ids = u.cotacao ? [u.cotacao] : u.type === 'combo' ? u.items.map(idDoItem) : [idDoItem(u.item)]
    const nova = [...dispensadas, ...ids]
    setDispensadas(nova)
    gravarDispensadas(nova)
    if (doLink) setParams((p) => { p.delete('pedido'); return p }, { replace: true })
  }

  async function aceitar(u) {
    if (acao) return
    const ehCombo = u.type === 'combo'
    setAcao({ id: u.id, tipo: 'aceitar' })
    setAviso(null)
    try {
      if (ehCombo) {
        // Pedido inteiro do carrinho, aceite atômico (tudo-ou-nada).
        const r = await api.acceptGroup(u.gid)
        qc.invalidateQueries({ queryKey: ['operator-bookings'] })
        setAviso({ tipo: 'ok', texto: textoAceite(r, `Pedido aceito (${r?.accepted_count ?? u.items.length} serviços)! Aguardando o cliente pagar tudo.`) })
      } else {
        const item = u.item
        const r = await (item.kind === 'leg' ? api.acceptLeg(idDoItem(item)) : api.acceptBooking(idDoItem(item)))
        qc.invalidateQueries({ queryKey: ['operator-bookings'] })
        setAviso({ tipo: 'ok', texto: textoAceite(r, 'Solicitação aceita! Aguardando o cliente pagar.') })
      }
      if (comFila) qc.invalidateQueries({ queryKey: ['fila'] })
      setTimeout(() => setAviso(null), comFila ? 6000 : 3500)
      // Não precisa dispensar: aceita, sai de `pending` no próximo feed.
      // Leva ao cockpit (Operações) — a corrida aceita está no pipeline (Ativas).
      // O aluguel tem tela própria: é nela que a agência entrega e recebe o veículo.
      if (u.item?.service_type === 'rental') navigate(`/aluguel?reserva=${u.item.id}`)
      else navigate('/dashboard')
    } catch (err) {
      const jaAceita = err?.message?.includes('já foi aceita') || err?.message?.includes('já foi aceito') || (err?.status === 409 && u.item?.private_shared_tour !== true)
      qc.invalidateQueries({ queryKey: ['operator-bookings'] })
      setAviso({
        tipo: 'erro',
        texto: jaAceita && !comFila ? 'Outro operador aceitou antes de você.' : (err?.message || 'Não foi possível aceitar.'),
      })
      setTimeout(() => setAviso(null), 4000)
      // Some com o card: já aceita por outro, ou erro — não adianta insistir aqui.
      // Na fila, sem internet o pedido continua na tela: ainda é a vez da pessoa.
      if (!pessoa || err?.status) dispensarUnidade(u)
    } finally {
      setAcao(null)
    }
  }

  if (!atual && !aviso && cotacao) {
    const fechar = () => dispensarUnidade({ cotacao: cotacao.id })
    return <div className="fixed inset-x-0 bottom-0 z-[60] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:inset-x-auto sm:bottom-5 sm:right-5 sm:p-0">
      <div role="alert" className="mx-auto w-full overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-gray-200 animate-[slideUp_.25s_ease-out] sm:w-[380px]">
        <div className="flex items-center gap-2 bg-brand py-1 pl-4 pr-1 text-white"><BellRing size={16} aria-hidden="true" /><p className="min-w-0 flex-1 text-[15px] font-extrabold">Cotação para você</p>
          <button type="button" onClick={fechar} aria-label="Esconder" className="grid h-11 w-11 place-items-center"><X size={18} /></button></div>
        <div className="space-y-3 p-4">
          <div><p className="text-[16px] font-bold leading-snug text-gray-900">{cotacao.tour_name || [cotacao.origin_place_name, cotacao.destination_place_name].filter(Boolean).join(' → ') || 'Pedido sob medida'}</p>
            <p className="mt-0.5 text-[13.5px] text-gray-600">{[cotacao.service_date && new Date(cotacao.service_date + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), cotacao.service_time && String(cotacao.service_time).slice(0, 5), cotacao.people_count && pessoas(cotacao.people_count), cotacao.fila.veiculo].filter(Boolean).join(' · ')}</p></div>
          <FaixaDaFila fila={cotacao.fila} />
          <button type="button" onClick={() => navigate('/reservas?pedido=' + cotacao.id)} className="h-12 w-full rounded-xl bg-brand text-[16px] font-extrabold text-white">Definir valor</button>
          <BotaoRecusar fila={cotacao.fila} recusar={recusar} className="w-full text-[14px] text-gray-600" />
        </div>
      </div>
    </div>
  }

  if (!atual && !aviso && !avisoAtual) return null
  // Pedido da própria loja não tem outro operador na fila: aqui só se adia; a
  // recusa de verdade (que avisa o cliente) fica em Novas.
  const primeiro = atual?.item || atual?.items?.[0]
  const daLoja = !!(primeiro?.da_loja || primeiro?.exclusivo)
  const fila = atual ? filaDoPedido(atual.items || [atual.item]) : null
  // Na vez da pessoa: contagem, recusa de verdade e um X que só esconde.
  const naVez = pessoa && fila?.minha
  const rodapeDaVez = naVez && <>
    <BotaoRecusar fila={fila} recusar={recusar} ocupado={!!acao} className="w-full text-[15px] text-gray-600" />
    <p className="text-center text-[12.5px] leading-snug text-gray-500">Sem resposta, o próximo também é chamado e você guarda o seu lugar.</p>
  </>
  const fecharX = naVez && <button type="button" onClick={() => dispensarUnidade(atual)} aria-label="Esconder" className="absolute left-3 top-3 z-10 grid h-11 w-11 place-items-center rounded-full bg-black/45 text-white"><X size={20} /></button>

  // ── Card INFORMATIVO (venda direta / pagamento) — sem aceitar/recusar ──────
  // Tem prioridade menor que a solicitação a aceitar, mas quando não há
  // pendência ele é o que aparece. Só "Ver" (leva às Operações) e dispensar.
  if (!atual && !aviso && avisoAtual) {
    return (
      <div className="fixed inset-x-0 bottom-0 sm:inset-x-auto sm:right-5 sm:bottom-5 z-[60] p-3 sm:p-0 pointer-events-none">
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto w-full sm:w-[360px] mx-auto bg-white rounded-2xl border-2 border-brand/30 shadow-2xl shadow-brand/20 overflow-hidden animate-[slideUp_.25s_ease-out]"
        >
          <div className="bg-brand px-4 py-2.5 flex items-center gap-2 text-white">
            <BellRing size={15} className="animate-pulse" />
            <span className="text-[12px] font-bold uppercase tracking-wide truncate">{avisoAtual.title}</span>
          </div>
          <div className="p-4 space-y-3">
            <p className="text-[13px] text-gray-700 leading-relaxed">{avisoAtual.message_body}</p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => dispensarAviso(avisoAtual)}
                className="flex-1 flex items-center justify-center gap-1.5 border border-gray-200 text-gray-600 font-bold px-3 py-2.5 rounded-xl text-[13px] active:scale-95 transition-all"
              >
                <X size={15} /> Dispensar
              </button>
              <button
                type="button"
                onClick={() => { dispensarAviso(avisoAtual); navigate(soVagas ? '/estacionamento' : '/dashboard') }}
                className="flex-[1.4] flex items-center justify-center gap-1.5 bg-brand text-white font-bold px-3 py-2.5 rounded-xl text-[13px] active:scale-95 transition-all shadow-md shadow-brand/30"
              >
                <Check size={15} /> Ver reserva
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // Toast curto pós-ação, quando não há mais card ativo (aceito/erro).
  if (!atual && aviso) {
    return (
      <div className="fixed inset-x-0 top-0 sm:inset-x-auto sm:right-5 sm:top-5 z-[95] p-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:p-0 pointer-events-none">
        <div role="status" className="pointer-events-auto w-full sm:w-[360px] mx-auto bg-white rounded-2xl border-2 border-brand/30 shadow-2xl overflow-hidden">
          <div className={`px-4 py-3 text-[13px] font-semibold ${aviso.tipo === 'ok' ? 'text-green-700' : 'text-red-600'}`}>
            {aviso.texto}
          </div>
        </div>
      </div>
    )
  }

  const processando = acao?.id === atual?.id

  // ── Pedido em COMBO (carrinho) — uma solicitação só, lista os serviços ─────
  if (atual?.type === 'combo') {
    const items = atual.items
    const totalCombo = items.reduce((s, it) => s + (Number(it.total_amount) || 0), 0)
    const foto = items.find((it) => it.service_image_url)?.service_image_url || null
    // Pessoas e data ficam em cada serviço: somar as mesmas pessoas de dois
    // passeios dava "3 passageiros" para um casal, e a data era só a do primeiro.
    return (
      <div role="alert" aria-live="assertive" className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="w-full max-w-[430px] max-h-[92vh] overflow-y-auto bg-white rounded-3xl shadow-2xl overflow-hidden animate-[slideUp_.25s_ease-out]">
          <div className={'relative bg-gradient-to-br from-brand to-orange-400 ' + (comFila ? 'h-28' : 'h-40')}>
            {fecharX}
            {foto && <img src={foto} alt="" className="absolute inset-0 w-full h-full object-cover" />}
            <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-black/10 to-transparent" />
            {restantes > 0 && (
              <span className="absolute top-3 right-3 text-[11px] font-bold text-white bg-black/40 px-2.5 py-1 rounded-full">+{restantes} na fila</span>
            )}
            <div className="absolute bottom-3 left-4 right-4">
              <span className="inline-flex items-center gap-1.5 bg-white/95 text-brand text-[12px] font-extrabold uppercase tracking-wide px-3 py-1 rounded-full shadow">
                <BellRing size={13} className="animate-pulse" /> Novo pedido · {items.length} serviços
              </span>
            </div>
          </div>

          <div className="p-5 space-y-4">
            <div className="space-y-2">
              {items.map((it) => (
                <div key={idDoItem(it)} className="flex items-center gap-2.5 bg-gray-50 rounded-xl px-3 py-2.5">
                  <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full shrink-0 ${it.service_type === 'tour' ? 'bg-brand/10 text-brand' : 'bg-sky-100 text-sky-700'}`}>
                    {tipoServico(it)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-bold leading-snug text-gray-900 line-clamp-2">
                      {it.service_name || tipoServico(it)}
                    </p>
                    <p className="text-[11px] text-gray-500 flex items-center gap-1.5 flex-wrap">
                      <span>
                        {it.service_date ? new Date(it.service_date + 'T00:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '—'}
                        {it.service_time ? ` • ${String(it.service_time).slice(0, 5)}` : ''} {it.people_count ? ` · ${pessoas(it.people_count)}` : ''}
                      </span>
                      <TempoServico date={it.service_date} time={it.service_time} />
                    </p>
                    {it.veiculos_pedidos && <p className="mt-0.5 text-[12px] font-semibold text-gray-700">{it.veiculos_pedidos}</p>}
                  </div>
                  <span className="text-[13px] font-bold text-gray-700 shrink-0">{fmtBRL(it.total_amount)}</span>
                </div>
              ))}
            </div>

            {/* Prazo de aceite do pedido (o menor entre os itens). */}
            <FaixaDaFila fila={fila} />
            <div className={naVez ? 'hidden' : 'flex justify-center'}>
              <PrazoAceite expiresAt={items.map((i) => i.acceptance_expires_at).filter(Boolean).sort()[0]} />
            </div>

            {!naVez && <AvisoServicoProprio item={items[0]} />}
            <div className="border-t border-gray-100 pt-4 text-center">
              <p className="text-[13px] text-gray-500 font-medium">Valor do pedido</p>
              <p className="text-[36px] leading-none font-extrabold text-brand mt-1">{fmtBRL(totalCombo)}</p>
            </div>

            {aviso && (
              <p className={`text-center text-[12px] font-semibold ${aviso.tipo === 'ok' ? 'text-green-700' : 'text-red-600'}`}>{aviso.texto}</p>
            )}

            <button type="button" onClick={() => aceitar(atual)} disabled={processando}
              className="w-full flex items-center justify-center gap-2 bg-brand text-white text-[17px] font-extrabold py-4 rounded-2xl active:scale-[0.98] transition-transform disabled:opacity-60 shadow-lg shadow-brand/30">
              <Check size={20} /> {processando ? 'Aceitando…' : 'Aceitar pedido'}
            </button>
            {rodapeDaVez || <>
            <button type="button" onClick={() => dispensarUnidade(atual)} disabled={processando}
              className="w-full text-center text-[15px] font-semibold text-gray-500 py-1.5 active:scale-95 transition-transform disabled:opacity-60">
              {daLoja ? 'Ver depois' : 'Recusar'}
            </button>
            <p className="text-[11px] text-gray-400 text-center leading-snug">
              O pedido é aceito por inteiro (tudo-ou-nada). {daLoja ? 'O aviso some, mas o pedido continua em Novas: só a sua agência recebeu.' : 'Recusar só esconde este aviso para você — continua disponível na aba Novas.'}
            </p>
            </>}
          </div>
        </div>
      </div>
    )
  }

  // ── Solicitação ÚNICA a aceitar ────────────────────────────────────────────
  const item   = atual.item
  const aluguel = item?.service_type === 'rental'
  const tipo   = `Novo ${tipoServico(item).toLowerCase()}`
  const isLeg  = item?.kind === 'leg'
  const modo   = isLeg ? (item?.vehicle_name || 'Privativo')
                       : (item?.booking_mode === 'private' ? 'Privativo' : 'Compartilhado')
  const qtd     = isLeg ? item?.pax_count : item?.people_count
  const valor   = isLeg ? item?.leg_price : item?.total_amount
  const foto    = item?.service_image_url || null
  const local   = item?.origin_text || item?.pickup_place_name || null

  // ── Solicitação a ACEITAR — tela cheia, imersiva, sobre qualquer tela ──────
  return (
    <div
      role="alert"
      aria-live="assertive"
      className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-[430px] max-h-[92vh] overflow-y-auto bg-white rounded-3xl shadow-2xl overflow-hidden animate-[slideUp_.25s_ease-out]">
        {/* Cabeçalho com foto */}
        <div className={'relative bg-gradient-to-br from-brand to-orange-400 ' + (comFila ? 'h-32' : 'h-48')}>
          {fecharX}
          {foto && <img src={foto} alt="" className="absolute inset-0 w-full h-full object-cover" />}
          <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-black/5 to-transparent" />
          {restantes > 0 && (
            <span className="absolute top-3 right-3 text-[11px] font-bold text-white bg-black/40 px-2.5 py-1 rounded-full">
              +{restantes} na fila
            </span>
          )}
          <div className="absolute bottom-3 left-4 right-4 flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 bg-white/95 text-brand text-[12px] font-extrabold uppercase tracking-wide px-3 py-1 rounded-full shadow">
              <BellRing size={13} className="animate-pulse" /> {tipo}
            </span>
            <span className="bg-black/35 text-white text-[11px] font-semibold px-2 py-0.5 rounded-full">{aluguel ? 'Quem aluga dirige' : modo}</span>
          </div>
        </div>

        {/* Corpo */}
        <div className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-[22px] font-extrabold text-gray-900 leading-tight">
              {item.service_name || item.vehicle_name || tipoServico(item)}
            </h2>
            {item.booking_code && (
              <span className="font-mono text-[11px] font-bold text-gray-400 shrink-0 mt-1">{item.booking_code}</span>
            )}
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center gap-2.5 text-[15px] text-gray-800">
              <CalendarCheck size={18} className="text-brand shrink-0" />
              <span className="font-semibold">
                {item.service_date
                  ? new Date(item.service_date + 'T00:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
                  : '—'}
                {item.service_time ? ` • ${String(item.service_time).slice(0, 5)}` : ''}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pl-7">
              <TempoServico date={item.service_date} time={item.service_time} />
              {!naVez && (item.status_commercial === 'awaiting_acceptance' || item.kind === 'leg') && (
                <PrazoAceite expiresAt={item.acceptance_expires_at} />
              )}
            </div>
            {!aluguel && <div className="flex items-center gap-2.5 text-[15px] text-gray-800">
              <Users size={18} className="text-brand shrink-0" />
              <span>{qtd ? pessoas(qtd) : '—'}</span>
            </div>}
            {aluguel && <div className="flex items-start gap-2.5 text-[15px] text-gray-800">
              <KeyRound size={18} className="text-brand shrink-0 mt-0.5" />
              <span className="min-w-0 font-semibold">{item.veiculos_pedidos}, devolve {quando(item.aluguel.fim)}</span>
            </div>}
            {!aluguel && item.veiculos_pedidos && (
              <div className="flex items-start gap-2.5 text-[15px] text-gray-800">
                <Car size={18} className="text-brand shrink-0 mt-0.5" />
                <span className="min-w-0 font-semibold">{item.veiculos_pedidos}</span>
              </div>
            )}
            {local && (
              <div className="flex items-start gap-2.5 text-[15px] text-gray-800">
                <MapPin size={18} className="text-brand shrink-0 mt-0.5" />
                <span className="min-w-0">
                  <span className="block text-[12px] text-gray-400 font-medium">Buscar em:</span>
                  {local}{item.destination_text ? ` → ${item.destination_text}` : ''}
                </span>
              </div>
            )}
          </div>

          <FaixaDaFila fila={fila} />
          {!naVez && <AvisoServicoProprio item={item} />}
          <div className="border-t border-gray-100 pt-4 text-center">
            <p className="text-[13px] text-gray-500 font-medium">{isLeg ? 'Valor da perna' : aluguel ? 'Valor do aluguel' : 'Valor da reserva'}</p>
            <p className="text-[38px] leading-none font-extrabold text-brand mt-1">{fmtBRL(valor)}</p>
          </div>

          {aviso && (
            <p className={`text-center text-[12px] font-semibold ${aviso.tipo === 'ok' ? 'text-green-700' : 'text-red-600'}`}>
              {aviso.texto}
            </p>
          )}

          <button
            type="button"
            onClick={() => aceitar(atual)}
            disabled={processando}
            className="w-full flex items-center justify-center gap-2 bg-brand text-white text-[17px] font-extrabold py-4 rounded-2xl active:scale-[0.98] transition-transform disabled:opacity-60 shadow-lg shadow-brand/30"
          >
            <Check size={20} /> {processando ? 'Aceitando…' : 'Aceitar'}
          </button>
          {rodapeDaVez || <>
          <button
            type="button"
            onClick={() => dispensarUnidade(atual)}
            disabled={processando}
            className="w-full text-center text-[15px] font-semibold text-gray-500 py-1.5 active:scale-95 transition-transform disabled:opacity-60"
          >
            {daLoja ? 'Ver depois' : 'Recusar'}
          </button>

          {/* Recusar não cancela a corrida — deixa claro para não assustar. */}
          <p className="text-[11px] text-gray-400 text-center leading-snug">
            {item.shared_tour_agenda_only
              ? 'Recusar só esconde este aviso. A solicitação continua na sua fila para revisão.'
              : daLoja ? 'Só a sua agência recebeu este pedido. Ele continua em Novas até você responder.'
              : item.empate && item.prioridade_ate ? `Recusar só esconde este aviso para você. Às ${hora(item.prioridade_ate)}, se ninguém aceitar, o pedido abre para as demais agências.`
              : item.prioridade_ate ? 'Recusar só esconde este aviso para você. Se você não aceitar até o horário acima, o pedido abre para as outras agências.'
              : aluguel ? 'Recusar só esconde este aviso para você. O pedido continua na aba Aluguel até uma agência aceitar.'
              : 'Recusar só esconde este aviso para você. A corrida continua disponível para os demais operadores, na aba Novas.'}
          </p>
          </>}
        </div>
      </div>
    </div>
  )
}

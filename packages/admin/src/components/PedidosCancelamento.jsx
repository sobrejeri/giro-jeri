import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { differenceInCalendarDays, formatDistanceToNow, parseISO, format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { Check, MessageCircle, X, XCircle } from 'lucide-react'
import { api } from '../lib/api'
import { linkWhatsapp, pedidosPendentes, podeAprovar } from '../lib/pedidosCancelamento'
import Modal from './ui/Modal'
import Devolucao, { BotaoDevolucao } from './Devolucao'

// Pedidos de cancelamento de reservas com sinal pago. O cliente pede pelo app,
// a reserva continua ativa e é aqui que o admin decide. Aprovar cancela a
// reserva; o dinheiro do sinal NÃO volta sozinho: devolve no Mercado Pago e registra aqui.

const brl = (centavos) => (Number(centavos || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export function usePedidosCancelamento() {
  const { data, isError } = useQuery({
    queryKey: ['pedidos-cancelamento'],
    queryFn:  () => api.getSinais(),
    refetchInterval: 60_000,
    retry: 1,
  })
  return { pedidos: pedidosPendentes(data?.lista), falhou: isError && !data }
}

const avisados = (item, ja) => item.agencia
  ? (ja ? 'Cliente e agência foram avisados.' : 'Cliente e agência são avisados.')
  : (ja ? 'O cliente foi avisado.' : 'O cliente é avisado.')

function faltam(dia) {
  const n = differenceInCalendarDays(parseISO(dia), new Date())
  return n < 0 ? 'data já passou' : n === 0 ? 'é hoje' : n === 1 ? 'é amanhã' : `faltam ${n} dias`
}

function Pedido({ item, esconder, onDecidir }) {
  // A lista só traz código e valores; cliente, serviço e agência vêm da reserva.
  const { data: b } = useQuery({
    queryKey: ['pedido-cancelamento-reserva', item.id],
    queryFn:  () => api.getBookingDetail(item.id),
    staleTime: 5 * 60_000,
  })
  const zap = linkWhatsapp(b?.users?.phone, item.codigo)
  const quando = item.data ? format(parseISO(item.data), "EEE, d 'de' MMM", { locale: ptBR }) + (b?.service_time ? ` às ${b.service_time.slice(0, 5)}` : '') : ''
  const aprovavel = podeAprovar(item)
  return (
    <article className="rounded-2xl border border-white/[.06] bg-[#0f1115] p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[14px] font-semibold leading-snug text-gray-100">{b?.service_name || 'Reserva'}</p>
          <p className="text-[12px] text-gray-400">{[b?.users?.full_name, item.codigo].filter(Boolean).join(' · ')}</p>
        </div>
        {item.data && <span className="shrink-0 rounded-full bg-amber-900/30 px-2.5 py-1 text-[11px] font-semibold text-amber-200">{faltam(item.data)}</span>}
      </div>
      <dl className="mt-2.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[12.5px]">
        <dt className="text-gray-500">Serviço</dt><dd className="text-gray-200">{quando}</dd>
        {b?.operator?.full_name && <><dt className="text-gray-500">Quem atende</dt><dd className="text-gray-200">{b.operator.full_name}</dd></>}
        <dt className="text-gray-500">{item.saldo === 0 ? 'Pago online' : 'Sinal pago'}</dt><dd className="font-semibold text-gray-100">{esconder ? 'R$ ••••' : brl(item.sinal)}</dd>
        <dt className="text-gray-500">Pedido</dt><dd className="text-gray-200">{formatDistanceToNow(new Date(item.pedido), { addSuffix: true, locale: ptBR })}</dd>
      </dl>
      {!aprovavel && <p className="mt-2 text-[12px] text-amber-300">O serviço já começou ou o saldo já foi recebido, então não dá mais para aprovar.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => onDecidir({ ...item, agencia: b?.operator?.full_name }, 'recusar')}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 px-3 text-[13px] font-semibold text-gray-200 hover:bg-white/5">
          <X size={15} aria-hidden="true" /> Recusar
        </button>
        {aprovavel && <button type="button" onClick={() => onDecidir({ ...item, agencia: b?.operator?.full_name }, 'aprovar')}
          className="inline-flex min-h-11 flex-[1.7] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-brand px-3 text-[13px] font-semibold text-white">
          <Check size={15} aria-hidden="true" /> Aprovar cancelamento
        </button>}
        {zap && <a href={zap} target="_blank" rel="noreferrer"
          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl text-[13px] font-semibold text-emerald-300 hover:bg-white/5">
          <MessageCircle size={15} aria-hidden="true" /> Falar com o cliente
        </a>}
      </div>
    </article>
  )
}

export default function PedidosCancelamento({ pedidos, falhou, esconder = false }) {
  const qc = useQueryClient()
  const [alvo, setAlvo] = useState(null)   // { item, acao }
  const [feito, setFeito] = useState(null) // { item, acao }
  const [devolver, setDevolver] = useState(null)
  const decidir = useMutation({
    mutationFn: ({ item, acao }) => api.decidirSinal(item.id, { acao, conferido: true }),
    onSuccess: (_, v) => { setAlvo(null); setFeito(v) },
    onSettled: () => {
      for (const k of ['pedidos-cancelamento', 'admin-stats', 'admin-proximos-7', 'admin-bookings']) qc.invalidateQueries({ queryKey: [k] })
    },
  })
  const abrir = (item, acao) => { decidir.reset(); setFeito(null); setAlvo({ item, acao }) }
  const fechar = () => { if (!decidir.isPending) setAlvo(null) }
  const aprovando = alvo?.acao === 'aprovar'
  // O erro atualiza a lista: se o pedido sumiu dela, alguém decidiu antes.
  const jaDecidido = decidir.isError && !!alvo && !pedidos.some((x) => x.id === alvo.item.id)
  // Quem chega pelo sino cai direto nos pedidos.
  const secao = useRef(null), { hash, key } = useLocation(), temPedido = pedidos.length > 0
  useEffect(() => { if (temPedido && hash === '#pedidos-cancelamento') secao.current?.scrollIntoView({ block: 'start' }) }, [temPedido, hash, key])

  if (!pedidos.length && !feito && !falhou) return null
  return (
    <section ref={secao} id="pedidos-cancelamento" className="scroll-mt-20">
      <h3 className="mb-2 text-[13px] font-medium text-gray-400">Pedidos de cancelamento{pedidos.length > 0 && ` · ${pedidos.length}`}</h3>
      <div className="space-y-2.5 rounded-[22px] border border-amber-500/30 bg-[#17191f] p-3">
        {falhou && <p role="alert" className="px-1 text-[13px] text-red-300">Não foi possível carregar os pedidos de cancelamento. Atualize a página.</p>}
        {feito && (
          <div role="status" className="rounded-2xl bg-emerald-900/20 px-3.5 py-3 text-[13px] leading-snug text-emerald-200">
            {feito.acao === 'aprovar'
              ? <><strong>{feito.item.codigo} cancelada.</strong> {avisados(feito.item, true)} O {feito.item.saldo === 0 ? 'valor' : 'sinal'} de {esconder ? 'R$ ••••' : brl(feito.item.sinal)} não volta sozinho: se for devolver, faça no Mercado Pago e registre aqui.
                <span className="mt-2.5 block"><BotaoDevolucao onClick={() => setDevolver({ id: feito.item.id, booking_code: feito.item.codigo })} /></span></>
              : <><strong>{feito.item.codigo} mantida.</strong> {avisados(feito.item, true)} A reserva continua valendo.</>}
          </div>
        )}
        {pedidos.map((item) => <Pedido key={item.id} item={item} esconder={esconder} onDecidir={abrir} />)}
      </div>

      <Modal open={!!alvo} onClose={fechar} title={aprovando ? 'Aprovar cancelamento?' : 'Recusar cancelamento?'} size="sm">
        {alvo && <div className="space-y-4">
          <p className="text-[14px] leading-relaxed text-gray-300">
            {aprovando
              ? <>A reserva <strong className="text-gray-100">{alvo.item.codigo}</strong> é cancelada na hora. {avisados(alvo.item)}</>
              : <>A reserva <strong className="text-gray-100">{alvo.item.codigo}</strong> continua valendo. {avisados(alvo.item)} Essa decisão não pode ser refeita.</>}
          </p>
          {aprovando && <p className="rounded-xl bg-amber-900/25 px-3.5 py-3 text-[13px] leading-snug text-amber-200">
            O {alvo.item.saldo === 0 ? 'valor' : 'sinal'} de <strong>{brl(alvo.item.sinal)}</strong> não é devolvido automaticamente. Se for devolver, faça no Mercado Pago e depois registre em Reservas.
          </p>}
          {decidir.isError && <p role="alert" className="rounded-xl bg-red-900/25 px-3.5 py-3 text-[13px] text-red-300">{jaDecidido ? 'Este pedido já foi decidido em outra tela.' : decidir.error?.message || 'Não foi possível registrar a decisão. Tente de novo.'}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={fechar} disabled={decidir.isPending} className="min-h-11 flex-1 rounded-xl border border-gray-600 text-[14px] font-semibold text-gray-200 disabled:opacity-50">Voltar</button>
            <button type="button" onClick={() => decidir.mutate(alvo)} disabled={decidir.isPending || jaDecidido}
              className={`inline-flex min-h-11 flex-[1.4] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-[14px] font-semibold text-white disabled:opacity-60 ${aprovando ? 'bg-red-600' : 'bg-brand'}`}>
              {aprovando && <XCircle size={16} aria-hidden="true" />}{decidir.isPending ? 'Registrando…' : aprovando ? 'Cancelar a reserva' : 'Manter a reserva'}
            </button>
          </div>
        </div>}
      </Modal>
      <Devolucao reserva={devolver} onClose={() => setDevolver(null)} />
    </section>
  )
}

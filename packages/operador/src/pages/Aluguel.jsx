import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, CalendarOff, Car, Check, CheckCircle2, ChevronDown, KeyRound, Loader2, MessageCircle, Trash2, Undo2 } from 'lucide-react'
import { api } from '../lib/api'
import { periodo, quando, separarAgenda, useAluguel, useAtualizarAluguel } from '../lib/aluguel'
import { linkZap } from '../lib/mensalidade'
import { foneLegivel } from '../lib/fone'
import { useAuth } from '../contexts/AuthContext'
import { useMensalidade } from '../components/Mensalidade'
import { brl } from '../components/pdv/comum'
import { Vazio } from '../components/catalogo/pecas'
import CatalogoAluguel from '../components/aluguel/CatalogoAluguel'
import RegrasAluguel from '../components/aluguel/RegrasAluguel'
import { Bloquear, Devolver, Entregar } from '../components/aluguel/Folhas'

const SELOS = {
  aguardando_aceite: ['Pedido novo', 'bg-orange-50 text-orange-800'],
  reservado: ['Reservado', 'bg-sky-50 text-sky-800'], com_cliente: ['Com o cliente', 'bg-emerald-50 text-emerald-800'], atrasado: ['Devolução atrasada', 'bg-red-50 text-red-700'],
  nao_retirado: ['Não retirou', 'bg-red-50 text-red-700'], aguardando_pagamento: ['Esperando o Pix', 'bg-amber-50 text-amber-900'], devolvido: ['Concluído', 'bg-gray-100 text-gray-700'],
}
const Selo = ({ s }) => <span className={'inline-flex shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ' + (SELOS[s]?.[1] || 'bg-gray-100 text-gray-700')}>{SELOS[s]?.[0] || s}</span>
const Linha = ({ r, v }) => v ? <div className="flex justify-between gap-3 text-[13px]"><dt className="shrink-0 text-gray-500">{r}</dt><dd className="min-w-0 break-words text-right font-semibold text-gray-900">{v}</dd></div> : null
const estado = (e) => [e?.km != null && `${Number(e.km).toLocaleString('pt-BR')} km`, e?.combustivel && `combustível ${e.combustivel}`, e?.obs].filter(Boolean).join(' · ')

function Reserva({ r, aberta, onAbrir, onEntregar, onDevolver, onAceitar, onRecusar, ocupado }) {
  const devendo = r.saldo > 0 && !r.saldo_recebido, entregar = ['reservado', 'nao_retirado'].includes(r.situacao), devolver = ['com_cliente', 'atrasado'].includes(r.situacao)
  const emRevisao = r.cancelamento === 'em_revisao', novo = r.situacao === 'aguardando_aceite'
  return <li id={'aluguel-' + r.id} className={'overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ' + (aberta ? 'ring-gray-900' : 'ring-gray-100')}>
    <button type="button" onClick={onAbrir} aria-expanded={aberta} className="flex w-full items-start gap-3 p-3 text-left">
      <span className="grid h-14 w-[72px] shrink-0 place-items-center overflow-hidden rounded-xl bg-gray-100 text-gray-400">{r.foto ? <img src={r.foto} alt="" className="h-full w-full object-cover"/> : <Car size={22} aria-hidden="true"/>}</span>
      <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="min-w-0 break-words text-[15px] font-bold leading-snug text-gray-900">{r.veiculo}</span><Selo s={r.situacao}/></span>
        <span className="block text-[13px] text-gray-600">{novo ? `${r.da_loja ? 'Pedido da sua loja' : 'O primeiro que aceitar atende'} · responda até ${quando(r.aceite_ate)}` : r.cliente?.nome || 'Cliente: aparece depois do pagamento'}</span>
        <span className="block text-[13px] font-semibold tabular-nums text-gray-900">{devolver ? `Devolve ${quando(r.fim)}` : r.situacao === 'devolvido' ? `Devolvido ${quando(r.devolvido_em)}` : `Retira ${quando(r.inicio)}`} <span className="font-normal text-gray-500">· {periodo(r)}</span></span></span>
      <ChevronDown size={18} aria-hidden="true" className={'mt-1 shrink-0 text-gray-400 transition-transform ' + (aberta ? 'rotate-180' : '')}/>
    </button>
    {aberta && <div className="border-t border-gray-100 p-3">
      <dl className="space-y-1.5"><Linha r="Reserva" v={r.codigo_reserva}/><Linha r="Retirada" v={quando(r.inicio)}/><Linha r="Devolução" v={quando(r.fim)}/><Linha r="Valor do aluguel" v={brl(r.total)}/>
        <Linha r={r.situacao === 'aguardando_pagamento' ? 'Sinal (esperando o Pix)' : 'Sinal pago no site'} v={r.sinal != null ? brl(r.sinal) : null}/>
        {!novo && <Linha r={devendo ? 'Saldo a receber na entrega' : 'Saldo'} v={r.saldo > 0 ? (r.saldo_recebido ? `${brl(r.saldo)} · recebido` : brl(r.saldo)) : r.sinal != null ? 'Nada a receber' : null}/>}
        <Linha r="Caução" v={r.condicoes?.caucao > 0 ? `${brl(r.condicoes.caucao)} · combinada na entrega` : null}/><Linha r="WhatsApp" v={r.cliente?.phone ? foneLegivel(r.cliente.phone) : null}/>
        <Linha r="Termo" v={r.cliente ? (r.termo_aceito_em ? `Aceito em ${quando(r.termo_aceito_em)}` : 'Ainda não aceito') : null}/>
        <Linha r="Quem dirige" v={r.condutor ? [r.condutor.nome, r.condutor.categoria && `CNH ${r.condutor.categoria}`].filter(Boolean).join(' · ') : null}/><Linha r="Na entrega" v={estado(r.entrega)}/><Linha r="Na devolução" v={estado(r.devolucao)}/>
        <Linha r="Extras cobrados" v={r.devolucao?.extras > 0 ? brl(r.devolucao.extras) : null}/></dl>
      {emRevisao && <p role="status" className="mt-3 rounded-xl bg-amber-50 p-3 text-[13px] font-semibold text-amber-900">Pagamento em revisão pela Turiva. Não entregue o veículo até ela confirmar.</p>}
      {r.situacao === 'nao_retirado' && !emRevisao && <p className="mt-3 rounded-xl bg-red-50 p-3 text-[13px] text-red-800">O período terminou sem a entrega registrada. Se você entregou, registre agora. Se o cliente não apareceu, avise a Turiva para encerrar.</p>}
      {r.situacao === 'aguardando_pagamento' && <p className="mt-3 rounded-xl bg-gray-50 p-3 text-[13px] text-gray-700">O veículo fica guardado até {quando(r.vence)}. Sem o Pix, a vaga volta sozinha.</p>}
      {novo && <><p className="mt-3 rounded-xl bg-gray-50 p-3 text-[13px] text-gray-700">Ao aceitar, o veículo fica guardado e o cliente recebe o prazo para pagar o sinal. O nome e o WhatsApp dele aparecem depois do pagamento.</p>
        <div className="mt-3 flex gap-2">{r.da_loja && <button type="button" onClick={onRecusar} disabled={ocupado} className="h-12 rounded-xl border border-gray-300 px-4 text-[14px] font-bold text-gray-900 disabled:opacity-60">Não posso atender</button>}
          <button type="button" onClick={onAceitar} disabled={ocupado} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-brand font-bold text-white disabled:opacity-60">{ocupado ? <Loader2 size={18} className="animate-spin" aria-hidden="true"/> : <Check size={18} aria-hidden="true"/>}Aceitar pedido</button></div></>}
      {(r.cliente?.phone || entregar || devolver) && <div className="mt-3 flex gap-2">
        {r.cliente?.phone && <a href={linkZap(r.cliente.phone, `Olá, ${r.cliente.nome.split(' ')[0]}! Sobre o aluguel ${r.codigo_reserva} (${r.veiculo}):`)} target="_blank" rel="noreferrer" aria-label="Conversar no WhatsApp" className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl border border-gray-200 px-4 text-[14px] font-bold text-gray-900"><MessageCircle size={18} className="text-emerald-600" aria-hidden="true"/>{!entregar && !devolver && 'Conversar'}</a>}
        {entregar && <button type="button" onClick={onEntregar} disabled={emRevisao} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-brand font-bold text-white disabled:bg-gray-200 disabled:text-gray-600"><KeyRound size={18} aria-hidden="true"/>Entregar veículo</button>}
        {devolver && <button type="button" onClick={onDevolver} disabled={emRevisao} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-brand font-bold text-white disabled:bg-gray-200 disabled:text-gray-600"><Undo2 size={18} aria-hidden="true"/>Receber de volta</button>}
      </div>}
    </div>}
  </li>
}

const GRUPOS = [['atrasados', 'Precisa de atenção'], ['entregar', 'Entregar hoje'], ['receber', 'Receber de volta hoje'], ['com', 'Com o cliente'], ['proximos', 'Próximos'], ['pagando', 'Esperando o Pix'], ['fim', 'Concluídos']]
const Abas = ({ aba, onAba }) => <div role="tablist" aria-label="Aluguel" className="grid grid-cols-3 gap-1 rounded-2xl bg-gray-200/70 p-1 lg:max-w-lg">{[['agenda', 'Agenda'], ['veiculos', 'Veículos'], ['regras', 'Regras']].map(([k, r]) => <button key={k} type="button" role="tab" aria-selected={aba === k} onClick={() => onAba(k)} className={'h-11 rounded-xl text-[14px] font-bold ' + (aba === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600')}>{r}</button>)}</div>
/** Aluguel de veículos da agência: pedidos novos, o que entregar e receber, o que ela tem e as regras. */
export default function Aluguel() {
  const qc = useQueryClient(), [params, setParams] = useSearchParams(), pedida = params.get('reserva')
  const { user } = useAuth(), vencida = !!useMensalidade().data?.bloqueada
  const { data, isLoading, isError, refetch } = useAluguel({ vivo: true }), atualizar = useAtualizarAluguel()
  const [abaEscolhida, setAba] = useState(null), [aberta, setAberta] = useState(pedida), [folha, setFolha] = useState(null), [aviso, setAviso] = useState(null), [fim, setFim] = useState(false)
  const g = useMemo(() => separarAgenda(data?.reservas), [data?.reservas])
  const feito = (texto) => { setFolha(null); setAviso({ texto }); atualizar() }, falhou = (e) => setAviso({ erro: true, texto: e.message || 'Não foi possível concluir.' })
  const responder = useMutation({ mutationFn: ({ r, sim }) => (sim ? api.acceptBooking(r.id) : api.recusarPedidoLoja(r.id)), onError: (e) => { falhou(e); atualizar() },
    onSuccess: (_, { r, sim }) => { feito(sim ? 'Pedido aceito! O cliente recebeu o prazo para pagar o sinal.' : 'Pedido recusado. O cliente foi avisado e nada foi cobrado.'); qc.invalidateQueries({ queryKey: ['operator-bookings'] }); if (sim) setAberta(r.id) } })
  const liberar = useMutation({ mutationFn: (id) => api.aluguelDesbloquear(id), onSuccess: () => feito('Período liberado.'), onError: falhou })
  // Link do WhatsApp: abre a reserva certa e rola até ela, uma vez.
  useEffect(() => {
    if (!pedida || !data) return
    const r = [...(data.pedidos || []), ...(data.reservas || [])].find((x) => x.id === pedida)
    if (r) { setAba('agenda'); setAberta(pedida); if (r.situacao === 'devolvido') setFim(true); setTimeout(() => document.getElementById('aluguel-' + pedida)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 120) }
    else setAviso({ erro: true, texto: 'Esta reserva não está mais na sua agenda. Pode ter sido cancelada, aceita por outra agência ou o prazo do Pix terminou.' })
    setParams((p) => { p.delete('reserva'); return p }, { replace: true })
  }, [pedida, !!data]) // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading) return <div className="grid place-items-center py-24"><Loader2 className="animate-spin text-gray-400" aria-label="Carregando"/></div>
  if (isError) return <div className="py-20 text-center"><p className="text-sm text-gray-600">Não foi possível carregar os aluguéis.</p><button type="button" onClick={() => refetch()} className="mt-3 h-11 rounded-xl border border-gray-300 px-5 text-sm font-bold">Tentar de novo</button></div>
  if (!data?.disponivel) return <div className="mx-auto max-w-md py-20 text-center"><KeyRound size={30} className="mx-auto text-gray-300" aria-hidden="true"/><p className="mt-3 text-sm text-gray-600">O aluguel de veículos ainda não foi liberado para a sua conta.</p></div>

  const veiculos = data.veiculos || [], meus = veiculos.filter((v) => v.frota_id), semRegras = !data.regras?.region_id, noAr = semRegras ? 0 : veiculos.filter((v) => v.ativo && v.no_ar).reduce((n, v) => n + v.quantidade, 0), pedidos = data.pedidos || []
  const aba = data.bloqueado ? 'agenda' : abaEscolhida || (pedidos.length || data.reservas?.length ? 'agenda' : semRegras ? 'regras' : !noAr ? 'veiculos' : 'agenda'), nomeDe = new Map(meus.map((v) => [v.frota_id, v.nome]))
  const vivos = GRUPOS.filter(([k]) => k !== 'fim' && g[k].length), foraHoje = g.atrasados.filter((r) => r.situacao === 'atrasado').length + g.receber.length + g.com.length
  const lista = (l) => <ul className="grid gap-2 lg:grid-cols-2 lg:items-start">{l.map((r) => <Reserva key={r.id} r={r} aberta={aberta === r.id} onAbrir={() => setAberta(aberta === r.id ? null : r.id)} onEntregar={() => setFolha({ tipo: 'entregar', r })} onDevolver={() => setFolha({ tipo: 'devolver', r })} onAceitar={() => responder.mutate({ r, sim: true })} onRecusar={() => responder.mutate({ r, sim: false })} ocupado={responder.isPending}/>)}</ul>
  return <div className="space-y-4">
    <section className="rounded-3xl bg-[#121214] p-5 text-white">
      <div className="flex items-start gap-3"><div className="min-w-0 flex-1"><h1 className="text-xl font-extrabold">Aluguel de veículos</h1><p className="mt-1 text-[13px] leading-snug text-zinc-300">Quem aluga dirige. O sinal entra pelo site; documentos, saldo e caução são na entrega.</p></div><KeyRound size={24} className="shrink-0 text-brand" aria-hidden="true"/></div>
      <dl className="mt-4 grid grid-cols-3 divide-x divide-white/10">{[pedidos.length ? ['Pedidos novos', pedidos.length] : ['Entregar hoje', g.entregar.length], ['Com o cliente', foraHoje], ['Veículos no ar', data.bloqueado ? 0 : noAr]].map(([r, n], i) => <div key={r} className={i ? 'pl-3 sm:pl-5' : 'pr-3'}><dt className="text-[12px] leading-tight text-zinc-400">{r}</dt><dd className="mt-1 text-2xl font-extrabold tabular-nums">{n}</dd></div>)}</dl>
    </section>
    {data.bloqueado ? <p className="rounded-2xl bg-amber-50 p-4 text-[13px] text-amber-950 ring-1 ring-amber-200">O aluguel de veículos não está mais liberado para a sua agência. Conclua as reservas abaixo; pedidos novos não chegam.</p>
      : <Abas aba={aba} onAba={(k) => { setAba(k); setAviso(null) }}/>}
    {aviso && <p role={aviso.erro ? 'alert' : 'status'} className={'flex items-center gap-2 rounded-2xl p-3 text-sm font-semibold ' + (aviso.erro ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800')}>{!aviso.erro && <CheckCircle2 size={17} className="shrink-0" aria-hidden="true"/>}{aviso.texto}</p>}

    {aba === 'agenda' && <>
      {!pedidos.length && !vivos.length && !g.fim.length && <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-10 text-center"><CalendarClock size={30} className="mx-auto text-gray-300" aria-hidden="true"/><p className="mx-auto mt-3 max-w-xs text-sm text-gray-600">{noAr ? 'Nenhum aluguel na agenda. Quando um cliente pedir um veículo que você tem, aparece aqui e no seu WhatsApp.' : 'Marque os veículos que você tem para começar a receber pedidos.'}</p></div>}
      {pedidos.length > 0 && <section><h2 className="mb-2 text-[14px] font-bold text-orange-700">Pedidos novos <span className="font-semibold text-gray-500">{pedidos.length}</span></h2>{lista(pedidos)}</section>}
      {vivos.map(([k, titulo]) => <section key={k}><h2 className={'mb-2 text-[14px] font-bold ' + (k === 'atrasados' ? 'text-red-700' : 'text-gray-900')}>{titulo} <span className="font-semibold text-gray-500">{g[k].length}</span></h2>{lista(g[k])}</section>)}
      {g.fim.length > 0 && <section><button type="button" onClick={() => setFim(!fim)} aria-expanded={fim} className="flex h-11 items-center gap-1.5 text-[14px] font-bold text-gray-900">Concluídos <span className="font-semibold text-gray-500">{g.fim.length}</span><ChevronDown size={17} className={'text-gray-400 transition-transform ' + (fim ? 'rotate-180' : '')} aria-hidden="true"/></button>{fim && lista(g.fim)}</section>}
    </>}

    {aba === 'veiculos' && <>
      {semRegras && <Vazio Icone={KeyRound} texto="Antes de marcar os veículos, diga a cidade, onde o cliente retira e o horário." botao="Preencher regras" onClick={() => setAba('regras')}/>}
      {!semRegras && <><CatalogoAluguel veiculos={veiculos} sinal={data.sinal} travado={vencida} onSalvo={atualizar} onErro={falhou} onAviso={(texto) => setAviso({ texto })} onBloquear={meus.length ? () => setFolha({ tipo: 'bloquear' }) : null}/>
        {data.bloqueios?.length > 0 && <section><h2 className="mb-2 text-[14px] font-bold text-gray-900">Períodos bloqueados</h2><ul className="divide-y divide-gray-100 rounded-2xl bg-white shadow-sm ring-1 ring-gray-100">{data.bloqueios.map((b) => <li key={b.id} className="flex items-center gap-3 p-3"><CalendarOff size={18} className="shrink-0 text-gray-400" aria-hidden="true"/>
          <p className="min-w-0 flex-1 text-[14px] font-semibold leading-snug text-gray-900">{nomeDe.get(b.frota_id) || 'Veículo'}{b.unidades > 1 ? ` (${b.unidades})` : ''}<span className="block text-[13px] font-normal tabular-nums text-gray-600">{quando(b.inicio)} até {quando(b.fim)}{b.motivo ? ` · ${b.motivo}` : ''}</span></p>
          <button type="button" disabled={vencida || liberar.isPending} onClick={() => liberar.mutate(b.id)} aria-label={'Liberar período de ' + (nomeDe.get(b.frota_id) || 'veículo')} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-gray-200 text-gray-600 disabled:opacity-40"><Trash2 size={16}/></button></li>)}</ul></section>}</>}
    </>}

    {aba === 'regras' && (vencida ? <p className="rounded-2xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">Com a mensalidade vencida, dá para entregar e receber de volta, mas não para mudar as regras.</p>
      : <RegrasAluguel key={user?.id} regras={data.regras} onSalvo={(t) => { feito(t); if (semRegras) setAba('veiculos') }}/>)}

    {folha?.tipo === 'bloquear' && <Bloquear veiculos={meus} onClose={() => setFolha(null)} onFeito={feito}/>}
    {folha?.tipo === 'entregar' && <Entregar r={folha.r} onClose={() => { setFolha(null); atualizar() }} onFeito={feito}/>}
    {folha?.tipo === 'devolver' && <Devolver r={folha.r} onClose={() => setFolha(null)} onFeito={feito}/>}
  </div>
}

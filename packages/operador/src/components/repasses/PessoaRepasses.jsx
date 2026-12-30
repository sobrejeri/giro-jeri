import { useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { api } from '../../lib/api'
import { brl } from '../pdv/comum'
import FiltroPeriodo from '../FiltroPeriodo'
import { Avatar, Cartao, Dado } from '../vendedores/pecas'
import { hojeCaixa, primeiroNome, textoPeriodo } from '../../lib/vendedores'
import { somar } from '../../lib/repasses'
import { Agendados, Feitos, Pagamentos, Servico } from './pecas'
import { InformarValor, Pagar } from './Janelas'

/** Uma pessoa da equipe: o que falta acertar, o que fez no período e os pagamentos. */
export default function PessoaRepasses({ id, periodo: f, onVoltar, onMudou }) {
  const [fora, setFora] = useState([]), [modal, setModal] = useState(null)
  const { data: r, isLoading, isError, error, refetch, isPlaceholderData } = useQuery({ queryKey: ['repasses', 'pessoa', id, f.de, f.ate], queryFn: () => api.repassesPessoa(id, { de: f.de, ate: f.ate }), enabled: !f.erro, placeholderData: keepPreviousData, refetchInterval: 60_000 })
  const desfazer = useMutation({ mutationFn: (p) => api.repasseDesfazer(p.id), onSuccess: onMudou })
  const voltar = <button type="button" onClick={onVoltar} className="-ml-2 inline-flex h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-gray-600"><ArrowLeft size={18} aria-hidden="true"/>Equipe</button>
  if (!r) return <div>{voltar}{isLoading ? <div className="grid place-items-center py-20"><Loader2 className="animate-spin text-gray-400" aria-label="Carregando"/></div>
    : isError && <div className="py-16 text-center"><p className="text-gray-700">{error.message}</p><button type="button" onClick={() => refetch()} className="mt-4 h-11 rounded-xl bg-gray-900 px-5 font-bold text-white">Tentar de novo</button></div>}</div>
  const p = r.pessoa, s = r.resumo, nome = primeiroNome(p.nome), prontos = r.abertos
  const itens = prontos.filter((x) => !fora.includes(x.chave)), total = somar(itens), feito = () => { setFora([]); onMudou() }
  const trocar = (k) => setFora((l) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k]))
  return <div className={'transition-opacity ' + (isPlaceholderData ? 'opacity-70' : '')}>
    {voltar}
    <header className="mt-1 flex items-center gap-3"><Avatar pessoa={p} tam="h-14 w-14 text-lg"/><div className="min-w-0 flex-1"><h1 className="break-words text-xl font-bold leading-tight text-gray-900">{p.nome}</h1><p className="mt-0.5 text-[13px] text-gray-600">{p.categoria}{!p.ativo && !p.fora && ' · saiu da equipe'}</p></div>
      {!p.fora && <Link to={'/vendedores/' + p.id} className="h-10 shrink-0 rounded-xl border border-gray-200 bg-white px-4 text-sm font-bold leading-10 text-gray-900">Cadastro</Link>}</header>
    <section className="mt-4 rounded-3xl bg-[#121214] p-5 text-white">
      <p className="text-[13px] text-white/60">{s.a_receber < 0 ? `${nome} tem a devolver` : `A pagar a ${nome}`}</p>
      <p className="mt-1 text-[30px] font-bold leading-tight tabular-nums">{brl(Math.abs(s.a_receber))}</p>
      <p className="mt-1 text-[13px] text-white/60">{s.a_receber || s.abertos ? 'Serviços concluídos de qualquer data' : 'Nada em aberto'}</p>
    </section>
    <Cartao titulo="A acertar" className="mt-3" lado={prontos.length > 1 && <button type="button" onClick={() => setFora(itens.length === prontos.length ? prontos.map((x) => x.chave) : [])} className="h-9 rounded-lg px-2 text-sm font-bold text-brand-600">{itens.length === prontos.length ? 'Desmarcar todos' : 'Marcar todos'}</button>}>
      {r.abertos.length ? <ul className="divide-y divide-gray-100">
        {prontos.map((x) => <li key={x.chave} className="flex items-start gap-3">
          <label className="grid h-12 w-7 shrink-0 cursor-pointer place-items-center"><input type="checkbox" checked={!fora.includes(x.chave)} onChange={() => trocar(x.chave)} aria-label={`Incluir ${x.servico}, ${brl(x.valor)}`} className="h-5 w-5 accent-[#121214]"/></label>
          <Servico s={x} lado={<span className="shrink-0 text-right"><span className={'block text-sm font-bold tabular-nums ' + (x.valor < 0 ? 'text-sky-700' : 'text-gray-900')}>{x.valor < 0 ? `Devolve ${brl(-x.valor)}` : brl(x.valor)}</span>
            {x.origem === 'site' ? <button type="button" onClick={() => setModal({ valor: x })} className="-mr-2 mt-0.5 h-8 px-2 text-[13px] font-semibold text-gray-600 underline underline-offset-2">Mudar</button> : <span className="mt-0.5 block text-[12px] text-gray-500">Venda do Caixa</span>}</span>}/>
        </li>)}
      </ul> : <p className="py-1 text-sm text-gray-500">Nada em aberto com {nome}.</p>}
      {prontos.length > 0 && <button type="button" disabled={!itens.length} onClick={() => setModal({ pagar: itens })} className="mt-3 h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-50">{!itens.length ? 'Escolha os serviços' : total < 0 ? `Registrar recebimento de ${brl(-total)}` : total === 0 ? 'Registrar acerto' : `Registrar pagamento de ${brl(total)}`}</button>}
    </Cartao>
    <div className="mt-5"><FiltroPeriodo periodo={f}/></div>
    <section className="mt-3 grid grid-cols-2 gap-x-3 gap-y-4 rounded-2xl bg-[#121214] p-4 text-white lg:grid-cols-4" aria-label={`Resumo: ${textoPeriodo(f, hojeCaixa())}`}><Dado rot="Serviços feitos" val={s.feitos}/><Dado rot="Valor dos serviços" val={brl(s.valor_servicos)}/><Dado rot="Pago no embarque" val={brl(s.embarque)}/><Dado rot="Pago pela cooperativa" val={brl(s.pago)}/></section>
    <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[repeat(2,minmax(0,1fr))] lg:items-start">
      <div className="space-y-3"><Feitos servicos={r.servicos} onMudar={(x) => setModal({ valor: x })}/></div>
      <div className="space-y-3">
        <Pagamentos titulo="Pagamentos do período" lista={r.pagamentos} ocupado={desfazer.isPending} onDesfazer={(x) => { if (window.confirm(`Desfazer o registro de ${brl(Math.abs(x.valor))}? Os serviços voltam para "A acertar".`)) desfazer.mutate(x) }}/>
        {desfazer.isError && <p role="alert" className="text-sm font-semibold text-red-600">{desfazer.error.message}</p>}
        <Agendados servicos={r.agendados} operacoes={<Link to="/dashboard" className="font-bold underline">Abrir Operações</Link>}/>
      </div>
    </div>
    {modal?.pagar && <Pagar pessoa={p} itens={modal.pagar} onClose={() => setModal(null)} onFeito={feito}/>}
    {modal?.valor && <InformarValor s={modal.valor} pessoa={p} onClose={() => setModal(null)} onFeito={onMudou}/>}
  </div>
}

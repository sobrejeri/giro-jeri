import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { brl } from '../pdv/comum'
import { Cartao, Dado } from '../vendedores/pecas'
import { hojeCaixa, textoPeriodo } from '../../lib/vendedores'
import { semRelatorio } from '../../lib/repasses'
import { Agendados, Feitos, Pagamentos, Servico } from './pecas'

export const useMeusRepasses = (f, liga) => useQuery({ queryKey: ['repasses', 'meus', f.de, f.ate], queryFn: () => api.meusRepasses({ de: f.de, ate: f.ate }), enabled: liga && !f.erro, placeholderData: keepPreviousData, refetchInterval: 60_000, retry: (n, e) => !semRelatorio(e) && e?.status !== 403 && n < 2 })
/** Quem está na fila vê o que fez, o que tem a receber e o que já recebeu. */
export default function MeusRepasses({ consulta: { data: r, isError, error, refetch }, periodo: f }) {
  if (!r) return isError && !semRelatorio(error) && error?.status !== 403 ? <Cartao titulo="Meus repasses"><p className="text-sm text-gray-700">{error.message}</p><button type="button" onClick={() => refetch()} className="mt-2 h-10 rounded-xl border border-gray-200 px-4 text-sm font-bold text-gray-900">Tentar de novo</button></Cartao> : null
  const s = r.resumo
  return <section aria-label="Meus repasses" className="space-y-3">
    <div className="rounded-3xl bg-[#121214] p-5 text-white">
      <p className="text-[13px] text-white/60">{s.a_receber < 0 ? 'A devolver à cooperativa' : 'A receber da cooperativa'}</p>
      <p className="mt-1 text-[30px] font-bold leading-tight tabular-nums">{brl(Math.abs(s.a_receber))}</p>
      <p className="mt-1 text-[13px] text-white/60">{s.a_receber || s.abertos ? 'Serviços concluídos de qualquer data' : 'Nada em aberto'}</p>
      <p className="mt-4 border-t border-white/10 pt-4 text-[13px] font-semibold text-white/80">{textoPeriodo(f, hojeCaixa()).replace(/^./, (c) => c.toUpperCase())}</p>
      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-4 lg:grid-cols-4"><Dado rot="Serviços feitos" val={s.feitos}/><Dado rot="Valor dos serviços" val={brl(s.valor_servicos)}/><Dado rot="Pago no embarque" val={brl(s.embarque)}/><Dado rot="Recebido da cooperativa" val={brl(s.pago)}/></div>
    </div>
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[repeat(2,minmax(0,1fr))] lg:items-start">
      <div className="space-y-3">
        {r.abertos.length > 0 && <Cartao titulo="A acertar com a cooperativa"><ul className="divide-y divide-gray-100">{r.abertos.map((x) => <li key={x.chave}><Servico s={x} lado={<span className={'shrink-0 text-right text-sm font-bold tabular-nums ' + (x.valor < 0 ? 'text-sky-700' : 'text-gray-900')}>{x.valor < 0 ? `Devolver ${brl(-x.valor)}` : brl(x.valor)}</span>}/></li>)}</ul></Cartao>}
        <Feitos servicos={r.servicos}/>
      </div>
      <div className="space-y-3"><Pagamentos titulo="Pagamentos recebidos" lista={r.pagamentos}/><Agendados servicos={r.agendados}/></div>
    </div>
  </section>
}

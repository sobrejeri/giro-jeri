import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { api } from '../lib/api'
import { brl, ReciboModal, ROTULO_FORMA } from '../components/pdv/comum'
import Turno from '../components/pdv/Turno'
import MeusRepasses, { useMeusRepasses } from '../components/repasses/MeusRepasses'
import FiltroPeriodo, { usePeriodo } from '../components/FiltroPeriodo'
import { CaixaDeHoje, CartaoVendas, ComoPagaram, ListaVendas, VendasPorDia } from '../components/vendedores/ResumoVendas'
import { Cartao, Linha } from '../components/vendedores/pecas'
import { hojeCaixa, pct } from '../lib/vendedores'
import { casa, daEquipe } from '../lib/cooperativa'
import { useAuth } from '../contexts/AuthContext'

// Financeiro do vendedor: as vendas, os caixas e as comissões dele. Quem está na fila de
// uma cooperativa vê antes os repasses; as vendas, só se abrir caixa ou ganhar comissão.
export default function MinhasVendas() {
  const { user } = useAuth(), fila = daEquipe(user), f = usePeriodo(fila ? '7' : 'hoje'), [recibo, setRecibo] = useState(null), repasses = useMeusRepasses(f, !!fila)
  const { data: r, isLoading, isError, error, refetch, isPlaceholderData } = useQuery({
    queryKey: ['pdv', 'minhas-vendas', f.de, f.ate], queryFn: () => api.minhasVendas({ de: f.de, ate: f.ate }), enabled: !f.erro, placeholderData: keepPreviousData, refetchInterval: 60_000,
  })
  if (!r) return isLoading ? <div className="grid place-items-center py-24"><Loader2 className="animate-spin text-gray-400" aria-label="Carregando"/></div>
    : isError ? <div className="py-16 text-center"><p className="text-gray-700">{error.message}</p><button type="button" onClick={() => refetch()} className="mt-4 h-11 rounded-xl bg-gray-900 px-5 font-bold text-white">Tentar de novo</button></div> : null
  const s = r.resumo, c = s.comissao_saldo || {}, vende = !fila || !repasses.data || r.vendedor.comissao_pct > 0 || c.ganha > 0 || r.caixas.length > 0 || !!s.caixa_aberto
  return <div className={'transition-opacity ' + (isPlaceholderData ? 'opacity-70' : '')}>
    <h1 className="sr-only">{fila ? 'Meu financeiro' : 'Minhas vendas'}</h1>
    <FiltroPeriodo periodo={f}/>
    {fila && <div className="mt-3"><MeusRepasses consulta={repasses} periodo={f}/></div>}
    {fila && vende && <h2 className="mt-6 text-[17px] font-bold text-gray-900">Minhas vendas</h2>}
    {vende && <div className="mt-3 grid gap-3 lg:grid-cols-2 lg:items-start">
      <div className="space-y-3">
        <CartaoVendas r={s} periodo={f} hoje={hojeCaixa()} meta={r.vendedor.meta_mensal} vendidoNoMes={r.vendido_no_mes}/>
        {!(fila && !r.vendedor.comissao_pct && !c.ganha) && <Cartao titulo={`Comissão a receber: ${brl(Math.max(0, c.saldo || 0))}`}>
          <p className="pb-1 text-[13px] text-gray-500">{pct(r.vendedor.comissao_pct)} sobre cada venda paga. Quem paga é a {casa(user)}.</p>
          <Linha rot="Ganha até hoje" val={brl(c.ganha)}/><Linha rot="Já recebida" val={brl(c.paga)}/>
          {s.comissao_prevista > 0 && <Linha rot="Prevista no período" val={brl(s.comissao_prevista)} cor="text-amber-700"/>}
          {c.saldo < 0 && <p className="pt-2 text-[13px] text-amber-800">Uma venda já comissionada foi cancelada: {brl(-c.saldo)} descontam das próximas comissões.</p>}
          {r.pagamentos.length > 0 && <details className="mt-2 text-sm"><summary className="cursor-pointer py-2 font-bold text-gray-700">Pagamentos recebidos ({r.pagamentos.length})</summary><ul className="divide-y divide-gray-100">{r.pagamentos.map((p) => <li key={p.id} className="flex justify-between gap-3 py-2.5"><span className="text-gray-600">{[new Date(p.created_at).toLocaleDateString('pt-BR'), ROTULO_FORMA[p.forma], p.nota].filter(Boolean).join(' · ')}</span><strong className="tabular-nums">{brl(p.valor)}</strong></li>)}</ul></details>}
        </Cartao>}
        <CaixaDeHoje caixa={s.caixa_aberto} vazio="Seu caixa não está aberto agora."/>
        <ComoPagaram r={s}/>
      </div>
      <div className="space-y-3">
        <ListaVendas vendas={r.vendas} total={r.vendas_total} onAbrir={setRecibo}/>
        <VendasPorDia dias={s.dias}/>
        <Cartao titulo="Meus caixas">{r.caixas.length ? <ul className="-mx-4 divide-y divide-gray-100 border-t border-gray-100">{r.caixas.map((x) => <Turno key={x.id} c={x} onRecibo={setRecibo}/>)}</ul> : <p className="py-1 text-sm text-gray-500">Nenhum caixa fechado neste período.</p>}</Cartao>
      </div>
    </div>}
    {recibo && <ReciboModal consulta movimentoId={recibo} onClose={() => setRecibo(null)}/>}
  </div>
}

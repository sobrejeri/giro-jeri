import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Download, Loader2 } from 'lucide-react'
import { api } from '../../lib/api'
import { useAuth } from '../../contexts/AuthContext'
import { brl } from '../pdv/comum'
import FiltroPeriodo, { usePeriodo } from '../FiltroPeriodo'
import RepassesMotoristas from '../RepassesMotoristas'
import { Avatar, Cartao, Dado } from '../vendedores/pecas'
import { hojeCaixa, servicos, textoPeriodo } from '../../lib/vendedores'
import { nomesDaEquipe } from '../../lib/cooperativa'
import { abasDosRepasses, nomeDoArquivo, saldoDe, semRelatorio, textoPct, tresPartes } from '../../lib/repasses'
import { baixarXlsx } from '../../lib/xlsx'
import { Divisao } from './Janelas'
import PessoaRepasses from './PessoaRepasses'

/** Repasses da cooperativa: quanto cada pessoa fez, tem a receber e já recebeu. */
export default function RepassesCooperativa() {
  const f = usePeriodo('7'), [params, setParams] = useSearchParams(), qc = useQueryClient(), { user } = useAuth(), [regra, setRegra] = useState(false), aberta = params.get('pessoa')
  const ir = (id) => { setParams((a) => { const x = new URLSearchParams(a); if (id) x.set('pessoa', id); else x.delete('pessoa'); return x }); document.querySelector('main')?.scrollTo?.(0, 0); window.scrollTo(0, 0) }
  const mudou = () => { for (const k of ['repasses', 'driver-payouts', 'pdv', 'vendedores']) qc.invalidateQueries({ queryKey: [k] }) }
  const { data: r, isLoading, isError, error, refetch, isPlaceholderData } = useQuery({ queryKey: ['repasses', 'equipe', f.de, f.ate], queryFn: () => api.repasses({ de: f.de, ate: f.ate }), enabled: !f.erro && !aberta, placeholderData: keepPreviousData, refetchInterval: 60_000, retry: (n, e) => !semRelatorio(e) && n < 2 })
  const planilha = useMutation({ mutationFn: async () => baixarXlsx(nomeDoArquivo(f), abasDosRepasses(await api.repasses({ de: f.de, ate: f.ate, completo: '1' }), { cooperativa: user?.full_name, periodo: f })) })
  if (aberta) return <PessoaRepasses key={aberta} id={aberta} periodo={f} onVoltar={() => ir(null)} onMudou={mudou}/>
  if (isError && semRelatorio(error)) return <RepassesMotoristas/>
  if (!r) return isLoading ? <div className="grid place-items-center py-20"><Loader2 className="animate-spin text-gray-400" aria-label="Carregando"/></div>
    : <><FiltroPeriodo periodo={f}/>{isError && <div className="py-16 text-center"><p className="text-gray-700">{error.message}</p><button type="button" onClick={() => refetch()} className="mt-4 h-11 rounded-xl bg-gray-900 px-5 font-bold text-white">Tentar de novo</button></div>}</>
  const t = r.total, nomes = nomesDaEquipe(r.papel)
  return <div className={'space-y-3 transition-opacity ' + (isPlaceholderData ? 'opacity-70' : '')}>
    <section className="rounded-3xl bg-[#121214] p-5 text-white">
      <p className="text-[13px] text-white/60">A pagar à equipe</p>
      <p className="mt-1 text-[30px] font-bold leading-tight tabular-nums">{brl(t.a_pagar)}</p>
      <p className="mt-1 text-[13px] text-white/60">{t.a_pagar > 0 ? 'Serviços concluídos de qualquer data' : 'Nada em aberto'}{t.a_cobrar > 0 && `. A equipe tem ${brl(t.a_cobrar)} a devolver`}</p>
      <p className="mt-4 border-t border-white/10 pt-4 text-[13px] font-semibold text-white/80">{textoPeriodo(f, hojeCaixa()).replace(/^./, (c) => c.toUpperCase())}</p>
      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-4 lg:grid-cols-4"><Dado rot="Serviços feitos" val={t.feitos}/><Dado rot="Valor dos serviços" val={brl(t.valor_servicos)}/><Dado rot="Pago no embarque" val={brl(t.embarque)}/><Dado rot="Pago pela cooperativa" val={brl(t.pago)}/></div>
    </section>
    <FiltroPeriodo periodo={f}/>
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
      <Cartao titulo="Equipe" lado={t.feitos > 0 && <button type="button" disabled={planilha.isPending} onClick={() => planilha.mutate()} className="flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-bold text-brand-600 disabled:opacity-60"><Download size={16} aria-hidden="true"/>Planilha</button>}>
        {planilha.isError && <p role="alert" className="pb-2 text-sm font-semibold text-red-600">{planilha.error.message}</p>}
        {r.pessoas.length ? <ul className="-mx-4 divide-y divide-gray-100 border-t border-gray-100">{r.pessoas.map((p) => { const [valor, leg, cor] = saldoDe(p)
          return <li key={p.id}><button type="button" onClick={() => ir(p.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-gray-50">
            <Avatar pessoa={p}/><span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-bold text-gray-900">{p.nome}</span><span className="block truncate text-[13px] text-gray-500">{p.feitos ? `${servicos(p.feitos)} · ${brl(p.valor_servicos)}` : p.categoria}</span></span>
            <span className={'shrink-0 text-right ' + cor}>{valor && <span className="block text-[15px] font-bold tabular-nums">{valor}</span>}<span className={'block text-[12.5px] ' + (valor ? '' : 'font-semibold')}>{leg}</span></span>
            <ChevronRight size={18} className="shrink-0 text-gray-300" aria-hidden="true"/></button></li> })}</ul>
          : <p className="py-1 text-sm text-gray-500">Ninguém na equipe ainda. <Link to="/vendedores" className="font-bold text-brand-600">Cadastrar</Link></p>}
      </Cartao>
      <div className="space-y-3">
        <Cartao titulo="Divisão do valor" lado={<button type="button" onClick={() => setRegra(true)} className="h-9 rounded-lg px-2 text-sm font-bold text-brand-600">Alterar</button>}>
          <dl className="grid grid-cols-3 gap-2">{tresPartes(r.regra).map(([nome, p]) => <div key={nome} className="rounded-xl bg-gray-50 px-3 py-2.5"><dt className="text-[12.5px] text-gray-600">{nome}</dt><dd className="mt-0.5 text-lg font-bold tabular-nums text-gray-900">{textoPct(p)}</dd></div>)}</dl>
          <p className="mt-2.5 text-[13px] leading-snug text-gray-600">{r.regra.desde ? `Para os serviços a partir de ${r.regra.desde.split('-').reverse().slice(0, 2).join('/')}. ` : ''}O que a pessoa recebeu no embarque já entra na parte dela.</p>
        </Cartao>
        {t.a_concluir > 0 && <Cartao titulo="Esperando conclusão"><p className="text-sm leading-snug text-gray-700">{t.a_concluir === 1 ? '1 serviço já passou da data e ainda não foi concluído' : `${t.a_concluir} serviços já passaram da data e ainda não foram concluídos`}. O repasse entra na conta depois disso.</p><Link to="/dashboard" className="mt-2 inline-flex h-10 items-center text-sm font-bold text-brand-600">Abrir Operações</Link></Cartao>}
      </div>
    </div>
    {regra && <Divisao regra={r.regra} nomes={nomes} onClose={() => setRegra(false)} onFeito={mudou}/>}
  </div>
}

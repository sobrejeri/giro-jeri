import { useSearchParams } from 'react-router-dom'
import { hojeCaixa, lerFiltro, PERIODOS } from '../lib/vendedores'

// Filtro de período: Hoje, 7, 15 e 30 dias, ou início e fim. Fica na URL, para
// continuar igual ao abrir um vendedor e voltar. `padrao`: o atalho de quem ainda não escolheu.
export function usePeriodo(padrao = 'hoje') {
  const [params, setParams] = useSearchParams()
  const f = lerFiltro({ p: params.get('p') || padrao, de: params.get('de'), ate: params.get('ate') })
  const mudar = (novo) => setParams((atual) => {
    const x = new URLSearchParams(atual)
    for (const k of ['p', 'de', 'ate']) x.delete(k)
    if (novo.tipo !== padrao) x.set('p', novo.tipo)
    if (novo.tipo === 'datas') { x.set('de', novo.de); x.set('ate', novo.ate) }
    return x
  }, { replace: true })
  // `onde` é o filtro por lugar da equipe: segue junto ao abrir a ficha e voltar.
  const onde = params.get('onde'), x = new URLSearchParams({ ...(f.tipo === padrao ? {} : f.tipo === 'datas' ? { p: 'datas', de: f.de, ate: f.ate } : { p: f.tipo }), ...(onde ? { onde } : {}) })
  const busca = x.size ? '?' + x : ''
  return { ...f, mudar, busca }
}

export default function FiltroPeriodo({ periodo: f }) {
  const data = 'mt-1 block h-11 w-full min-w-0 appearance-none rounded-xl border border-gray-200 bg-white px-3 text-left text-[15px] font-normal text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/40 [&::-webkit-date-and-time-value]:text-left'
  return <div>
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden" role="group" aria-label="Período">
      {PERIODOS.map(([k, rot]) => <button key={k} type="button" aria-pressed={f.tipo === k} onClick={() => f.mudar({ tipo: k, de: f.de, ate: f.ate })}
        className={'h-10 shrink-0 rounded-full border px-4 text-sm font-semibold ' + (f.tipo === k ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-700')}>{rot}</button>)}
    </div>
    {f.tipo === 'datas' && <div className="mt-2 grid grid-cols-2 gap-2 sm:max-w-md">
      <label className="min-w-0 text-[13px] font-semibold text-gray-600">Início<input type="date" value={f.de} max={hojeCaixa()} onChange={(e) => e.target.value && f.mudar({ tipo: 'datas', de: e.target.value, ate: f.ate })} className={data}/></label>
      <label className="min-w-0 text-[13px] font-semibold text-gray-600">Fim<input type="date" value={f.ate} max={hojeCaixa()} onChange={(e) => e.target.value && f.mudar({ tipo: 'datas', de: f.de, ate: e.target.value })} className={data}/></label>
      {f.erro && <p role="alert" className="col-span-2 text-sm font-semibold text-red-600">{f.erro}</p>}
    </div>}
  </div>
}

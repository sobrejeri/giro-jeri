import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronDown, Loader2, Plus, Search, X } from 'lucide-react'
import { api } from '../lib/api'

// O que depende das regiões escolhidas. Não inclui o perfil: assim nada que a
// agência esteja preenchendo é apagado.
const DEPENDEM = ['minhas-regioes', 'regions', 'operator-bookings', 'quotes-pending', 'tour-quotes-pending', 'catalog-estado', 'catalog-tours', 'catalog-routes', 'catalog-transfers', 'vehicles', 'operator-prefs', 'pdv', 'meu-catalogo', 'minha-loja']
const normal = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const estadoDe = (r) => r.state || 'Outras regiões'
const campo = 'block h-12 w-full rounded-xl border border-gray-300 bg-white px-3.5 text-[16px] text-gray-900 placeholder:text-gray-400 focus:border-gray-900 focus:outline-none'

// Onde a agência trabalha: escolhidas no topo, estados fechados e a busca abre
// direto no lugar. `onSujo` avisa a janela que há escolha sem salvar.
export default function RegioesAtendimento({ onSujo, onSalvo }) {
  const qc = useQueryClient()
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['minhas-regioes'], queryFn: () => api.getMyRegions() })
  const [nova, setNova] = useState(false), [q, setQ] = useState(''), [resultados, setResultados] = useState([]), [buscando, setBuscando] = useState(false)
  const [erro, setErro] = useState(''), [aviso, setAviso] = useState(''), [selecionado, setSelecionado] = useState(null), [raio, setRaio] = useState(50)
  const [limite,setLimite]=useState(60)
  const [rascunho, setRascunho] = useState(null), [filtro, setFiltro] = useState(''), [estado, setEstado] = useState(null)
  const seq = useRef(0)
  useEffect(() => {
    const vez = ++seq.current
    setResultados([]); setErro(''); setBuscando(false)
    if (!nova || q.trim().length < 2) return
    setBuscando(true)
    const t = setTimeout(async () => {
      try { const d = await api.searchRegionLocations(q.trim()); if (vez === seq.current) setResultados(Array.isArray(d?.results) ? d.results : []) }
      catch (e) { if (vez === seq.current) setErro(e.message || 'Não foi possível buscar municípios.') }
      finally { if (vez === seq.current) setBuscando(false) }
    }, 250)
    return () => { clearTimeout(t); seq.current++ }
  }, [q, nova])

  const regioes = data?.regioes || [], porId = new Map(regioes.map((r) => [r.id, r]))
  const base = (data?.minhas || []).filter((id) => porId.get(id)?.is_active), minhas = new Set(base)
  const ids = rascunho || base, marcadas = new Set(ids)
  const alterou = ids.length !== minhas.size || ids.some((id) => !minhas.has(id))
  useEffect(() => { onSujo?.(alterou) }, [alterou]) // eslint-disable-line react-hooks/exhaustive-deps

  const recarregar = () => DEPENDEM.forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
  const adicionar = useMutation({
    mutationFn: () => api.addMyRegion(selecionado.source === 'regiao' ? { region_id: selecionado.region_id } : { municipio_id: selecionado.code, raio_km: raio }),
    onSuccess: (r) => { setAviso(r.novo ? 'Nova região cadastrada e ativada.' : 'Região adicionada ao seu atendimento.'); setSelecionado(null); setNova(false); setQ(''); recarregar() },
    onError: (e) => setErro(e.message || 'Não foi possível adicionar a região.'),
  })
  const salvar = useMutation({
    mutationFn: () => api.setMyRegions(ids),
    onSuccess: () => { setRascunho(null); setErro(''); recarregar(); if (onSalvo) onSalvo(); else setAviso('Regiões atualizadas.') },
    onError: (e) => setErro(e.message || 'Não foi possível salvar a seleção.'),
  })
  const ocupado = adicionar.isPending || salvar.isPending
  const marcar = (id) => { setAviso(''); setErro(''); setRascunho(ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]) }

  if (isLoading) return <p className="py-6 text-center text-[15px] text-gray-500">Carregando…</p>
  if (isError) return <div className="py-4"><p role="alert" className="text-[15px] text-gray-700">Não foi possível carregar as regiões.</p><button type="button" onClick={() => refetch()} className="mt-4 h-12 w-full rounded-xl bg-gray-900 font-bold text-white">Tentar de novo</button></div>

  const estados = [...new Set(regioes.map(estadoDe))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  const palavras=normal(filtro).split(/[^a-z0-9]+/).filter(Boolean)
  const achados = palavras.length ? regioes.filter(r=>palavras.every(p=>normal([r.name,r.city,r.state,r.slug].join(' ')).includes(p))).sort((a,b)=>Number(!a.ativavel)-Number(!b.ativavel)||a.name.localeCompare(b.name,'pt-BR')) : null
  const opcao = (r) => { const on = marcadas.has(r.id), sub = !r.ativavel ? 'Agenda local ainda indisponível' : achados ? [r.city !== r.name && r.city, r.state].filter(Boolean).join(', ') : r.city && r.city !== r.name ? r.city : ''
    return <li key={r.id}><button type="button" role="checkbox" aria-checked={on} disabled={ocupado || (!r.ativavel && !on)} onClick={() => marcar(r.id)} className="flex min-h-[48px] w-full items-center gap-3 py-2 text-left disabled:opacity-50">
      <span className={'grid h-6 w-6 shrink-0 place-items-center rounded-md border-2 ' + (on ? 'border-brand bg-brand text-white' : 'border-gray-300')}>{on && <Check size={15} strokeWidth={3} aria-hidden="true"/>}</span>
      <span className="min-w-0 flex-1"><span className="block break-words text-[15px] font-medium leading-snug text-gray-900">{r.name}</span>{sub && <span className="block text-[13px] text-gray-500">{sub}</span>}</span></button></li> }

  if (nova) return <div>
    <p className="text-[15px] leading-relaxed text-gray-600">Procure uma cidade, município ou praia do Brasil. Você pode adicionar ao seu atendimento as regiões disponíveis na agenda.</p>
    <input value={q} autoComplete="off" aria-label="Buscar cidade ou praia no Brasil" onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} onChange={(e) => { setQ(e.target.value); setSelecionado(null); setAviso('') }} placeholder="Ex.: Salvador, Bahia" className={campo + ' mt-3'}/>
    {buscando && <p className="mt-3 flex items-center gap-2 text-[14px] text-gray-500"><Loader2 size={15} className="animate-spin" aria-hidden="true"/>Buscando…</p>}
    {!buscando && q.trim().length >= 2 && !resultados.length && !erro && <p className="mt-3 text-[14px] text-gray-600">Não encontramos esse local. Tente o nome completo e o estado. Para uma praia que não esteja no catálogo, peça seu cadastro ao Admin.</p>}
    {!selecionado && resultados.length > 0 && <ul className="mt-2 max-h-72 divide-y divide-gray-100 overflow-auto">{resultados.map((r) => { const ja = r.source === 'regiao' && minhas.has(r.region_id)
      return <li key={r.place_id}><button type="button" disabled={!r.ativavel || ja} onClick={() => { setSelecionado(r); setRaio(50); setErro('') }} className="w-full py-3 text-left disabled:opacity-50">
        <span className="block text-[15px] font-semibold text-gray-900">{r.display_name}</span><span className="text-[13px] text-gray-500">{!r.ativavel ? 'Agenda local ainda indisponível' : ja ? 'Você já atende aqui' : r.source === 'regiao' ? 'Já existe na Turiva' : 'Cidade nova'}</span></button></li> })}</ul>}
    {selecionado && <div className="mt-3 rounded-2xl bg-gray-100 p-4"><p className="text-[15px] font-bold text-gray-900">{selecionado.display_name}</p>
      {selecionado.source !== 'regiao' && <><label className="mt-3 flex justify-between text-[14px] font-semibold text-gray-900" htmlFor="raio"><span>Atendo até</span><span>{raio} km do centro</span></label>
        <input id="raio" type="range" min={5} max={250} step={5} value={raio} onChange={(e) => setRaio(Number(e.target.value))} className="mt-2 w-full accent-brand"/></>}</div>}
    {erro && <p role="alert" className="mt-3 text-[14px] font-semibold text-red-600">{erro}</p>}
    <div className="mt-5 grid grid-cols-[auto_1fr] gap-2"><button type="button" disabled={ocupado} onClick={() => { setNova(false); setSelecionado(null); setErro(''); setQ('') }} className="h-12 rounded-xl border border-gray-300 px-5 text-[15px] font-bold text-gray-900">Voltar</button>
      <button type="button" disabled={!selecionado || ocupado} onClick={() => adicionar.mutate()} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-brand text-[15px] font-bold text-white disabled:opacity-50">{adicionar.isPending && <Loader2 size={17} className="animate-spin" aria-hidden="true"/>}{adicionar.isPending ? 'Adicionando…' : 'Adicionar região'}</button></div>
  </div>

  return <div>
    <p className="text-[15px] leading-relaxed text-gray-600">Sua equipe recebe pedidos e vende serviços só nos lugares marcados.</p>
    {aviso && <p role="status" className="mt-3 rounded-xl bg-emerald-50 p-3 text-[14px] font-semibold text-emerald-800">{aviso}</p>}
    {ids.length ? <ul className="mt-3 flex flex-wrap gap-2" aria-label="Regiões escolhidas">{ids.map((id) => <li key={id}><button type="button" disabled={ocupado} onClick={() => marcar(id)} aria-label={`Tirar ${porId.get(id)?.name}`} className="flex h-10 items-center gap-1.5 rounded-full bg-gray-900 pl-4 pr-3 text-[14px] font-semibold text-white">{porId.get(id)?.name}<X size={15} className="text-white/60" aria-hidden="true"/></button></li>)}</ul>
      : <p className="mt-3 rounded-xl bg-amber-50 p-3 text-[14px] font-semibold text-amber-900">Sem nenhuma região, a agência não recebe pedidos novos nem cadastra serviços.</p>}
    <div className="relative mt-4"><Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true"/>
      <input value={filtro} onChange={(e) => {setFiltro(e.target.value);setLimite(60)}} placeholder="Buscar cidade ou praia" aria-label="Buscar cidade ou praia" autoComplete="off" className={campo + ' pl-10'}/></div>
    {achados ? (achados.length ? <ul className="mt-2 divide-y divide-gray-100">{achados.slice(0, limite).map(opcao)}{achados.length>limite&&<li><button type="button" className="py-3 text-brand font-semibold" onClick={()=>setLimite(limite+60)}>Mostrar mais ({achados.length-limite})</button></li>}</ul> : <p className="mt-3 text-[14px] text-gray-600">Nenhum lugar com esse nome na lista.</p>)
      : <ul className="mt-2 divide-y divide-gray-100">{estados.map((uf) => { const daqui = regioes.filter((r) => estadoDe(r) === uf), n = daqui.filter((r) => marcadas.has(r.id)).length, on = estado === uf
        return <li key={uf}><button type="button" aria-expanded={on} onClick={() => {setEstado(on ? null : uf);setLimite(60)}} className="flex min-h-[52px] w-full items-center gap-3 text-left"><span className="flex-1 text-[15px] font-semibold text-gray-900">{uf}</span>
          <span className={'text-[13px] ' + (n ? 'font-bold text-brand' : 'text-gray-500')}>{n ? `${n} de ${daqui.length}` : `${daqui.length} ${daqui.length === 1 ? 'lugar' : 'lugares'}`}</span><ChevronDown size={18} className={'text-gray-400 transition-transform ' + (on ? 'rotate-180' : '')} aria-hidden="true"/></button>
          {on && <ul className="grid pb-2 sm:grid-cols-2 sm:gap-x-4">{daqui.slice(0,limite).map(opcao)}{daqui.length>limite&&<li><button type="button" className="py-3 text-brand font-semibold" onClick={()=>setLimite(limite+60)}>Mostrar mais ({daqui.length-limite})</button></li>}</ul>}</li> })}</ul>}
    <button type="button" disabled={alterou || ocupado} onClick={() => { setNova(true); setQ(achados && !achados.length ? filtro.trim() : ''); setErro(''); setAviso('') }} className="mt-3 flex h-11 items-center gap-1.5 text-[14px] font-bold text-brand disabled:text-gray-400"><Plus size={17} aria-hidden="true"/>{alterou ? 'Salve para adicionar outra cidade' : 'Adicionar outra cidade'}</button>
    {erro && <p role="alert" className="mt-2 text-[14px] font-semibold text-red-600">{erro}</p>}
    {alterou && <div className="sticky -bottom-4 -mx-4 -mb-4 mt-3 grid grid-cols-[auto_1fr] gap-2 border-t border-gray-100 bg-white p-4 sm:-bottom-5 sm:-mx-5 sm:-mb-5">
      <button type="button" disabled={salvar.isPending} onClick={() => setRascunho(null)} className="h-12 rounded-xl border border-gray-300 px-5 text-[15px] font-bold text-gray-900">Desfazer</button>
      <button type="button" disabled={salvar.isPending} onClick={() => salvar.mutate()} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-brand text-[15px] font-bold text-white disabled:opacity-60">{salvar.isPending && <Loader2 size={17} className="animate-spin" aria-hidden="true"/>}{salvar.isPending ? 'Salvando…' : 'Salvar regiões'}</button></div>}
  </div>
}

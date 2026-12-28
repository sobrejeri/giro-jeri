import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MapPin, Plus, Loader2 } from 'lucide-react'
import { api } from '../lib/api'

export default function RegioesAtendimento(){
 const qc=useQueryClient()
 const {data,isLoading,isError}=useQuery({queryKey:['minhas-regioes'],queryFn:()=>api.getMyRegions()})
 const [aberto,setAberto]=useState(false),[q,setQ]=useState(''),[resultados,setResultados]=useState([]),[loading,setLoading]=useState(false)
 const [erro,setErro]=useState(''),[aviso,setAviso]=useState(''),[selecionado,setSelecionado]=useState(null),[raio,setRaio]=useState(50)
 const [rascunho,setRascunho]=useState(null),[filtro,setFiltro]=useState(''),[estado,setEstado]=useState('')
 const seq=useRef(0)
 useEffect(()=>{
  const vez=++seq.current
  setResultados([]);setErro('');setLoading(false)
  if(!aberto||q.trim().length<2)return
  setLoading(true)
  const t=setTimeout(async()=>{
   try{
    const data=await api.searchRegionLocations(q.trim())
    if(vez===seq.current)setResultados(Array.isArray(data?.results)?data.results:[])
   }catch(e){if(vez===seq.current)setErro(e.message||'Não foi possível buscar municípios.')}
   finally{if(vez===seq.current)setLoading(false)}
  },250)
  return()=>{clearTimeout(t);seq.current++}
 },[q,aberto])
 const mut=useMutation({mutationFn:()=>api.addMyRegion(selecionado.source==='regiao'?{region_id:selecionado.region_id}:{municipio_id:selecionado.code,raio_km:raio}),
  onSuccess:r=>{
   setAviso(r.novo?'Nova região cadastrada e ativada.':'Região adicionada ao seu atendimento.');setSelecionado(null);setAberto(false);setQ('')
   // Não reconsulta o formulário do perfil e não apaga dados que a agência
   // ainda esteja preenchendo. As consultas operacionais são atualizadas.
   qc.invalidateQueries({queryKey:['minhas-regioes']});qc.invalidateQueries({queryKey:['regions']})
   qc.invalidateQueries({queryKey:['operator-bookings']});qc.invalidateQueries({queryKey:['quotes-pending']})
   qc.invalidateQueries({queryKey:['tour-quotes-pending']})
   for(const k of ['catalog-estado','catalog-tours','catalog-routes','catalog-transfers','vehicles','operator-prefs','pdv','meu-catalogo','minha-loja'])qc.invalidateQueries({queryKey:[k]})
  },onError:e=>setErro(e.message||'Não foi possível adicionar a região.')})
 const idsAtivos=new Set((data?.regioes||[]).filter(r=>r.is_active).map(r=>r.id))
 const base=(data?.minhas||[]).filter(id=>idsAtivos.has(id)),minhas=new Set(base)
 const idsSelecionados=rascunho||base, selecionados=new Set(idsSelecionados)
 const alterou=idsSelecionados.length!==minhas.size||idsSelecionados.some(id=>!minhas.has(id))
 const estadoDe=r=>r.state||'Outras regiões'
 const estados=[...new Set((data?.regioes||[]).map(estadoDe))].sort((a,b)=>a.localeCompare(b,'pt-BR'))
 const normal=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
 const catalogo=(data?.regioes||[]).filter(r=>(!estado||estadoDe(r)===estado)&&normal([r.name,r.city,r.state].join(' ')).includes(normal(filtro)))
 const grupos=estados.map(uf=>[uf,catalogo.filter(r=>estadoDe(r)===uf)]).filter(([,rs])=>rs.length)
 const marcar=(id)=>setRascunho(idsSelecionados.includes(id)?idsSelecionados.filter(i=>i!==id):[...idsSelecionados,id])
 const salvar=useMutation({mutationFn:()=>api.setMyRegions(idsSelecionados),onSuccess:()=>{
  setRascunho(null);setAviso('Locais de atendimento atualizados.');setErro('')
  for(const k of ['minhas-regioes','regions','operator-bookings','quotes-pending','tour-quotes-pending','catalog-estado','catalog-tours','catalog-routes','catalog-transfers','vehicles','operator-prefs','pdv','meu-catalogo','minha-loja'])qc.invalidateQueries({queryKey:[k]})
 },onError:e=>setErro(e.message||'Não foi possível salvar a seleção.')})
 return <section className="rounded-2xl border border-gray-200 bg-white p-4 space-y-3 lg:col-span-full" aria-label="Regiões de atendimento">
  <div className="flex items-center justify-between gap-3">
   <h2 className="flex items-center gap-2 text-sm font-bold text-gray-800"><MapPin size={17} className="text-brand"/>Regiões de atendimento</h2>
   <button type="button" disabled={alterou||salvar.isPending} onClick={()=>{setAberto(v=>!v);setSelecionado(null);setErro('');setAviso('')}} className="flex items-center gap-1 text-sm font-bold text-brand"><Plus size={16}/>Nova região</button>
  </div>
  <p className="text-xs text-gray-500">Selecione onde trabalha. Isso filtra o catálogo e o atendimento da equipe. Novos serviços herdam todos os locais salvos. Novas regiões são ativadas automaticamente.</p>
  {isLoading?<p className="text-xs text-gray-500">Carregando…</p>:isError?<p role="alert" className="text-xs text-red-600">Não foi possível carregar as regiões.</p>:<>
   <p className="text-xs font-semibold text-gray-700">{selecionados.size} local(is) selecionado(s)</p>
   {(data?.regioes||[]).length>8&&<div className="grid gap-2"><select aria-label="Filtrar por estado" value={estado} onChange={e=>setEstado(e.target.value)} className="rounded-lg border p-2.5 text-base"><option value="">Todos os estados</option>{estados.map(uf=><option key={uf} value={uf}>{uf}</option>)}</select><input value={filtro} onChange={e=>setFiltro(e.target.value)} placeholder="Buscar cidade ou praia" className="w-full rounded-lg border p-2.5 text-base"/></div>}
   <div className="max-h-80 overflow-auto space-y-3" aria-label="Catálogo de locais">{grupos.map(([uf,rs])=><div key={uf}><h3 className="font-semibold text-xs text-gray-600 mb-2">{uf}</h3><div className="grid grid-cols-2 gap-2">{rs.map(r=><label key={r.id} className="flex gap-2 items-center rounded-xl border border-gray-200 bg-gray-50 p-2.5 text-sm">
     <input type="checkbox" checked={selecionados.has(r.id)} disabled={mut.isPending||salvar.isPending||(!r.ativavel&&!selecionados.has(r.id))} onChange={()=>marcar(r.id)} className="accent-brand"/>
     <span className="min-w-0 break-words">{r.name}{r.city&&r.city!==r.name&&<span className="block text-[10px] text-gray-500">{r.city}</span>}{!r.ativavel&&<span className="block text-[10px] text-gray-500">Fuso indisponível</span>}</span>
   </label>)}</div></div>)}</div>
   {!selecionados.size&&<p className="text-xs text-amber-800">Sem regiões selecionadas, a agência não recebe novas solicitações da fila regional nem cadastra novos serviços.</p>}
   {alterou&&<div className="flex gap-2"><button type="button" disabled={salvar.isPending} onClick={()=>salvar.mutate()} className="flex-1 rounded-xl bg-brand p-3 text-sm font-bold text-white disabled:opacity-50">{salvar.isPending?'Salvando…':'Salvar seleção'}</button><button type="button" disabled={salvar.isPending} onClick={()=>setRascunho(null)} className="rounded-xl border px-4 text-sm font-semibold">Cancelar</button></div>}
  </>}
  {aberto&&<div className="space-y-3 rounded-xl border p-3">
   <label className="block text-xs font-bold text-gray-600">Buscar município ou região</label>
   <input value={q} autoComplete="off" onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}} onChange={e=>{setQ(e.target.value);setSelecionado(null);setAviso('')}} placeholder="Ex.: Salvador, Bahia" className="w-full rounded-lg border border-gray-300 p-3 text-base"/>
   {loading&&<p className="flex items-center gap-2 text-xs text-gray-500"><Loader2 size={14} className="animate-spin"/>Buscando…</p>}
   {!loading&&q.trim().length>=2&&!resultados.length&&!erro&&<p className="text-xs text-gray-500">Não encontramos esse município. Tente o nome completo e o estado.</p>}
   {!selecionado&&<ul className="max-h-64 overflow-auto divide-y divide-gray-100">{resultados.map(r=><li key={r.place_id}>
    <button type="button" disabled={!r.ativavel||(r.source==='regiao'&&minhas.has(r.region_id))} onClick={()=>{setSelecionado(r);setRaio(50);setErro('')}} className="w-full text-left px-2 py-3 disabled:opacity-50">
     <span className="block font-semibold text-sm">{r.display_name}</span><span className="text-xs text-gray-500">{!r.ativavel?'Fuso diferente da agenda atual':r.source==='regiao'?(minhas.has(r.region_id)?'Já atende nesta região':'Região já cadastrada'):'Novo município'}</span>
    </button>
   </li>)}</ul>}
   {selecionado&&<div className="rounded-xl bg-gray-50 p-3 space-y-3">
    <p className="text-sm font-bold">{selecionado.display_name}</p>
    {selecionado.lat!=null&&selecionado.lon!=null&&<p className="text-xs text-gray-500">Centro: {Number(selecionado.lat).toFixed(4)}, {Number(selecionado.lon).toFixed(4)}</p>}
    {selecionado.source==='regiao'?<p className="text-xs text-gray-500">A região será vinculada sem alterar os dados de outras agências.</p>:<>
     <label className="flex justify-between text-sm font-semibold"><span>Raio de cobertura</span><span>{raio} km</span></label>
     <input type="range" min={5} max={250} step={5} value={raio} onChange={e=>setRaio(Number(e.target.value))} className="w-full accent-brand"/>
     <p className="text-xs text-gray-500">Um município novo será criado na plataforma e vinculado à sua agência. Se já existir, ele será reutilizado.</p>
    </>}
    <button type="button" disabled={mut.isPending||alterou||salvar.isPending} onClick={()=>mut.mutate()} className="w-full rounded-xl bg-brand py-3 font-bold text-white disabled:opacity-50">{mut.isPending?'Ativando…':'Ativar região de atendimento'}</button>
   </div>}
  </div>}
  {erro&&<p role="alert" className="text-sm text-red-600">{erro}</p>}
  {aviso&&<p role="status" className="text-sm font-semibold text-green-700">{aviso}</p>}
 </section>
}

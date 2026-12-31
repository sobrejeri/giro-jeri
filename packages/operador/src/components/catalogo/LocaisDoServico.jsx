import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'

export default function LocaisDoServico({tipo,servico,onClose}){
  const qc=useQueryClient()
  const q=useQuery({queryKey:['minhas-regioes'],queryFn:()=>api.getMyRegions()})
  const [personalizado,setPersonalizado]=useState(servico.locais_personalizados!==null&&servico.locais_personalizados!==undefined)
  const [escolha,setEscolha]=useState(null)
  const cidades=(q.data?.regioes||[]).filter(r=>q.data.minhas?.includes(r.id)&&r.is_active===true&&r.ativavel!==false)
  const iniciais=servico.locais_personalizados??servico.locais_padrao??[]
  const ids=cidades.filter(c=>(escolha??iniciais).includes(c.id)).map(c=>c.id)
  const estados=[...new Set(cidades.map(c=>c.state||'Outros'))].sort()
  const mut=useMutation({mutationFn:()=>api.setServiceLocations(tipo,servico.id,personalizado?ids:null),onSuccess:async()=>{
    await Promise.all(['catalog-estado','catalog-tours','catalog-routes','operator-prefs','minha-loja','precos-agencia'].map(k=>qc.invalidateQueries({queryKey:[k]})))
    onClose()
  }})
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onClick={onClose}>
    <section role="dialog" aria-modal="true" aria-label="Locais de exibição" onClick={e=>e.stopPropagation()} className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl bg-white p-5 space-y-3 text-gray-900">
      <div className="flex justify-between gap-3"><h2 className="font-bold">Locais de exibição</h2><button type="button" onClick={onClose} disabled={mut.isPending} aria-label="Fechar">✕</button></div>
      <p className="text-sm font-semibold">{servico.name||servico.origin_name+' → '+servico.destination_name}</p>
      <p className="text-xs text-gray-600">Personalize onde este serviço aparece para sua agência. A rota e o cadastro original continuam iguais.</p>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!personalizado} onChange={e=>setPersonalizado(!e.target.checked)}/> Usar locais padrão da Turiva</label>
      {q.isLoading?<p>Carregando…</p>:q.isError?<p role="alert">Não foi possível carregar os locais.</p>:<>
        {personalizado? <><p className="text-xs font-bold">{ids.length} locais selecionados</p>{estados.map(uf=>{
          const cs=cidades.filter(c=>(c.state||'Outros')===uf), todos=cs.every(c=>ids.includes(c.id))
          return <fieldset key={uf} className="rounded-xl border p-2 space-y-1"><legend className="text-xs font-semibold">{uf}</legend><label className="flex gap-2 text-xs font-bold"><input type="checkbox" checked={todos} onChange={()=>setEscolha(todos?ids.filter(id=>!cs.some(c=>c.id===id)):[...new Set([...ids,...cs.map(c=>c.id)])])}/> Todos os locais deste estado</label>{cs.map(c=><label key={c.id} className="flex gap-2 text-xs"><input type="checkbox" checked={ids.includes(c.id)} onChange={()=>setEscolha(ids.includes(c.id)?ids.filter(id=>id!==c.id):[...ids,c.id])}/>{c.name}</label>)}</fieldset>
        })}</>:<p className="text-xs">{cidades.filter(c=>(servico.locais_padrao||[]).includes(c.id)).map(c=>c.name).join(', ')||'Nenhum dos locais padrão pertence às suas cidades. Personalize para disponibilizar.'}</p>}
      </>}
      {mut.error && <p role="alert" className="text-sm text-red-600">{mut.error.message}</p>}
      <button type="button" disabled={q.isLoading||q.isError||mut.isPending||(personalizado&&!ids.length)} onClick={()=>mut.mutate()} className="w-full rounded-xl bg-brand p-3 font-bold text-white disabled:opacity-50">{mut.isPending?'Salvando…':'Salvar locais'}</button>
    </section>
  </div>
}

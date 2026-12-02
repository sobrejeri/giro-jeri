import { useState } from 'react'
import { useQuery,useMutation,useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import Input,{Select,Textarea} from '../components/ui/Input'

const empty={slug:'',name:'',municipality:'',region:'regiao',type:'',summary:'',sections:[],source_url:'',image_url:'',is_published:false}
const slugify=v=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,100).replace(/-+$/,'')
export default function GuideDestinations(){
 const qc=useQueryClient(), [editing,setEditing]=useState(null),[form,setForm]=useState(empty)
 const [removing,setRemoving]=useState(null)
 const removal=useMutation({mutationFn:slug=>api.deleteGuideDestination(slug),onSuccess:()=>{qc.invalidateQueries({queryKey:['guide-destinations-admin']});qc.invalidateQueries({queryKey:['guide-destinations-public']});qc.invalidateQueries({queryKey:['guide-content-admin']});setRemoving(null)}})
 const list=useQuery({queryKey:['guide-destinations-admin'],queryFn:()=>api.getGuideDestinations(),retry:false})
 const change=(k,v)=>setForm(f=>({...f,[k]:v}))
 const edit=row=>{setEditing(row||{});setForm(row?Object.fromEntries(Object.keys(empty).map(k=>[k,row[k]??empty[k]])):{...empty,sections:[]})}
 const save=useMutation({mutationFn:()=>{const body={...form,source_url:form.source_url.trim()||null,image_url:null};return editing?.slug?api.updateGuideDestination(editing.slug,body):api.createGuideDestination(body)},onSuccess:()=>{qc.invalidateQueries({queryKey:['guide-destinations-admin']});setEditing(null)}})
 return <section className="space-y-4">
 <div className="flex flex-wrap justify-between gap-3"><div><h3 className="font-bold text-gray-100">Novos destinos turísticos</h3><p className="text-sm text-gray-500">Cadastre perfis próprios. A exibição pública depende da ativação do serviço SEO de destinos.</p></div><Button disabled={list.isLoading||list.isError} onClick={()=>{save.reset();edit(null)}}>Novo destino</Button></div>
 {list.isLoading?<p>Carregando...</p>:list.isError?<p className="text-red-400">{list.error?.message||'Cadastro ainda indisponível'}</p>:!(list.data||[]).length?<p className="text-gray-500">Nenhum destino adicional cadastrado.</p>:(list.data||[]).map(row=><div key={row.slug} className="flex gap-3 items-center border border-gray-700 rounded-xl p-4"><div className="flex-1"><p className="font-bold text-gray-100">{row.name}</p><p className="text-sm text-gray-400">{row.municipality} · {row.is_published?'Marcado para publicação':'Rascunho'}</p></div><div className="flex flex-wrap gap-2"><Button onClick={()=>{save.reset();edit(row)}}>Editar</Button>{!row.is_published&&<Button variant="danger" onClick={()=>{removal.reset();setRemoving(row)}}>Excluir rascunho</Button>}</div></div>)}
 <Modal open={!!removing} title="Excluir destino em rascunho?" onClose={()=>{if(!removal.isPending)setRemoving(null)}}><div className="space-y-4"><p className="text-sm text-gray-300">Excluir {removing?.name}? Publicações vinculadas serão preservadas sem o vínculo. Se houver artigos, mídias ou passeios vinculados, a API pode impedir a exclusão. Prefira manter o destino despublicado para preservar o endereço.</p>{removal.isError&&<p role="alert" className="text-red-400">{removal.error.message}</p>}<div className="flex gap-2 justify-end"><Button variant="secondary" disabled={removal.isPending} onClick={()=>setRemoving(null)}>Cancelar</Button><Button variant="danger" disabled={removal.isPending||!removing} onClick={()=>removal.mutate(removing.slug)}>Confirmar exclusão</Button></div></div></Modal>
 <Modal open={!!editing} title={editing?.slug?'Editar destino':'Cadastrar destino'} onClose={()=>{if(!save.isPending)setEditing(null)}} size="lg"><form className="space-y-4" onSubmit={e=>{e.preventDefault();save.mutate()}}>
 <Input required label="Nome do destino" value={form.name} maxLength={150} onChange={e=>{const name=e.target.value;setForm(f=>({...f,name,...(!editing?.slug?{slug:slugify(name)}:{})}))}}/>
 <Input required label="Endereço permanente (slug)" value={form.slug} disabled={!!editing?.slug} maxLength={100} onChange={e=>change('slug',slugify(e.target.value))}/>
 <Input required label="Município ou região geográfica" value={form.municipality} onChange={e=>change('municipality',e.target.value)}/>
 <Select label="Área de navegação" value={form.region} onChange={e=>change('region',e.target.value)}><option value="jeri">Jericoacoara</option><option value="prea">Preá</option><option value="regiao">Outros destinos da região</option></Select>
 <Input required label="Tipo de atração" value={form.type} onChange={e=>change('type',e.target.value)} placeholder="Praia, lagoa, mirante..."/>
 <Textarea required label="Apresentação exclusiva" rows={4} value={form.summary} onChange={e=>change('summary',e.target.value)}/>
 <Input label="Fonte de referência (HTTPS)" required={form.is_published} type="url" value={form.source_url} onChange={e=>change('source_url',e.target.value)}/>
 <p className="text-xs text-gray-400">Adicione fotos autorizadas na galeria em Guia &amp; Destinos.</p>
 <h4 className="font-bold text-gray-100">Informações e curiosidades</h4>
 {form.sections.map((s,i)=><div key={i} className="space-y-2 border border-gray-700 rounded-xl p-3"><Input required label="Pergunta ou título" value={s.title} onChange={e=>change('sections',form.sections.map((x,j)=>j===i?{...x,title:e.target.value}:x))}/><Textarea required label="Informação" rows={3} value={s.text} onChange={e=>change('sections',form.sections.map((x,j)=>j===i?{...x,text:e.target.value}:x))}/><button type="button" className="text-red-400 text-sm" onClick={()=>change('sections',form.sections.filter((_,j)=>j!==i))}>Remover seção</button></div>)}
 <button type="button" disabled={form.sections.length>=20} className="text-brand font-bold" onClick={()=>change('sections',[...form.sections,{title:'',text:''}])}>+ Adicionar seção</button>
 <label className="flex items-center gap-2 text-sm text-gray-300"><input type="checkbox" checked={form.is_published} onChange={e=>change('is_published',e.target.checked)}/> Marcar para publicação (exige fonte e duas seções distintas)</label>
 {save.isError&&<p className="text-red-400">{save.error?.message}</p>}
 <Button type="submit" disabled={save.isPending} className="w-full">Salvar destino</Button>
 </form></Modal></section>
}

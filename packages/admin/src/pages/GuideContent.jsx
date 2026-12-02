import { useState } from 'react'
import { useQuery,useMutation,useQueryClient } from '@tanstack/react-query'
import { Plus,Pencil,MapPin } from 'lucide-react'
import { api } from '../lib/api'
import { guidePlaces } from '../../../turista/src/lib/guidePlaces.mjs'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import Input,{Select,Textarea} from '../components/ui/Input'

const categories={historia:'História',curiosidade:'Curiosidades',natureza:'Natureza',cultura:'Cultura',visita:'Visitação',gastronomia:'Gastronomia',roteiro:'Roteiros',faq:'Perguntas e respostas'}
const empty={destination_slug:'',category:'curiosidade',title:'',body:'',source_url:'',image_url:'',video_url:'',is_published:false}
export default function GuideContent(){
 const qc=useQueryClient()
 const [destination,setDestination]=useState('')
 const [editing,setEditing]=useState(null)
 const [form,setForm]=useState(empty)
 const list=useQuery({queryKey:['guide-content-admin'],queryFn:()=>api.getGuideContent(),retry:false})
 const change=(key,value)=>setForm(f=>({...f,[key]:value}))
 const edit=row=>{setEditing(row||{});setForm(row?Object.fromEntries(Object.keys(empty).map(k=>[k,row[k]??empty[k]])):{...empty,destination_slug:destination})}
 const save=useMutation({mutationFn:()=>{const body={...form,source_url:form.source_url.trim()||null,image_url:form.image_url.trim()||null,video_url:form.video_url.trim()||null};return editing?.id?api.updateGuideContent(editing.id,body):api.createGuideContent(body)},onSuccess:()=>{qc.invalidateQueries({queryKey:['guide-content-admin']});setEditing(null)}})
 const rows=(Array.isArray(list.data)?list.data:[]).filter(r=>!destination||r.destination_slug===destination)
 return <div className="space-y-4">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold text-gray-100">Conhecimento turístico por destino</h3><p className="text-sm text-gray-500">Adicione conteúdo exclusivo aos perfis já cadastrados. Novos perfis serão gerenciados em etapa posterior.</p></div><Button onClick={()=>{save.reset();edit(null)}} disabled={list.isError||list.isLoading}><Plus size={16}/> Novo conteúdo</Button></div>
  <Select label="Filtrar destino" value={destination} onChange={e=>setDestination(e.target.value)}><option value="">Todos os destinos</option>{guidePlaces.map(p=><option key={p.slug} value={p.slug}>{p.name} — {p.municipality}</option>)}</Select>
  {list.isLoading?<p className="text-gray-400">Carregando...</p>:list.isError?<p className="text-red-400">{list.error?.message||'Não foi possível carregar o editor.'}</p>:!rows.length?<p className="text-gray-500">Nenhum conteúdo complementar cadastrado.</p>:<div className="space-y-2">{rows.map(row=><div key={row.id} className="flex items-center gap-3 rounded-xl border border-gray-700 p-4"><MapPin size={18} className="text-brand shrink-0"/><div className="flex-1 min-w-0"><p className="font-semibold text-gray-100 break-words">{row.title}</p><p className="text-xs text-gray-400">{guidePlaces.find(p=>p.slug===row.destination_slug)?.name} · {categories[row.category]} · {row.is_published?'Publicado':'Rascunho'}</p></div><button aria-label="Editar conteúdo" onClick={()=>{save.reset();edit(row)}} className="p-2 text-gray-400"><Pencil size={16}/></button></div>)}</div>}
  <Modal open={!!editing} onClose={()=>{if(!save.isPending)setEditing(null)}} title={editing?.id?'Editar conteúdo':'Novo conteúdo turístico'} size="lg"><form className="space-y-4" onSubmit={e=>{e.preventDefault();save.mutate()}}>
    <Select label="Destino" value={form.destination_slug} required onChange={e=>change('destination_slug',e.target.value)}><option value="">Selecione</option>{guidePlaces.map(p=><option key={p.slug} value={p.slug}>{p.name}</option>)}</Select>
    <Select label="Categoria" value={form.category} onChange={e=>change('category',e.target.value)}>{Object.entries(categories).map(([k,v])=><option key={k} value={k}>{v}</option>)}</Select>
    <Input label="Título ou pergunta" required maxLength={180} value={form.title} onChange={e=>change('title',e.target.value)}/>
    <Textarea label="Informação ou resposta" required rows={6} maxLength={12000} value={form.body} onChange={e=>change('body',e.target.value)}/>
    <Input label="Fonte (HTTPS; obrigatória para publicar)" type="url" required={form.is_published} value={form.source_url} onChange={e=>change('source_url',e.target.value)}/>
    <Input label="URL da fotografia (opcional)" type="url" value={form.image_url} onChange={e=>change('image_url',e.target.value)}/>
    <Input label="URL do vídeo (opcional)" type="url" value={form.video_url} onChange={e=>change('video_url',e.target.value)}/>
    <label className="flex gap-2 text-sm text-gray-300"><input type="checkbox" checked={form.is_published} onChange={e=>change('is_published',e.target.checked)}/> Publicar no guia (desmarque para manter como rascunho)</label>
    {save.isError&&<p className="text-red-400 text-sm">{save.error?.message}</p>}
    <Button type="submit" disabled={save.isPending} className="w-full">{save.isPending?'Salvando…':'Salvar conteúdo'}</Button>
  </form></Modal>
 </div>
}

import { useState } from 'react'
import { useQuery,useMutation,useQueryClient } from '@tanstack/react-query'
import { Plus,Pencil,MapPin,FileText,Camera,Compass } from 'lucide-react'
import { api, adminRequest } from '../lib/api'
import { guidePlaces } from '../../../turista/src/lib/guidePlaces.mjs'
import GuideDestinationResources from '../components/GuideDestinationResources'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import Input,{Select,Textarea} from '../components/ui/Input'

const categories={historia:'História',curiosidade:'Curiosidades',natureza:'Natureza',cultura:'Cultura',visita:'Visitação',gastronomia:'Gastronomia',roteiro:'Roteiros',faq:'Perguntas e respostas',eventos:'Eventos',transporte:'Transporte'}
const empty={destination_slug:'',category:'curiosidade',title:'',body:'',source_url:'',image_url:'',video_url:'',is_published:false}
export default function GuideContent(){
 const qc=useQueryClient()
 const [destination,setDestination]=useState('')
 const [activeTab,setActiveTab]=useState('articles')
 const selectDestination=value=>{setDestination(value);setActiveTab('articles')}
 const [editing,setEditing]=useState(null)
 const [form,setForm]=useState(empty)
 const [removing,setRemoving]=useState(null)
 const removal=useMutation({mutationFn:id=>api.deleteGuideContent(id),onSuccess:()=>{qc.invalidateQueries({queryKey:['guide-content-admin']});setRemoving(null)}})
 const list=useQuery({queryKey:['guide-content-admin'],queryFn:()=>api.getGuideContent(),retry:false})
 const profiles=useQuery({queryKey:['guide-destinations-admin'],queryFn:()=>api.getGuideDestinations(),retry:false})
 const options=[...guidePlaces,...(Array.isArray(profiles.data)?profiles.data.filter(p=>!guidePlaces.some(fixed=>fixed.slug===p.slug)):[])]
 const change=(key,value)=>setForm(f=>key==='destination_slug'?{...f,[key]:value,image_url:'',video_url:''}:{...f,[key]:value})
 const mediaQuery=useQuery({queryKey:['guide-admin-resources',form.destination_slug],queryFn:()=>adminRequest('/api/guide-resources/admin/'+encodeURIComponent(form.destination_slug)),enabled:!!editing&&!!form.destination_slug,retry:false})
 const media=(mediaQuery.data?.media||[]).filter(item=>item.is_published&&item.rights_confirmed&&!item.pending_delete)
 const mediaUrl=item=>'https://conteudo.turivabrasil.com/api/guide-resources/'+form.destination_slug+'/media/'+item.id
 const edit=row=>{setEditing(row||{});setForm(row?Object.fromEntries(Object.keys(empty).map(k=>[k,row[k]??empty[k]])):{...empty,destination_slug:destination})}
 const save=useMutation({mutationFn:()=>{const body={...form,source_url:form.source_url.trim()||null,image_url:form.image_url||null,video_url:form.video_url||null};return editing?.id?api.updateGuideContent(editing.id,body):api.createGuideContent(body)},onSuccess:()=>{qc.invalidateQueries({queryKey:['guide-content-admin']});setDestination(form.destination_slug);setActiveTab('articles');setEditing(null)}})
 const rows=(Array.isArray(list.data)?list.data:[]).filter(r=>!destination||r.destination_slug===destination)
 return <div className="space-y-4">
  <div className="rounded-2xl border border-gray-700 bg-gray-900/40 p-4 space-y-4"><div><h3 className="font-semibold text-gray-100">Gerenciar destinos</h3><p className="text-sm text-gray-400">Escolha um destino e o que deseja editar.</p></div>
  <div className="max-w-xl"><Select label="Destino" value={destination} onChange={e=>selectDestination(e.target.value)}><option value="">Todos os destinos · artigos</option>{options.map(p=><option key={p.slug} value={p.slug}>{p.name} — {p.municipality}</option>)}</Select></div>
  <div className="flex flex-wrap gap-2" role="group" aria-label="Gerenciar destino">{[['articles','Artigos',FileText],['media','Fotos e vídeos',Camera],['tours','Passeios',Compass]].map(([id,label,Icon])=><Button key={id} type="button" variant={activeTab===id?'primary':'secondary'} disabled={id!=='articles'&&!destination} aria-pressed={activeTab===id} onClick={()=>setActiveTab(id)}><Icon size={16}/>{label}</Button>)}</div></div>
  {activeTab==='articles'&&<div className="space-y-3"><div className="flex items-center justify-between gap-3"><h3 className="text-gray-100 font-semibold">Artigos <span className="text-gray-400 text-sm">({rows.length})</span></h3><Button onClick={()=>{save.reset();edit(null)}} disabled={list.isError||list.isLoading}><Plus size={16}/> Novo artigo</Button></div>
  {list.isLoading?<p className="text-gray-400">Carregando...</p>:list.isError?<p className="text-red-400">{list.error?.message||'Não foi possível carregar o editor.'}</p>:!rows.length?<p className="text-gray-500">Nenhum conteúdo complementar cadastrado.</p>:<div className="space-y-2">{rows.map(row=><div key={row.id} className="flex items-center gap-3 rounded-xl border border-gray-700 p-4"><MapPin size={18} className="text-brand shrink-0"/><div className="flex-1 min-w-0"><p className="font-semibold text-gray-100 break-words">{row.title}</p><p className="text-xs text-gray-400">{options.find(p=>p.slug===row.destination_slug)?.name || row.destination_slug} · {categories[row.category]} · {row.is_published?'Publicado':'Rascunho'}</p></div><button aria-label="Editar conteúdo" onClick={()=>{save.reset();edit(row)}} className="p-2 text-gray-400"><Pencil size={16}/></button>{!row.is_published&&<Button variant="danger" size="sm" onClick={()=>{removal.reset();setRemoving(row)}}>Excluir rascunho</Button>}</div>)}</div>}
  </div>}
  {profiles.isError&&<p role="alert" className="text-red-400">Não foi possível carregar os destinos adicionais.</p>}
  {destination&&<div hidden={activeTab==='articles'}><GuideDestinationResources destinationSlug={destination} section={activeTab}/></div>}
  <Modal open={!!removing} title="Excluir conteúdo em rascunho?" onClose={()=>{if(!removal.isPending)setRemoving(null)}}><div className="space-y-4"><p className="text-sm text-gray-300">O artigo “{removing?.title}” será removido definitivamente. O perfil do destino permanecerá.</p>{removal.isError&&<p role="alert" className="text-red-400">{removal.error.message}</p>}<div className="flex gap-2 justify-end"><Button variant="secondary" disabled={removal.isPending} onClick={()=>setRemoving(null)}>Cancelar</Button><Button variant="danger" disabled={removal.isPending||!removing} onClick={()=>removal.mutate(removing.id)}>Confirmar exclusão</Button></div></div></Modal>
  <Modal open={!!editing} onClose={()=>{if(!save.isPending)setEditing(null)}} title={editing?.id?'Editar artigo':'Novo artigo'} size="lg"><form className="space-y-4" onSubmit={e=>{e.preventDefault();save.mutate()}}>
    <Select label="Destino" value={form.destination_slug} required onChange={e=>change('destination_slug',e.target.value)}><option value="">Selecione</option>{options.map(p=><option key={p.slug} value={p.slug}>{p.name}</option>)}</Select>
    <Select label="Categoria" value={form.category} onChange={e=>change('category',e.target.value)}>{Object.entries(categories).map(([k,v])=><option key={k} value={k}>{v}</option>)}</Select>
    <Input label="Título" required maxLength={180} value={form.title} onChange={e=>change('title',e.target.value)}/>
    <Textarea label="Conteúdo" required rows={6} maxLength={12000} value={form.body} onChange={e=>change('body',e.target.value)}/>
    <Input label="Fonte (HTTPS; obrigatória para publicar)" type="url" required={form.is_published} value={form.source_url} onChange={e=>change('source_url',e.target.value)}/>
    <details className="rounded-xl border border-gray-700 p-3" open={form.image_url||form.video_url?true:undefined}>
      <summary className="cursor-pointer font-medium text-gray-100">Anexar foto ou vídeo (opcional)</summary>
      <div className="mt-3 space-y-3">
        {!form.destination_slug?<p className="text-sm text-gray-400">Escolha o destino primeiro.</p>:mediaQuery.isLoading?<p className="text-sm text-gray-400">Carregando galeria...</p>:mediaQuery.isError?<p role="alert" className="text-sm text-red-400">Não foi possível carregar a galeria.</p>:<>
          {[['image_url','image','Foto'],['video_url','video','Vídeo']].map(([field,type,label])=><Select key={field} label={label} value={form[field]} onChange={e=>change(field,e.target.value)}>
            <option value="">Sem {label.toLowerCase()}</option>
            {form[field]&&!media.some(item=>item.media_type===type&&mediaUrl(item)===form[field])&&<option value={form[field]} disabled>Arquivo indisponível — remova ou substitua</option>}
            {media.filter(item=>item.media_type===type).map(item=><option key={item.id} value={mediaUrl(item)}>{item.caption}</option>)}
          </Select>)}
          <p className="text-xs text-gray-400">Escolha arquivos publicados na galeria deste destino.</p>
        </>}
      </div>
    </details>
    <label className="flex gap-2 text-sm text-gray-300"><input type="checkbox" checked={form.is_published} onChange={e=>change('is_published',e.target.checked)}/> Publicar no guia (opcional)</label>
    {save.isError&&<p className="text-red-400 text-sm">{save.error?.message}</p>}
    <Button type="submit" disabled={save.isPending} className="w-full">{save.isPending?'Salvando…':'Salvar conteúdo'}</Button>
  </form></Modal>
 </div>
}

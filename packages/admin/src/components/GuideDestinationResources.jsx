import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { adminRequest, api } from '../lib/api'
import { Camera, Video, UploadCloud, Compass, Newspaper, Copy } from 'lucide-react'
import Button from './ui/Button'
import Input, { Textarea } from './ui/Input'
import Modal from './ui/Modal'

const formats = 'image/jpeg,image/png,image/webp,video/mp4,video/webm'
const selectStyle = 'max-w-full rounded-lg border border-gray-700 bg-gray-900 p-2 text-gray-100'

function MediaRow({ item, path, save, busy, slug, onPublish }) {
  const [preview, setPreview] = useState('')
  const [edit, setEdit] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [copyStatus, setCopyStatus] = useState('')
  const publicUrl = `https://conteudo.turivabrasil.com/api/guide-resources/${encodeURIComponent(slug)}/media/${item.id}`
  const shareable = item.is_published && item.rights_confirmed && !item.pending_delete
  async function copyMedia(){
    try { await navigator.clipboard.writeText(publicUrl); setCopyStatus('Link copiado.') }
    catch { setCopyStatus('Não foi possível copiar. Abra o arquivo e copie o endereço.') }
  }
  const previewRequest = useMutation({ mutationFn: () => adminRequest(path + '/preview'), onSuccess: data => setPreview(data.url) })
  const change = body => save(() => adminRequest(path, { method: 'PATCH', body }), () => setEdit(false))
  return <li className="rounded-xl border border-gray-700 bg-gray-900/50 overflow-hidden space-y-3 pb-3">
    <div className="relative aspect-video bg-gray-950 flex flex-col justify-center items-center gap-2 text-gray-300">
      {preview ? (item.media_type === 'image' ? <img className="w-full h-full object-contain" alt={item.caption} src={preview}/> : <video className="w-full h-full object-contain" controls playsInline preload="metadata" src={preview} aria-label={item.caption}/>) : <button type="button" onClick={()=>previewRequest.mutate()} disabled={previewRequest.isPending} className="w-full h-full flex flex-col items-center justify-center gap-2 text-gray-300 hover:text-white">{item.media_type === 'video' ? <Video size={32}/> : <Camera size={32}/>}<span className="text-sm">{previewRequest.isPending ? 'Carregando…' : 'Abrir prévia'}</span></button>}
      <span className={'pointer-events-none absolute top-2 right-2 rounded-full px-2 py-1 text-xs font-semibold ' + (item.is_published ? 'bg-emerald-900 text-emerald-200' : 'bg-amber-900 text-amber-100')}>{item.pending_delete ? 'Remoção pendente' : item.is_published ? 'Publicada' : 'Rascunho'}</span>
    </div>
    <div className="px-3 space-y-3">
    <p className="font-medium text-gray-100 break-words">{item.caption}</p>
    <p className="text-sm text-gray-400">{item.media_type === 'video' ? 'Vídeo' : 'Foto'} · {item.credit} · {item.pending_delete ? 'Remoção pendente' : item.is_published ? 'Publicada' : 'Rascunho'}</p>
    {previewRequest.isError && <p role="alert" className="text-red-400">{previewRequest.error.message}</p>}
    {!item.pending_delete && !removing && <div className="flex flex-wrap gap-2">
      <Button type="button" variant="secondary" disabled={previewRequest.isPending} onClick={() => preview ? setPreview('') : previewRequest.mutate()}>{preview ? 'Fechar prévia' : 'Prévia'}</Button>
      <Button type="button" variant="secondary" onClick={() => setEdit(!edit)}>{edit ? 'Cancelar edição' : 'Editar detalhes'}</Button>
      <Button type="button" disabled={busy} onClick={() => change({ is_published: !item.is_published })}>{item.is_published ? 'Ocultar' : 'Publicar'}</Button>
    </div>}
    {shareable && !removing && <div className="space-y-2 border-t border-gray-700 pt-3"><div className="flex flex-wrap gap-2"><Button type="button" size="sm" onClick={()=>onPublish(item)}><Newspaper size={15}/> Publicar em Novidades</Button><Button type="button" size="sm" variant="secondary" onClick={copyMedia}><Copy size={15}/> Copiar link da mídia</Button></div><a href={publicUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-brand">Abrir mídia pública</a>{copyStatus&&<p role="status" className="text-xs text-gray-300">{copyStatus}</p>}</div>}
    {edit && !item.pending_delete && <form className="space-y-2" onSubmit={event => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      change({ caption: form.get('caption'), credit: form.get('credit'), sort_order: Number(form.get('sort_order')) })
    }}>
      <Input name="caption" label="Descrição" required maxLength={300} defaultValue={item.caption}/>
      <Input name="credit" label="Crédito" required maxLength={150} defaultValue={item.credit}/>
      <Input name="sort_order" label="Ordem na galeria" type="number" min="0" max="9999" required defaultValue={item.sort_order}/>
      <Button disabled={busy}>Salvar detalhes</Button>
    </form>}
    {removing || item.pending_delete ? <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-gray-300">Excluir o arquivo da galeria?</span>
      <Button type="button" variant="danger" disabled={busy} onClick={() => save(() => adminRequest(path, { method: 'DELETE' }))}>Confirmar exclusão</Button>
      {!item.pending_delete && <Button type="button" variant="ghost" onClick={() => setRemoving(false)}>Cancelar</Button>}
    </div> : <Button type="button" size="sm" variant="ghost" onClick={() => setRemoving(true)}>Excluir mídia</Button>}
    </div>
  </li>
}

function ResourceEditor({ slug, section = 'all' }) {
  const path = '/api/guide-resources/admin/' + encodeURIComponent(slug)
  const key = ['guide-admin-resources', slug]
  const client = useQueryClient()
  const [localError, setLocalError] = useState('')
  const [uploadOpen, setUploadOpen] = useState(false)
  const [uploadId, setUploadId] = useState(() => crypto.randomUUID())
  const [tourId, setTourId] = useState('')
  const [post, setPost] = useState(null)
  const [receipt, setReceipt] = useState(null)
  const [copied, setCopied] = useState('')
  const postMutation = useMutation({mutationFn: payload=>adminRequest('/api/admin-publisher/posts',{method:'POST',body:payload}),onSuccess:data=>{setReceipt(data);client.invalidateQueries({queryKey:['feed-admin']})}})
  const startPost=item=>{postMutation.reset();setCopied('');setReceipt(null);setPost({request_id:crypto.randomUUID(),destination_slug:slug,media_id:item.id,title:item.caption.slice(0,200),body:'',kind:'event',is_published:true})}
  const closePost=()=>{if(!postMutation.isPending){setPost(null);setReceipt(null)}}
  async function copyForNetworks(){
    if(!receipt?.media_url)return
    try { await navigator.clipboard.writeText(['Publicar nas redes do Turiva: Google Negócios (8523219), Facebook (8247019) e Instagram @turivaoficial (8527528). Turiva já publicado; não repetir.',`Tipo de mídia: ${receipt.media_type==='video'?'vídeo':'foto'}`,post.title,post.body,receipt.media_url,receipt.url].filter(Boolean).join('\n'));setCopied('Copiado. Cole na conversa exclusiva de publicações.') }
    catch { setCopied('Não foi possível copiar. Selecione o texto e o link abaixo.') }
  }
  const resources = useQuery({ queryKey: key, queryFn: () => adminRequest(path), retry: false })
  const catalog = useQuery({ queryKey: ['guide-tour-options'], queryFn: () => api.getTours(), retry: false, enabled: section === 'all' || section === 'tours' })
  const mutation = useMutation({ mutationFn: action => action(), onSettled: () => client.invalidateQueries({ queryKey: key }) })
  const save = (action, onSuccess) => { setLocalError(''); mutation.mutate(action, { onSuccess }) }
  const busy = mutation.isPending
  const upload = event => {
    event.preventDefault()
    const formElement = event.currentTarget
    const values = new FormData(formElement)
    const file = values.get('file')
    if (!file?.size || file.size > 25 * 1024 * 1024 || !formats.split(',').includes(file.type)) {
      setLocalError('Escolha uma imagem ou um vídeo de até 25 MiB em um dos formatos aceitos.')
      return
    }
    const meta = new URLSearchParams({ upload_id: uploadId, caption: values.get('caption'), credit: values.get('credit'), rights_confirmed: String(values.has('rights')) })
    save(() => adminRequest(path + '/media?' + meta, { method: 'POST', body: file }), () => { formElement.reset(); setUploadId(crypto.randomUUID()); setUploadOpen(false) })
  }
  if (resources.isLoading) return <p role="status">Carregando galeria e passeios...</p>
  if (resources.isError) return <p role="alert" className="text-red-400">{resources.error.message}</p>
  const links = resources.data?.tours || []
  const catalogRows = Array.isArray(catalog.data) ? catalog.data : Array.isArray(catalog.data?.tours) ? catalog.data.tours : Array.isArray(catalog.data?.data) ? catalog.data.data : []
  const available = catalogRows.filter(tour => !links.some(link => link.id === tour.id))
  return <div className="space-y-6">
    {(localError || mutation.isError) && <p role="alert" className="text-red-400">{localError || mutation.error.message}</p>}
    <section hidden={section!=='all'&&section!=='media'} className="space-y-4 rounded-2xl border border-gray-700 p-4 lg:p-5"><div className="flex flex-wrap justify-between items-center gap-2"><h3 className="font-bold text-gray-100 flex items-center gap-2"><Camera size={19} className="text-brand"/> Fotos e vídeos <span className="text-sm text-gray-400">({resources.data?.media?.length || 0})</span></h3><Button type="button" disabled={busy} onClick={()=>setUploadOpen(value=>!value)} aria-expanded={uploadOpen}><UploadCloud size={16}/>{uploadOpen?'Cancelar envio':'Adicionar mídia'}</Button></div>
      {uploadOpen&&<form onSubmit={upload} className="space-y-4 rounded-xl border border-gray-700 bg-gray-900/60 p-4">
        <p className="font-semibold text-gray-100 flex items-center gap-2"><UploadCloud size={18} className="text-brand"/> Adicionar mídia autorizada</p>
        <label className="block text-sm text-gray-300">Arquivo (JPEG, PNG, WebP, MP4 ou WebM, até 25 MiB)
          <input type="file" name="file" accept={formats} required onChange={() => setUploadId(crypto.randomUUID())} className="mt-2 block w-full max-w-full text-sm text-gray-200 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-700 file:px-3 file:py-2 file:text-gray-100"/></label>
        <Input label="Descrição da foto ou do vídeo" name="caption" required maxLength={300}/>
        <Input label="Autor ou crédito de publicação" name="credit" required maxLength={150}/>
        <label className="flex items-start gap-2 text-sm text-gray-200"><input type="checkbox" name="rights" required/>Sou o autor ou tenho autorização para publicar este arquivo no Guia Turiva.</label>
        <Button type="submit" disabled={busy}>{busy ? 'Aguarde...' : 'Enviar como rascunho'}</Button>
      </form>}
      {!resources.data?.media?.length && <p className="text-sm text-gray-400">Galeria vazia.</p>}
      <ul className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">{resources.data?.media?.map(item => <MediaRow key={item.id} item={item} busy={busy} save={save} slug={slug} onPublish={startPost} path={`${path}/media/${item.id}`}/>)}</ul>
    </section>
    <section hidden={section!=='all'&&section!=='tours'} className="space-y-3 rounded-2xl border border-gray-700 p-4 lg:p-5"><h3 className="font-bold text-gray-100 flex items-center gap-2"><Compass size={19} className="text-brand"/> Passeios relacionados</h3>
      {catalog.isError ? <p className="text-red-400">{catalog.error.message}</p> : <form className="flex flex-wrap gap-2" onSubmit={event => {
        event.preventDefault()
        if (tourId) save(() => adminRequest(`${path}/tours/${tourId}`, { method: 'PUT' }), () => setTourId(''))
      }}>
        <select aria-label="Passeio do catálogo" required className={selectStyle} value={tourId} onChange={e => setTourId(e.target.value)}>
          <option value="">Escolha um passeio do catálogo</option>{available.map(tour => <option key={tour.id} value={tour.id}>{tour.name}{tour.is_active ? '' : ' (inativo)'}</option>)}
        </select><Button disabled={busy || !tourId}>Vincular passeio</Button>
      </form>}
      {!links.length && <p className="text-sm text-gray-400">Nenhum passeio vinculado.</p>}
      <ul className="space-y-2">{links.map(tour => <li key={tour.id} className="flex flex-wrap gap-2 items-center justify-between border-b border-gray-700 py-2">
        <span className="font-medium text-gray-100">{tour.name}{tour.is_active ? '' : ' (inativo)'}</span>
        <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => save(() => adminRequest(`${path}/tours/${tour.id}`, { method: 'DELETE' }))}>Desvincular</Button>
      </li>)}</ul>
    </section>
    <Modal open={!!post} title={receipt?'Publicação no Turiva':'Publicar em Novidades'} onClose={closePost} size="lg">
      {post && (receipt ? <div className="space-y-4"><p role="status" className="font-semibold text-emerald-400">Publicação criada no Turiva.</p>{receipt.url&&<a href={receipt.url} target="_blank" rel="noopener noreferrer" className="text-brand">Abrir publicação</a>}<div className="rounded-xl border border-gray-700 p-3 space-y-2 text-sm text-gray-300"><p>Google Negócios, Facebook e Instagram: envio ainda não confirmado.</p><p>Copie os dados para a conversa de publicações do ChatGPT, que utiliza o Metricool.</p><p className="break-all select-all">{receipt.media_url}</p></div><Button type="button" onClick={copyForNetworks}><Copy size={16}/> Copiar para redes</Button>{copied&&<p role="status" className="text-sm text-gray-300">{copied}</p>}</div> : <form className="space-y-4" onSubmit={e=>{e.preventDefault();postMutation.mutate(post)}}><Input label="Título" required maxLength={200} value={post.title} disabled={postMutation.isPending||postMutation.isError} onChange={e=>setPost(p=>({...p,title:e.target.value}))}/><Textarea label="Legenda" rows={4} maxLength={5000} value={post.body} disabled={postMutation.isPending||postMutation.isError} onChange={e=>setPost(p=>({...p,body:e.target.value}))}/><p className="text-xs text-gray-400">A mídia já publicada na galeria será reutilizada. Nenhum novo arquivo será enviado.</p>{postMutation.isError&&<p role="alert" className="text-red-400 text-sm">{postMutation.error.message}. Tente novamente com os mesmos dados para evitar duplicidade.</p>}<Button type="submit" disabled={postMutation.isPending}>{postMutation.isPending?'Publicando…':postMutation.isError?'Tentar novamente':'Publicar no Turiva'}</Button></form>)}
    </Modal>
  </div>
}

export default function GuideDestinationResources({ destinationSlug, section }) {
  return destinationSlug ? <ResourceEditor key={destinationSlug} slug={destinationSlug} section={section}/> : null
}

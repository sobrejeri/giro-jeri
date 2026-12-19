import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Plus, Pencil, Trash2, Newspaper, Upload, Loader2,
  Calendar, MapPin, Eye, EyeOff, BadgePercent, ImagePlus, Clock, PartyPopper,
} from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { api } from '../lib/api'
import { guidePlaces } from '../../../turista/src/lib/guidePlaces.mjs'
import { PageSpinner } from '../components/ui/Spinner'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import Input, { Textarea, Select } from '../components/ui/Input'
import Card, { CardBody } from '../components/ui/Card'

const EMPTY = {
  kind: 'event',
  title: '', body: '', image_url: '',
  event_date: '', event_time: '', location: '', destination_slug: '',
  discount_label: '', valid_until: '',
  is_published: true,
}

// Redimensiona/comprime imagem no cliente → data URL JPEG
function fileToResizedDataUrl(file, max = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reject
    reader.onload = (ev) => {
      const img = new Image()
      img.onerror = reject
      img.onload = () => {
        const scale  = Math.min(1, max / img.width)
        const canvas = document.createElement('canvas')
        canvas.width  = Math.round(img.width  * scale)
        canvas.height = Math.round(img.height * scale)
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', quality))
      }
      img.src = ev.target.result
    }
    reader.readAsDataURL(file)
  })
}

const fmtDate = (d) => {
  try { return d ? format(parseISO(d), 'dd/MM/yyyy') : null } catch { return d }
}

export default function Feed({ embedded = false, acao = null, onCriar = null }) {
  const [modal, setModal] = useState(null)
  const [form, setForm]   = useState(EMPTY)
  const [uploading, setUploading] = useState(false)
  const [imgError, setImgError]   = useState('')
  const qc = useQueryClient()
  const destinations = useQuery({queryKey:['guide-destinations-public'],queryFn:()=>api.getPublicGuideDestinations(),retry:false})
  const destinationOptions = [...guidePlaces,...(Array.isArray(destinations.data?.data)?destinations.data.data:[])]

  const { data, isLoading } = useQuery({
    queryKey: ['feed-admin'],
    queryFn:  () => api.getFeedPosts(),
  })

  const saveMut = useMutation({
    mutationFn: (body) =>
      modal?.isNew ? api.createFeedPost(body) : api.updateFeedPost(modal.id, body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['feed-admin'] }); setModal(null) },
  })

  const deleteMut = useMutation({
    mutationFn: (id) => api.deleteFeedPost(id),
    onSuccess:  () => qc.invalidateQueries({ queryKey: ['feed-admin'] }),
  })

  function openNew() { setForm(EMPTY); setImgError(''); setModal({ isNew: true }) }
  // "Novo post" no topo da página de Publicações.
  useEffect(() => { if (acao?.tipo === 'post') openNew() }, [acao?.n]) // eslint-disable-line react-hooks/exhaustive-deps
  function openEdit(p) {
    setForm({
      kind:           p.kind || 'event',
      title:          p.title || '',
      body:           p.body || '',
      image_url:      p.image_url || '',
      event_date:     p.event_date?.slice(0, 10) || '',
      event_time:     p.event_time || '',
      location:       p.location || '',
      destination_slug: p.destination_slug || '',
      discount_label: p.discount_label || '',
      valid_until:    p.valid_until?.slice(0, 10) || '',
      is_published:   p.is_published ?? true,
    })
    setImgError('')
    setModal(p)
  }

  async function onPickImage(e) {
    const file = e.target.files?.[0]
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setImgError('Use uma imagem JPEG, PNG ou WebP.'); return
    }
    setImgError('')
    setUploading(true)
    try {
      const dataUrl = await fileToResizedDataUrl(file)
      const { url } = await api.uploadSiteImage(dataUrl, 'feed')
      setForm((f) => ({ ...f, image_url: url }))
    } catch (err) {
      setImgError(err?.message || 'Falha ao enviar a imagem.')
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  function handleSubmit(e) {
    e.preventDefault()
    const isPromo = form.kind === 'promo'
    saveMut.mutate({
      kind:           form.kind,
      title:          form.title,
      body:           form.body || null,
      image_url:      form.image_url || null,
      event_date:     isPromo ? null : (form.event_date || null),
      event_time:     form.event_time || null,
      location:       form.location || null,
      ...(form.destination_slug||modal?.destination_slug?{destination_slug:form.destination_slug||null}:{}),
      discount_label: isPromo ? (form.discount_label || null) : null,
      valid_until:    isPromo ? (form.valid_until || null) : null,
      is_published:   !!form.is_published,
    })
  }

  const posts = Array.isArray(data) ? data : (data?.data || [])

  if (isLoading) return <PageSpinner />

  return (
    <div className="space-y-4">
      {!embedded && (
        <div className="flex items-center gap-3">
          <div>
            <h2 className="text-lg font-semibold text-gray-100">Eventos & Promoções</h2>
            <p className="text-sm text-gray-500">Aparecem na aba “Descubra a Vila” do app do turista.</p>
          </div>
          <Button onClick={openNew} className="ml-auto"><Plus size={16} /> Novo</Button>
        </div>
      )}

      {posts.length === 0 ? (
        <button type="button" onClick={onCriar || openNew} className="w-full py-14 text-center rounded-2xl border border-dashed border-gray-700 hover:border-gray-500">
          <span className="mx-auto mb-3 grid place-items-center h-16 w-16 rounded-full border-2 border-gray-500 text-gray-300"><ImagePlus size={28} /></span>
          <p className="text-[18px] font-bold text-gray-100">Compartilhe a primeira publicação</p>
          <p className="text-sm text-gray-500 mt-1">Eventos e promoções aparecem em “Descubra a Vila” no app.</p>
        </button>
      ) : (
        // Grade do perfil do Instagram: 3 colunas quadradas, quase sem espaço.
        <div className="grid grid-cols-3 gap-[3px] sm:gap-1">
          {posts.map((p) => {
            const promo = p.kind === 'promo'
            const quando = promo ? (p.valid_until ? `até ${fmtDate(p.valid_until)}` : '') : [fmtDate(p.event_date), p.event_time].filter(Boolean).join(' · ')
            return (
              <button key={p.id} type="button" onClick={() => openEdit(p)} title={p.title}
                className="group relative aspect-square overflow-hidden bg-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                {p.image_url
                  ? <img src={p.image_url} alt={p.title} className={`w-full h-full object-cover ${p.is_published ? '' : 'opacity-45 grayscale'}`} />
                  : <div className={`w-full h-full bg-gradient-to-br from-[#FF6A00] via-[#FF8A3D] to-[#1A4D5F] flex items-end p-2 sm:p-3 ${p.is_published ? '' : 'opacity-45'}`}>
                      <span className="text-left text-white font-bold text-[12px] sm:text-[15px] leading-tight line-clamp-3">{p.title}</span>
                    </div>}
                {/* Tipo no canto, como o ícone de carrossel/vídeo do Instagram */}
                <span className="absolute top-1.5 right-1.5 sm:top-2 sm:right-2 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,.7)]">
                  {promo ? <BadgePercent size={18} /> : <PartyPopper size={18} />}
                </span>
                {!p.is_published && (
                  <span className="absolute top-1.5 left-1.5 sm:top-2 sm:left-2 inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/70 text-gray-200"><EyeOff size={10} /> Rascunho</span>
                )}
                {/* Ao passar o mouse: título e data, como os números do Instagram */}
                <span className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 p-3 text-center">
                  <span className="text-white font-bold text-[13px] sm:text-[15px] leading-tight line-clamp-2">{p.title}</span>
                  {quando && <span className="text-white/85 text-[11px] sm:text-[12px] inline-flex items-center gap-1"><Clock size={11} />{quando}</span>}
                  {p.location && <span className="text-white/70 text-[11px] inline-flex items-center gap-1"><MapPin size={11} />{p.location}</span>}
                </span>
              </button>
            )
          })}
        </div>
      )}

      <Modal open={!!modal} onClose={() => setModal(null)} title={modal?.isNew ? 'Criar nova publicação' : 'Editar publicação'} size="xl">
        <form onSubmit={handleSubmit} className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {/* Esquerda: a imagem quadrada, como no Instagram */}
          <div className="space-y-2">
            <label className={`relative block aspect-square rounded-xl overflow-hidden border border-gray-700 bg-gray-900 ${uploading ? '' : 'cursor-pointer group'}`}>
              {form.image_url
                ? <img src={form.image_url} alt="" className="w-full h-full object-cover" />
                : <span className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-gray-400">
                    <ImagePlus size={44} strokeWidth={1.4} />
                    <span className="text-[15px] font-semibold text-gray-200">Arraste ou escolha uma foto</span>
                    <span className="inline-flex h-9 items-center px-4 rounded-lg bg-brand text-white text-[13px] font-semibold">Selecionar do computador</span>
                  </span>}
              {form.image_url && !uploading && <span className="absolute inset-0 bg-black/0 group-hover:bg-black/35 transition-colors flex items-center justify-center"><span className="opacity-0 group-hover:opacity-100 inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1.5 text-[13px] font-semibold text-white"><Upload size={14} /> Trocar foto</span></span>}
              {uploading && <span className="absolute inset-0 bg-black/50 flex items-center justify-center"><Loader2 size={26} className="text-white animate-spin" /></span>}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onPickImage} disabled={uploading} />
            </label>
            {imgError && <p className="text-xs text-red-400">{imgError}</p>}
            {form.image_url && <button type="button" onClick={() => setForm((f) => ({ ...f, image_url: '' }))} className="text-[13px] text-gray-500 hover:text-red-400">Remover foto</button>}
          </div>

          {/* Direita: tipo, texto e detalhes */}
          <div className="space-y-4 min-w-0">
            <div className="flex items-center gap-2.5">
              <img src={`${import.meta.env.BASE_URL}logo-icon.jpeg`} alt="" className="h-8 w-8 rounded-full object-cover bg-white" />
              <span className="text-[14px] font-semibold text-gray-100">turivabrasil</span>
            </div>
            <div role="group" aria-label="Tipo de publicação" className="grid grid-cols-2 rounded-xl bg-gray-900 border border-gray-700 p-1">
              {[['event', 'Evento', PartyPopper], ['promo', 'Promoção', BadgePercent]].map(([id, rotulo, Icone]) => (
                <button key={id} type="button" aria-pressed={form.kind === id} onClick={() => setForm({ ...form, kind: id })}
                  className={`inline-flex items-center justify-center gap-1.5 h-9 rounded-lg text-[13px] font-semibold transition-colors ${form.kind === id ? 'bg-gray-100 text-gray-900' : 'text-gray-400 hover:text-gray-200'}`}>
                  <Icone size={15} /> {rotulo}
                </button>
              ))}
            </div>

          <Input
            label="Título *"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="Ex: Forró na Praça da Matriz"
            required
          />

          <Textarea
            label="Descrição"
            rows={4}
            value={form.body}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
            placeholder="Conte os detalhes do evento…"
          />

          {form.kind === 'promo' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Desconto / oferta" value={form.discount_label} onChange={(e) => setForm({ ...form, discount_label: e.target.value })} placeholder="Ex: 20% OFF, 2x1" />
              <Input label="Válido até" type="date" value={form.valid_until} onChange={(e) => setForm({ ...form, valid_until: e.target.value })} />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Data do evento" type="date" value={form.event_date} onChange={(e) => setForm({ ...form, event_date: e.target.value })} />
              <Input label="Horário" value={form.event_time} onChange={(e) => setForm({ ...form, event_time: e.target.value })} placeholder="Ex: 20h" />
            </div>
          )}

          <Select label="Destino vinculado (opcional)" value={form.destination_slug} onChange={e=>setForm({...form,destination_slug:e.target.value})}><option value="">Nenhum destino específico</option>{form.destination_slug&&!destinationOptions.some(p=>p.slug===form.destination_slug)&&<option value={form.destination_slug}>Destino indisponível — remova o vínculo para salvar</option>}{destinationOptions.map(p=><option key={p.slug} value={p.slug}>{p.name} — {p.municipality}</option>)}</Select>
          <Input label="Local" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Ex: Praça da Matriz, Jericoacoara" />

          {/* Publicar ou rascunho, como um interruptor */}
          <button type="button" role="switch" aria-checked={!!form.is_published} onClick={() => setForm({ ...form, is_published: !form.is_published })}
            className="w-full flex items-center justify-between gap-3 rounded-xl border border-gray-700 bg-gray-900 px-4 py-3 text-left">
            <span>
              <span className="block text-[14px] font-semibold text-gray-100">{form.is_published ? 'Publicado no app' : 'Rascunho'}</span>
              <span className="block text-[12px] text-gray-500">{form.is_published ? 'Aparece em “Descubra a Vila”' : 'Só você vê; publique quando quiser'}</span>
            </span>
            <span className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${form.is_published ? 'bg-green-500' : 'bg-gray-600'}`}>
              <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${form.is_published ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
            </span>
          </button>

          {saveMut.isError && (
            <p className="text-sm text-red-400">{saveMut.error?.message || 'Erro ao salvar o post'}</p>
          )}

          <div className="flex gap-2">
            {!modal?.isNew && (
              <button type="button" onClick={() => { if (confirm('Excluir esta publicação? Essa ação não pode ser desfeita.')) { deleteMut.mutate(modal.id); setModal(null) } }}
                className="inline-flex items-center gap-1.5 h-11 px-4 rounded-xl border border-red-900/60 text-red-400 text-[14px] font-semibold hover:bg-red-900/20">
                <Trash2 size={15} /> Excluir
              </button>
            )}
            <Button type="submit" className="flex-1 h-11" disabled={saveMut.isPending || uploading}>
              {saveMut.isPending ? 'Salvando…' : modal?.isNew ? 'Compartilhar' : 'Salvar alterações'}
            </Button>
          </div>
          </div>
        </form>
      </Modal>
    </div>
  )
}

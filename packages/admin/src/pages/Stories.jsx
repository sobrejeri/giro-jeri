import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Plus, Pencil, Trash2, PlayCircle, Upload, Loader2,
  Eye, EyeOff, Image as ImageIcon, ChevronRight, X, Film, Clapperboard,
} from 'lucide-react'
import { api } from '../lib/api'
import { PageSpinner } from '../components/ui/Spinner'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import Input, { Select } from '../components/ui/Input'
import Card, { CardBody } from '../components/ui/Card'
import { resizeMediaImage } from '../../../shared/mediaImage.mjs'

// ── Helpers ──────────────────────────────────────────────────────────────────

export const fileToResizedDataUrl = resizeMediaImage

const HL_EMPTY   = { title: '', cover_image_url: '', sort_order: 0, is_active: true, agencia_id: '' }
const ITEM_EMPTY = { media_url: '', media_type: 'image', duration_sec: 15, sort_order: 0, display_name: '' }
const TYPE_DURATION  = { image: 15, video: 30 }
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024  // 50 MB — teto do bucket avatars (migration 032)

// Upload de imagem (resize no cliente → base64 → API)
function UploadBtn({ onUrl, onBusy, label = 'Upload', size = 1280 }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function pick(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setError(''); setBusy(true); onBusy?.(true)
    try {
      const dataUrl = await fileToResizedDataUrl(file, size)
      const result  = await api.uploadSiteImage(dataUrl, 'stories')
      const url = result?.url || (typeof result === 'string' ? result : null)
      if (!url) throw new Error('Falha ao enviar imagem.')
      onUrl(url)
    } catch (err) { setError(err?.message || 'Falha ao enviar imagem.') }
    finally { setBusy(false); onBusy?.(false); e.target.value = '' }
  }
  return (
    <div className="flex flex-col gap-1">
    <label className="inline-flex items-center gap-1.5 cursor-pointer text-sm text-brand hover:text-brand/80">
      {busy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
      {label}
      <input type="file" accept="image/*" className="hidden" onChange={pick} disabled={busy} />
    </label>
    {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </div>
  )
}

// Corta vídeo para no máximo maxSec segundos usando MediaRecorder + captureStream.
// Devolve { blob, content_type, ext }. Se o vídeo já for curto ou captureStream não
// estiver disponível, devolve o arquivo original sem modificação.
export function trimVideoTo30s(file, maxSec = 30) {
  return new Promise((resolve) => {
    const fallback = () => {
      URL.revokeObjectURL(url)
      const ext = file.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4'
      resolve({ blob: file, content_type: file.type || 'video/mp4', ext })
    }
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.muted = true
    video.playsInline = true
    video.src = url

    video.onerror = fallback

    video.onloadedmetadata = () => {
      if (video.duration <= maxSec) { fallback(); return }

      const captureStream = video.captureStream?.bind(video) || video.mozCaptureStream?.bind(video)
      if (!captureStream) { fallback(); return }

      video.oncanplay = () => {
        video.oncanplay = null
        const mimeType = MediaRecorder.isTypeSupported('video/webm') ? 'video/webm' : 'video/mp4'
        const stream = captureStream()
        const chunks = []
        const rec = new MediaRecorder(stream, { mimeType })
        rec.ondataavailable = (ev) => { if (ev.data.size > 0) chunks.push(ev.data) }
        rec.onstop = () => {
          URL.revokeObjectURL(url)
          const blob = new Blob(chunks, { type: mimeType })
          resolve({ blob, content_type: mimeType, ext: mimeType.includes('webm') ? 'webm' : 'mp4' })
        }
        rec.start()
        video.play()

        const timer = setTimeout(() => {
          if (rec.state === 'recording') { rec.stop(); video.pause() }
        }, maxSec * 1000)

        video.onended = () => { clearTimeout(timer); if (rec.state === 'recording') rec.stop() }
      }
    }
  })
}

// Upload de vídeo: corta para 30 s se necessário e envia em binário puro
// (PUT) para a URL assinada do Supabase Storage. O bucket precisa aceitar
// mime types de vídeo e tamanho > 2 MB (ver migration 032).
function VideoUploadBtn({ onUrl, onBusy }) {
  const [busy,   setBusy]   = useState(false)
  const [pct,    setPct]    = useState(0)
  const [status, setStatus] = useState('')
  const [error,  setError]  = useState('')

  async function pick(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')
    setBusy(true); onBusy?.(true)
    setPct(0)
    try {
      // 1. Corta vídeo se > 30 s
      setStatus('Verificando duração…')
      const { blob, content_type, ext } = await trimVideoTo30s(file)

      // Guarda de tamanho: o bucket aceita até 50 MB
      if (blob.size > MAX_VIDEO_BYTES) {
        throw new Error('Vídeo muito grande (máx. 50 MB). Use um vídeo mais curto ou de menor resolução.')
      }

      // 2. Solicita URL assinada ao servidor
      setStatus('Preparando upload…')
      const ct = content_type.split(';')[0].trim()
      const { signed_url, public_url } = await api.getStorageSignedUrl({
        filename:     `video.${ext}`,
        content_type: ct,
      })
      if (!signed_url || !public_url) throw new Error('Não foi possível gerar URL de upload')

      // 3. Envia o vídeo em binário puro via PUT (a signed_url já contém o token).
      //    O Content-Type define o tipo do objeto armazenado, para tocar no app.
      setStatus('Enviando…')
      await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open('PUT', signed_url)
        xhr.timeout = 120000
        xhr.ontimeout = () => reject(new Error('Tempo de envio excedido. Tente novamente.'))
        xhr.onabort = () => reject(new Error('Envio interrompido.'))
        xhr.setRequestHeader('Content-Type', ct)
        // Caminho é único (timestamp) → pode cachear por 1 ano e evitar
        // re-download do vídeo/imagem a cada visualização (egress).
        xhr.setRequestHeader('Cache-Control', 'max-age=31536000')
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) setPct(Math.round((ev.loaded / ev.total) * 100))
        }
        xhr.onload  = () => (xhr.status >= 200 && xhr.status < 300
          ? resolve()
          : reject(new Error(`Erro ${xhr.status} ao enviar`)))
        xhr.onerror = () => reject(new Error('Falha de rede'))
        xhr.send(blob)
      })

      onUrl(public_url)
    } catch (err) {
      setError(err?.message || 'Erro ao fazer upload do vídeo')
    } finally {
      setBusy(false); onBusy?.(false)
      setPct(0)
      setStatus('')
      e.target.value = ''
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <label className={`inline-flex items-center gap-1.5 cursor-pointer text-sm font-medium px-3 py-2 rounded-lg transition-colors ${
        busy ? 'bg-brand/20 text-brand/60 cursor-not-allowed' : 'bg-brand/10 text-brand hover:bg-brand/20'
      }`}>
        {busy
          ? <><Loader2 size={14} className="animate-spin" /> {status || `Enviando ${pct}%`}</>
          : <><Upload size={14} /> Enviar vídeo</>}
        <input type="file" accept="video/mp4,video/webm,video/quicktime,video/*"
          className="hidden" onChange={pick} disabled={busy} />
      </label>
      {busy && pct > 0 && (
        <div className="w-full h-1.5 bg-gray-700 rounded-full overflow-hidden">
          <div className="h-full bg-brand rounded-full transition-all duration-200" style={{ width: `${pct}%` }} />
        </div>
      )}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
export default function Stories({ embedded = false, acao = null, onCriar = null }) {
  const qc = useQueryClient()

  const { data: highlights = [], isLoading } = useQuery({
    queryKey: ['stories-admin'],
    queryFn:  () => api.getStories(),
  })

  // ── Highlight CRUD ─────────────────────────────────────────────────────────
  const [hlModal, setHlModal] = useState(null) // null | 'new' | highlight-object
  const [hlForm,  setHlForm]  = useState(HL_EMPTY)
  const [hlUploading, setHlUploading] = useState(false)

  const hlSave = useMutation({
    mutationFn: (body) =>
      hlModal === 'new' ? api.createHighlight(body) : api.updateHighlight(hlModal.id, body),
    // Destaque novo já abre a lista de fotos: só com a capa, ele não tem o que mostrar.
    onSuccess: (salvo) => { qc.invalidateQueries(['stories-admin']); if (hlModal === 'new' && salvo?.id) setItemsHl(salvo); setHlModal(null) },
  })

  // De quem é cada destaque. O servidor antigo não informa: aí a escolha não aparece.
  const informaDono = highlights.some((h) => h.agencia !== undefined)
  const daTuriva = highlights.filter((h) => !h.agencia)
  const { data: lojas } = useQuery({ queryKey: ['agency-stores'], queryFn: () => api.getAgencyStores(), enabled: informaDono && !!hlModal && hlModal !== 'new' })
  const agencias = lojas?.stores || []

  const hlDelete = useMutation({
    mutationFn: (id) => api.deleteHighlight(id),
    onSuccess:  () => qc.invalidateQueries(['stories-admin']),
  })

  function openNewHl()  { setHlForm(HL_EMPTY); setHlModal('new') }
  function openEditHl(h) {
    setHlForm({ title: h.title, cover_image_url: h.cover_image_url || '', sort_order: h.sort_order, is_active: h.is_active, agencia_id: h.agencia?.id || '' })
    setHlModal(h)
  }
  function setHl(k, v) { setHlForm((f) => ({ ...f, [k]: v })) }
  function submitHl(e) {
    e.preventDefault()
    if (hlUploading || hlSave.isPending) return
    const { agencia_id, ...dados } = hlForm
    // O dono só vai quando mudou: salvar o título não mexe em quem publicou.
    const mudouDono = hlModal !== 'new' && informaDono && agencia_id !== (hlModal.agencia?.id || '')
    hlSave.mutate({ ...dados, sort_order: Number(dados.sort_order) || 0, cover_image_url: dados.cover_image_url || null, ...(mudouDono && { agencia_id: agencia_id || null }) })
  }

  // ── Items management panel ─────────────────────────────────────────────────
  const [itemsHl,   setItemsHl]   = useState(null) // highlight whose items we're managing
  const [itemModal, setItemModal] = useState(null) // null | 'new' | item-object
  const [itemForm,  setItemForm]  = useState(ITEM_EMPTY)
  const [itemUploading, setItemUploading] = useState(false)

  const itemSave = useMutation({
    mutationFn: (body) =>
      itemModal === 'new'
        ? api.addStoryItem(itemsHl.id, body)
        : api.updateStoryItem(itemModal.id, body),
    onSuccess: () => { qc.invalidateQueries(['stories-admin']); setItemModal(null) },
  })

  const itemDelete = useMutation({
    mutationFn: (id) => api.deleteStoryItem(id),
    onSuccess:  () => qc.invalidateQueries(['stories-admin']),
  })

  // ── Publicar story (fluxo estilo Instagram: mídia → escolher destaque) ───────
  const [pubOpen, setPubOpen] = useState(false)
  const [pubUploading, setPubUploading] = useState(false)
  const [pub, setPub] = useState({
    media_url: '', media_type: 'image', display_name: '',
    duration_sec: 15, target: 'existing', hl_id: '', new_title: '',
  })
  function setP(k, v) { setPub((p) => ({ ...p, [k]: v })) }
  function openPublish() {
    setPub({
      media_url: '', media_type: 'image', display_name: '',
      duration_sec: 15,
      target: daTuriva.length ? 'existing' : 'new',
      hl_id: daTuriva[0]?.id || '', new_title: '',
    })
    setPubOpen(true)
  }
  const publishMut = useMutation({
    mutationFn: async () => {
      let targetId = pub.hl_id
      if (pub.target === 'new') {
        const hl = await api.createHighlight({
          title:           pub.new_title.trim(),
          cover_image_url: pub.media_type === 'image' ? pub.media_url : null,
        })
        targetId = hl.id
      }
      return api.addStoryItem(targetId, {
        media_url:    pub.media_url,
        media_type:   pub.media_type,
        duration_sec: Number(pub.duration_sec) || (pub.media_type === 'video' ? 30 : 15),
        display_name: pub.display_name.trim() || null,
      })
    },
    onSuccess: () => { qc.invalidateQueries(['stories-admin']); setPubOpen(false) },
  })

  function openNewItem()   { setItemForm(ITEM_EMPTY); setItemModal('new') }
  function openEditItem(it) {
    setItemForm({
      media_url:    it.media_url    || '',
      media_type:   it.media_type   || 'image',
      duration_sec: it.duration_sec ?? 20,
      sort_order:   it.sort_order   ?? 0,
      display_name: it.display_name || '',
    })
    setItemModal(it)
  }
  function setItem(k, v) { setItemForm((f) => ({ ...f, [k]: v })) }
  function submitItem(e) {
    e.preventDefault()
    if (itemUploading || itemSave.isPending) return
    itemSave.mutate({
      media_url:    itemForm.media_url,
      media_type:   itemForm.media_type,
      duration_sec: Number(itemForm.duration_sec) || 20,
      sort_order:   Number(itemForm.sort_order)   || 0,
      display_name: itemForm.display_name || null,
    })
  }

  // Keep items panel synced after mutations
  const freshItemsHl = itemsHl
    ? (highlights.find((h) => h.id === itemsHl.id) || itemsHl)
    : null

  // Grade estilo Instagram: TODAS as publicações (itens) de todos os destaques,
  // para o admin ter a visão de feed. Clicar abre o item para editar.
  const gradePosts = highlights.flatMap((h) =>
    (h.stories || []).map((s) => ({ ...s, _hl: h })))
    .sort((a, b) => (a.sort_order - b.sort_order))
  function abrirPost(post) {
    setItemsHl(post._hl)
    openEditItem(post)
  }

  // Botões do topo da página de Publicações ("Publicar story", "Novo destaque").
  useEffect(() => {
    if (acao?.tipo === 'story') openPublish()
    if (acao?.tipo === 'destaque') openNewHl()
  }, [acao?.n]) // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading) return <PageSpinner />

  return (
    <div className="space-y-5">
      {!embedded && (
        <div className="flex items-center gap-3">
          <div>
            <h2 className="text-lg font-semibold text-gray-100">Destaques</h2>
            <p className="text-sm text-gray-500">Tópicos exibidos na home do turista, estilo Destaques do Instagram.</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="secondary" onClick={openPublish} className="flex items-center gap-1.5"><Upload size={15} /> Publicar story</Button>
            <Button onClick={openNewHl} className="flex items-center gap-1.5"><Plus size={15} /> Novo Destaque</Button>
          </div>
        </div>
      )}

      {/* ── Destaques em círculos, como no perfil do Instagram ───────── */}
      <div className="flex gap-4 sm:gap-6 overflow-x-auto scrollbar-hide pb-1">
        <button type="button" onClick={openNewHl} className="shrink-0 flex flex-col items-center gap-1.5 w-[72px] sm:w-[88px]">
          <span className="grid place-items-center h-[64px] w-[64px] sm:h-[80px] sm:w-[80px] rounded-full border border-gray-600 text-gray-300 hover:border-gray-400"><Plus size={28} strokeWidth={1.6} /></span>
          <span className="text-[12px] font-medium text-gray-300">Novo</span>
        </button>
        {highlights.map((h) => (
          <button key={h.id} type="button" onClick={() => { setItemsHl(h); setItemModal(null) }} title={`${h.title} · ${(h.stories || []).length} ${(h.stories || []).length === 1 ? 'item' : 'itens'}`}
            className="shrink-0 flex flex-col items-center gap-1.5 w-[72px] sm:w-[88px]">
            <span className={`rounded-full p-[2px] ${h.is_active ? 'bg-[conic-gradient(from_180deg,#f58529,#dd2a7b,#8134af,#515bd4,#f58529)]' : 'bg-gray-700'}`}>
              <span className="block rounded-full p-[2px] bg-gray-950">
                <span className={`relative block h-[58px] w-[58px] sm:h-[74px] sm:w-[74px] rounded-full overflow-hidden bg-gray-800 ${h.is_active ? '' : 'opacity-50 grayscale'}`}>
                  {h.cover_image_url
                    ? <img src={h.cover_image_url} alt={h.title} className="w-full h-full object-cover" />
                    : <span className="w-full h-full grid place-items-center" style={{ background: 'linear-gradient(135deg,#f09433,#dc2743,#bc1888)' }}><PlayCircle size={24} className="text-white/70" /></span>}
                </span>
              </span>
            </span>
            <span className="text-[12px] font-medium text-gray-200 max-w-full truncate">{h.title}</span>
            {h.agencia && <span className="-mt-1 max-w-full truncate text-[10.5px] text-sky-400" title={h.agencia.nome}>{h.agencia.nome}</span>}
            {(h.stories || []).length === 0 && <span className="-mt-1 text-[10.5px] text-amber-400">sem fotos</span>}
            {!h.is_active && <span className="-mt-1 inline-flex items-center gap-0.5 text-[10px] text-gray-500"><EyeOff size={10} /> oculto</span>}
          </button>
        ))}
      </div>

      {/* ── Grade dos stories (3 colunas, como o perfil) ─────────────── */}
      {gradePosts.length === 0 ? (
        <button type="button" onClick={onCriar || openPublish} className="w-full py-14 text-center rounded-2xl border border-dashed border-gray-700 hover:border-gray-500">
          <span className="mx-auto mb-3 grid place-items-center h-16 w-16 rounded-full border-2 border-gray-500 text-gray-300"><Upload size={26} /></span>
          <p className="text-[18px] font-bold text-gray-100">Publique o primeiro story</p>
          <p className="text-sm text-gray-500 mt-1">Fotos e vídeos ficam guardados nos destaques do app.</p>
        </button>
      ) : (
        <div className="grid grid-cols-3 gap-[3px] sm:gap-1">
          {gradePosts.map((post) => (
            <button key={post.id} type="button" onClick={() => abrirPost(post)}
              title={`${post._hl.title}${post.display_name ? ' · ' + post.display_name : ''}`}
              className="group relative aspect-[4/5] overflow-hidden bg-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand">
              {post.media_type === 'video' ? (
                <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-gray-800 to-gray-900"><Film size={26} className="text-white/40" /></div>
              ) : post.media_url ? (
                <img src={post.media_url} alt="" className={`w-full h-full object-cover ${post._hl.is_active === false ? 'opacity-50 grayscale' : ''}`} onError={(e) => { e.target.style.visibility = 'hidden' }} />
              ) : (
                <div className="w-full h-full flex items-center justify-center"><ImageIcon size={22} className="text-white/30" /></div>
              )}
              {post.media_type === 'video' && (
                <span className="absolute top-1.5 right-1.5 sm:top-2 sm:right-2 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,.7)]"><Clapperboard size={17} /></span>
              )}
              <span className="absolute left-0 right-0 bottom-0 p-1.5 sm:p-2 bg-gradient-to-t from-black/70 to-transparent text-left">
                <span className="block text-[11px] sm:text-[12px] font-semibold text-white truncate">{post._hl.title}</span>
                {post.display_name && <span className="block text-[10px] sm:text-[11px] text-white/75 truncate">{post.display_name}</span>}
              </span>
              <span className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                <Pencil size={18} className="text-white opacity-0 group-hover:opacity-100 transition-opacity" />
              </span>
            </button>
          ))}
        </div>
      )}

      {/* ── Highlight create/edit modal ───────────────────────────────── */}
      <Modal open={!!hlModal} onClose={() => { if (!hlUploading) setHlModal(null) }}
        title={hlModal === 'new' ? 'Novo Destaque' : 'Editar Destaque'}>
        <form onSubmit={submitHl} className="space-y-4">
          <Input label="Nome do tópico *" value={hlForm.title}
            onChange={(e) => setHl('title', e.target.value)}
            placeholder="Ex: Passeios, Praias, Transfers" required />

          <div>
            <label className="text-sm font-medium text-gray-300 mb-1.5 block">
              Imagem de capa (círculo)
            </label>
            <div className="flex items-center gap-3">
              <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-gray-600 shrink-0 flex items-center justify-center"
                style={!hlForm.cover_image_url ? { background: 'linear-gradient(135deg,#f09433,#dc2743,#bc1888)' } : {}}>
                {hlForm.cover_image_url
                  ? <img src={hlForm.cover_image_url} alt="" className="w-full h-full object-cover" />
                  : <PlayCircle size={20} className="text-white/60" />}
              </div>
              <div className="flex flex-col gap-1.5 flex-1">
                <Input value={hlForm.cover_image_url}
                  onChange={(e) => setHl('cover_image_url', e.target.value)}
                  placeholder="URL ou envie abaixo" />
                <UploadBtn onBusy={setHlUploading} onUrl={(url) => setHl('cover_image_url', url)} label="Enviar capa" size={400} />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input label="Ordem" type="number" min={0} value={hlForm.sort_order}
              onChange={(e) => setHl('sort_order', e.target.value)} />
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-gray-300">Visível</span>
              <label className="flex items-center gap-2.5 text-sm text-gray-300 cursor-pointer mt-1">
                <input type="checkbox" checked={hlForm.is_active}
                  onChange={(e) => setHl('is_active', e.target.checked)}
                  className="w-4 h-4 rounded border-gray-600 bg-gray-900 text-brand" />
                Ativo no app
              </label>
            </div>
          </div>

          {hlModal !== 'new' && informaDono && (
            <Select label="De quem é este destaque" value={hlForm.agencia_id} onChange={(e) => setHl('agencia_id', e.target.value)}>
              <option value="">Turiva</option>
              {hlForm.agencia_id && !agencias.some((a) => a.id === hlForm.agencia_id) && <option value={hlForm.agencia_id}>{hlModal?.agencia?.nome}</option>}
              {agencias.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          )}

          {hlSave.isError && (
            <p className="text-sm text-red-400">{hlSave.error?.message || 'Erro ao salvar'}</p>
          )}
          <Button type="submit" className="w-full" disabled={hlSave.isPending || hlUploading}>
            {hlSave.isPending ? 'Salvando…' : 'Salvar Destaque'}
          </Button>
        </form>
      </Modal>

      {/* ── Items management modal ────────────────────────────────────── */}
      <Modal
        open={!!freshItemsHl && !hlModal /* editar o destaque abre no lugar da lista, não atrás */}
        onClose={() => { if (!itemUploading) { setItemsHl(null); setItemModal(null) } }}
        title={freshItemsHl ? `Itens — ${freshItemsHl.title}` : ''}
        size="lg"
      >
        {freshItemsHl && (
          <div className="space-y-4">
            {/* Ações do destaque (antes ficavam nos cartões da lista) */}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => openEditHl(freshItemsHl)} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-gray-700/60 text-[13px] font-semibold text-gray-100 hover:bg-gray-700"><Pencil size={14} /> Editar destaque</button>
              <button type="button" onClick={() => hlSave.isPending || api.updateHighlight(freshItemsHl.id, { is_active: !freshItemsHl.is_active }).then(() => qc.invalidateQueries(['stories-admin']))}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-gray-700/60 text-[13px] font-semibold text-gray-100 hover:bg-gray-700">
                {freshItemsHl.is_active ? <><EyeOff size={14} /> Ocultar do app</> : <><Eye size={14} /> Mostrar no app</>}
              </button>
              <button type="button" onClick={() => { if (confirm(`Excluir "${freshItemsHl.title}" e todos os seus itens?`)) { hlDelete.mutate(freshItemsHl.id); setItemsHl(null) } }}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-red-900/60 text-[13px] font-semibold text-red-400 hover:bg-red-900/20"><Trash2 size={14} /> Excluir</button>
            </div>
            {/* Existing items */}
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {(freshItemsHl.stories || []).length === 0 && (
                <p className="text-sm text-gray-500 text-center py-6">
                  Nenhum item ainda — adicione fotos ou vídeos abaixo.
                </p>
              )}
              {(freshItemsHl.stories || []).map((item, idx) => (
                <div key={item.id} className="flex items-center gap-3 bg-gray-800 rounded-xl px-3 py-2">
                  <div className="w-12 h-12 rounded-lg overflow-hidden bg-gray-700 shrink-0 flex items-center justify-center">
                    {item.media_type === 'video'
                      ? <Film size={18} className="text-white/40" />
                      : item.media_url
                        ? <img src={item.media_url} alt="" className="w-full h-full object-cover" />
                        : <ImageIcon size={18} className="text-white/40" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-gray-200 truncate">
                      {item.display_name || `Item ${idx + 1}`}
                    </p>
                    <p className="text-xs text-gray-500">
                      {item.media_type === 'video' ? 'Vídeo' : 'Imagem'} · {item.duration_sec}s · ordem {item.sort_order}
                    </p>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <button onClick={() => openEditItem(item)}
                      className="p-1 text-gray-500 hover:text-gray-200 hover:bg-gray-700 rounded-lg">
                      <Pencil size={13} />
                    </button>
                    <button
                      onClick={() => confirm('Excluir este item?') && itemDelete.mutate(item.id)}
                      className="p-1 text-gray-500 hover:text-red-400 hover:bg-red-900/20 rounded-lg">
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Add / edit form */}
            {itemModal ? (
              <form onSubmit={submitItem} className="border border-gray-700 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-gray-200">
                    {itemModal === 'new' ? 'Novo item' : 'Editar item'}
                  </p>
                  <button type="button" disabled={itemUploading} onClick={() => setItemModal(null)}
                    className="text-gray-500 hover:text-gray-300"><X size={16} /></button>
                </div>

                <Select label="Tipo" disabled={itemUploading} value={itemForm.media_type}
                  onChange={(e) => {
                    const t = e.target.value
                    setItemForm((f) => ({ ...f, media_type: t, duration_sec: TYPE_DURATION[t] ?? f.duration_sec }))
                  }}>
                  <option value="image">Imagem</option>
                  <option value="video">Vídeo</option>
                </Select>

                <div>
                  <label className="text-sm font-medium text-gray-300 mb-1 block">
                    {itemForm.media_type === 'video' ? 'URL do vídeo' : 'Imagem'}
                  </label>
                  <Input value={itemForm.media_url}
                    onChange={(e) => setItem('media_url', e.target.value)}
                    placeholder={itemForm.media_type === 'video' ? 'https://…/video.mp4' : 'https://…'}
                    required />
                  {itemForm.media_type === 'image' && (
                    <div className="mt-1.5 flex items-center gap-3">
                      <UploadBtn onBusy={setItemUploading} onUrl={(url) => setItem('media_url', url)} label="Enviar imagem" />
                      {itemForm.media_url && (
                        <img src={itemForm.media_url} alt=""
                          className="h-10 w-16 object-cover rounded-lg"
                          onError={(e) => { e.target.style.display = 'none' }} />
                      )}
                    </div>
                  )}
                  {itemForm.media_type === 'video' && (
                    <div className="mt-1.5">
                      <VideoUploadBtn onBusy={setItemUploading} onUrl={(url) => setItem('media_url', url)} />
                    </div>
                  )}
                </div>

                <Input label="Legenda (opcional)" value={itemForm.display_name}
                  onChange={(e) => setItem('display_name', e.target.value)}
                  placeholder="Ex: Buggy ao pôr do sol" />

                <div className="grid grid-cols-2 gap-3">
                  <Input label="Duração (s)" type="number" min={3} max={60}
                    value={itemForm.duration_sec} onChange={(e) => setItem('duration_sec', e.target.value)} />
                  <Input label="Ordem" type="number" min={0}
                    value={itemForm.sort_order} onChange={(e) => setItem('sort_order', e.target.value)} />
                </div>

                {itemSave.isError && (
                  <p className="text-xs text-red-400">{itemSave.error?.message || 'Erro ao salvar'}</p>
                )}
                <div className="flex gap-2">
                  <Button type="submit" disabled={itemSave.isPending || itemUploading} className="flex-1 text-sm">
                    {itemSave.isPending ? 'Salvando…' : 'Salvar item'}
                  </Button>
                  <Button type="button" variant="secondary" disabled={itemUploading} onClick={() => setItemModal(null)} className="text-sm">
                    Cancelar
                  </Button>
                </div>
              </form>
            ) : (
              <Button onClick={openNewItem} className="w-full flex items-center justify-center gap-2">
                <Plus size={15} /> Adicionar foto / vídeo
              </Button>
            )}
          </div>
        )}
      </Modal>

      {/* ── Publicar story (mídia → escolher destaque) ─────────────────── */}
      <Modal open={pubOpen} onClose={() => { if (!pubUploading) setPubOpen(false) }} title="Publicar story">
        <div className="space-y-4">
          <p className="text-xs text-gray-500">
            Envie uma foto ou vídeo e escolha em qual destaque ele será publicado.
          </p>

          <Select label="Tipo de mídia" disabled={pubUploading} value={pub.media_type}
            onChange={(e) => {
              const t = e.target.value
              setPub((p) => ({ ...p, media_type: t, media_url: '', duration_sec: TYPE_DURATION[t] ?? p.duration_sec }))
            }}>
            <option value="image">Imagem</option>
            <option value="video">Vídeo</option>
          </Select>

          <div>
            <label className="text-sm font-medium text-gray-300 mb-1 block">
              {pub.media_type === 'video' ? 'Vídeo' : 'Imagem'}
            </label>
            <Input value={pub.media_url} onChange={(e) => setP('media_url', e.target.value)}
              placeholder={pub.media_type === 'video' ? 'https://…/video.mp4' : 'https://…'} />
            <div className="mt-1.5">
              {pub.media_type === 'image'
                ? <UploadBtn onBusy={setPubUploading} onUrl={(url) => setP('media_url', url)} label="Enviar imagem" />
                : <VideoUploadBtn onBusy={setPubUploading} onUrl={(url) => setP('media_url', url)} />}
            </div>
            {pub.media_type === 'image' && pub.media_url && (
              <img src={pub.media_url} alt=""
                className="mt-2 h-28 w-full object-contain rounded-lg bg-gray-900"
                onError={(e) => { e.target.style.display = 'none' }} />
            )}
          </div>

          <div>
            <label className="text-sm font-medium text-gray-300 mb-1.5 block">Adicionar ao destaque</label>
            <div className="flex gap-2 mb-2">
              {daTuriva.length > 0 && (
                <button type="button" onClick={() => setP('target', 'existing')}
                  className={`flex-1 text-xs font-medium py-2 rounded-lg border transition-colors ${
                    pub.target === 'existing' ? 'border-brand bg-brand/10 text-brand' : 'border-gray-700 text-gray-400'
                  }`}>
                  Existente
                </button>
              )}
              <button type="button" onClick={() => setP('target', 'new')}
                className={`flex-1 text-xs font-medium py-2 rounded-lg border transition-colors ${
                  pub.target === 'new' ? 'border-brand bg-brand/10 text-brand' : 'border-gray-700 text-gray-400'
                }`}>
                + Novo destaque
              </button>
            </div>
            {pub.target === 'existing' ? (
              <Select value={pub.hl_id} onChange={(e) => setP('hl_id', e.target.value)}>
                {daTuriva.map((h) => <option key={h.id} value={h.id}>{h.title}</option>)}
              </Select>
            ) : (
              <Input value={pub.new_title} onChange={(e) => setP('new_title', e.target.value)}
                placeholder="Nome do novo destaque (ex: Passeios, Praias)" />
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input label="Legenda (opcional)" value={pub.display_name}
              onChange={(e) => setP('display_name', e.target.value)} />
            <Input label="Duração (s)" type="number" min={3} max={60}
              value={pub.duration_sec} onChange={(e) => setP('duration_sec', e.target.value)} />
          </div>

          {publishMut.isError && (
            <p className="text-sm text-red-400">{publishMut.error?.message || 'Erro ao publicar'}</p>
          )}
          <Button onClick={() => publishMut.mutate()} className="w-full"
            disabled={publishMut.isPending || pubUploading || !pub.media_url ||
              (pub.target === 'existing' ? !pub.hl_id : !pub.new_title.trim())}>
            {publishMut.isPending ? 'Publicando…' : 'Publicar'}
          </Button>
        </div>
      </Modal>

    </div>
  )
}

import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { X, ImagePlus, Loader2, CalendarDays, BadgePercent, ChevronLeft } from 'lucide-react'
import { api } from '../lib/api'
import { guidePlaces } from '../lib/guidePlaces.mjs'
import EditorMidias, { PreviaMidia, useMidias } from '../../../shared/EditorMidias.jsx'

/**
 * FeedPublisher — compositor/editor de posts do Descubra (admin/operador).
 * Fluxo estilo Instagram em 2 passos: 1) escolher a mídia (galeria) + prévia →
 * "Avançar"; 2) legenda/detalhes → "Compartilhar". Editar começa no passo 2.
 * post = null → criar; post = objeto → editar.
 */
export default function FeedPublisher({ post, onClose, onSaved }) {
  const { t } = useTranslation()
  const editing = !!post?.id
  const destinations = useQuery({queryKey:['guide-destinations'],queryFn:()=>api.getGuideDestinations(),retry:false})
  const destinationOptions=[...guidePlaces,...(Array.isArray(destinations.data?.data)?destinations.data.data:[])]
  const midias = useMidias(api, post)

  const [step, setStep] = useState(editing ? 'details' : 'media')  // 'media' | 'details'

  const [kind,     setKind]     = useState(post?.kind || 'event')
  const [title,    setTitle]    = useState(post?.title || '')
  const [body,     setBody]     = useState(post?.body || '')
  const [error,    setError]    = useState('')

  const [eventDate,     setEventDate]     = useState(post?.event_date || '')
  const [eventTime,     setEventTime]     = useState(post?.event_time || '')
  const [location,      setLocation]      = useState(post?.location || '')
  const [destinationSlug,setDestinationSlug]=useState(post?.destination_slug || '')
  const [discountLabel, setDiscountLabel] = useState(post?.discount_label || '')
  const [validUntil,    setValidUntil]    = useState(post?.valid_until || '')

  const isPromo = kind === 'promo'
  const temMidia = midias.itens.length > 0
  const ocupado  = midias.ocupado

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        kind,
        title:          title.trim(),
        body:           body.trim() || null,
        ...midias.campos(),
        location:       location.trim() || null,
        ...(destinationSlug||post?.destination_slug?{destination_slug:destinationSlug||null}:{}),
        is_published:   true,
        event_date:     !isPromo ? (eventDate || null) : null,
        event_time:     !isPromo ? (eventTime.trim() || null) : null,
        discount_label:  isPromo ? (discountLabel.trim() || null) : null,
        valid_until:     isPromo ? (validUntil || null) : null,
      }
      return editing ? api.updatePost(post.id, payload) : api.createPost(payload)
    },
    onSuccess: () => { onSaved?.(); onClose() },
    onError:   (err) => setError(err?.message || t('publisherCmp.errors.publish')),
  })

  const canSave = title.trim().length > 0 && !ocupado && !save.isPending

  // Portal p/ document.body: escapa do wrapper do PullToRefresh (transform),
  // que prenderia o position:fixed e abriria o compositor no fim da página.
  return createPortal(
    <>
      <div className="fixed inset-0 bg-black/50 z-[70]" onClick={onClose} />
      <div className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] bg-white rounded-t-3xl z-[70] max-h-[94vh] flex flex-col overflow-hidden">
        <div className="flex justify-center pt-3 pb-1 shrink-0"><div className="w-10 h-1 bg-gray-200 rounded-full" /></div>

        {/* ── Cabeçalho: [voltar/X] · "Novo post" · [Avançar] ─────────────── */}
        <div className="grid grid-cols-[40px_1fr_auto] items-center px-4 py-2 border-b border-gray-100 shrink-0">
          {step === 'media' || editing ? (
            <button onClick={() => (step === 'details' && !editing ? setStep('media') : onClose())}
              className="w-9 h-9 rounded-full flex items-center justify-center active:scale-95"
              aria-label={t('publisherCmp.close', 'Fechar')}>
              {step === 'details' && !editing
                ? <ChevronLeft size={22} className="text-gray-700" />
                : <X size={20} className="text-gray-600" />}
            </button>
          ) : (
            <button onClick={() => setStep('media')} className="w-9 h-9 rounded-full flex items-center justify-center active:scale-95" aria-label="Voltar">
              <ChevronLeft size={22} className="text-gray-700" />
            </button>
          )}

          <p className="text-center text-[16px] font-bold text-gray-900">
            {editing ? t('publisherCmp.title.editPost') : t('publisherCmp.newPost', 'Novo post')}
          </p>

          {step === 'media' ? (
            <button onClick={() => temMidia && !ocupado && setStep('details')} disabled={!temMidia || ocupado}
              className="text-[15px] font-bold text-brand pr-1 disabled:opacity-30 active:scale-95">
              {t('publisherCmp.next', 'Avançar')}
            </button>
          ) : <span className="w-2" />}
        </div>

        {/* ── PASSO 1: mídia (galeria) ─────────────────────────────────────── */}
        {step === 'media' ? (
          <div className="px-5 py-4 space-y-3 overflow-y-auto">
            <EditorMidias m={midias} />
            {error && <p className="text-[12px] text-red-500">{error}</p>}
          </div>
        ) : (
        /* ── PASSO 2: legenda + detalhes ────────────────────────────────── */
          <>
            <div className="px-5 py-4 space-y-4 overflow-y-auto flex-1">
              {/* Prévia + legenda (estilo Instagram) */}
              <div className="flex gap-3">
                <button onClick={() => setStep('media')}
                  className="w-[76px] h-[95px] rounded-xl overflow-hidden bg-gray-100 shrink-0 relative">
                  {temMidia ? <PreviaMidia m={midias.itens[0]} /> : <span className="flex h-full w-full items-center justify-center text-gray-300"><ImagePlus size={22} /></span>}
                  {midias.itens.length > 1 && <span className="absolute right-1 top-1 rounded-full bg-black/60 px-1.5 text-[11px] font-semibold text-white">{midias.itens.length}</span>}
                </button>
                <textarea value={title} onChange={e => setTitle(e.target.value)} rows={4}
                  placeholder={t('publisherCmp.captionPlaceholder', 'Adicione uma legenda...')}
                  className="flex-1 text-[14px] resize-none focus:outline-none placeholder-gray-400" />
              </div>

              {/* Tipo */}
              <div className="grid grid-cols-2 gap-2">
                {[{ k: 'event', label: t('publisherCmp.kind.event'), Icon: CalendarDays }, { k: 'promo', label: t('publisherCmp.kind.promo'), Icon: BadgePercent }].map(({ k, label, Icon }) => (
                  <button key={k} onClick={() => setKind(k)}
                    className={`flex items-center justify-center gap-2 py-2.5 rounded-xl text-[13px] font-bold border transition-colors ${
                      kind === k ? (k === 'promo' ? 'bg-emerald-500 text-white border-emerald-500' : 'bg-brand text-white border-brand') : 'bg-white text-gray-500 border-gray-200'
                    }`}>
                    <Icon size={15} /> {label}
                  </button>
                ))}
              </div>

              {/* Campos por tipo */}
              {!isPromo ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-gray-400 font-semibold">{t('publisherCmp.field.eventDate')}</label>
                    <input type="date" value={eventDate} onChange={e => setEventDate(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-gray-200 text-[13px] focus:outline-none focus:border-brand" />
                  </div>
                  <div>
                    <label className="text-[11px] text-gray-400 font-semibold">{t('publisherCmp.field.eventTime')}</label>
                    <input value={eventTime} onChange={e => setEventTime(e.target.value)} placeholder={t('publisherCmp.field.eventTimePlaceholder')}
                      className="w-full h-11 px-3 rounded-xl border border-gray-200 text-[13px] focus:outline-none focus:border-brand" />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-gray-400 font-semibold">{t('publisherCmp.field.discountLabel')}</label>
                    <input value={discountLabel} onChange={e => setDiscountLabel(e.target.value)} placeholder={t('publisherCmp.field.discountPlaceholder')}
                      className="w-full h-11 px-3 rounded-xl border border-gray-200 text-[13px] focus:outline-none focus:border-brand" />
                  </div>
                  <div>
                    <label className="text-[11px] text-gray-400 font-semibold">{t('publisherCmp.field.validUntil')}</label>
                    <input type="date" value={validUntil} onChange={e => setValidUntil(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-gray-200 text-[13px] focus:outline-none focus:border-brand" />
                  </div>
                </div>
              )}

              {/* Local */}
              <input value={location} onChange={e => setLocation(e.target.value)} placeholder={t('publisherCmp.field.locationPlaceholder')}
                className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-[14px] focus:outline-none focus:border-brand" />

              <label className="block text-sm text-gray-700 font-semibold">Vincular destino (opcional)<select value={destinationSlug} onChange={e=>setDestinationSlug(e.target.value)} className="mt-1 w-full h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm"><option value="">Nenhum destino específico</option>{destinationSlug&&!destinationOptions.some(p=>p.slug===destinationSlug)&&<option value={destinationSlug}>Destino indisponível — remova o vínculo para salvar</option>}{destinationOptions.map(p=><option key={p.slug} value={p.slug}>{p.name} — {p.municipality}</option>)}</select></label>

              {/* Descrição (opcional) — detalhe extra além da legenda. */}
              <textarea value={body} onChange={e => setBody(e.target.value)} rows={2}
                placeholder={t('publisherCmp.field.descriptionPlaceholder')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-[14px] resize-none focus:outline-none focus:border-brand" />

              {error && <p className="text-[12px] text-red-500">{error}</p>}
            </div>

            <div className="px-5 pb-8 pt-2 border-t border-gray-100 bg-white shrink-0">
              <button onClick={() => save.mutate()} disabled={!canSave}
                className="w-full bg-brand text-white font-bold rounded-2xl py-3.5 text-[14px] active:scale-[0.98] transition-transform disabled:opacity-50 flex items-center justify-center gap-2">
                {save.isPending
                  ? <><Loader2 size={16} className="animate-spin" /> {t('publisherCmp.action.publishing')}</>
                  : (editing ? t('publisherCmp.action.saveChanges') : t('publisherCmp.action.share', 'Compartilhar'))}
              </button>
            </div>
          </>
        )}
      </div>
    </>,
    document.body,
  )
}

// Criar publicação no estilo do Instagram (pedido do dono, 19/12/2026):
//   1) escolher a foto/vídeo numa tela cheia, com POST | STORY embaixo;
//   2) "Novo post": prévia, legenda e lista de opções com setinha
//      (data, localização, destino, público…) e o botão Compartilhar.
// POST vira publicação de "Descubra a Vila" (eventos e promoções); STORY vai
// para um destaque (existente ou novo).
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  X, ChevronLeft, ChevronRight, ImagePlus, Loader2, BadgePercent, PartyPopper, CalendarClock,
  MapPinned, Palmtree, Globe2, Timer, Plus, Check, Clapperboard,
} from 'lucide-react'
import { IconeDestaque } from './IconesPublicacao'
import { api } from '../lib/api'
import { guidePlaces } from '../../../turista/src/lib/guidePlaces.mjs'
import { fileToResizedDataUrl, trimVideoTo30s, MAX_VIDEO_BYTES } from '../pages/Stories'
import EditorMidias, { PreviaMidia, useMidias } from '../../../shared/EditorMidias.jsx'

const POST_VAZIO = { kind: 'event', title: '', body: '', event_date: '', event_time: '', location: '', destination_slug: '', discount_label: '', valid_until: '', is_published: true }

async function enviarVideo(file, onPct) {
  const { blob, content_type, ext } = await trimVideoTo30s(file)
  if (blob.size > MAX_VIDEO_BYTES) throw new Error('Vídeo muito grande (máx. 50 MB).')
  const ct = content_type.split(';')[0].trim()
  const { signed_url, public_url } = await api.getStorageSignedUrl({ filename: `video.${ext}`, content_type: ct })
  if (!signed_url) throw new Error('Não foi possível preparar o envio do vídeo.')
  await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', signed_url)
    xhr.setRequestHeader('Content-Type', ct)
    xhr.setRequestHeader('Cache-Control', 'max-age=31536000')
    xhr.upload.onprogress = (ev) => { if (ev.lengthComputable) onPct(Math.round((ev.loaded / ev.total) * 100)) }
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Erro ${xhr.status} ao enviar`)))
    xhr.onerror = () => reject(new Error('Falha de rede'))
    xhr.send(blob)
  })
  return public_url
}

// Linha de opção com setinha; abre o conteúdo embaixo (como no Instagram).
function Linha({ Icone, titulo, valor, aberta, onToggle, children }) {
  return (
    <div className="border-b border-gray-800/90">
      <button type="button" onClick={onToggle} aria-expanded={aberta} className="w-full flex items-center gap-3.5 py-3.5 text-left">
        <Icone size={22} className="text-gray-100 shrink-0" strokeWidth={1.8} />
        <span className="flex-1 min-w-0 text-[15px] text-gray-100">{titulo}</span>
        {valor && <span className="text-[14px] text-gray-400 truncate max-w-[45%]">{valor}</span>}
        <ChevronRight size={20} className={`text-gray-500 shrink-0 transition-transform ${aberta ? 'rotate-90' : ''}`} />
      </button>
      {aberta && <div className="pb-4 pl-[38px] space-y-2.5">{children}</div>}
    </div>
  )
}
const campo = 'w-full h-11 rounded-xl bg-gray-900 border border-gray-700 px-3 text-[14px] text-gray-100 placeholder-gray-500 outline-none focus:border-brand'
const chip = (ativo) => `inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-[13px] font-semibold transition-colors ${ativo ? 'bg-gray-100 text-gray-900' : 'bg-gray-800 text-gray-200 hover:bg-gray-700'}`

export default function CriarPublicacao({ aberto, modoInicial = 'post', onClose }) {
  const qc = useQueryClient()
  const [modo, setModo] = useState(modoInicial)
  const [etapa, setEtapa] = useState(1)
  const [midia, setMidia] = useState({ url: '', tipo: 'image', previa: '' }) // do story
  const midias = useMidias(api)                                             // do post: até 10
  const [enviando, setEnviando] = useState(false)
  const [pct, setPct] = useState(0)
  const [erro, setErro] = useState('')
  const [post, setPost] = useState(POST_VAZIO)
  const [story, setStory] = useState({ legenda: '', destaque: '', novoTitulo: '', duracao: 15 })
  const [aberta, setAberta] = useState('')

  useEffect(() => {
    if (!aberto) return
    setModo(modoInicial); setEtapa(1); setMidia({ url: '', tipo: 'image', previa: '' }); midias.definir([]); setErro(''); setPct(0)
    setPost(POST_VAZIO); setStory({ legenda: '', destaque: '', novoTitulo: '', duracao: 15 }); setAberta('')
  }, [aberto, modoInicial]) // eslint-disable-line react-hooks/exhaustive-deps

  const { data: destaques = [] } = useQuery({ queryKey: ['stories-admin'], queryFn: () => api.getStories(), enabled: aberto })
  // Story da Turiva entra em destaque da Turiva, nunca no de uma agência.
  const highlights = useMemo(() => destaques.filter((h) => !h.agencia), [destaques])
  const destinos = useQuery({ queryKey: ['guide-destinations-public'], queryFn: () => api.getPublicGuideDestinations(), retry: false, enabled: aberto })
  const opcoesDestino = useMemo(() => [...guidePlaces, ...(Array.isArray(destinos.data?.data) ? destinos.data.data : [])], [destinos.data])
  const sugestoesLocal = useMemo(() => [...new Set(['Jericoacoara', 'Jijoca de Jericoacoara', 'Praia do Preá', 'Tatajuba', ...opcoesDestino.map((d) => d.name)])].slice(0, 8), [opcoesDestino])

  // Já abre com o primeiro destaque escolhido (o "Compartilhar" fica pronto).
  useEffect(() => {
    if (!aberto || !highlights.length) return
    setStory((s) => (s.destaque || s.novoTitulo ? s : { ...s, destaque: highlights[0].id }))
  }, [aberto, highlights])

  async function escolher(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const video = file.type.startsWith('video/')
    if (!video && !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setErro('Use uma foto JPEG, PNG ou WebP.'); return }
    setErro(''); setEnviando(true); setPct(0)
    setMidia({ url: '', tipo: video ? 'video' : 'image', previa: URL.createObjectURL(file) })
    if (video) setStory((s) => ({ ...s, duracao: 30 }))
    try {
      const url = video ? await enviarVideo(file, setPct)
        : (await api.uploadSiteImage(await fileToResizedDataUrl(file), 'stories')).url
      setMidia((m) => ({ ...m, url }))
    } catch (err) {
      setErro(err?.message || 'Não foi possível enviar o arquivo.')
      setMidia({ url: '', tipo: 'image', previa: '' })
    } finally { setEnviando(false) }
  }

  // Trocar entre POST e STORY leva junto a mídia já enviada.
  function trocarModo(novo) {
    if (modo === novo) return
    const primeiraMidia = midias.itens[0]
    if (novo === 'story' && primeiraMidia) setMidia({ url: primeiraMidia.url, tipo: primeiraMidia.type, previa: primeiraMidia.previa })
    if (novo === 'post' && midia.url && !midias.itens.length) midias.definir([{ type: midia.tipo, url: midia.url }])
    setErro(''); setModo(novo)
  }

  const compartilhar = useMutation({
    mutationFn: async () => {
      if (modo === 'post') {
        const promo = post.kind === 'promo'
        return api.createFeedPost({
          kind: post.kind, title: post.title.trim(), body: post.body.trim() || null, ...midias.campos(),
          event_date: promo ? null : (post.event_date || null), event_time: post.event_time || null,
          location: post.location.trim() || null, ...(post.destination_slug ? { destination_slug: post.destination_slug } : {}),
          discount_label: promo ? (post.discount_label || null) : null, valid_until: promo ? (post.valid_until || null) : null,
          is_published: !!post.is_published,
        })
      }
      let alvo = story.destaque
      if (!alvo) {
        const hl = await api.createHighlight({ title: story.novoTitulo.trim(), cover_image_url: midia.tipo === 'image' ? midia.url : null })
        alvo = hl.id
      }
      return api.addStoryItem(alvo, { media_url: midia.url, media_type: midia.tipo, duration_sec: Number(story.duracao) || (midia.tipo === 'video' ? 30 : 15), display_name: story.legenda.trim() || null })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [modo === 'post' ? 'feed-admin' : 'stories-admin'] })
      onClose?.()
    },
  })

  if (!aberto) return null
  const ocupado = enviando || midias.ocupado
  const podeAvancar = modo === 'post' ? !ocupado : (!!midia.url && !enviando)
  const podeCompartilhar = modo === 'post'
    ? post.title.trim().length > 0 && !ocupado
    : !!midia.url && (story.destaque || story.novoTitulo.trim()) && !enviando
  const destaqueNome = story.destaque ? highlights.find((h) => h.id === story.destaque)?.title : story.novoTitulo ? `Novo: ${story.novoTitulo}` : ''
  const fmtData = (iso) => (iso ? iso.split('-').reverse().join('/') : '')
  const titulo = modo === 'post' ? 'Novo post' : 'Novo story'

  const primeira = midias.itens[0]
  const previa = modo === 'post' ? (primeira && <PreviaMidia m={primeira} />) : midia.previa
    ? (midia.tipo === 'video' ? <video src={midia.previa} className="w-full h-full object-cover" muted playsInline autoPlay loop /> : <img src={midia.previa} alt="" className="w-full h-full object-cover" />)
    : null

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 sm:p-6" role="dialog" aria-modal="true" aria-label={titulo}>
      <div className={`relative w-full h-full sm:h-[min(92vh,820px)] bg-gray-950 sm:rounded-2xl overflow-hidden flex flex-col ${etapa === 1 ? 'sm:max-w-[560px]' : 'sm:max-w-[960px]'}`}>
        {/* Cabeçalho, como o do Instagram */}
        <header className="h-14 shrink-0 grid grid-cols-[48px_1fr_auto] items-center px-2 border-b border-gray-800">
          {etapa === 1
            ? <button type="button" onClick={onClose} aria-label="Fechar" className="grid place-items-center h-10 w-10 text-gray-100"><X size={26} /></button>
            : <button type="button" onClick={() => setEtapa(1)} aria-label="Voltar" className="grid place-items-center h-10 w-10 text-gray-100"><ChevronLeft size={28} /></button>}
          <h2 className="text-center text-[17px] font-bold text-gray-50">{titulo}</h2>
          {etapa === 1
            ? <button type="button" disabled={!podeAvancar} onClick={() => setEtapa(2)} className="px-3 text-[16px] font-semibold text-sky-400 disabled:text-gray-600">Avançar</button>
            : <span className="w-10" />}
        </header>

        {etapa === 1 ? (
          <>
            {/* Etapa 1: escolher a mídia */}
            {modo === 'post' ? (
              <EditorMidias m={midias} escuro altura="min-h-0" className="min-h-0 flex-1 p-3 sm:p-4" dica="Sem foto? Toque em “Avançar”: o post usa o fundo laranja da Turiva." />
            ) : <label className={`relative flex-1 min-h-0 bg-black flex items-center justify-center ${enviando ? '' : 'cursor-pointer'}`}>
              {previa || (
                <span className="flex flex-col items-center gap-4 text-gray-300 px-6 text-center">
                  <ImagePlus size={64} strokeWidth={1.2} />
                  <span className="text-[19px] font-semibold text-gray-100">Escolha a foto ou o vídeo do story</span>
                  <span className="inline-flex h-10 items-center px-5 rounded-lg bg-sky-500 text-white text-[14px] font-semibold">Selecionar do dispositivo</span>
                </span>
              )}
              {enviando && (
                <span className="absolute inset-0 bg-black/55 flex flex-col items-center justify-center gap-2 text-white">
                  <Loader2 size={30} className="animate-spin" />
                  <span className="text-[13px]">{midia.tipo === 'video' && pct ? `Enviando ${pct}%` : 'Enviando…'}</span>
                </span>
              )}
              {midia.url && !enviando && <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1.5 text-[12px] font-semibold text-white">Trocar</span>}
              <input type="file" className="hidden" disabled={enviando}
                accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,video/*" onChange={escolher} />
            </label>}
            {erro && <p className="px-4 py-2 text-[13px] text-red-400 bg-red-950/40">{erro}</p>}
            {/* POST | STORY, como a barra de modos do Instagram */}
            <div className="shrink-0 flex justify-center py-4">
              <div className="inline-flex rounded-full bg-gray-800/90 p-1" role="group" aria-label="Tipo de publicação">
                {[['post', 'POST'], ['story', 'STORY']].map(([id, rotulo]) => (
                  <button key={id} type="button" aria-pressed={modo === id} disabled={ocupado}
                    onClick={() => trocarModo(id)}
                    className={`h-10 px-6 rounded-full text-[14px] font-bold tracking-[.12em] transition-colors ${modo === id ? 'bg-gray-100 text-gray-900' : 'text-gray-400'}`}>
                    {rotulo}
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Etapa 2: legenda e opções */}
            <div className="flex-1 min-h-0 overflow-y-auto md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="p-4 md:p-6 md:border-r md:border-gray-800 flex justify-center md:items-start">
                <div className={`relative w-[52%] md:w-full max-w-[420px] rounded-xl overflow-hidden bg-gray-900 ${modo === 'post' && midias.itens.length > 1 ? 'aspect-square' : 'aspect-[4/5]'}`}>
                  {modo === 'post' && midias.itens.length > 1 && <span className="absolute right-3 top-3 z-10 rounded-full bg-black/65 px-2.5 py-1 text-[12px] font-semibold text-white">1/{midias.itens.length}</span>}
                  {previa || <div className="w-full h-full bg-gradient-to-br from-[#FF6A00] via-[#FF8A3D] to-[#1A4D5F] flex items-end p-4"><span className="text-white font-bold text-[18px] leading-tight">{post.title || 'Sua publicação'}</span></div>}
                </div>
              </div>
              <div className="px-4 md:px-6 pb-4 md:py-6">
                {modo === 'post' ? (
                  <>
                    <input value={post.title} onChange={(e) => setPost({ ...post, title: e.target.value })} maxLength={140}
                      placeholder="Escreva um título…" aria-label="Título"
                      className="w-full bg-transparent text-[18px] font-bold text-gray-50 placeholder-gray-500 outline-none py-2" />
                    <textarea value={post.body} onChange={(e) => setPost({ ...post, body: e.target.value })} rows={4}
                      placeholder="Adicione uma legenda…" aria-label="Legenda"
                      className="w-full bg-transparent text-[15px] text-gray-100 placeholder-gray-500 outline-none resize-none py-1" />
                    <div className="flex gap-2 py-3">
                      <button type="button" onClick={() => setPost({ ...post, kind: 'event' })} className={chip(post.kind === 'event')}><PartyPopper size={16} /> Publicação ou evento</button>
                      <button type="button" onClick={() => setPost({ ...post, kind: 'promo' })} className={chip(post.kind === 'promo')}><BadgePercent size={16} /> Promoção</button>
                    </div>
                    {post.kind === 'event' ? (
                      <Linha Icone={CalendarClock} titulo="Data e horário (só se for evento)" valor={[fmtData(post.event_date), post.event_time].filter(Boolean).join(' · ')} aberta={aberta === 'data'} onToggle={() => setAberta(aberta === 'data' ? '' : 'data')}>
                        <div className="grid grid-cols-2 gap-2">
                          <input type="date" value={post.event_date} onChange={(e) => setPost({ ...post, event_date: e.target.value })} className={campo} aria-label="Data do evento" />
                          <input value={post.event_time} onChange={(e) => setPost({ ...post, event_time: e.target.value })} placeholder="Horário (ex.: 21h)" className={campo} aria-label="Horário" />
                        </div>
                      </Linha>
                    ) : (
                      <Linha Icone={BadgePercent} titulo="Desconto e validade" valor={[post.discount_label, post.valid_until && `até ${fmtData(post.valid_until)}`].filter(Boolean).join(' · ')} aberta={aberta === 'promo'} onToggle={() => setAberta(aberta === 'promo' ? '' : 'promo')}>
                        <input value={post.discount_label} onChange={(e) => setPost({ ...post, discount_label: e.target.value })} placeholder="Ex.: 20% OFF, 2x1" className={campo} aria-label="Desconto" />
                        <input type="date" value={post.valid_until} onChange={(e) => setPost({ ...post, valid_until: e.target.value })} className={campo} aria-label="Válido até" />
                      </Linha>
                    )}
                    <Linha Icone={MapPinned} titulo="Adicionar localização" valor={post.location} aberta={aberta === 'local'} onToggle={() => setAberta(aberta === 'local' ? '' : 'local')}>
                      <input value={post.location} onChange={(e) => setPost({ ...post, location: e.target.value })} placeholder="Ex.: Praia Principal, Jericoacoara" className={campo} aria-label="Local" />
                      <div className="flex gap-2 overflow-x-auto scrollbar-hide">
                        {sugestoesLocal.map((l) => <button key={l} type="button" onClick={() => setPost({ ...post, location: l })} className={`shrink-0 ${chip(post.location === l)}`}>{l}</button>)}
                      </div>
                    </Linha>
                    <Linha Icone={Palmtree} titulo="Vincular a um destino do guia" valor={opcoesDestino.find((d) => d.slug === post.destination_slug)?.name || ''} aberta={aberta === 'destino'} onToggle={() => setAberta(aberta === 'destino' ? '' : 'destino')}>
                      <select value={post.destination_slug} onChange={(e) => setPost({ ...post, destination_slug: e.target.value })} className={campo} aria-label="Destino vinculado">
                        <option value="">Nenhum destino específico</option>
                        {opcoesDestino.map((d) => <option key={d.slug} value={d.slug}>{d.name} — {d.municipality}</option>)}
                      </select>
                    </Linha>
                    <Linha Icone={Globe2} titulo="Público" valor={post.is_published ? 'Todos no app' : 'Rascunho'} aberta={aberta === 'publico'} onToggle={() => setAberta(aberta === 'publico' ? '' : 'publico')}>
                      {[[true, 'Todos no app', 'Aparece em “Descubra a Vila”'], [false, 'Rascunho', 'Só você vê; publique depois']].map(([v, t, d]) => (
                        <button key={t} type="button" onClick={() => setPost({ ...post, is_published: v })} className="w-full flex items-center gap-3 rounded-xl bg-gray-900 border border-gray-800 px-3 py-2.5 text-left">
                          <span className="flex-1"><span className="block text-[14px] font-semibold text-gray-100">{t}</span><span className="block text-[12px] text-gray-500">{d}</span></span>
                          <span className={`grid place-items-center h-6 w-6 rounded-full border-2 ${post.is_published === v ? 'border-sky-500 bg-sky-500 text-white' : 'border-gray-600'}`}>{post.is_published === v && <Check size={14} />}</span>
                        </button>
                      ))}
                    </Linha>
                  </>
                ) : (
                  <>
                    <textarea value={story.legenda} onChange={(e) => setStory({ ...story, legenda: e.target.value })} rows={3} maxLength={120}
                      placeholder="Adicione uma legenda…" aria-label="Legenda do story"
                      className="w-full bg-transparent text-[15px] text-gray-100 placeholder-gray-500 outline-none resize-none py-2" />
                    <Linha Icone={IconeDestaque} titulo="Adicionar ao destaque" valor={destaqueNome} aberta={aberta === 'destaque' || !destaqueNome} onToggle={() => setAberta(aberta === 'destaque' ? '' : 'destaque')}>
                      <div className="flex flex-wrap gap-2">
                        {highlights.map((h) => (
                          <button key={h.id} type="button" onClick={() => setStory({ ...story, destaque: h.id, novoTitulo: '' })} className={chip(story.destaque === h.id)}>{h.title}</button>
                        ))}
                        <button type="button" onClick={() => setStory({ ...story, destaque: '' })} className={chip(!story.destaque)}><Plus size={15} /> Novo destaque</button>
                      </div>
                      {!story.destaque && <input value={story.novoTitulo} onChange={(e) => setStory({ ...story, novoTitulo: e.target.value })} placeholder="Nome do novo destaque (ex.: Passeios)" className={campo} aria-label="Nome do novo destaque" />}
                    </Linha>
                    <Linha Icone={midia.tipo === 'video' ? Clapperboard : Timer} titulo="Tempo na tela" valor={`${story.duracao} s`} aberta={aberta === 'tempo'} onToggle={() => setAberta(aberta === 'tempo' ? '' : 'tempo')}>
                      <div className="flex gap-2">
                        {(midia.tipo === 'video' ? [15, 30] : [5, 10, 15]).map((n) => <button key={n} type="button" onClick={() => setStory({ ...story, duracao: n })} className={chip(story.duracao === n)}>{n} s</button>)}
                      </div>
                    </Linha>
                  </>
                )}
                {compartilhar.isError && <p className="mt-3 text-[13px] text-red-400">{compartilhar.error?.message || 'Não foi possível compartilhar.'}</p>}
              </div>
            </div>
            <div className="shrink-0 p-4 border-t border-gray-800 md:flex md:justify-end">
              <button type="button" disabled={!podeCompartilhar || compartilhar.isPending} onClick={() => compartilhar.mutate()}
                className="w-full md:w-auto md:min-w-[260px] h-12 rounded-xl bg-sky-500 text-white text-[16px] font-bold disabled:opacity-40">
                {compartilhar.isPending ? 'Compartilhando…' : 'Compartilhar'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

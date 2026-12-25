// Escolher as fotos e os vídeos da publicação, até 10, como no Instagram. O
// mesmo editor serve o app da Turiva, o painel da agência e o Admin.
import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ImagePlus, Loader2, Play, Plus, Trash2 } from 'lucide-react'
import { resizeMediaImage } from './mediaImage.mjs'
import { MAX_VIDEO_BYTES, camposDeMidia, midiasDoPost, mover, quadroDoVideo } from './midias.mjs'

let serie = 0
const comId = (m) => ({ ...m, id: ++serie, previa: m.url })

function enviarArquivo(endereco, file, tipo, onPct) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', endereco)
    xhr.timeout = 300000
    xhr.setRequestHeader('Content-Type', tipo)
    xhr.setRequestHeader('Cache-Control', 'max-age=31536000') // caminho único: pode guardar por muito tempo
    xhr.upload.onprogress = (ev) => { if (ev.lengthComputable) onPct(Math.round((ev.loaded / ev.total) * 100)) }
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Não foi possível enviar o vídeo (erro ${xhr.status}).`)))
    xhr.onerror = () => reject(new Error('A internet falhou durante o envio. Tente de novo.'))
    xhr.ontimeout = () => reject(new Error('O envio demorou demais. Tente de novo.'))
    xhr.send(file)
  })
}

/** `api` é o de cada app: uploadSiteImage, getStorageSignedUrl e getFeedMidias. */
export function useMidias(api, post = null) {
  const [itens, setItens] = useState(() => midiasDoPost(post).map(comId))
  const [sel, setSel] = useState(0)
  const [max, setMax] = useState(1)
  const [erro, setErro] = useState('')
  const vivo = useRef(true)
  const locais = useRef([])
  useEffect(() => {
    vivo.current = true
    // Servidor ou banco ainda sem o carrossel: segue uma por publicação.
    api.getFeedMidias().then((r) => { if (vivo.current && r?.max > 1) setMax(r.max) }).catch(() => {})
    return () => { vivo.current = false; locais.current.forEach((u) => URL.revokeObjectURL(u)) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const muda = (id, campos) => { if (vivo.current) setItens((l) => l.map((m) => (m.id === id ? { ...m, ...campos } : m))) }
  const foto = async (dataUrl) => {
    const r = await api.uploadSiteImage(dataUrl, 'feed')
    const url = r?.url || (typeof r === 'string' ? r : null)
    if (!url) throw new Error('Não foi possível enviar a foto.')
    return url
  }

  async function enviar(item, file) {
    try {
      if (item.type === 'image') return muda(item.id, { url: await foto(await resizeMediaImage(file)), enviando: false })
      const tipo = (file.type || 'video/mp4').split(';')[0].trim()
      const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4'
      const { signed_url, public_url } = await api.getStorageSignedUrl({ filename: `post.${ext}`, content_type: tipo })
      if (!signed_url || !public_url) throw new Error('Não foi possível preparar o envio do vídeo.')
      const [quadro] = await Promise.all([quadroDoVideo(file), enviarArquivo(signed_url, file, tipo, (pct) => muda(item.id, { pct }))])
      const poster = quadro ? await foto(quadro).catch(() => null) : null
      muda(item.id, { url: public_url, ...(poster ? { poster } : {}), enviando: false })
    } catch (e) {
      if (!vivo.current) return
      setItens((l) => l.filter((m) => m.id !== item.id))
      setErro(e?.message || 'Não foi possível enviar o arquivo.')
    }
  }

  async function adicionar(files) {
    const lista = Array.from(files || [])
    if (!lista.length) return
    const problemas = []
    const bons = lista.filter((f) => {
      const video = (f.type || '').startsWith('video/')
      if (!video && f.type && !f.type.startsWith('image/')) { problemas.push(`${f.name}: use foto ou vídeo.`); return false }
      if (video && f.size > MAX_VIDEO_BYTES) { problemas.push(`${f.name}: vídeo com mais de 50 MB.`); return false }
      return true
    })
    const base = max === 1 ? [] : itens
    const cabem = bons.slice(0, max - base.length)
    if (bons.length > cabem.length) problemas.push(max === 1 ? 'Por enquanto, uma foto ou vídeo por publicação.' : `Cabem até ${max} por publicação. O restante ficou de fora.`)
    setErro(problemas.join(' '))
    if (!cabem.length) return
    const novos = cabem.map((file) => {
      const previa = URL.createObjectURL(file)
      locais.current.push(previa)
      return { id: ++serie, type: (file.type || '').startsWith('video/') ? 'video' : 'image', url: '', previa, enviando: true, pct: 0 }
    })
    setItens([...base, ...novos])
    setSel(base.length)
    // De três em três: dez de uma vez travaria celulares mais simples.
    const fila = novos.map((n, i) => [n, cabem[i]])
    await Promise.all([0, 1, 2].map(async () => { while (fila.length) await enviar(...fila.shift()) }))
  }

  const atual = Math.min(sel, Math.max(0, itens.length - 1))
  return {
    itens, atual, max, erro,
    ocupado: itens.some((m) => m.enviando),
    adicionar,
    escolher: setSel,
    remover: (i) => { setErro(''); setItens((l) => l.filter((_, k) => k !== i)) },
    mover: (i, passo) => { setItens((l) => mover(l, i, passo)); setSel(Math.max(0, Math.min(itens.length - 1, i + passo))) },
    async trocarCapa(i, file) {
      const alvo = itens[i]
      if (!file || !alvo) return
      setErro(''); muda(alvo.id, { capaEnviando: true })
      try { muda(alvo.id, { poster: await foto(await resizeMediaImage(file)) }) } catch (e) { if (vivo.current) setErro(e?.message || 'Não foi possível enviar a capa.') }
      muda(alvo.id, { capaEnviando: false })
    },
    definir: (lista) => { setErro(''); setItens(lista.map(comId)); setSel(0) },
    campos: () => camposDeMidia(itens.filter((m) => m.url)),
  }
}

export function PreviaMidia({ m, className = 'h-full w-full object-cover', tocar = false, onFormato }) {
  if (m.type === 'image') return <img src={m.previa || m.url} alt="" className={className} onLoad={(e) => onFormato?.(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} />
  return <video key={m.id} src={m.poster ? m.previa || m.url : `${m.previa || m.url}#t=0.1`} poster={m.poster || undefined} className={className} muted playsInline preload="metadata" onLoadedMetadata={(e) => onFormato?.(e.currentTarget.videoWidth / e.currentTarget.videoHeight)} {...(tocar ? { autoPlay: true, loop: true } : {})} />
}

export default function EditorMidias({ m, escuro = false, className = '', altura = 'aspect-square', dica = '' }) {
  const arquivo = useRef(null)
  const capa = useRef(null)
  const { itens, atual, max } = m
  const item = itens[atual]
  // A prévia mostra o corte que vai aparecer: quadrado no carrossel e, com uma
  // só, o formato dela (de 4:5 em pé a 1,91:1 deitada).
  const [formato, setFormato] = useState(1)
  const moldura = itens.length > 1 ? 1 : Math.min(1.91, Math.max(0.8, formato || 1))
  const abrir = () => arquivo.current?.click()
  const botao = `inline-flex h-10 items-center justify-center gap-1 rounded-xl px-2.5 text-[13px] font-semibold disabled:opacity-35 ${escuro ? 'bg-white/10 text-gray-100' : 'bg-gray-100 text-gray-800'}`

  return (
    <div className={`flex min-w-0 flex-col gap-2.5 ${className}`}>
      <input ref={arquivo} type="file" accept="image/*,video/*" multiple={max > 1} className="hidden" aria-label="Fotos e vídeos"
        onChange={(e) => { m.adicionar(e.target.files); e.target.value = '' }} />
      <input ref={capa} type="file" accept="image/*" className="hidden" aria-label="Capa do vídeo"
        onChange={(e) => { m.trocarCapa(atual, e.target.files?.[0]); e.target.value = '' }} />

      {!item ? (
        <button type="button" onClick={abrir} className={`flex w-full flex-1 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 text-center ${altura} ${escuro ? 'border-gray-700 bg-black text-gray-300' : 'border-gray-200 bg-gray-50 text-gray-500'}`}>
          <ImagePlus size={40} strokeWidth={1.4} />
          <span className={`text-[16px] font-semibold ${escuro ? 'text-gray-100' : 'text-gray-800'}`}>{max > 1 ? 'Escolher fotos e vídeos' : 'Escolher foto ou vídeo'}</span>
          <span className="text-[12px]">{max > 1 ? `Até ${max} na mesma publicação, com vídeos de até 50 MB.` : 'Vídeo de até 50 MB.'}</span>
          {dica && <span className="text-[12px] opacity-80">{dica}</span>}
        </button>
      ) : (
        <>
          <div className={`grid w-full flex-1 place-items-center [container-type:size] ${altura}`}>
          <div className="relative w-full overflow-hidden rounded-2xl bg-black" style={{ aspectRatio: String(moldura), width: `min(100cqw, ${moldura * 100}cqh)` }}>
            <PreviaMidia key={item.id} m={item} className="absolute inset-0 h-full w-full object-cover" tocar onFormato={setFormato} />
            {itens.length > 1 && <span className="absolute right-3 top-3 rounded-full bg-black/65 px-2.5 py-1 text-[12px] font-semibold text-white">{atual + 1}/{itens.length}</span>}
            {atual === 0 && itens.length > 1 && <span className="absolute left-3 top-3 rounded-full bg-black/65 px-2.5 py-1 text-[12px] font-semibold text-white">Capa</span>}
            {(item.enviando || item.capaEnviando) && (
              <span role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/50 text-[13px] text-white">
                <Loader2 size={28} className="animate-spin" />{item.type === 'video' && item.pct > 0 && item.pct < 100 && !item.capaEnviando ? `Enviando ${item.pct}%` : 'Enviando…'}
              </span>
            )}
          </div>
          </div>
          {itens.length > 1 && <p className={`shrink-0 text-[12px] ${escuro ? 'text-gray-400' : 'text-gray-500'}`}>Na publicação, todas aparecem em quadrado, como na prévia.</p>}

          {max > 1 && (
            <ul className="scrollbar-hide flex shrink-0 gap-2 overflow-x-auto p-1" aria-label="Fotos e vídeos escolhidos">
              {itens.map((x, i) => (
                <li key={x.id} className="shrink-0">
                  <button type="button" onClick={() => m.escolher(i)} aria-label={`${x.type === 'video' ? 'Vídeo' : 'Foto'} ${i + 1}`} aria-pressed={i === atual}
                    className={`relative block h-16 w-16 overflow-hidden rounded-xl bg-gray-800 ${i === atual ? `ring-2 ring-brand ring-offset-2 ${escuro ? 'ring-offset-gray-950' : 'ring-offset-white'}` : 'opacity-75'}`}>
                    {x.type === 'video' && x.poster ? <img src={x.poster} alt="" className="h-full w-full object-cover" /> : <PreviaMidia m={x} />}
                    {x.type === 'video' && !x.enviando && <Play size={14} className="absolute right-1 top-1 fill-white text-white drop-shadow" />}
                    {x.enviando && <span className="absolute inset-0 grid place-items-center bg-black/50"><Loader2 size={18} className="animate-spin text-white" /></span>}
                  </button>
                </li>
              ))}
              {itens.length < max && (
                <li className="shrink-0">
                  <button type="button" onClick={abrir} aria-label="Adicionar mais fotos ou vídeos"
                    className={`grid h-16 w-16 place-items-center rounded-xl border-2 border-dashed ${escuro ? 'border-gray-600 text-gray-300' : 'border-gray-300 text-gray-500'}`}><Plus size={22} /></button>
                </li>
              )}
            </ul>
          )}

          <div className="flex shrink-0 flex-wrap gap-2">
            {itens.length > 1 && <>
              <button type="button" className={botao} disabled={atual === 0} onClick={() => m.mover(atual, -1)} aria-label="Mover para antes"><ChevronLeft size={17} /> Antes</button>
              <button type="button" className={botao} disabled={atual === itens.length - 1} onClick={() => m.mover(atual, 1)} aria-label="Mover para depois">Depois <ChevronRight size={17} /></button>
            </>}
            {max === 1 && <button type="button" className={botao} disabled={m.ocupado} onClick={abrir}><ImagePlus size={16} /> Trocar</button>}
            {item.type === 'video' && <button type="button" className={botao} disabled={item.enviando || item.capaEnviando} onClick={() => capa.current?.click()} aria-label="Capa do vídeo"><ImagePlus size={16} /> Capa</button>}
            <button type="button" className={`${botao} ml-auto ${escuro ? '!text-red-400' : '!text-red-600'}`} onClick={() => m.remover(atual)} aria-label="Remover"><Trash2 size={16} />{itens.length > 1 ? '' : ' Remover'}</button>
          </div>
        </>
      )}
      {m.erro && <p role="alert" className={`text-[13px] ${escuro ? 'text-red-400' : 'text-red-600'}`}>{m.erro}</p>}
    </div>
  )
}

// Mídias da publicação (carrossel com fotos e vídeos), lidas do mesmo jeito em
// todas as telas. Publicação antiga, com uma foto ou um vídeo, vira lista de um.
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024 // teto do armazenamento

export function midiasDoPost(p) {
  if (Array.isArray(p?.media) && p.media.length > 1) return p.media.filter((m) => m?.url)
  if (p?.video_url) return [{ type: 'video', url: p.video_url, ...(p.image_url ? { poster: p.image_url } : {}) }]
  return p?.image_url ? [{ type: 'image', url: p.image_url }] : []
}
export const ehCarrossel = (p) => midiasDoPost(p).length > 1
export const temVideo = (p) => midiasDoPost(p).some((m) => m.type === 'video')
/** Só vídeo (um ou vários): vai para a aba Vídeos do perfil. */
export const soVideo = (p) => { const l = midiasDoPost(p); return l.length > 0 && l.every((m) => m.type === 'video') }

/** Campos que vão para o servidor. A capa também vai nos campos antigos. */
export function camposDeMidia(itens) {
  const media = itens.map(({ type, url, poster }) => ({ type, url, ...(type === 'video' && poster ? { poster } : {}) }))
  const capa = media[0]
  return {
    image_url: !capa ? null : capa.type === 'image' ? capa.url : capa.poster || null,
    video_url: capa?.type === 'video' ? capa.url : null,
    media,
  }
}

/** Troca de lugar com o vizinho; nas pontas não faz nada. */
export function mover(lista, i, passo) {
  const j = i + passo
  if (i < 0 || j < 0 || i >= lista.length || j >= lista.length) return lista
  const nova = [...lista]
  ;[nova[i], nova[j]] = [nova[j], nova[i]]
  return nova
}

/** 950 → "950"; 1234 → "1,2 mil". */
export const numeroCurto = (n) => new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n) || 0)

// Primeiro quadro do vídeo escolhido, para servir de capa. É um extra: se o
// aparelho não conseguir, o vídeo segue sem capa.
export function quadroDoVideo(file, max = 1080) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const v = document.createElement('video')
    const fim = (r) => { clearTimeout(limite); v.onseeked = v.onerror = v.onloadeddata = null; v.removeAttribute('src'); v.load?.(); URL.revokeObjectURL(url); resolve(r) }
    const limite = setTimeout(() => fim(null), 8000)
    v.muted = true; v.playsInline = true; v.preload = 'auto'
    v.onerror = () => fim(null)
    v.onloadeddata = () => { v.currentTime = Math.min(0.5, (v.duration || 1) / 2) }
    v.onseeked = () => {
      try {
        const escala = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight))
        const c = document.createElement('canvas')
        c.width = Math.round(v.videoWidth * escala); c.height = Math.round(v.videoHeight * escala)
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height)
        const d = c.toDataURL('image/jpeg', 0.8)
        fim(d.startsWith('data:image/jpeg;base64,') ? d : null)
      } catch { fim(null) }
    }
    v.src = url
  })
}

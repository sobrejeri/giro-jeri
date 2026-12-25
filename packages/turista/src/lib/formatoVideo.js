// Formato (largura ÷ altura) de cada vídeo, conhecido quando ele começa a
// carregar. Vídeo deitado aparece no feed no formato dele e não abre em tela
// cheia: lá ficaria com bordas ou cortado.
const formatos = new Map()

export function anotarFormato(url, el) {
  const r = el?.videoWidth && el?.videoHeight ? el.videoWidth / el.videoHeight : 0
  if (r) formatos.set(url, r)
  return r
}
export const formatoDe = (url) => formatos.get(url) || 0
export const deitado = (url) => formatoDe(url) >= 1
/** Moldura da publicação, como no Instagram: de 4:5 (em pé) a 1,91:1 (deitada). */
export const moldura = (r) => Math.min(1.91, Math.max(0.8, r))

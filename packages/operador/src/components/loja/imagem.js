const abrir = (file) => new Promise((ok, erro) => {
  const img = new Image(); const url = URL.createObjectURL(file)
  img.onload = () => { URL.revokeObjectURL(url); ok(img) }
  img.onerror = () => { URL.revokeObjectURL(url); erro(new Error('Não foi possível ler a imagem.')) }
  img.src = url
})
function pintar(img, w, h, x, y, lw, lh, q) {
  const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h)
  const g = c.getContext('2d')
  // Fundo branco: arquivo transparente ficava preto ao virar JPG.
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, x, y, lw, lh)
  return c.toDataURL('image/jpeg', q)
}

/** Reduz a foto no aparelho antes de enviar. */
export async function reduzir(file, largura = 1600) {
  const img = await abrir(file); const k = Math.min(1, largura / img.width)
  return pintar(img, img.width * k, img.height * k, 0, 0, img.width * k, img.height * k, 0.85)
}

/** Logo quadrado. Imagem comprida volta com as duas opções para a agência escolher. */
export async function quadrar(file, lado = 800) {
  const img = await abrir(file); const { width: w, height: h } = img
  const em = (k) => pintar(img, lado, lado, (lado - w * k) / 2, (lado - h * k) / 2, w * k, h * k, 0.9)
  const cheio = em(lado / Math.min(w, h))
  return { cheio, inteiro: Math.max(w, h) / Math.min(w, h) > 1.05 ? em(lado / Math.max(w, h)) : null }
}

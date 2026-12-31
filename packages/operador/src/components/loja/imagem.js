const abrir = (file) => new Promise((ok, erro) => {
  const img = new Image(); const url = URL.createObjectURL(file)
  img.onload = () => { URL.revokeObjectURL(url); ok(img) }
  img.onerror = () => { URL.revokeObjectURL(url); erro(new Error('Não foi possível ler a imagem.')) }
  img.src = url
})

function pintar(img, w, h, x, y, lw, lh, q, tipo = 'image/jpeg') {
  const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h)
  const g = c.getContext('2d')
  // Só JPEG precisa de uma base opaca. PNG/WebP mantêm o canal alfa e o
  // espaço vazio das bordas, inclusive na opção "Imagem inteira".
  if (tipo === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height) }
  g.drawImage(img, x, y, lw, lh)
  return c.toDataURL(tipo, q)
}

/** Reconhece os formatos reais mesmo se o navegador não informou o MIME. */
async function tipoDoLogo(file) {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  if ([137,80,78,71,13,10,26,10].every((v, i) => b[i] === v)) return 'image/png'
  const ascii = (...a) => String.fromCharCode(...a)
  if (ascii(...b.slice(0,4)) === 'RIFF' && ascii(...b.slice(8,12)) === 'WEBP') return 'image/webp'
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) return 'image/jpeg'
  throw new Error('Use um logo JPG, PNG ou WebP válido.')
}

const MAX_LOGO = 2 * 1024 * 1024
const tamanhoBase64 = (s) => {
  const b = s.slice(s.indexOf(',') + 1)
  return Math.floor(b.length * 3 / 4) - (b.endsWith('==') ? 2 : b.endsWith('=') ? 1 : 0)
}

/** Reduz a foto de capa (JPEG) no aparelho antes de enviar. */
export async function reduzir(file, largura = 1600) {
  const img = await abrir(file); const k = Math.min(1, largura / img.width)
  return pintar(img, img.width * k, img.height * k, 0, 0, img.width * k, img.height * k, 0.85)
}

/** Logo quadrado. Imagem comprida volta com as duas opções para a agência escolher. */
export async function quadrar(file, lado = 800) {
  const tipo = await tipoDoLogo(file)
  // Se o MIME estiver ausente/incorreto, use o formato identificado pelo arquivo.
  const img = await abrir(file.type === tipo ? file : new Blob([file], { type: tipo }))
  const { width: w, height: h } = img
  // Mantém o formato, mesmo se for necessário reduzir a resolução para caber
  // no limite de 2 MB do avatar. Não transforma PNG em JPEG para economizar.
  for (let l = Math.max(1, Math.round(lado)); l >= 1; l = Math.floor(l * 0.8)) {
    const em = (k) => pintar(img, l, l, (l - w * k) / 2, (l - h * k) / 2, w * k, h * k, 0.9, tipo)
    const cheio = em(l / Math.min(w, h))
    const inteiro = Math.max(w, h) / Math.min(w, h) > 1.05 ? em(l / Math.max(w, h)) : null
    if ([cheio, inteiro].filter(Boolean).every(s => tamanhoBase64(s) <= MAX_LOGO)) return { cheio, inteiro }
  }
  throw new Error('Não foi possível reduzir o logo para até 2 MB.')
}

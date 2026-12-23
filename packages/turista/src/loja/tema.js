// Cores da loja: a agência escolhe UMA cor e os tons saem dela. As variáveis têm
// o laranja do Turiva como padrão (index.css), então fora da loja nada muda.
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const mistura = (c, alvo, q) => c.map((v, i) => Math.round(v + (alvo[i] - v) * q)).join(' ')
const BRANCO = [255, 255, 255], PRETO = [0, 0, 0]

export function tonsDaCor(hex) {
  const c = rgb(hex)
  const claro = { 50: 0.94, 100: 0.86, 200: 0.7, 300: 0.5, 400: 0.25 }
  const tons = { DEFAULT: c.join(' '), 500: c.join(' '), 600: mistura(c, PRETO, 0.18), 700: mistura(c, PRETO, 0.36) }
  for (const [k, q] of Object.entries(claro)) tons[k] = mistura(c, BRANCO, q)
  return tons
}

export function aplicarTema(hex, raiz = document.documentElement) {
  const t = tonsDaCor(hex)
  for (const [k, v] of Object.entries(t)) {
    if (k === 'DEFAULT') { raiz.style.setProperty('--brand', v); continue }
    raiz.style.setProperty(`--brand-${k}`, v)
    raiz.style.setProperty(`--orange-${k}`, v)
  }
  raiz.style.setProperty('--orange-800', t[700]); raiz.style.setProperty('--orange-900', t[700])
  // Tons usados direto no visual da Lojinha (ToursVisual2026.css).
  const css = (v) => `rgb(${v})`
  raiz.style.setProperty('--v-escuro', css(t[600])); raiz.style.setProperty('--v-cor', css(t[500]))
  raiz.style.setProperty('--v-claro', css(t[400])); raiz.style.setProperty('--v-tinta', css(t[50]))
  raiz.style.setProperty('--v-tinta2', css(t[100])); raiz.style.setProperty('--v-borda', css(t[200]))
  raiz.style.setProperty('--v-brilho', t[300].replaceAll(' ', ',')); raiz.style.setProperty('--v-sombra', t[600].replaceAll(' ', ','))
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', hex)
}

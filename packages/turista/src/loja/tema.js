// Cores da loja: a agência escolhe UMA cor e os tons saem dela. As variáveis têm
// o laranja do Turiva como padrão (index.css), então fora da loja nada muda.
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const mistura = (c, alvo, q) => c.map((v, i) => Math.round(v + (alvo[i] - v) * q)).join(' ')
const BRANCO = [255, 255, 255], PRETO = [0, 0, 0]

// Texto branco vai por cima da cor: cor clara demais é escurecida até dar para ler.
const luz = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0)
export function corLegivel(hex) {
  let c = rgb(hex)
  while (1.05 / (luz(c) + 0.05) < 3.6) c = c.map((v) => Math.round(v * 0.94))
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('')
}

// O fundo contém texto escuro e botões; clareia somente o necessário para manter contraste.
export function corFundoLegivel(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return null
  let c = rgb(hex)
  while (luz(c) < 0.72) c = c.map(v => Math.ceil(v + (255 - v) * 0.08))
  return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('')
}
export function aplicarFundo(hex, raiz = document.documentElement) {
  const cor = corFundoLegivel(hex)
  raiz.classList.toggle('loja-fundo-personalizado', !!cor)
  if (cor) raiz.style.setProperty('--loja-fundo', cor)
  else raiz.style.removeProperty('--loja-fundo')
}

export function tonsDaCor(hex) {
  const c = rgb(hex)
  const claro = { 50: 0.94, 100: 0.86, 200: 0.7, 300: 0.5, 400: 0.25 }
  const tons = { DEFAULT: c.join(' '), 500: c.join(' '), 600: mistura(c, PRETO, 0.18), 700: mistura(c, PRETO, 0.36) }
  for (const [k, q] of Object.entries(claro)) tons[k] = mistura(c, BRANCO, q)
  return tons
}

// O visual oficial tem laranjas escritos direto no CSS (cabeçalho, abas, faixas).
// Na loja, cada um vira o tom equivalente da cor da agência: mais escuro que o
// laranja da marca → mistura com preto; mais claro → com branco.
const LITERAL = /#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[,/]\s*([\d.]+%?|var\([^)]*\)))?\s*\)/gi
export function recolorir(css, hex) {
  const cor = rgb(hex)
  return css.replace(LITERAL, (original, h, r, g, b, alfa) => {
    let c = [r, g, b].map(Number)
    if (h) {
      const x = h.length < 6 ? [...h].map((d) => d + d).join('') : h
      c = [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16))
      if (x.length === 8) alfa = String(Math.round(parseInt(x.slice(6), 16) / 2.55) / 100)
    }
    const max = Math.max(...c), min = Math.min(...c), l = (max + min) / 510, croma = max - min
    const matiz = croma && max === c[0] ? (60 * (c[1] - c[2])) / croma : -1
    const satura = croma ? croma / 255 / (1 - Math.abs(2 * l - 1)) : 0
    if (matiz < 8 || matiz > 50 || satura < 0.45) return original
    const tom = l < 0.5 ? mistura(cor, PRETO, 1 - l / 0.5) : mistura(cor, BRANCO, (l - 0.5) / 0.5)
    return `rgb(${tom}${alfa ? ' / ' + alfa : ''})`
  })
}
// Âmbar e amarelo são avisos e estrelas, e a areia do fundo é textura: ficam.
const FICA = /amber|yellow|body::?before/
const originais = new WeakMap()
function recolorirFolhas(hex) {
  const percorrer = (regras) => { for (const r of regras) {
    if (r.cssRules?.length) percorrer(r.cssRules)
    if (!r.style || !r.selectorText || FICA.test(r.selectorText)) continue
    if (!originais.has(r)) originais.set(r, r.style.cssText)
    const novo = recolorir(originais.get(r), hex)
    if (novo !== r.style.cssText) r.style.cssText = novo
  } }
  for (const f of document.styleSheets) { try { percorrer(f.cssRules) } catch { /* folha de outro site (fontes) */ } }
}

export function aplicarTema(hex, raiz = document.documentElement) {
  const t = tonsDaCor(hex)
  for (const [k, v] of Object.entries(t)) {
    if (k === 'DEFAULT') { raiz.style.setProperty('--brand', v); continue }
    raiz.style.setProperty(`--brand-${k}`, v)
    raiz.style.setProperty(`--orange-${k}`, v)
  }
  raiz.style.setProperty('--orange-800', t[700]); raiz.style.setProperty('--orange-900', t[700])
  recolorirFolhas(hex)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', hex)
}

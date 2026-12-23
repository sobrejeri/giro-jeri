// A loja da agência usa AS MESMAS telas do site oficial. O que muda fica todo
// aqui: marca, contato e o que a agência vende. Sem loja aberta (site oficial),
// cada função devolve exatamente o que recebeu.
let aberta = null
export const abrirLoja = (dados) => { aberta = dados }
export const lojaAberta = () => aberta

// ── Marca ───────────────────────────────────────────────
export const nomeDaMarca = (oficial = 'Turiva') => aberta?.nome || oficial
export function logoDaMarca() {
  if (!aberta) return (import.meta.env?.BASE_URL || '/') + 'logo-icon.jpeg'
  if (aberta.foto) return aberta.foto
  // Agência sem logo: a inicial, na cor da loja.
  const inicial = [...(aberta.nome || '')][0]?.toUpperCase().replace(/[<>&"']/g, '') || ''
  return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="#fff"/><text x="48" y="66" font-family="system-ui,sans-serif" font-size="52" font-weight="800" text-anchor="middle" fill="${aberta.cor}">${inicial}</text></svg>`)
}
// Texto do app que cita a Turiva passa a citar a agência ("do Turiva" → "da loja X").
const ARTIGO = { o: 'a loja ', do: 'da loja ', no: 'na loja ', ao: 'à loja ', pelo: 'pela loja ' }
export function trocarMarca(texto) {
  if (!aberta?.nome || typeof texto !== 'string') return texto
  return texto.replace(/(?:\b(o|do|no|ao|pelo) )?\bTuriva\b/gi, (_t, a) => {
    if (!a) return aberta.nome
    const novo = ARTIGO[a.toLowerCase()]
    return (a[0] === a[0].toUpperCase() ? novo[0].toUpperCase() + novo.slice(1) : novo) + aberta.nome
  })
}

// ── O que a agência vende ───────────────────────────────
const naLista = (resposta, fn) => (Array.isArray(resposta) ? fn(resposta)
  : ['tours', 'vehicles', 'data'].reduce((r, k) => (Array.isArray(r?.[k]) ? { ...r, [k]: fn(r[k]) } : r), resposta))

export const vendePasseio = (id) => !aberta?.passeios || aberta.passeios.has(id) || aberta.proprios.some((p) => p.id === id)
// Serviço exclusivo da agência: é ela quem dá o preço, então segue por cotação.
export const passeiosDaLoja = (resposta, limite) => (!aberta ? resposta : naLista(resposta, (l) => {
  const ids = new Set(aberta.proprios.map((p) => p.id))
  return [...aberta.proprios.map((p) => ({ ...p, quote_only: true })), ...l.filter((t) => !ids.has(t.id) && vendePasseio(t.id))].slice(0, limite || undefined)
}))
export const passeioDaLoja = (t) => (aberta?.proprios.some((p) => p.id === t?.id) ? { ...t, quote_only: true } : t)
export const veiculosDaLoja = (resposta) => (!aberta ? resposta : naLista(resposta, (l) => l.filter((v) => !aberta.veiculosFora.has(v.id))))
export const rotasDaLoja = (resposta) => (!aberta ? resposta : naLista(resposta, (l) => l.filter((r) => !aberta.rotasFora.has(r.id))))

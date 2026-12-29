// Localização selecionada: nunca derive uma cidade de título promocional ou de
// um fallback fixo. A cidade escolhida manualmente tem prioridade sobre GPS.
const norm = (s = '') => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
export const nomeDaCidade = (region) => String(region?.name || '').trim()
export const ehJeri = (region) => ['jericoacoara','jeri'].includes(norm(nomeDaCidade(region)))
export const guiaDaCidade = (region) => ehJeri(region) ? 'jericoacoara/' : ['prea','praia do prea'].includes(norm(nomeDaCidade(region))) ? 'prea/' : null
export const nomeCurtoDaCidade = (region, fallback) => ehJeri(region) ? 'Jeri' : nomeDaCidade(region) || fallback

// Texto antigo do admin ("Descubra Jericoacoara") vira o equivalente da
// localização. Textos genéricos personalizados continuam valendo. Templates
// com {{cidade}} funcionam sem exigir migrar a configuração já salva.
export function tituloBannerRegional(titulo, region, { descobrir, fallback }) {
  const nome = nomeDaCidade(region), texto = String(titulo || '').trim()
  if (!nome) return fallback
  if (!texto) return fallback
  if (/^descubra\s+(?:jericoacoara|jeri)[!?.]*$/i.test(texto)) return descobrir
  if (/\{\{\s*(?:cidade|regiao|place)\s*\}\}/i.test(texto))
    return texto.replace(/\{\{\s*(?:cidade|regiao|place)\s*\}\}/gi, () => nome)
  // Evita que um título antigo específico de Jeri pareça pertencer a outra
  // cidade (por exemplo Lauro de Freitas).
  return !ehJeri(region) && /\b(?:jericoacoara|jeri)\b/i.test(texto) ? descobrir : texto
}

export function imagemBannerRegional(region, banner, imagemLocal) {
  if (!nomeDaCidade(region)) return null
  return (ehJeri(region) ? banner : null) || imagemLocal || null
}
const ponto = (lat, lon) => {
  if (lat == null || lon == null || lat === '' || lon === '') return null
  lat = Number(lat); lon = Number(lon)
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180 ? { lat, lon } : null
}
export function centroDaDescoberta(region, coords, manual) {
  if (!region?.id) return null
  const local = ponto(region.center_latitude, region.center_longitude)
  return manual ? local : ponto(coords?.lat,coords?.lon) || local
}
export function consultaMapa(place, region) {
  const endereco = String(place?.address || place?.formatted_address || '').trim()
  const nome = String(place?.name || '').trim(), cidade = nomeDaCidade(region)
  if (endereco) return [nome,endereco,cidade && !norm(endereco).includes(norm(cidade)) ? cidade : null].filter(Boolean).join(', ')
  return [nome,cidade].filter(Boolean).join(', ')
}
export const etiquetaServico = (servico) => servico?.categories?.name || (Array.isArray(servico?.tags) ? servico.tags[0] : null) || null

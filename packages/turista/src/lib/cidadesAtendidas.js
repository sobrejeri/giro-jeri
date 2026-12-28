// Cidades atendidas, organizadas por estado, para o seletor de localização.
// Contas puras: quem busca no servidor e quem desenha ficam de fora daqui.
import { normalizarLugar } from './pontosTuristicos.js'

const UFS = {
  AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal',
  ES: 'Espírito Santo', GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais',
  PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte',
  RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima', SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins',
}
const NOMES = new Map(Object.values(UFS).map((n) => [normalizarLugar(n), n]))

/** "CE", "ce" ou "Ceará" → "Ceará". Vazio quando não é um estado do Brasil. */
export function nomeEstado(v) {
  const s = String(v || '').trim()
  return UFS[s.toUpperCase()] || NOMES.get(normalizarLugar(s)) || ''
}
const estadoDe = (r) => nomeEstado(r?.state) || String(r?.state || '').trim()

/** Primeiro as regiões na ordem do Admin; depois as cidades do litoral, em ordem alfabética. */
const emOrdem = (regioes) => [
  ...regioes.filter((r) => !r.catalog_only),
  ...regioes.filter((r) => r.catalog_only).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
]

/**
 * [{ estado, cidades, semServico }]: primeiro os estados com cidade atendida,
 * depois os que ainda não têm nenhuma, cada grupo em ordem alfabética.
 */
export function porEstado(regioes, vazias = []) {
  const grupos = new Map()
  const guardar = (campo) => (r) => {
    const e = estadoDe(r)
    if (!grupos.has(e)) grupos.set(e, { estado: e, cidades: [], semServico: [] })
    grupos.get(e)[campo].push(r)
  }
  emOrdem(regioes).forEach(guardar('cidades'))
  ;[...vazias].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).forEach(guardar('semServico'))
  return [...grupos.values()]
    .sort((a, b) => !a.cidades.length - !b.cidades.length || !a.estado - !b.estado || a.estado.localeCompare(b.estado, 'pt-BR'))
}

/** O estado que abre marcado: o da cidade atual ou o da primeira região do Admin. */
export const estadoInicial = (regiao, regioes, vazias = []) => {
  const atual = regiao && [...regioes, ...vazias].find((r) => r.id === regiao.id)
  const vale = atual && regioes.some((r) => estadoDe(r) === estadoDe(atual))
  return estadoDe(vale ? atual : emOrdem(regioes)[0])
}

/** O município, quando ajuda a situar ("Praia do Preá" → "Cruz"). */
export const municipioDe = (r) => (r.city && normalizarLugar(r.city) !== normalizarLugar(r.name) ? r.city : '')

/** Busca pelo nome, município ou estado. Quem começa com o texto digitado vem antes. */
export function buscarCidades(regioes, texto) {
  const q = normalizarLugar(texto), termos = q.split(' ').filter(Boolean)
  if (!termos.length) return []
  const nota = (r) => { const n = normalizarLugar(r.name); return n === q ? 0 : n.startsWith(q) ? 1 : termos.every((t) => n.includes(t)) ? 2 : 3 }
  return emOrdem(regioes)
    .filter((r) => { const n = normalizarLugar([r.name, r.city, estadoDe(r)].join(' ')); return termos.every((t) => n.includes(t)) })
    .map((r, i) => [nota(r), i, r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2])
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180, a = Math.sin((lat2 - lat1) * rad / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}
const distancia = (r, lat, lon) => (r.center_latitude == null || r.center_longitude == null ? Infinity
  : haversineKm(lat, lon, Number(r.center_latitude), Number(r.center_longitude)))

/** Sem o município (mapa fora do ar): a região mais próxima, dentro do raio dela. */
export function findRegionForCoords(lat, lon, regions) {
  let best = null, bestDist = Infinity
  for (const r of regions) {
    const d = distancia(r, lat, lon)
    if (d <= (r.radius_km ?? r.service_radius_km ?? 100) && d < bestDist) { bestDist = d; best = r }
  }
  return best
}

// Casa um município com a região cadastrada. Comparação EXATA (não "inclui")
// para não confundir "Jericoacoara" com "Jijoca de Jericoacoara".
// `estado` separa homônimos (Conde na Bahia e na Paraíba; Cascavel no Ceará e
// no Paraná). `lat/lon` escolhem entre regiões do mesmo município: em Cruz há a
// cidade e a Praia do Preá, e vale a mais perto de quem está usando o GPS.
export function findRegionByCity(city, regions, { estado, lat, lon } = {}) {
  const alvo = normalizarLugar(city), uf = nomeEstado(estado)
  if (!alvo) return null
  const iguais = regions.filter((r) => (normalizarLugar(r.city) === alvo || normalizarLugar(r.name) === alvo)
    && (!uf || !estadoDe(r) || estadoDe(r) === uf))
  if (iguais.length > 1 && Number.isFinite(lat) && Number.isFinite(lon)) {
    const [perto] = iguais.map((r) => [distancia(r, lat, lon), r]).sort((a, b) => a[0] - b[0])
    if (perto[0] < Infinity) return perto[1]
  }
  return iguais.find((r) => normalizarLugar(r.city) === alvo) || iguais[0] || null
}

/** "Pousada X - Centro, Jijoca de Jericoacoara - CE, Brasil" → { cidade, estado } */
export function municipioDoEndereco(texto) {
  const partes = String(texto || '').split(',').map((p) => p.trim())
  for (let i = partes.length - 1; i >= 0; i--) {
    const m = partes[i].match(/^(.*\S)\s[-–]\s([A-Z]{2}|[^-–]+)$/)
    if (m && nomeEstado(m[2])) return { cidade: m[1].split(/\s[-–]\s/).pop(), estado: nomeEstado(m[2]) }
    if (i && nomeEstado(partes[i]) && (partes[i].length === 2 || partes[i + 1])) return { cidade: partes[i - 1].split(/\s[-–]\s/).pop(), estado: nomeEstado(partes[i]) }
  }
  return null
}

/** Das sugestões do mapa, só os lugares que ficam em uma cidade atendida. */
export function lugaresAtendidos(sugestoes, regioes) {
  const vistos = new Set(), saida = []
  for (const s of sugestoes || []) {
    const onde = municipioDoEndereco(s.display_name) || (s.city ? { cidade: s.city, estado: nomeEstado(s.secondary_text) } : null)
    const regiao = onde && findRegionByCity(onde.cidade, regioes, { estado: onde.estado, lat: s.lat == null ? NaN : Number(s.lat), lon: s.lon == null ? NaN : Number(s.lon) })
    const chave = regiao && normalizarLugar(s.main_text) + regiao.id
    if (!regiao || vistos.has(chave)) continue
    vistos.add(chave)
    saida.push({ id: s.place_id, nome: s.main_text, regiao })
  }
  return saida.slice(0, 6)
}

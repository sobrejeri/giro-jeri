import { findPlace, placePath } from './guidePlaces.mjs'

export const itineraryLimit = 25
export const itineraryStorage = 'turiva-guia-roteiro-v1'
const isSlug = slug => typeof slug === 'string' && slug.length <= 100 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)

export function restoreItinerary(value) {
  try {
    const stored = JSON.parse(value)
    return Array.isArray(stored) ? [...new Set(stored.filter(isSlug))].slice(0, itineraryLimit) : []
  } catch { return [] }
}

export function reorderStop(stops, slug, step) {
  const index = stops.indexOf(slug)
  const target = index + step
  if (index < 0 || ![-1, 1].includes(step) || target < 0 || target >= stops.length) return stops
  const ordered = [...stops]
  ordered[index] = stops[target]
  ordered[target] = stops[index]
  return ordered
}

export function destinationLink(slug) {
  if (!isSlug(slug)) return null
  return findPlace(slug) ? placePath(slug) : `https://conteudo.turivabrasil.com/destinos/${slug}/`
}

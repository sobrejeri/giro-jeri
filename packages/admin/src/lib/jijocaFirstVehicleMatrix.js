export const JIJOCA_OUTBOUND = '850a3dfe-4e22-4281-b33e-001affa6178f'
const HILUX = 'dfc630a3-7f73-4d8e-bedc-0ec30339afef'
const JARDINEIRA = 'b981fa54-1f11-4d8d-acf1-4d6d6c0a2161'

export function usesFirstVehicleMatrix(route, rules) {
  return route.id === JIJOCA_OUTBOUND && route.is_active === true && !route.quote_only &&
    !rules.some((r) => r.service_id === route.id)
}

function cents(raw) {
  const value = String(raw ?? '').trim().replace(',', '.')
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(value)) return null
  const [whole, fractional = ''] = value.split('.')
  return Number(whole) * 100 + Number(fractional.padEnd(2, '0')) || null
}

export function firstVehicleMatrixBody(route, vehicles, prices) {
  if (vehicles.length !== 2 || !vehicles.some(v => v.id === HILUX) ||
      !vehicles.some(v => v.id === JARDINEIRA)) {
    throw new Error('Os veículos desta rota mudaram. Confira o catálogo antes de cadastrar a tabela.')
  }
  const hilux = cents(prices[HILUX])
  const jardineira = cents(prices[JARDINEIRA])
  if (!hilux || !jardineira || !route.updated_at) {
    throw new Error('Preencha as duas tarifas com valores maiores que zero e até duas casas decimais.')
  }
  return { expected_updated_at: route.updated_at, hilux_cents: hilux, jardineira_cents: jardineira }
}

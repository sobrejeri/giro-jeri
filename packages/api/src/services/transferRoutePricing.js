// Fonte única do preço de um translado: rota × veículo × quantidade.
// Se houver matriz ativa para a rota, SOMENTE veículos com preço nela podem
// ser vendidos. Rotas antigas sem matriz mantêm o default_price até o admin
// cadastrar os preços individuais (nunca herdar preço de outra rota).
import { precosProprios } from './precosAgencia.js'

const centavos = (n) => Math.round(Number(n) * 100) / 100

export function mapaDePrecosDaRota(regras = [], regionId = null) {
  const porVeiculo = new Map()
  for (const r of regras) {
    if (r.is_active === false || !r.vehicle_id) continue
    const preco = Number(r.base_price)
    if (!Number.isFinite(preco) || preco <= 0) continue
    const rank = regionId && r.region_id === regionId ? 0 : r.region_id == null ? 1 : 2
    const anterior = porVeiculo.get(r.vehicle_id)
    if (!anterior || rank < anterior.rank) {
      porVeiculo.set(r.vehicle_id, { price: preco, rank })
    }
  }
  return new Map([...porVeiculo].map(([id, x]) => [id, x.price]))
}

// `agencia`: a dona da loja em que a compra acontece. O valor que ela definiu para o
// veículo nesta rota vale no lugar do preço da Turiva; na rota sob cotação, só ele vale.
// No site oficial, MERCADO: o menor valor entre as agências.
export async function calcularSubtotalVeiculosTransfer(db, { routeId, regionId = null, vehicles, agencia = null }) {
  if (!Array.isArray(vehicles) || vehicles.length === 0) {
    throw { status: 400, message: 'Selecione pelo menos um veículo para o translado.' }
  }
  const ids = new Set()
  const selecionados = vehicles.map((v) => {
    const id = v.vehicleId || v.vehicle_id
    const quantity = Number(v.quantity ?? v.qty)
    if (!id || ids.has(id) || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      throw { status: 400, message: 'Veículos ou quantidades inválidos para o translado.' }
    }
    ids.add(id)
    return { id, quantity }
  })
  const { data: route, error: eRoute } = await db.from('transfer_routes')
    .select('*, transfers ( modal )').eq('id', routeId).maybeSingle()
  if (eRoute) throw eRoute
  if (!route || route.is_active === false) {
    throw { status: 404, message: 'Rota de translado não encontrada ou inativa.' }
  }
  const [{ data: rules, error: eRules }, { data: activeVehicles, error: eVehicles }] = await Promise.all([
    db.from('vehicle_pricing_rules')
      .select('vehicle_id, base_price, region_id, is_active')
      .eq('service_type', 'transfer').eq('service_id', routeId).eq('is_active', true),
    db.from('vehicles')
      .select('id, name, modal, seat_capacity, is_active, is_transfer_allowed, is_transport, requires_opt_in')
      .in('id', [...ids]),
  ])
  if (eRules) throw eRules
  if (eVehicles) throw eVehicles
  const cotada = !!agencia && route.quote_only === true && !route.owner_operator_id
  const precos = mapaDePrecosDaRota(cotada ? [] : rules || [], regionId)
  const meus = (await precosProprios(agencia, 'transfer', [routeId], db, regionId)).get(routeId)
  const temMatriz = cotada || (rules || []).length > 0
  const catalogo = new Map((activeVehicles || []).map((v) => [v.id, v]))
  const modalidade = route.transfers?.modal || null
  let subtotal = 0
  const details = []

  for (const { id, quantity } of selecionados) {
    const v = catalogo.get(id)
    if (!v || v.is_active !== true || v.is_transfer_allowed !== true || v.is_transport === false
      || (modalidade && v.modal && modalidade !== v.modal)) {
      throw { status: 400, message: 'Veículo indisponível para esta rota.' }
    }
    const meu = meus?.get(id)
    if (meu?.ativo === false) throw { status: 400, message: 'Veículo indisponível para esta rota.' }
    if (!meu && temMatriz && !precos.has(id)) {
      throw { status: 400, message: 'Este veículo não possui preço cadastrado para a rota escolhida.' }
    }
    if (!meu && !temMatriz && v.requires_opt_in === true && modalidade !== 'aereo') {
      throw { status: 400, message: 'Este veículo exige uma regra de preço própria para a rota.' }
    }
    const unitPrice = meu ? meu.preco : temMatriz ? precos.get(id) : Number(route.default_price)
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
      throw { status: 400, message: 'Preço deste veículo não configurado para a rota.' }
    }
    const lineTotal = centavos(unitPrice * quantity)
    subtotal += lineTotal
    details.push({ vehicleId: id, vehicleName: v.name, vehicleCapacity: Number(v.seat_capacity) || 0, quantity, unitPrice, totalPrice: lineTotal })
  }
  return {
    route, subtotal: centavos(subtotal), details,
    priceMode: temMatriz ? 'per_vehicle_route' : 'legacy_route_default',
  }
}

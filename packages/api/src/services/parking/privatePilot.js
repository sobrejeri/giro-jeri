// Read-only preflight for a single private parking pilot. This deliberately
// grants neither access to production checkout nor permission to move money.
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const notFound = (res) => res.status(404).json({ error: 'Piloto indisponível.' })

function identify(user, lotId, env) {
  if (env.TURIVA_PARKING_PRIVATE_PILOT !== 'true') return null
  const { TURIVA_PILOT_LOT_ID: lot, TURIVA_PILOT_BUYER_ID: buyer,
    TURIVA_PILOT_OPERATOR_ID: operator } = env
  if (![lot, buyer, operator].every(s => uuid.test(s || '')) || new Set([lot, buyer, operator]).size !== 3) return null
  if (lotId !== lot || user?.is_active !== true) return null
  if (!(user.id === buyer && user.user_type === 'tourist') &&
      !(user.id === operator && user.user_type === 'operator')) return null
  return { lot, operator }
}

export function createPrivateParkingPreview({ db, quote, env = process.env, now = Date.now }) {
  return async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    const config = identify(req.user, req.params.id, env)
    if (!config) return notFound(res)
    try {
      const { data: lot, error } = await db.from('parking_lots')
        .select('id,name,is_active,capacity,owner_user_id').eq('id', config.lot).maybeSingle()
      if (error) throw error
      if (!lot || lot.is_active !== false || Number(lot.capacity) !== 0 ||
          lot.name !== '[TESTE DOT] Unidade B' || lot.owner_user_id !== config.operator) return notFound(res)

      const startMs = now() + 60 * 60 * 1000
      const fare = await quote({ lotId: config.lot, vehicleType: 'carro', startMs, endMs: startMs + 24 * 60 * 60 * 1000 })
      if (fare?.diarias !== 1 || fare.totalCents !== 100 || fare.surcharge !== 0 ||
          fare.policy_snapshot?.unit !== 'daily' || fare.policy_snapshot.hours_per_unit !== 24) {
        return res.status(409).json({ error: 'Preço do piloto não confere; não pague.' })
      }
      return res.json({
        pilot: true,
        vehicle: 'carro',
        units: 1,
        amount_cents: 100,
        currency: 'BRL',
        checkout_ready: false,
      })
    } catch (err) {
      if (err?.status === 422) return res.status(409).json({ error: 'Tarifa do piloto indisponível; não pague.' })
      next(err)
    }
  }
}

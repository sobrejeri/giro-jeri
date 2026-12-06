// Only the isolated service uses this probe. Read headers, never rows or gateway state.
const probes = [
  ['users', 'id'],
  ['parking_lots', 'id'],
  ['parking_reservations', 'id,request_key,completed_at'],
  ['parking_tariffs', 'id,capacity'],
  ['parking_payments', 'id'],
  ['parking_stays', 'id,withdrawal_pin_hash'],
]

export function createParkingSandboxReadiness(db, { ttlMs = 15_000, timeoutMs = 2500, now = Date.now } = {}) {
  let latest, until = 0, pending

  async function check() {
    const controller = new AbortController()
    let timer
    try {
      const timeout = new Promise(resolve => {
        timer = setTimeout(() => {
          controller.abort()
          resolve(false)
        }, timeoutMs)
      })
      const request = Promise.all(probes.map(async ([table, cols]) => {
        const response = await db.from(table).select(cols, { head: true })
          .limit(0).abortSignal(controller.signal)
        return response.error === null
      })).then(results => results.every(Boolean), () => false)
      return await Promise.race([request, timeout])
    } finally {
      clearTimeout(timer)
    }
  }

  return async function parkingSandboxHealth(_req, res) {
    if (!pending && now() >= until) {
      pending = check().then(ok => {
        latest = ok
        until = now() + ttlMs
      }).finally(() => { pending = undefined })
    }
    if (pending) await pending
    return res.set('Cache-Control', 'no-store').status(latest ? 200 : 503).json({
      status: latest ? 'ok' : 'not_ready',
      environment: 'parking-sandbox',
    })
  }
}

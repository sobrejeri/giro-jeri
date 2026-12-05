// Read-only Mercado Pago preflight. Uses the exact platform token used by
// Pix; does not inspect OAuth credentials belonging to other operators.
const provider = 'https://api.mercadopago.com'
const collectorId = (x) => (
  (typeof x === 'string' && /^[1-9][0-9]{2,19}$/.test(x)) ||
  (typeof x === 'number' && Number.isSafeInteger(x) && x >= 100)
) ? String(x) : null

export async function checkPilotPixReceiver({ token, expectedCollector, fetchFn = fetch }) {
  const expected = collectorId(expectedCollector)
  if (!expected || typeof token !== 'string' || !token.startsWith('APP_USR-')) {
    return { verified: false, reason: 'not_configured' }
  }
  const get = async (path) => {
    const r = await fetchFn(provider + path, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(3500),
      headers: { authorization: 'Bearer ' + token, accept: 'application/json' },
    })
    if (!r.ok) throw Error('provider_unavailable')
    return r.json()
  }

  try {
    const account = await get('/users/me')
    if (collectorId(account?.id) !== expected || account?.site_id !== 'MLB' ||
        account?.user_type === 'test_user' || account?.tags?.includes('test_user')) {
      return { verified: false, reason: 'unexpected_account' }
    }
    const methods = await get('/v1/payment_methods')
    if (!Array.isArray(methods) || !methods.some(m => m?.id === 'pix' && m?.status === 'active')) {
      return { verified: false, reason: 'pix_not_active' }
    }
    return { verified: true }
  } catch {
    // Don't return any account fields, token, HTTP body, or error details.
    return { verified: false, reason: 'provider_unavailable' }
  }
}

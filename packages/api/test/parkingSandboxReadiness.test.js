import assert from 'node:assert/strict'
import test from 'node:test'
import { createParkingSandboxReadiness } from '../src/lib/parkingSandboxReadiness.js'

function response() {
  const r = {
    set(name, value) { r.header = [name, value]; return r },
    status(code) { r.code = code; return r },
    json(body) { r.body = body; return r },
  }
  return r
}

test('parking sandbox reports only read-only schema readiness and coalesces overlapping calls', async () => {
  let count = 0, now = 10, missing = false
  const db = {
    from(table) {
      count++
      return {
        select(columns, options) {
          assert.deepEqual(options, { head: true })
          if (table === 'parking_reservations') assert.match(columns, /\brequest_key\b/)
          return {
            limit(value) {
              assert.equal(value, 0)
              return {
                async abortSignal(signal) {
                  assert.equal(signal.aborted, false)
                  return { error: missing && table === 'parking_reservations' ? { message: 'private' } : null }
                },
              }
            },
          }
        },
      }
    },
  }
  const health = createParkingSandboxReadiness(db, { now: () => now, ttlMs: 10 })
  const [a, b] = await Promise.all([health(null, response()), health(null, response())])
  assert.equal(count, 6)
  assert.equal(a.code, 200)
  assert.deepEqual(a.body, { status: 'ok', environment: 'parking-sandbox' })
  assert.deepEqual(a.header, ['Cache-Control', 'no-store'])
  assert.equal(b.code, 200)
  missing = true
  assert.equal((await health(null, response())).code, 200)
  assert.equal(count, 6)
  now = 20
  const next = await health(null, response())
  assert.equal(count, 12)
  assert.equal(next.code, 503)
  assert.deepEqual(next.body, { status: 'not_ready', environment: 'parking-sandbox' })
})

test('parking sandbox reports unavailable if the database stalls', async () => {
  const signals = []
  const db = { from: () => ({ select: () => ({ limit: () => ({
    abortSignal(signal) { signals.push(signal); return new Promise(() => {}) },
  }) }) }) }
  const health = createParkingSandboxReadiness(db, { timeoutMs: 15 })
  assert.equal((await health(null, response())).code, 503)
  assert.equal(signals.length, 6)
  assert.ok(signals.every(signal => signal.aborted))
})

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import express from 'express'
import rateLimit from 'express-rate-limit'
import { chaveDeUso } from '../src/lib/limiteDeUso.js'

const req = (authorization, ip = '10.0.0.1') => ({ headers: { authorization }, ip })

test('cada sessão tem a sua conta; sem login vale o endereço', () => {
  const ana = chaveDeUso(req('Bearer token-ana')), beto = chaveDeUso(req('Bearer token-beto'))
  assert.notEqual(ana, beto)
  assert.equal(chaveDeUso(req('Bearer token-ana', '10.0.0.9')), ana, 'a mesma sessão conta junto em qualquer rede')
  assert.doesNotMatch(ana, /token-ana/, 'o token não fica guardado')
  for (const a of [undefined, '', 'Bearer ', 'Basic abc']) assert.equal(chaveDeUso(req(a)), '10.0.0.1')
})

test('equipe no mesmo Wi-Fi: quem esgota a cota não trava o colega, e o teto do endereço continua', async () => {
  const app = express()
  app.use(rateLimit({ windowMs: 60_000, max: 9 }), rateLimit({ windowMs: 60_000, max: 3, keyGenerator: chaveDeUso }), (_req, res) => res.json({ ok: true }))
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r))
  const vai = async (quem) => (await fetch(`http://127.0.0.1:${srv.address().port}/`, { headers: quem ? { authorization: 'Bearer ' + quem } : {} })).status
  try {
    const ana = []; for (let i = 0; i < 4; i++) ana.push(await vai('ana'))
    assert.deepEqual(ana, [200, 200, 200, 429])
    assert.equal(await vai('beto'), 200, 'o colega continua')
    assert.equal(await vai(null), 200, 'o cliente do site também')
    const outros = []; for (let i = 0; i < 4; i++) outros.push(await vai('sessao-inventada-' + i))
    assert.deepEqual(outros, [200, 200, 200, 429], 'trocar de token não passa do teto do endereço')
  } finally { srv.close() }
})

test('a API usa os dois limites, e os de login seguem por endereço', () => {
  const idx = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')
  assert.match(idx, /app\.use\('\/api\/', limiteGeral\(10000\), limiteGeral\(2000, chaveDeUso\)\)/)
  assert.match(idx, /const authLimiter = rateLimit\(\{\s+windowMs: 15 \* 60 \* 1000,\s+max:\s+50,/)
})

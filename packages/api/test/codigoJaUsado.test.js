import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'

// Banco de mentira: só responde qual foi o último código pedido.
let ultimo = null
const banco = http.createServer((_req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(ultimo ? [ultimo] : [])) })
await new Promise((r) => banco.listen(0, '127.0.0.1', r))
process.env.SUPABASE_URL = `http://127.0.0.1:${banco.address().port}`
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'
const { requestOtp } = await import('../src/services/otp.js')
test.after(() => banco.close())
const pede = () => requestOtp({ userId: 'u1', channel: 'whatsapp', destination: '+5588999990002' }).then(() => null, (e) => e)
const haSegundos = (n) => new Date(Date.now() - n * 1000).toISOString()

test('pediu há pouco e ainda não usou: o código que chegou vale', async () => {
  ultimo = { created_at: haSegundos(20), resend_count: 0, consumed_at: null }
  const e = await pede()
  assert.equal(e.status, 429); assert.equal(e.usado, false); assert.match(e.message, /Aguarde antes/)
})

test('pediu há pouco e já entrou com ele: avisa quanto falta, sem dizer que enviou', async () => {
  ultimo = { created_at: haSegundos(20), resend_count: 0, consumed_at: haSegundos(5) }
  const e = await pede()
  assert.equal(e.status, 429); assert.equal(e.usado, true); assert.match(e.message, /^Você acabou de usar um código\. Peça outro em (39|40) segundos\.$/)
  const rota = fs.readFileSync(new URL('../src/routes/whatsappLogin.js', import.meta.url), 'utf8')
  assert.match(rota, /e\.retry_after <= 60 && !e\.usado \? \{ login_token, destination/, 'a tela do código só abre se houver código a digitar')
})

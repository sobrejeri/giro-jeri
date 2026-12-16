import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
for (const file of ['transfers.js','tourQuotes.js']) {
  test(file + ': somente Admin registra proposta manual sem nova notificação', () => {
    const src = readFileSync(new URL('../src/routes/' + file, import.meta.url), 'utf8')
    const a = src.indexOf("router.patch('" + (file === 'transfers.js' ? '/quotes' : '') + "/:id/quote'")
    assert.notEqual(a,-1)
    const rota = src.slice(a, src.indexOf('// ── POST ', a))
    const auth = rota.indexOf("if (propostaManual && req.user.user_type !== 'admin')")
    assert.ok(auth > 0 && auth < rota.indexOf('.update('))
    assert.match(rota, /req\.body\.entrega_whatsapp_manual === true/)
    assert.match(rota, /if \(propostaManual[\s\S]*?res\.status\(403\)/)
    assert.match(rota, /if \(!propostaManual\) \{[\s\S]*?notifyUser\([\s\S]*?notifyClient(?:Tour)?QuoteReady\([\s\S]*?\n    \}\n\n    res\.json\(data\)/)
    assert.match(rota, /status:\s*'quoted'/)
    assert.doesNotMatch(rota, /from\('(?:payments|bookings)'\)|status_commercial|payment_status/)
  })
}
test('copiar a proposta não confirma a cotação nem abre o WhatsApp', () => {
  const src = readFileSync(new URL('../../operador/src/pages/Reservas.jsx', import.meta.url),'utf8')
  const cmd = src.slice(src.indexOf('async function copiarPropostaWhatsApp'),src.indexOf('async function handleAccept'))
  assert.match(cmd, /navigator\.clipboard\.writeText\(mensagem\)/)
  assert.doesNotMatch(cmd,/mutate|window\.open|api\./)
  assert.match(src,/entrega_whatsapp_manual: true/)
  assert.match(src,/manual: isElevated && propostaManual/)
})

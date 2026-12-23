import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { restaurarLinkDireto } from '../../turista/src/lib/linkDireto.js'

const ler = p => fs.readFileSync(new URL('../../turista/' + p, import.meta.url), 'utf8')
function janela(salvo) {
  const foi = [], guarda = new Map(salvo ? [['spa_redirect', salvo]] : [])
  return { foi, guarda, sessionStorage: { getItem: k => guarda.get(k) ?? null, removeItem: k => guarda.delete(k) }, history: { replaceState: (_a, _b, u) => foi.push(u) } }
}

test('link direto volta ao endereço pedido, uma vez só', () => {
  for (const u of ['/loja/agencia.exemplo', '/minhas-reservas/1a-2b?x=1#y', '/a/codigo']) {
    const j = janela(u); restaurarLinkDireto(j); restaurarLinkDireto(j)
    assert.deepEqual(j.foi, [u]); assert.equal(j.guarda.size, 0)
  }
})

test('link direto nunca leva para fora do site', () => {
  for (const u of ['//evil.com', '/\\evil.com', 'https://evil.com', '/']) { const j = janela(u); restaurarLinkDireto(j); assert.deepEqual(j.foi, []) }
  assert.doesNotThrow(() => restaurarLinkDireto({ get sessionStorage() { throw new Error('bloqueado') } }))
})

test('o endereço volta ANTES do roteador; o 404 não vira a cópia offline', () => {
  const m = ler('src/main.jsx')
  assert.ok(m.indexOf('\nrestaurarLinkDireto()') > 0 && m.indexOf('\nrestaurarLinkDireto()') < m.indexOf('ReactDOM.createRoot'))
  assert.doesNotMatch(ler('src/App.jsx'), /spa_redirect/)
  assert.match(ler('public/sw.js'), /if \(res\.ok\) \{\s+const copy = res\.clone\(\)/)
})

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

test('a barra no fim do endereço sai antes de a tela abrir (sem perder busca nem a raiz da loja)', async () => {
  const { tirarBarraDoFim } = await import('../../turista/src/lib/linkDireto.js')
  const foi = (pathname, search = '', hash = '') => { let novo = null; tirarBarraDoFim({ location: { pathname, search, hash }, history: { state: null, replaceState: (_s, _t, u) => { novo = u } } }); return novo }
  assert.equal(foi('/passeios/'), '/passeios')
  assert.equal(foi('/passeios/', '?passeio=1', '#x'), '/passeios?passeio=1#x')
  assert.equal(foi('/loja/agencia.exemplo/transfers/'), '/loja/agencia.exemplo/transfers')
  for (const u of ['/', '/passeios', '/loja/agencia.exemplo', '/loja/agencia.exemplo/']) assert.equal(foi(u), null, u)
  const m = ler('src/main.jsx')
  assert.ok(m.indexOf('\ntirarBarraDoFim()') > m.indexOf('\nrestaurarLinkDireto()'))
})

test('visitar a loja de uma agência não deixa a marca dela no site oficial', async () => {
  const guardado = new Map([['turiva_partner_v1', JSON.stringify({ slug: 'agencia-x', name: 'X', ts: Date.now() })]])
  globalThis.localStorage = { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => guardado.set(k, v), removeItem: (k) => guardado.delete(k) }
  try {
    const { getPartner, setPartner } = await import('../../turista/src/lib/partner.js')
    const { abrirLoja } = await import('../../turista/src/lib/lojaAberta.js')
    assert.equal(getPartner(), null, 'a marca que ficou da versão anterior some sozinha')
    abrirLoja({ parceiro: { slug: 'agencia-x' } }); assert.equal(getPartner().slug, 'agencia-x', 'dentro da loja a venda é dela')
    abrirLoja(null); assert.equal(getPartner(), null, 'no site oficial, não')
    setPartner({ slug: 'link', name: 'Link' }); assert.equal(getPartner().slug, 'link', 'o link /c/ continua valendo')
  } finally { delete globalThis.localStorage }
  assert.doesNotMatch(ler('src/loja/LojaContext.jsx'), /setPartner/)
})

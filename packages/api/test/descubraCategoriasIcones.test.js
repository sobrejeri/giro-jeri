// Descubra no celular: lupa no topo e categorias em ícones (19/12/2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const feed = readFileSync(new URL('../../turista/src/pages/Feed.jsx', import.meta.url), 'utf8')

const dv = readFileSync(new URL('../../turista/src/pages/DiscoverVillage.jsx', import.meta.url), 'utf8')

test('celular: lupa no topo abre a busca, que tem Cancelar', () => {
  assert.match(dv, /window\.dispatchEvent\(new Event\('turiva:busca-descubra'\)\)/)
  assert.match(feed, /addEventListener\('turiva:busca-descubra'/)
  assert.match(feed, /\{!desktop && <button type="button" onClick=\{\(\) => \{ setSearchQuery\(''\); setSearchFocus\(false\); setBuscaAberta\(false\) \}\}/)
})

test('celular: categorias em ícones coloridos com o nome embaixo', () => {
  assert.match(feed, /const COR_CATEGORIA = \{/)
  assert.match(feed, /role="tablist" aria-label="Categorias"/)
  assert.match(feed, /h-\[52px\] w-\[52px\]/)
})

test('PC continua com as pastilhas de sempre', () => {
  assert.match(feed, /\{desktop \? \(\n\s*<div className="t2026-feed-chips mt-3">/)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const ler = (p) => readFileSync(new URL(`../../turista/src/${p}`, import.meta.url), 'utf8')

test('Descubra mostra o local escolhido na Lojinha, não um nome fixo', () => {
  assert.match(ler('pages/DiscoverVillage.jsx'), /t\('feedPg\.happening',\{region:cidade\|\|t\('homePg\.genericPlace'\)\}\)/)
  assert.match(ler('pages/DiscoverVillage.jsx'), /cidade=nomeDaCidade\(region\)/)
  assert.doesNotMatch(ler('pages/DiscoverVillage.jsx'), /em Jeri e região/)
  assert.equal(ler('pages/Feed.jsx').match(/t\('feedPg\.subtitle', \{ region: cidade \|\| t\('homePg\.genericPlace'\)/g).length, 2)
  for (const l of ['pt', 'en', 'es']) {
    const { feedPg } = JSON.parse(ler(`i18n/locales/${l}.json`))
    assert.ok(feedPg.happening.includes('{{region}}') && feedPg.subtitle.includes('{{region}}'), l)
  }
})

test('"Os favoritos de…" na Lojinha segue o mesmo local de "Saindo de"', () => {
  assert.match(ler('pages/Tours.jsx'), /t\('toursPg\.favorites\.title', \{ region: nomeRegiao \}\)/)
  for (const l of ['pt', 'en', 'es']) assert.match(JSON.parse(ler(`i18n/locales/${l}.json`)).toursPg.favorites.title, /\{\{region\}\}/)
})

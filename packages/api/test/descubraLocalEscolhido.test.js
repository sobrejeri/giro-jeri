import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const ler = (p) => readFileSync(new URL(`../../turista/src/${p}`, import.meta.url), 'utf8')

test('Descubra mostra o local escolhido na Lojinha, não um nome fixo', () => {
  assert.match(ler('pages/DiscoverVillage.jsx'), /t\('feedPg\.happening',\{region:region\?\.name\|\|'Jericoacoara'\}\)/)
  assert.doesNotMatch(ler('pages/DiscoverVillage.jsx'), /em Jeri e região/)
  assert.equal(ler('pages/Feed.jsx').match(/t\('feedPg\.subtitle', \{ region: region\?\.name/g).length, 2)
  for (const l of ['pt', 'en', 'es']) {
    const { feedPg } = JSON.parse(ler(`i18n/locales/${l}.json`))
    assert.ok(feedPg.happening.includes('{{region}}') && feedPg.subtitle.includes('{{region}}'), l)
  }
})

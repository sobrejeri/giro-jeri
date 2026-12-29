// Descubra (feed) no visual novo da Lojinha, só no celular (aprovado pelo dono
// em 12/11/2026). As regras mobile continuam isoladas; o PC tem escopo próprio.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const feed = ler('../../turista/src/pages/Feed.jsx')
const css = ler('../../turista/src/pages/ToursVisual2026.css')

test('a Descubra usa o escopo do visual novo e importa o CSS dele', () => {
  assert.match(feed, /className="min-h-full pb-4 lg:pb-10 bg-white turiva-tours-visual2026 t2026-feed turiva-feed-desktop"/)
  assert.match(feed, /\} from 'lucide-react'\nimport '\.\/ToursVisual2026\.css'/, 'import fora de qualquer import { … } de várias linhas')
})

test('cabeçalho somente no desktop, stories sem sobreposição no celular, busca nos filtros e posts no padrão', () => {
  // O layout aprovado no commit c1fdb56 removeu a faixa laranja do celular.
  assert.match(feed, /\{desktop && <header className="t2026-feed-header /)
  assert.ok(feed.includes("<LiveStoriesRow className={`t2026-stories lg:max-w-2xl lg:mx-auto ${desktop ? '': '!mt-2'}`} />"))
  assert.match(feed, /<div className="t2026-feed-chips /)
  const filters = feed.slice(feed.indexOf('<div className="t2026-feed-chips '), feed.indexOf('<main className="t2026-feed-main '))
  assert.match(filters, /\{!desktop && <button type="button"/)
  assert.match(filters, /aria-expanded=\{buscaAberta\}/)
  assert.match(feed, /<main className="t2026-feed-main /)
  assert.match(css, /\.t2026-feed-chips button\.bg-brand \{[^}]*border-color: #ff6a00;/, 'ativa com contorno, como na Lojinha')
  assert.match(css, /\.t2026-feed-main article \{[^}]*border-radius: 22px;/)
})

test('as regras originais permanecem isoladas no celular', () => {
  const inicioMedia = css.indexOf('@media (max-width: 1023px)')
  assert.notEqual(inicioMedia, -1)
  for (const c of ['.t2026-feed-header', '.t2026-stories', '.t2026-feed-chips', '.t2026-feed-main']) {
    assert.ok(css.indexOf(c) > inicioMedia, `${c} dentro do @media de celular`)
  }
})

test('desktop: grade editorial independente e mídia sem corte', () => {
  const desktop = ler('../../turista/src/index.css')
  const start = desktop.indexOf('/* Descubra a Vila — catálogo editorial para PC.')
  assert.ok(start >= 0)
  const scoped = desktop.slice(start)
  assert.match(scoped, /@media \(min-width: 1024px\) \{\s*\.turiva-feed-desktop/)
  assert.match(scoped, /\.turiva-feed-desktop \.turiva-feed-post-grid \{[^}]*grid-template-columns: repeat\(2,minmax\(0,1fr\)\)/)
  assert.match(scoped, /\.turiva-feed-desktop \.turiva-feed-media \{[^}]*max-height: 350px/)
  assert.match(scoped, /\.turiva-feed-desktop \.turiva-feed-media video \{ object-fit: contain; \}/)
  assert.match(feed, /object-contain" draggable=\{false\}/)
  assert.match(feed, /turiva-feed-post-grid">\{events\.map\(renderPost\)\}/)
  assert.match(feed, /turiva-feed-post-grid">\{promos\.map\(renderPost\)\}/)
  assert.match(feed, /postEls\.slice\(i, i \+ CHUNK\)/)
})


test('desktop premium: banner, navegação direta e publicação compacta com detalhe integral', () => {
  const desktop = ler('../../turista/src/index.css')
  const start = desktop.indexOf('/* Descubra a Vila — conceito premium aprovado')
  assert.ok(start >= 0)
  const scoped = desktop.slice(start)
  assert.match(scoped, /@media \(min-width: 1024px\)/)
  assert.match(scoped, /\.turiva-premium-post-inner \{[^}]*grid-template-columns:/)
  assert.match(scoped, /\.turiva-premium-thumb \{[^}]*height: 112px/)
  assert.match(feed, /compactDesktop=\{desktop\}/)
  assert.match(feed, /home_banner_image_url/)
  assert.match(feed, /<Link to=\{guiaLocal \? '\/eventos\/\?aba=guia' : '\/passeios'\}>Planejar minha viagem/)
  assert.match(feed, /t\('feedPg\.tripStartsHere',\{place:cidade\}\)/)
  assert.match(feed, /aria-label="Mais categorias"/)
  assert.match(feed, /<dialog ref=\{detailRef\}/)
  assert.match(feed, /detailRef\.current\.showModal\(\)/)
  assert.match(feed, /controls autoPlay playsInline/)
  assert.match(scoped, /\.turiva-premium-full-media \{[^}]*object-fit: contain/)
})

// Página inicial no PC (12/11/2026): menu que estourava a tela em 1024px,
// "Sobre nós" 2px abaixo dos outros itens, região cortada e repetida, título
// ilegível sobre o banner, cartão sozinho em "Serviços em destaque" e a barra
// "Instale o app" desalinhada (e escondida sob o menu ao rolar). O celular não
// muda (conferido pixel a pixel).

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const menu = ler('../../turista/src/components/layout/TopNav.jsx')
const layout = ler('../../turista/src/components/layout/Layout.jsx')
const barra = ler('../../turista/src/components/InstallBar.jsx')
const inicio = ler('../../turista/src/pages/HomeDesktop.jsx')
const locais = Object.fromEntries(['pt', 'en', 'es'].map((l) => [l, JSON.parse(ler(`../../turista/src/i18n/locales/${l}.json`))]))

const css = ler('../../turista/src/index.css')

test('menu PC: lateral recolhível, itens acessíveis e layout isolado do celular', () => {
  assert.match(menu, /hidden lg:block sticky top-0/)
  assert.match(menu, /<aside className="turiva-sidebar"/)
  assert.match(menu, /aria-expanded=\{!collapsed\}/)
  assert.match(menu, /onClick=\{onToggle\}/)
  assert.match(menu, /aria-label=\{label\}/)
  assert.match(menu, /aria-label=\{t\('nav\.logout'\)\}/)
  assert.match(layout, /data-sidebar-collapsed=\{sidebarCollapsed\}/)
  assert.match(layout, /<BottomNav \/>/)
  assert.match(css, /@media \(min-width: 1024px\) \{\s*\.turiva-desktop-shell/)
  assert.match(css, /--turiva-sidebar-width: 232px/)
  assert.match(css, /--turiva-sidebar-width: 72px/)
  assert.match(css, /padding-left: var\(--turiva-sidebar-width\)/)
  assert.match(css, /\.turiva-side-link \{[^}]*white-space:nowrap/)
})

test('"Sobre nós" mantém a mesma caixa dos itens e navega à âncora da home', () => {
  assert.match(menu, /<a href=\{linkInterno\('#sobre'\)\} onClick=\{irParaSobre\} className="turiva-side-link"/)
  assert.match(menu, /navigate\('\/#sobre'\)/)
  assert.match(menu, /rolarAteAncora\('sobre'\)/)
})

test('região: nome com truncamento seguro e sem a faixa repetida na home', () => {
  assert.match(menu, /max-w-\[100px\] xl:max-w-\[200px\] truncate/)
  assert.match(menu, /title=\{region\?\.name \|\| undefined\}/)
  assert.match(layout, /const mostraRegiao = pathname\.startsWith\('\/passeios'\) \|\| pathname\.startsWith\('\/transfers'\)/)
  assert.doesNotMatch(inicio, /<MapPin size=\{13\} \/> \{placeName\}/)
  // Barra de busca: o "Saindo de" corta com reticências em vez de estourar.
  assert.match(inicio, /truncate">\{region\?\.name \|\| t\('homePg\.selectRegion'\)\}/)
})

test('título legível sobre qualquer banner: foto escurecida à esquerda e embaixo, texto branco', () => {
  assert.match(inicio, /bg-gradient-to-r from-black\/70 via-black\/35 to-black\/0/)
  assert.match(inicio, /bg-gradient-to-t from-black\/55 via-transparent to-black\/20/)
  assert.match(inicio, /font-giro text-white font-extrabold/)
  assert.doesNotMatch(inicio, /from-white\/90 via-white\/55 to-white\/10/, 'sem o véu antigo (55% bem onde fica o título)')
})

test('"Serviços em destaque" fecha a fileira com o convite ao catálogo', () => {
  // O convite cresce (flex) até a ponta da fileira, com qualquer número de cartões.
  const css = fs.readFileSync(new URL('../../turista/src/index.css', import.meta.url), 'utf8')
  assert.match(css, /\.vitrine-grade > \.vitrine-convite \{ flex-grow: 1; \}/)
  assert.match(inicio, /<div className="vitrine-grade">[\s\S]*className="vitrine-convite /)
  assert.match(inicio, /t\('homePg\.moreToursTitle', \{ place: placeShort \}\)/)
  for (const l of ['pt', 'en', 'es']) {
    assert.ok(locais[l].homePg.moreToursTitle.includes('{{place}}'), `${l}: moreToursTitle`)
    assert.ok(locais[l].homePg.moreToursText, `${l}: moreToursText`)
  }
})

test('barra "Instale o app": no PC alinha com a página e não fica sob o menu', () => {
  assert.match(barra, /<div className="sticky top-0 z-40 bg-brand text-white lg:static">/)
  assert.match(barra, /<div className="px-4 py-2 flex items-center gap-2 lg:max-w-\[1520px\] lg:mx-auto lg:px-10 xl:px-16">/)
})

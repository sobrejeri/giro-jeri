// Idioma no cabeçalho laranja da Lojinha (Passeios, Translados, Vagas), só no
// celular: bandeira + sigla (🇧🇷 PT · 🇺🇸 EN · 🇪🇸 ES) logo abaixo da lupa, do
// sino e do carrinho, cada pastilha debaixo de um botão. Pedido do dono em
// 12/11/2026. Junto, as abas e o "Saindo de" passaram a seguir o idioma.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const seletor = ler('../../turista/src/components/HeaderLanguagePicker.jsx')
const css = ler('../../turista/src/pages/ToursVisual2026.css')
const paginas = {
  Tours: ler('../../turista/src/pages/Tours.jsx'),
  Transfers: ler('../../turista/src/pages/Transfers.jsx'),
  Estacionamento: ler('../../turista/src/pages/Estacionamento.jsx'),
}
const abasDaLojinha = ler('../../turista/src/components/AbasDaLojinha.jsx') // as abas são as mesmas em todas as telas da Lojinha
const locais = Object.fromEntries(['pt', 'en', 'es'].map((l) => [l, JSON.parse(ler(`../../turista/src/i18n/locales/${l}.json`))]))

test('o seletor usa a mesma troca do Perfil (setLang) e mostra bandeira + sigla', () => {
  assert.match(seletor, /import \{ setLang, LANGS \} from '\.\.\/i18n\/index\.js'/)
  assert.match(seletor, /role="group" aria-label=\{t\('profile\.language'\)\} className="t2026-langs"/)
  assert.match(seletor, /aria-pressed=\{ativo\}/, 'leitor de tela sabe qual está ativo')
  assert.match(seletor, /aria-label=\{`\$\{lang\.label\} \(\$\{sigla\}\)`\}/, 'nome falado inclui a sigla que aparece')
  // Bandeira desenhada (redonda) em vez do emoji, que cortava a sigla no iPhone (dono, 15/12/2026).
  assert.match(seletor, /<span className="t2026-flag" aria-hidden="true">\s*<svg viewBox="0 0 20 20">\{FLAGS\[lang\.code\]\}<\/svg>\s*<\/span>\s*\{sigla\}/)
  for (const code of ['pt', 'en', 'es']) assert.match(seletor, new RegExp('\\n  ' + code + ': <>'), 'bandeira de ' + code)
  assert.match(seletor, /onClick=\{\(\) => \{ if \(!ativo\) setLang\(lang\.code\) \}\}/)
})

test('fica no cabeçalho das 3 abas, logo depois da linha da marca (antes da busca)', () => {
  for (const [nome, src] of Object.entries(paginas)) {
    assert.match(src, /import HeaderLanguagePicker from '\.\.\/components\/HeaderLanguagePicker'/, nome)
    const cabecalho = src.split('t2026-header')[1].split('t2026-location')[0]
    assert.ok(cabecalho.includes('<HeaderLanguagePicker />'), `${nome}: dentro do cabeçalho laranja`)
    assert.ok(cabecalho.indexOf('aria-label={t(\'toursPg.cartAria\')}') < cabecalho.indexOf('<HeaderLanguagePicker />'), `${nome}: abaixo dos botões`)
    const busca = cabecalho.indexOf('showSearch && (')
    if (busca !== -1) assert.ok(cabecalho.indexOf('<HeaderLanguagePicker />') < busca, `${nome}: a busca abre embaixo das bandeiras`)
  }
  // Na Lojinha, só no visual novo (o "original" do comparador fica como era).
  assert.match(paginas.Tours, /\{visual2026 && <HeaderLanguagePicker \/>\}/)
})

test('um seletor só (bandeira + sigla), com folga dos botões; logo sem moldura branca', () => {
  // Pedido do dono em 15/12/2026: tirar o contorno da logo, ajustar as bandeiras e o espaçamento.
  assert.match(css, /\.t2026-header img \{\s*height: 50px;\s*width: 50px;\s*padding: 0;[^}]*background-color: transparent;/)
  assert.match(css, /\.t2026-header \.absolute\.right-0 > div > button \{\s*display: flex;[^}]*height: 36px;\s*width: 36px;/)
  // O seletor sobe para junto dos botões (dono, 16/12/2026): linha de 78px, botões no topo.
  assert.match(css, /\.t2026-header > \.relative:first-child \{\s*min-height: 78px;/)
  assert.match(css, /\.t2026-header \.absolute\.right-0 \{\s*gap: 8px;\s*top: 0;/)
  assert.match(css, /\.t2026-langs \{\s*display: flex;[^}]*margin: -34px 0 0 auto;/)
  assert.match(css, /\.t2026-langs > button\[aria-pressed="false"\] \{[^}]*font-size: 0;/, 'só a ativa mostra a sigla')
  // A Fredoka vai até 700: 800 engrossava as letras e o "IV" de TURIVA virava "M".
  assert.match(css, /\.t2026-header \.font-giro \{\s*font-size: 23px;\s*font-weight: 700;\s*letter-spacing: \.05em;/)
  assert.match(css, /\.t2026-langs > button \{[^}]*white-space: nowrap;/, 'a sigla nunca quebra nem corta')
  assert.match(css, /\.t2026-flag \{[^}]*border-radius: 50%;/)
  assert.match(css, /\.t2026-langs > button\[aria-pressed="true"\] \{[^}]*background: white;/, 'a ativa em branco')
  const pequeno = css.slice(css.indexOf('@media (max-width: 359px)'))
  assert.match(pequeno, /\.absolute\.right-0 \{gap: 6px;\}/)
  assert.match(pequeno, /\{height: 31px;width:31px;\}/)
  assert.match(pequeno, /\.t2026-flag \{width: 14px; height: 14px;\}/)
})

test('só no celular: tudo dentro do @media e o cabeçalho compensa a linha nova', () => {
  const inicioMedia = css.indexOf('@media (max-width: 1023px)')
  assert.ok(css.indexOf('.t2026-langs') > inicioMedia)
  assert.match(css, /padding: 29px 16px 50px;/)
})

test('abas e "Saindo de" seguem o idioma escolhido (pt / en / es)', () => {
  for (const [nome, src] of Object.entries(paginas)) {
    assert.doesNotMatch(src, />Saindo de: </, `${nome}: sem "Saindo de" fixo no cartão da cidade`)
    assert.doesNotMatch(src, /aria-label="Trocar a cidade de saída"/, nome)
    assert.match(src, /aria-label=\{t\('homePg\.changeLeavingFrom'\)\}/, nome)
    assert.match(src, /\{t\('homePg\.leavingFrom'\)\}: <strong/, nome)
    assert.match(src, /<AbasDaLojinha atual="/, `${nome}: mostra as abas da Lojinha`)
  }
  for (const chave of ['estacionamentoPg.desktop.breadcrumbTours', 'estacionamentoPg.list.tabTransfers', 'aluguelPg.aba', 'estacionamentoPg.desktop.spotsCrumb']) {
    assert.ok(abasDaLojinha.includes(`t('${chave}')`), `aba ${chave} traduzida`)
  }
  assert.deepEqual(['pt', 'en', 'es'].map((l) => !!locais[l].aluguelPg.aba), [true, true, true])
  assert.equal(locais.pt.homePg.changeLeavingFrom, 'Trocar a cidade de saída')
  assert.equal(locais.en.homePg.changeLeavingFrom, 'Change departure city')
  assert.equal(locais.es.homePg.changeLeavingFrom, 'Cambiar la ciudad de salida')
  assert.deepEqual(['pt', 'en', 'es'].map((l) => locais[l].homePg.leavingFrom), ['Saindo de', 'Leaving from', 'Saliendo de'])
})

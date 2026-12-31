// Translados no visual novo da Lojinha (aprovado pelo dono em 12/11/2026).
//
// Translados é uma aba dentro da Lojinha (Passeios | Translados | Vagas): ao
// trocar de aba o cliente não pode "mudar de app". Asserções de fonte, como no
// resto da suíte.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const transfers = ler('../../turista/src/pages/Transfers.jsx')
const abasDaLojinha = ler('../../turista/src/components/AbasDaLojinha.jsx') // as abas são as mesmas em todas as telas da Lojinha
const css = ler('../../turista/src/pages/ToursVisual2026.css')

test('Translados (celular) usa o cabeçalho laranja, o cartão de cidade e as abas da Lojinha', () => {
  assert.match(transfers, /<div className="lg:hidden min-h-screen pb-16 turiva-tours-visual2026">/)
  assert.match(transfers, /<div className="t2026-header /)
  assert.match(transfers, /className="t2026-location [^"]*"/)
  assert.match(transfers, /onClick=\{openPicker\}/, 'o cartão troca a cidade, como a faixa antiga')
  assert.match(transfers, /<AbasDaLojinha atual="transfers" \/>/)
  assert.match(abasDaLojinha, /<div className="t2026-tabs [^"]*" data-taxa=\{\(taxa && telas\.vagas\) \|\| comAluguel \? 'sim' : undefined\}/)
  assert.match(css, /\.t2026-tabs\[data-taxa\] > button \{\s*flex: 1 1 auto;/, 'cada aba ocupa o que o nome pede')
  assert.match(abasDaLojinha, /taxa \? TaxaTicket : ParkingSquare/)
  assert.match(abasDaLojinha, /<Icone size=\{15\} className="shrink-0"/)
  assert.match(transfers, /<div className="t2026-mode /)
  assert.match(transfers, /import '\.\/ToursVisual2026\.css'/)
})

test('a aba ativa é a da tela atual (não mais "a primeira")', () => {
  assert.match(css, /\.t2026-tabs > button\[aria-current="page"\]/)
  assert.doesNotMatch(css, /\.t2026-tabs > button:first-child/)
  assert.match(abasDaLojinha, /aria-current=\{id === atual \? 'page' : undefined\}/)
  // O rótulo vem do i18n (Translados / Transfers / Traslados).
  assert.match(abasDaLojinha, /telas\.transfers && \['transfers', '\/transfers', Car, t\('estacionamentoPg\.list\.tabTransfers'\)\]/, 'em Translados quem fica laranja é Translados')
})

test('o ícone do "Translado personalizado" não encolhe até virar um ponto', () => {
  assert.match(css, /\.t2026-mode > button svg \{\s*flex-shrink: 0;/)
})

test('rotas populares com as pastilhas da Lojinha', () => {
  assert.match(transfers, /<section className="t2026-routes"[^>]*data-modal="terrestre">/)
  assert.match(transfers, /<section key=\{cat\.id\} data-modal=\{cat\.modal\}[^>]*className="t2026-routes pt-3">/)
  assert.match(transfers, /<FilterChip label="Todas" ativo=\{routeOrigin === ''\}/)
})

test('no celular a faixa "Saindo de" sai (o cartão a substitui) e no PC a cidade fica no topo', () => {
  const layout = ler('../../turista/src/components/layout/Layout.jsx')
  assert.match(layout, /\|\| pathname === '\/transfers'/)
  assert.match(layout, /mostraRegiao && !lojinhaNova && <div className="lg:hidden"><RegionBar \/><\/div>/)
})

test('barra inferior: Lojinha acesa em Translados e Descubra em laranja, como na Lojinha', () => {
  const nav = ler('../../turista/src/components/layout/BottomNav.jsx')
  // A lista pode crescer com as outras abas da Lojinha (ex.: Vagas).
  assert.match(nav, /const LOJINHA = \[[^\]]*'\/transfers'[^\]]*\]/)
  assert.match(nav, /label: 'Lojinha', tambem: LOJINHA/)
  assert.match(nav, /<Aba to=\{inicio\} icon=\{Store\} label="Lojinha" tambem=\{LOJINHA\} \/>/)
  assert.match(nav, /tambem\.some\(\(p\) => pathname\.startsWith\(p\)\)/)
  assert.match(nav, /const turivaVisualPreview = [^\n]*\n?[^\n]*pathname === '\/transfers'/)
})

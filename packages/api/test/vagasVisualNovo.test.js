// Vagas (estacionamento) no visual novo da Lojinha (aprovado pelo dono em
// 12/11/2026). Vagas é a terceira aba da Lojinha (Passeios | Translados | Vagas):
// mesmo cabeçalho laranja, mesmo cartão de cidade e as mesmas abas.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const vagas = ler('../../turista/src/pages/Estacionamento.jsx')
const abasDaLojinha = ler('../../turista/src/components/AbasDaLojinha.jsx') // as abas são as mesmas em todas as telas da Lojinha
const css = ler('../../turista/src/pages/ToursVisual2026.css')

test('Vagas (celular) ganha o cabeçalho laranja e o cartão de cidade da Lojinha', () => {
  assert.match(vagas, /<div className="lg:hidden min-h-screen pb-16 turiva-tours-visual2026">/)
  assert.match(vagas, /<div className="t2026-header /)
  assert.match(vagas, /className="t2026-location [^"]*"/)
  assert.match(vagas, /const \{ region, openPicker \} = useRegion\(\)/, 'agora dá para trocar a cidade aqui')
  assert.match(vagas, /onClick=\{openPicker\}/)
  assert.match(vagas, /import '\.\/ToursVisual2026\.css'/)
})

test('a aba ativa é Vagas', () => {
  assert.match(vagas, /<AbasDaLojinha atual="vagas" \/>/)
  assert.match(abasDaLojinha, /\['vagas', [^\n]*spotsCrumb/)
  assert.match(abasDaLojinha, /aria-current=\{id === atual \? 'page' : undefined\}/)
})

test('a lupa do cabeçalho leva até a busca da página (sem busca duplicada)', () => {
  assert.match(vagas, /const buscaRef = useRef\(null\)/)
  assert.match(vagas, /buscaRef\.current\?\.scrollIntoView\(/)
  assert.match(vagas, /<input\s+ref=\{buscaRef\}/)
})

test('banner, busca, título e cards no padrão do visual novo', () => {
  for (const c of ['t2026-parking-banner', 't2026-search', 't2026-section-title', 't2026-lots']) {
    assert.match(vagas, new RegExp(`className="${c}[ "]`), c)
    assert.match(css, new RegExp(`\\.${c}`), `${c} tem estilo`)
  }
})

test('barra inferior: Lojinha acesa e Descubra laranja também em Vagas', () => {
  const nav = ler('../../turista/src/components/layout/BottomNav.jsx')
  assert.match(nav, /label: 'Lojinha', tambem: \['\/transfers', '\/estacionamento', '\/aluguel'\]/)
  assert.match(nav, /<Aba to="\/passeios" icon=\{Store\} label="Lojinha" tambem=\{\['\/transfers', '\/estacionamento', '\/aluguel'\]\} \/>/)
  assert.match(nav, /\|\| pathname === '\/transfers' \|\| pathname === '\/estacionamento'/)
})

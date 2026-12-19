// Guia e página do destino enxutos (pedido do dono: "estão com muita informação").
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const guia = ler('../../turista/src/pages/JeriGuide.jsx')
const destino = ler('../../turista/src/pages/GuidePlace.jsx')
const recursos = ler('../../turista/src/components/GuideResources.jsx')

test('guia: sem capa laranja, sem números e sem prateleiras repetidas', () => {
  assert.doesNotMatch(guia, /O que você quer descobrir\?/)
  assert.doesNotMatch(guia, /'dicas e histórias'/)
  assert.doesNotMatch(guia, /Novidades da vila|title: 'Transfers'/)
  assert.doesNotMatch(guia, /counts\[id\]/, 'filtros sem contador')
  assert.match(guia, /\{!embedded && <nav aria-label="Guias por destino"/)
})

test('meu roteiro fecha numa linha e abre ao tocar ou vindo de "Montar roteiro"', () => {
  assert.match(recursos, /aria-expanded=\{aberto\}/)
  assert.match(recursos, /useState\(\(\) => Boolean\(requested\) \|\| window\.location\.hash === '#meu-roteiro'\)/)
})

test('destino: blocos vazios não aparecem', () => {
  assert.doesNotMatch(destino, /Ainda não há publicações vinculadas/)
  assert.doesNotMatch(recursos, /Ainda não há fotos ou vídeos publicados|Ainda não há passeios vinculados\./)
  assert.match(recursos, /\{media\.length > 0 && <section id="galeria-destino"/)
  assert.match(recursos, /\{tours\.length > 0 && <section/)
  assert.doesNotMatch(destino, /Pesquisar neste destino/)
  assert.doesNotMatch(destino, /Descubra a região/, 'sem capa de enfeite quando não há foto')
})

test('PC igual ao celular: abas sublinhadas, fundo branco e assuntos extras em "Mais assuntos"', () => {
  const descubra = ler('../../turista/src/pages/DiscoverVillage.jsx')
  assert.doesNotMatch(descubra, /lg:bg-brand|lg:bg-transparent/)
  assert.match(guia, /const mainCategories = \[/)
  assert.match(guia, /<option value="">Mais assuntos<\/option>/)
  assert.match(destino, /bg-white min-h-\[calc\(100dvh-68px\)\]/)
})

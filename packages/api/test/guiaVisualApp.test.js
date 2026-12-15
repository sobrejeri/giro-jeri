// Guia e página do destino com cara de aplicativo (pedido do dono: "parecendo
// site de artigo"). Segura o que não pode voltar atrás.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { renderDestination, destinationTone } from '../src/lib/guideDestination.js'
import { renderGuideResources } from '../src/lib/guideResources.js'

const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const U = (n) => `0000000${n}-0000-4000-8000-000000000000`
const place = { slug: 'lagun-beach-club', name: 'Lagun Beach Club', municipality: 'Cruz', type: 'Beach club', region: 'prea',
  summary: 'Complexo de lazer em Caiçara.', sections: [{ title: 'Onde fica', text: 'Rua Cavalo Bravo, Caiçara.' }, { title: 'O que encontrar', text: 'Piscinas e restaurante.' }],
  source_url: 'https://example.org/fonte', url: 'https://conteudo.turivabrasil.com/destinos/lagun-beach-club/' }
const video = { id: U(1), media_type: 'video', caption: 'Vídeo do clube', credit: '@clube', url: 'https://conteudo.turivabrasil.com/api/guide-resources/lagun-beach-club/media/' + U(1) }
const foto = { id: U(2), media_type: 'image', caption: 'Piscina', credit: '@clube', url: 'https://conteudo.turivabrasil.com/api/guide-resources/lagun-beach-club/media/' + U(2) }

test('destino só com vídeo: capa colorida com o título, sem <video> na capa (era o quadro preto no iPhone)', () => {
  const res = { media: [video], tours: [] }
  const html = renderDestination(place, [], [], renderGuideResources(res, place.slug), res)
  const capa = html.slice(html.indexOf('<div class="hero'), html.indexOf('<div class="intro">'))
  assert.match(capa, /class="hero hero-brand" style="--c1:#ffb020;--c2:#e35d00"/)
  assert.match(capa, /<h1>Lagun Beach Club<\/h1>/)
  assert.match(capa, /<a class="hero-play" href="#galeria">/)
  assert.doesNotMatch(capa, /<video/)
  // Na galeria, vídeo sem nenhuma foto vira cartão que abre o player do aparelho.
  assert.match(html, /<a class="video-slot video-open" href="https:\/\/conteudo\.turivabrasil\.com\/api\/guide-resources\/lagun-beach-club\/media\//)
  assert.doesNotMatch(html, /<video/)
})

test('destino com foto: foto na capa e a foto vira a capa do vídeo da galeria', () => {
  const res = { media: [video, foto], tours: [] }
  const html = renderDestination(place, [], [], renderGuideResources(res, place.slug), res)
  assert.match(html, /class="hero hero-photo"/)
  assert.match(html, /<span class="credit">Foto: @clube<\/span>/)
  assert.match(html, /<video controls playsinline preload="metadata" poster="https:\/\/conteudo\.turivabrasil\.com\/midia-guia\/lagun-beach-club\//)
})

test('atalhos: só aparecem os que têm destino (galeria e novidades dependem do conteúdo)', () => {
  const sem = renderDestination(place, [], [], '', { media: [], tours: [] })
  const atalhos = sem.slice(sem.indexOf('<nav class="quick"'), sem.indexOf('</nav>', sem.indexOf('<nav class="quick"')))
  assert.match(atalhos, /Como chegar/); assert.match(atalhos, /Roteiro/)
  assert.doesNotMatch(atalhos, /Galeria|Novidades/)
  const com = renderDestination(place, [{ id: U(3), title: 'Post', body: 'x', is_published: true }], [], '', { media: [foto], tours: [] })
  assert.match(com, /href="#galeria"/); assert.match(com, /href="#publicacoes"/)
})

test('a página continua sem script (a política de segurança do subdomínio bloqueia) e escapando o texto', () => {
  const html = renderDestination({ ...place, name: 'Clube <script>' }, [], [], '', { media: [], tours: [] })
  assert.ok(!html.includes('<script>')); assert.ok(html.includes('Clube &lt;script&gt;'))
  assert.equal(destinationTone('Lagoa').art, 'drop'); assert.equal(destinationTone('qualquer').art, 'pin')
})

test('guia no app: capa com busca, carrossel de destinos e prateleiras por assunto', () => {
  const guia = ler('../../turista/src/pages/JeriGuide.jsx')
  assert.match(guia, /<span className="sr-only">Pesquisar em<\/span>/, 'o seletor mantém o nome "Pesquisar em"')
  assert.match(guia, /aria-label="Buscar"/)
  assert.match(guia, /searchGuide\(index, '', id, destination, strictRegion\)/, 'prateleiras mostram passeios e novidades sem pesquisa')
  assert.match(guia, /\.filter\(item => item\.kind === shelf\.id\)/)
  assert.match(guia, /after:absolute after:inset-0/, 'o cartão inteiro é tocável, mas o link mantém o nome da ação')
  const roteiro = ler('../../turista/src/components/GuideResources.jsx')
  assert.match(roteiro, /sm:grid-cols-\[minmax\(0,1fr\)_auto\]/, 'o seletor de destino do roteiro usa a largura toda no celular')
})

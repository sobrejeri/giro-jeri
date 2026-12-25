// Reels: vídeo do feed abre em tela cheia, desliza e tem ícones laterais (19/12/2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
const reels = ler('../../turista/src/components/ReelsViewer.jsx')
const feed = ler('../../turista/src/pages/Feed.jsx')
const perfil = ler('../../turista/src/pages/PerfilPublico.jsx')

test('reels deslizam um vídeo por vez e só com vídeos', () => {
  assert.match(reels, /snap-y snap-mandatory/)
  assert.match(reels, /posts\.filter\(p => p\.video_url && !ehCarrossel\(p\)\)/)
  assert.match(reels, /IntersectionObserver/)
})

test('ícones laterais com números reais e comentários', () => {
  for (const r of ["'Curtir'", "aria-label=\"Comentários\"", "aria-label=\"Compartilhar\""]) assert.ok(reels.includes(r), r)
  assert.match(reels, /fmt\(post\.like_count\)/)
  assert.match(reels, /<CommentsSection/)
  assert.doesNotMatch(reels, /Bookmark|Repeat2/)
})

test('abre pelo vídeo do feed no celular e pela aba Vídeos do perfil', () => {
  assert.match(feed, /onOpenReels=\{!desktop \? setReelsInicio : undefined\}/)
  assert.match(feed, /export function CommentsSection/)
  assert.match(perfil, /onOpenVideo=\{setReelsInicio\}/)
})

test('voltar do celular fecha os vídeos e fica na tela de origem', () => {
  assert.match(reels, /history\.pushState\(\{ \.\.\.\(window\.history\.state \|\| \{\}\), turivaVideos: true \}/)
  assert.match(reels, /addEventListener\('popstate'/)
  assert.match(reels, /onClick=\{fechar\} aria-label="Voltar"/)
})

test('título em destaque e descrição recolhida com "mais"', () => {
  assert.match(reels, /text-\[15px\] font-bold leading-snug">\{titulo\}/)
  assert.match(reels, /line-clamp-1/)
  assert.match(reels, /… mais/)
  assert.match(reels, />menos</)
})

test('se o iPhone recusar o som, o vídeo toca sem som em vez de ficar preto', () => {
  assert.match(reels, /el\.play\?\.\(\)\.catch\(\(\) => \{ el\.muted = true; setMudo\(true\)/)
})

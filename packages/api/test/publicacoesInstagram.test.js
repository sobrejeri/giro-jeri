// Admin → Publicações no estilo do Instagram (19/12/2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
const perfil = ler('../../admin/src/pages/Conteudo.jsx')
const feed = ler('../../admin/src/pages/Feed.jsx')
const stories = ler('../../admin/src/pages/Stories.jsx')
const criar = ler('../../admin/src/components/CriarPublicacao.jsx')

test('perfil com números, abas com ícone e grade de 3 colunas', () => {
  for (const r of ['publicações', 'destaques', 'stories']) assert.ok(perfil.includes(`'${r}'`), r)
  assert.match(perfil, /grid grid-cols-4 border-t/)
  assert.match(feed, /grid grid-cols-3 gap-\[3px\]/)
  assert.match(stories, /grid grid-cols-3 gap-\[3px\]/)
  assert.match(stories, /conic-gradient/, 'destaques em círculo com anel')
})

test('criar em duas etapas: mídia com POST | STORY, depois legenda e opções', () => {
  assert.match(criar, /\[\['post', 'POST'\], \['story', 'STORY'\]\]/)
  assert.match(criar, />Avançar</)
  assert.match(criar, /Adicione uma legenda…/)
  for (const r of ['Data e horário', 'Adicionar localização', 'Vincular a um destino do guia', 'Público', 'Adicionar ao destaque']) assert.ok(criar.includes(r), r)
  assert.match(criar, /api\.createFeedPost\(/)
  assert.match(criar, /api\.addStoryItem\(alvo/)
})

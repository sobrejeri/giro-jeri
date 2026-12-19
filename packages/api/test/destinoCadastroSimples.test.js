// Cadastro de destino numa tela só, com envio de fotos do aparelho (19/12/2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const ui = readFileSync(new URL('../../admin/src/pages/GuideDestinations.jsx', import.meta.url), 'utf8')

test('fotos saem do aparelho e vão para a galeria do destino', () => {
  assert.match(ui, /type="file" accept=\{formatos\} multiple/)
  assert.match(ui, /\/media\?' \+ meta, \{ method: 'POST', body: arquivo \}/)
  assert.match(ui, /rights_confirmed: 'true'/)
  assert.match(ui, /is_published: true/)
  assert.doesNotMatch(ui, /label="URL/)
})

test('o envio nunca manda link de capa (a API recusa)', () => {
  assert.match(ui, /image_url: null/)
})

test('mostra o que falta para publicar e permite rascunho', () => {
  assert.match(ui, /Para publicar, falta:/)
  assert.match(ui, /save\.mutate\(false\)/)
  assert.match(ui, /link de referência/)
})

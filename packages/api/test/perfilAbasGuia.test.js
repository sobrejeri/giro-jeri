// Perfil público em abas no estilo do Instagram: Imagens · Vídeos · Guia (19/12/2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
const grade = ler('../../turista/src/components/GradePublicacoes.jsx')
const perfil = ler('../../turista/src/pages/PerfilPublico.jsx')
const feed = ler('../../turista/src/pages/Feed.jsx')

test('grade separa imagens, vídeos e guia em abas', () => {
  assert.match(grade, /role="tablist"/)
  for (const r of ["rotulo: 'Imagens'", "rotulo: 'Vídeos'", "rotulo: 'Guia'"]) assert.ok(grade.includes(r), r)
  assert.match(grade, /filter\(\(p\) => !soVideo\(p\)\)/)
  assert.match(grade, /aspect-\[9\/16\]/)
})

test('a aba Guia só aparece quando o perfil passa os destinos', () => {
  assert.match(grade, /guia !== undefined \?/)
  assert.match(perfil, /directoryPlaces\(destinosGuia\)/)
  assert.match(perfil, /guia=\{guia\}/)
})

test('vídeo do feed não fica preto no iPhone', () => {
  assert.match(feed, /\$\{src\}#t=0\.1/)
  assert.match(feed, /setAttribute\('muted', ''\)/)
})

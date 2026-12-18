// Alta temporada e datas especiais: liga/desliga direto no cartão (18/12/2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const tela = readFileSync(new URL('../../admin/src/pages/Temporada.jsx', import.meta.url), 'utf8')

test('cada regra e cada data tem interruptor que muda só o "ativo"', () => {
  assert.match(tela, /role="switch" aria-checked=\{!!ativo\}/)
  assert.match(tela, /api\.updateSeason\(id, \{ is_active \}\)/)
  assert.match(tela, /api\.updateHoliday\(id, \{ is_active \}\)/)
  assert.equal((tela.match(/<Interruptor /g) || []).length, 2)
  assert.doesNotMatch(tela, /\{h\.is_active \? 'Ativo' : 'Inativo'\}/, 'o selo parado deu lugar ao interruptor')
})

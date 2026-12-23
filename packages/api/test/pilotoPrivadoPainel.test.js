import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { PILOTO_PRIVADO_PIX_ID, PILOTO_PRIVADO_PIX_CODIGO, reservaRealNoPainel } from '../../operador/src/lib/pilotoPrivadoPainel.mjs'

test('o piloto de Pix não ocupa a próxima saída nem a fila, sem excluir reservas reais', () => {
  const real = { id:'reserva-segura', booking_code:'GJ-2026-000030' }
  assert.deepEqual([{id:PILOTO_PRIVADO_PIX_ID},{booking_code:PILOTO_PRIVADO_PIX_CODIGO},real].filter(reservaRealNoPainel),[real])
  const fonte = readFileSync(new URL('../../operador/src/pages/Dashboard.jsx',import.meta.url),'utf8')
  assert.match(fonte,/Object.values\(columns \|\| \{\}\).flat\(\).filter\(reservaRealNoPainel\)/)
  assert.match(fonte,/<ResumoHoje reservas=\{listaFiltrada && agendaInteira \? filaSaidas : allBooks\}/)
  assert.match(fonte,/user\?\.user_type === 'admin' && searchParams.get\('previaSinal'\) === PILOTO_PRIVADO_PIX_ID/)
  assert.doesNotMatch(fonte,/Abrir prévia de despacho do teste Pix/)
})

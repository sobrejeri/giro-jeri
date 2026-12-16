import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { horarioCotacao } from '../../operador/src/lib/cotacaoHorario.mjs'

test('a fila usa horário de Fortaleza, inclusive na virada do dia UTC', () => {
  const agora = new Date('2026-12-17T00:15:30Z')
  const noDia = service_time => horarioCotacao({service_date:'2026-12-16',service_time}, agora)
  assert.equal(noDia('20:59:00'), 'passado')
  assert.equal(noDia('21:15:30'), 'passado')
  assert.equal(noDia('21:15:31'), 'futuro')
  assert.equal(noDia('21:16'), 'futuro')
  assert.equal(horarioCotacao({service_date:'2026-12-17',service_time:'00:00:00'}, agora), 'futuro')
})

test('horários incompletos ou inválidos não ganham botão de fechamento', () => {
  const agora = new Date('2026-12-16T20:00:00Z')
  for (const quote of [{}, {service_date:'2026-02-30',service_time:'09:00'}, {service_date:'2026-12-18',service_time:'24:00'}]) {
    assert.equal(horarioCotacao(quote, agora), 'sem_horario')
  }
  const reservas=readFileSync(new URL('../../operador/src/pages/Reservas.jsx', import.meta.url), 'utf8')
  assert.match(reservas,/Cotações fora da fila/)
  assert.match(reservas,/quotes=\{foraDaFila\} somenteConsulta/)
  assert.match(reservas,/!somenteConsulta && onFecharWhatsapp/)
})

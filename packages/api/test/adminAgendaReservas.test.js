// Admin → Reservas no MESMO modelo da tela de Operações do operador (18/12/2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
const agenda = ler('../../admin/src/components/AgendaReservas.jsx')
const reservas = ler('../../admin/src/pages/Reservas.jsx')
const tailwind = ler('../../admin/tailwind.config.js')

test('usa as mesmas regras de situação do operador e os dados com despacho', () => {
  assert.match(agenda, /from '\.\.\/\.\.\/\.\.\/operador\/src\/lib\/agendaOperacao\.js'/)
  assert.match(agenda, /api\.getOperational\(\{ date: 'all' \}\)/)
  assert.match(tailwind, /'\.\.\/operador\/src\/lib\/agendaOperacao\.js'/, 'cores da agenda geradas também no Admin')
})

test('calendário é o padrão e a lista antiga continua a um clique', () => {
  assert.match(reservas, /localStorage\.getItem\('admin_reservas_visao'\) \|\| 'agenda'/)
  assert.match(reservas, /\[\['agenda', 'Calendário'\], \['lista', 'Lista'\]\]/)
  assert.match(reservas, /setStatus\('awaiting_acceptance'\); setPage\(1\); setVisao\('lista'\)/)
})

test('filtros do operador + filtro por operador, só do Admin', () => {
  for (const r of ['Vencidas', 'Atenção 24h', 'Ag. pagamento', 'Aguardando aceite', 'Passeios', 'Transfers', 'Todos os operadores', 'Sem operador']) {
    assert.ok(agenda.includes(r), r)
  }
})

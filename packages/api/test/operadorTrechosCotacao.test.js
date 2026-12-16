import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { trechosSolicitados } from '../../operador/src/lib/trechosCotacao.mjs'

const prefixo = 'Ida e volta (mesmos passageiros, veículos e adicionais). Volta: '
const q = { route_id: 'rota', origin_place_name: 'Jericoacoara', destination_place_name: 'Aeroporto (Cruz)',
 service_date: '2026-12-16', service_time: '10:30:00',
 special_notes: 'Veículos desejados: Van\nServiços adicionais: Guia\n' + prefixo + 'Aeroporto (Cruz) → Jericoacoara, 17/12/2026 às 11:00 (Fortaleza).\n2 malas',
}

test('mostra a ida da cotação e a volta como preferência, preservando outras notas', () => {
 assert.deepEqual(trechosSolicitados(q), {
   ida: { origem: 'Jericoacoara', destino: 'Aeroporto (Cruz)', data:'2026-12-16', hora:'10:30' },
   volta: { origem: 'Aeroporto (Cruz)', destino: 'Jericoacoara', data:'2026-12-17', hora:'11:00' },
   notas: 'Veículos desejados: Van\nServiços adicionais: Guia\n2 malas',
 })
})

test('texto livre, ordem inválida e outra rota não criam marcador estruturado', () => {
 for (const invalido of [
   {...q, route_id: null}, {...q, _kind:'tour'}, {...q, destination_place_name:'Fortaleza'},
   {...q, special_notes:q.special_notes.replace('17/12/2026','31/02/2026')},
   {...q, special_notes:q.special_notes.replace('17/12/2026 às 11:00','16/12/2026 às 10:30')},
   {...q, special_notes:'Comentário livre\n' + q.special_notes},
   {...q, special_notes:'Veículos desejados: Van\nObservação livre de ida e volta'},
 ]) assert.equal(trechosSolicitados(invalido), null)
})

test('a lista e o modal usam a mesma apresentação, sem prometer duas reservas', () => {
 const src = readFileSync(new URL('../../operador/src/pages/Reservas.jsx',import.meta.url),'utf8')
 assert.match(src,/trechos && <TrechosSolicitados trechos=\{trechos\}/)
 assert.match(src,/trechosCotacaoAberta && <TrechosSolicitados trechos=\{trechosCotacaoAberta\}/)
 assert.match(src,/Ida e volta solicitadas · 2 trechos/)
 assert.match(src,/aceite desta cotação gera apenas a reserva da ida/)
})

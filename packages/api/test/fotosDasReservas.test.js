// Fotos em Minhas Reservas (25/12/2026): a cotação saía sem foto e a reserva
// que nascia dela também, porque o service_id aponta para a cotação.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fotosDasCotacoes, fotosDosVeiculos } from '../src/services/serviceDetails.js'

const ler = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8')
// Só o que estas consultas usam: from().select().in().
const banco = (tabelas, pedidos = []) => ({
  from: (t) => ({ select: () => ({ in: async (campo, ids) => {
    pedidos.push(t)
    if (tabelas[t] instanceof Error) return { data: null, error: tabelas[t] }
    return { data: (tabelas[t] || []).filter((l) => ids.includes(l[campo])), error: null }
  } }) }),
})

test('cotação de passeio usa a foto do passeio; a de translado, a da rota', async () => {
  const db = banco({
    tour_quotes: [{ id: 'q1', tour_id: 't1' }, { id: 'q2', tour_id: null }, { id: 'q3', tour_id: 't2' }],
    tours: [{ id: 't1', cover_image_url: 'passeio.jpg' }, { id: 't2', cover_image_url: null }],
    transfer_quotes: [{ id: 'z1', route_id: 'r1' }], transfer_routes: [{ id: 'r1', cover_image_url: 'rota.jpg' }],
  })
  assert.deepEqual([...await fotosDasCotacoes(db, 'tour', ['q1', 'q2', 'q3'])], [['q1', 'passeio.jpg']])
  assert.deepEqual([...await fotosDasCotacoes(db, 'transfer', ['z1'])], [['z1', 'rota.jpg']])
})

test('sem foto na rota, vale a do veículo reservado; sem nenhuma, nada é inventado', async () => {
  const db = banco({
    booking_vehicles: [{ booking_id: 'b1', vehicle_id: 'v0' }, { booking_id: 'b1', vehicle_id: 'v1' }, { booking_id: 'b2', vehicle_id: 'v0' }],
    vehicles: [{ id: 'v0', image_url: null }, { id: 'v1', image_url: 'hilux.jpg' }],
  })
  assert.deepEqual([...await fotosDosVeiculos(db, ['b1', 'b2', 'b3'])], [['b1', 'hilux.jpg']])
})

test('sem ids não consulta, e uma falha não derruba a lista', async () => {
  const pedidos = []
  assert.equal((await fotosDasCotacoes(banco({}, pedidos), 'tour', [])).size, 0)
  assert.equal((await fotosDosVeiculos(banco({}, pedidos), [])).size, 0)
  assert.deepEqual(pedidos, [])
  const quebrado = banco({ transfer_quotes: new Error('column route_id does not exist'), booking_vehicles: new Error('x') })
  assert.equal((await fotosDasCotacoes(quebrado, 'transfer', ['z1'])).size, 0)
  assert.equal((await fotosDosVeiculos(quebrado, ['b1'])).size, 0)
})

test('as listas de cotação mandam a foto, e a tela usa em todos os cartões', () => {
  assert.match(ler('api/src/routes/tourQuotes.js'), /cover_image_url: passeio\.get\(tourId\)\?\.cover_image_url \|\| null/)
  assert.match(ler('api/src/routes/transfers.js'), /cover_image_url: porId\.get\(rotaId\)\?\.cover_image_url \|\| null/)
  const tela = ler('turista/src/pages/Bookings.jsx')
  assert.equal((tela.match(/foto=\{quote\.cover_image_url\}/g) || []).length, 2, 'cartão e janela da cotação')
  assert.match(tela, /foto=\{booking\.cover_image_url\}/)
  assert.match(ler('turista/src/components/Miniatura.jsx'), /onError=/, 'foto que não abre vira ícone')
})

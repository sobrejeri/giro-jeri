// Passeio escolhido sob cotação: não repedir roteiro no formulário.
// Regra pura: nenhuma chamada de rede/banco/gateway.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { precisaDePartida, roteiroDoPasseio } from '../../turista/src/lib/roteiroFixoPasseio.js'

const tour = (extras = {}) => ({
  id: 'd5d1fe86-8cf5-4d94-8326-fbf485348c7b',
  name: 'Pôr do Sol na Duna — Experiência Premium',
  quote_only: true, quote_stops: [], meeting_point_name: null,
  ...extras,
})

const POUSADA = { nome: 'Pousada Exemplo' }

test('sem local de embarque no cadastro, quem informa de onde sai é o cliente; nunca inventar rota', () => {
  assert.equal(precisaDePartida(tour()), true)
  assert.equal(roteiroDoPasseio(tour(), {}), null, 'sem o local, o pedido não vai')
  assert.deepEqual(roteiroDoPasseio(tour(), POUSADA), { origin_place_name: 'Pousada Exemplo', stops: [] })
  assert.equal(precisaDePartida(tour({ meeting_point_name: 'Heliponto' })), false)
  assert.equal(roteiroDoPasseio(tour({ meeting_point_name: 'Heliponto' }), POUSADA).origin_place_name, 'Heliponto', 'o cadastro vence')
})

test('passeio com ponto fixo e paradas cadastradas preserva roteiro do administrador', () => {
  const ponto = 'Ponto de saída — Vila'
  const stopId = 'd86e4a50-3f74-41da-97af-123456789abc'
  const body = roteiroDoPasseio(tour({
    meeting_point_name: ponto, meeting_latitude: -2.79, meeting_longitude: -40.51,
    quote_stops: [{ name: 'Praia do Preá', stop_id: stopId }, { name: 'Lagoa do Paraíso' }],
  }))
  assert.equal(body.origin_place_name, ponto)
  assert.equal(body.origin_latitude, -2.79)
  assert.equal(body.origin_longitude, -40.51)
  assert.deepEqual(body.stops, [
    { name: 'Praia do Preá', lat: null, lng: null, stop_id: stopId },
    { name: 'Lagoa do Paraíso', lat: null, lng: null, outro: true },
  ])
})

test('sem coordenadas válidas não envia 0, NaN ou coordenadas inventadas', () => {
  const b = roteiroDoPasseio(tour({
    meeting_point_name: 'Ponto combinado', meeting_latitude: null, meeting_longitude: null,
  }))
  assert.equal(b.origin_place_name, 'Ponto combinado')
  assert.equal('origin_latitude' in b, false)
  assert.equal('origin_longitude' in b, false)
})

test('nome de parada vazio ou stop_id inválido não quebra o envio', () => {
  const b = roteiroDoPasseio(tour({
    quote_stops: [{ name: '' }, null, { name: '  Dunas  ', stop_id: 'não-uuid' }],
  }), POUSADA)
  assert.deepEqual(b.stops, [{ name: 'Dunas', lat: null, lng: null, outro: true }])
})

test('montagem livre não recebe roteiro inventado', () => {
  assert.equal(roteiroDoPasseio(null, POUSADA), null)
  assert.equal(roteiroDoPasseio(tour({ id: null }), POUSADA), null)
})

test('tela oculta ROTEIRO só com passeio selecionado, preserva editor na montagem livre e dados no envio', () => {
  const src = fs.readFileSync(new URL('../../turista/src/pages/PasseioPersonalizado.jsx', import.meta.url), 'utf8')
  assert.match(src, /\{!passeioId && \(\s*<section className="bg-white rounded-2xl border border-gray-100 relative overflow-visible"/)
  assert.match(src, /\.\.\.\(roteiroFixo \|\| \{/)
  assert.match(src, /passeioId \? !!roteiroFixo : origin\.trim\(\)\.length >= 2/)
  assert.match(src, /Descrição do passeio: /, 'quando não há quote_stops a descrição acompanha a cotação')
  assert.match(src, /<PontoDeEmbarque embarque=\{embarqueUnico\(passeio\)\}[\s\S]*<EscolherEmbarque opcoes=\{embarquesDe\(passeio\)\}/)
  assert.match(src, /Veículos desejados/)
  assert.match(src, /Serviços adicionais/)
})

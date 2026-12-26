// Minhas Reservas e detalhe da reserva (25/12/2026): o número da aba é o que a
// lista mostra, e os valores saem de uma origem só, sem afirmar o que não entrou.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cotacoesSemReserva, cotacoesDaAba, reservasDaAba } from '../../turista/src/lib/abasReservas.js'
import { linhasDeValor } from '../../turista/src/lib/valoresDaReserva.js'
const ler = (f) => readFileSync(new URL('../../turista/src/' + f, import.meta.url), 'utf8')

test('cotação que já virou reserva não entra no número da aba', () => {
  const reservas = [
    { id: 'b0', _status: 'waiting_acceptance' },
    ...[1, 2, 3, 4].map((n) => ({ id: 'b' + n, _status: 'completed' })),
    { id: 'b5', service_id: 'q5', _status: 'cancelled' }, { id: 'b6', _status: 'expired' },
  ]
  const cotacoes = cotacoesSemReserva([
    ...[1, 2, 3, 4].map((n) => ({ id: 'q' + n, status: 'accepted', booking_id: 'b' + n })),
    { id: 'q5', status: 'accepted' }, { id: 'q6', status: 'paid' }, { id: 'q7', status: 'expired' }, { id: 'q8', status: 'quoted' },
  ], reservas)
  assert.deepEqual(cotacoes.map((q) => q.id), ['q7', 'q8'])
  const total = (aba) => reservasDaAba(reservas, aba).length + cotacoesDaAba(cotacoes, aba).length
  assert.deepEqual(['ativos', 'concluidos', 'cancelados', 'todos'].map(total), [2, 4, 3, 9])
})

test('cotação aceita continua na lista quando a reserva dela não carregou', () => {
  const aceita = { id: 'q1', status: 'accepted', booking_id: 'b1' }
  assert.deepEqual(cotacoesSemReserva([aceita], []).map((q) => q.id), ['q1'])
  assert.deepEqual(cotacoesSemReserva([aceita], [{ id: 'b1', _status: 'waiting_payment' }]), [])
})

test('sem conexão a tela avisa a falha em vez de dizer que não há reservas', () => {
  const tela = ler('pages/Bookings.jsx')
  assert.match(tela, /const falhou = \(isError && !data\)/)
  assert.match(tela, /listItems\.length === 0 \? \(temVaga \|\| falhou \? null/)
  assert.match(ler('pages/BookingDetail.jsx'), /if \(!booking && semResposta\) return/)
  for (const l of ['pt', 'en', 'es']) assert.deepEqual(Object.keys(JSON.parse(ler(`i18n/locales/${l}.json`)).bookings.loadError), ['title', 'hint', 'retry'])
})

test('proposta com o prazo vencido conta como encerrada, não como ativa', () => {
  const agora = Date.parse('2026-12-25T12:00:00Z')
  const c = cotacoesSemReserva([
    { id: 'v', status: 'quoted', quoted_price: 100, expires_at: '2026-12-25T11:59:00Z' },
    { id: 'n', status: 'quoted', expires_at: '2026-12-25T12:01:00Z' }, { id: 's', status: 'quoted', expires_at: null },
    { id: 'p', status: 'pending_quote', expires_at: '2026-12-01T00:00:00Z' },
  ], [], agora)
  assert.deepEqual(c.map((q) => q.status), ['expired', 'quoted', 'quoted', 'pending_quote'])
  assert.deepEqual(cotacoesDaAba(c, 'cancelados').map((q) => q.id), ['v'])
})

test('lista e número usam a mesma regra, e a lista não para nas 20 últimas', () => {
  const tela = ler('pages/Bookings.jsx')
  assert.match(tela, /reservasDaAba\(all, id\)\.length \+ cotacoesDaAba\(cotacoes, id\)\.length/)
  assert.match(tela, /reservasDaAba\(all, tab\)/)
  assert.match(tela, /cotacoesDaAba\(cotacoes, tab\)/)
  assert.match(ler('lib/api.js'), /getMyBookings: \(\) +=> request\('\/api\/bookings\?limit=200'/)
  assert.match(tela, /listItems\.slice\(0, quantos\)/, 'de 20 em 20: cada cartão aberto faz uma consulta')
})

test('valores: cada origem do sinal vira a mesma lista', () => {
  const chaves = (x) => linhasDeValor(x).map((l) => l.chave + (l.ok ? '+' : '-') + (l.centavos ?? ''))
  const interno = { estado: 'interno' }
  assert.deepEqual(chaves({ saldoWhats: { sinal_centavos: 1500, saldo_centavos: 8500, saldo_recebido: true }, externo: interno }), ['sinalPago+1500', 'saldoRecebido+8500'])
  assert.deepEqual(chaves({ saldoWhats: { sinal_centavos: 1500, saldo_centavos: 8500 }, externo: interno }), ['sinalPago+1500', 'saldoDireto-8500'])
  assert.deepEqual(chaves({ externo: { estado: 'pendente', dados: { sinal: 150, saldo: 850 } } }), ['sinalPendente-150', 'saldoDireto-850'])
  assert.deepEqual(chaves({ externo: interno, plano: { sinal: 150, saldo: 850, pago: true } }), ['sinalPago+150', 'saldoNoEmbarque-850'])
  assert.deepEqual(chaves({ externo: interno, plano: { sinal: 150, saldo: 850, pago: true, recebido: true } }), ['sinalPago+150', 'saldoPago+850'])
  assert.deepEqual(chaves({ externo: interno, plano: { sinal: 1000, saldo: 0, pago: true } }), ['tudoPago+1000', 'nadaAPagar+'])
  assert.deepEqual(chaves({ externo: { estado: 'consultando' }, plano: { sinal: 1, saldo: 2, pago: true } }), [], 'enquanto confere, não afirma nada')
})

test('valores: reserva cancelada não cobra o saldo nem mostra sinal que não entrou', () => {
  const interno = { estado: 'interno' }
  assert.deepEqual(linhasDeValor({ encerrada: true, externo: interno, plano: { sinal: 150, saldo: 850, pago: false } }), [])
  assert.deepEqual(linhasDeValor({ encerrada: true, externo: interno, plano: { sinal: 150, saldo: 850, pago: true } }).map((l) => l.chave), ['sinalPago'])
  assert.deepEqual(linhasDeValor({ encerrada: true, externo: { estado: 'pendente', dados: { sinal: 150, saldo: 850 } } }), [])
  assert.deepEqual(linhasDeValor(), [])
})

test('detalhe tem situação própria para a expirada e textos nos três idiomas', () => {
  const tela = ler('pages/BookingDetail.jsx')
  assert.match(tela, /expired: +\{ label: t\('bookingDetailPg\.statusMeta\.expired'\)/)
  const idiomas = ['pt', 'en', 'es'].map((l) => JSON.parse(ler(`i18n/locales/${l}.json`)))
  const chaves = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? chaves(v, p + k + '.') : [p + k])).sort()
  for (const d of idiomas) {
    assert.deepEqual(chaves(d.bookingDetailPg), chaves(idiomas[0].bookingDetailPg))
    assert.equal(typeof d.bookings.status.expired, 'string')
  }
  for (const [, k] of tela.matchAll(/t\('bookingDetailPg\.([\w.]+)'/g)) assert.ok(k.split('.').reduce((o, x) => o?.[x], idiomas[0].bookingDetailPg), k)
})

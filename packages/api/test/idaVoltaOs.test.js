import assert from 'node:assert/strict'
import { test } from 'node:test'
import { trechosDasReservas } from '../src/services/idaVolta.js'
import { generateOrderPDF } from '../../operador/src/lib/orderPDF.js'

const HOJE = '2030-01-01'
function banco(tabelas, falha) {
  return { from(t) {
    let linhas = tabelas[t] || []
    const q = { select: () => q, in: (c, v) => { linhas = linhas.filter((l) => v.includes(l[c])); return q },
      then: (f, r) => Promise.resolve(falha === t ? { data: null, error: { code: '42P01' } } : { data: linhas, error: null }).then(f, r) }
    return q
  } }
}
const cot = (id, x) => ({ id, user_id: 'u', booking_id: null, status: 'paid', created_at: 'c1', origin_place_name: 'A', destination_place_name: 'B', service_date: '2030-01-10', service_time: '10:00:00', special_notes: null, ...x })
const volta = (x) => cot('qv', { origin_place_name: 'B', destination_place_name: 'A', service_date: '2030-01-15', service_time: '09:00:00', ...x })
const res = (id, x) => ({ id, booking_code: 'GJ-' + id, user_id: 'u', order_group_id: null, service_type: 'transfer', origin_text: 'A', destination_text: 'B', service_date: '2030-01-10', service_time: '10:00:00', status_commercial: 'paid', status_operational: 'assigned', ...x })
const pernas = [{ quote_id: 'qi', group_id: 'g', direction: 'ida' }, { quote_id: 'qv', group_id: 'g', direction: 'volta' }]
const ver = async (t, id = 'ida', falha) => (await trechosDasReservas(banco(t, falha), [id], HOJE)).get(id)

test('grupo do site: cada OS cita o outro trecho, com código quando confirmado', async () => {
  const t = { transfer_quotes: [cot('qi', { booking_id: 'ida' }), volta({ booking_id: 'vol' })], turiva_transfer_quote_group_legs: pernas, bookings: [res('ida'), res('vol', { service_date: '2030-01-15', service_time: '09:00:00' })] }
  assert.deepEqual(await ver(t), { direcao: 'ida', outro: { direcao: 'volta', situacao: 'confirmada', codigo: 'GJ-vol', origem: 'B', destino: 'A', data: '2030-01-15', hora: '09:00' } })
  assert.equal((await ver(t, 'vol')).direcao, 'volta'); assert.equal((await ver(t, 'vol')).outro.codigo, 'GJ-ida')
})

test('volta ainda não paga aparece sem código; cancelada, recusada ou vencida não aparece', async () => {
  const com = (v, b = []) => ({ transfer_quotes: [cot('qi', { booking_id: 'ida' }), volta(v)], turiva_transfer_quote_group_legs: pernas, bookings: [res('ida'), ...b] })
  const p = await ver(com({ status: 'quoted' })); assert.deepEqual([p.outro.situacao, p.outro.codigo], ['pendente', null])
  assert.equal((await ver(com({ status: 'accepted', booking_id: 'vol' }, [res('vol', { status_commercial: 'awaiting_payment', service_date: '2030-01-15' })]))).outro.situacao, 'pendente')
  assert.equal(await ver(com({ status: 'rejected' })), undefined)
  assert.equal(await ver(com({ status: 'quoted', expires_at: '2020-01-01T00:00:00Z' })), undefined)
  assert.equal(await ver(com({ status: 'pending_quote', service_date: '2029-12-30' })), undefined)
  assert.equal(await ver(com({ booking_id: 'vol' }, [res('vol', { status_commercial: 'cancelled' })])), undefined)
  assert.equal((await ver(com({ booking_id: 'vol' }, [res('vol', { status_operational: 'completed', service_date: '2029-12-01' })]))).outro.situacao, 'finalizada')
})

test('pedido na loja da agência: acha o par pelas observações, sem misturar clientes', async () => {
  const notaIda = 'Também pediu a volta: 15/01 às 09:00.', notaVolta = 'Volta do translado de 10/01 às 10:00.'
  const t = (v) => ({ transfer_quotes: [cot('qi', { booking_id: 'ida', special_notes: notaIda }), volta({ status: 'pending_quote', special_notes: notaVolta, ...v })], bookings: [res('ida')] })
  assert.equal((await ver(t({}))).outro.direcao, 'volta')
  assert.equal(await ver(t({ user_id: 'outra pessoa' })), undefined); assert.equal(await ver(t({ created_at: 'c2' })), undefined)
})

test('carrinho com o trajeto invertido, um trecho só e banco sem a tabela', async () => {
  const b = [res('ida', { order_group_id: 'p' }), res('vol', { order_group_id: 'p', origin_text: 'B', destination_text: 'A', service_date: '2030-01-20' })]
  assert.deepEqual([(await ver({ bookings: b })).direcao, (await ver({ bookings: b }, 'vol')).direcao], ['ida', 'volta'])
  assert.equal(await ver({ bookings: [...b, { ...b[1], id: 'vol2' }] }), undefined, 'dois pares possíveis: não adivinha')
  assert.equal(await ver({ bookings: [res('ida')] }), undefined)
  assert.equal((await ver({ bookings: b }, 'ida', 'transfer_quotes')).outro.codigo, 'GJ-vol')
})

test('PDF: selo do trecho e quadro do outro, sem repetir nas observações', () => {
  const b = { booking_code: 'GJ-IDA', service_type: 'transfer', booking_mode: 'private', origin_text: 'A', destination_text: 'B', people_count: 2, total_amount: 500, special_notes: 'Cadeirinha\nTambém pediu a volta: 15/01 às 09:00.',
    trecho: { direcao: 'ida', outro: { direcao: 'volta', situacao: 'confirmada', codigo: 'GJ-VOLTA', origem: 'Vila', destino: 'Aeroporto', data: '2030-01-15', hora: '09:00' } } }
  const txt = (x) => Buffer.from(generateOrderPDF(x, {}, null).output('arraybuffer')).toString('latin1')
  const ida = txt(b); for (const t of [/PRIVATIVO \xb7 IDA/, /VOLTA DESTE TRANSLADO/, /CONFIRMADA/, /15\/01\/2030/, /GJ-VOLTA/, /Cadeirinha/]) assert.match(ida, t)
  assert.doesNotMatch(ida, /pediu a volta/); assert.match(txt({ ...b, trecho: null }), /pediu a volta/)
  assert.match(txt({ ...b, trecho: { direcao: 'ida', outro: { ...b.trecho.outro, situacao: 'pendente', codigo: null } } }), /AINDA N\xc3O CONFIRMADA/)
})

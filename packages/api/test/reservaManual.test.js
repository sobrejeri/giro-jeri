import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import { criarReservaManual, baixaManual, FORMAS_MANUAIS } from '../src/services/reservaManual.js'
import { saldosDasReservas } from '../src/services/saldoReserva.js'
import { emCentavos } from '../src/routes/fechamentoWhatsapp.js'
import { foneLegivel } from '../src/lib/phone.js'
import { generateOrderPDF } from '../../operador/src/lib/orderPDF.js'

const ADMIN = { id: '00000000-0000-4000-8000-000000000001', user_type: 'admin' }
const AG = '00000000-0000-4000-8000-000000000002', OUTRA = '00000000-0000-4000-8000-000000000003'
const PASSEIO = '00000000-0000-4000-8000-0000000000a1', DA_AGENCIA = '00000000-0000-4000-8000-0000000000a2'
const ROTA = '00000000-0000-4000-8000-0000000000b1', TRANSFER = '00000000-0000-4000-8000-0000000000c1'

// Banco em memória com só o que o serviço usa.
function banco(extra = {}) {
  let n = 0
  const t = {
    users: [{ ...ADMIN, full_name: 'Turiva' }, { id: AG, user_type: 'operator', full_name: 'Agência Exemplo', is_active: true }, { id: OUTRA, user_type: 'operator', full_name: 'Parada', is_active: false },
      { id: '00000000-0000-4000-8000-000000000009', user_type: 'tourist', full_name: 'Cliente Teste', phone: '+5588988887777' }],
    tours: [{ id: PASSEIO, region_id: 'R1', owner_operator_id: null }, { id: DA_AGENCIA, region_id: 'R1', owner_operator_id: AG }],
    transfer_routes: [{ id: ROTA, origin_name: 'Aeroporto', destination_name: 'Vila', transfers: { region_id: 'R1' } }],
    transfers: [{ id: TRANSFER, region_id: 'R1', is_active: true }], bookings: [], payments: [], ...extra,
  }
  const from = (tabela) => {
    const linhas = t[tabela] || (t[tabela] = []); let filtros = [], novo = null, apaga = false
    const fim = () => {
      if (novo) {
        if (tabela === 'payments' && linhas.some((l) => l.gateway_transaction_id === novo.gateway_transaction_id)) return { data: null, error: { code: '23505' } }
        const l = { id: `00000000-0000-4000-9000-${String(++n).padStart(12, '0')}`, booking_code: `GJ-${n}`, ...novo }; linhas.push(l); return { data: [l], error: null }
      }
      const achou = linhas.filter((l) => filtros.every((f) => f(l)))
      if (apaga) t[tabela] = linhas.filter((l) => !achou.includes(l))
      return { data: achou, error: null }
    }
    const um = () => { const r = fim(); return { ...r, data: r.data?.[0] ?? null } }
    const q = { select: () => q, limit: () => q, insert: (v) => { novo = v; return q }, delete: () => { apaga = true; return q },
      eq: (c, v) => { filtros.push((l) => l[c] === v); return q }, in: (c, v) => { filtros.push((l) => v.includes(l[c])); return q },
      or: (s) => { const p = s.split(',').map((x) => x.split('.eq.')); filtros.push((l) => p.some(([c, v]) => l[c] === v)); return q },
      single: async () => um(), maybeSingle: async () => um(), then: (f, r) => Promise.resolve(fim()).then(f, r) }
    return q
  }
  return { from, t }
}
const aprovar = (db) => async (p) => { const l = db.t.payments.find((x) => x.id === p.id); l.status = 'approved'; db.t.bookings.find((b) => b.id === p.booking_id).status_commercial = 'paid' }
const corpo = (o = {}) => ({ customer_name: 'Pessoa Nova', customer_phone: '(88) 97777-3344', service_type: 'tour', service_id: PASSEIO, origin_text: 'Pousada Exemplo',
  service_date: '2030-01-10', service_time: '09:00', people_count: 2, total_amount: 600, payment_status: 'pending', ...o })
const criar = (db, o, op = {}) => criarReservaManual(db, { corpo: corpo(o), admin: ADMIN, aprovar: aprovar(db), hoje: '2030-01-05', ...op })
const recusa = (p, texto) => assert.rejects(p, (e) => { assert.match(e.errors?.[0]?.message || e.message, texto); return true })

test('reserva manual a receber: nasce completa, sem pagamento e na conta de quem atende', async () => {
  const db = banco(), r = await criar(db, { operator_id: AG, notes: 'Buggy azul' }), b = db.t.bookings[0]
  assert.equal(r.paga, false)
  assert.deepEqual([b.region_id, b.service_id, b.operator_id, b.source_channel, b.status_commercial, b.status_operational, b.special_notes, b.pickup_place_name],
    ['R1', PASSEIO, AG, 'admin_manual', 'awaiting_payment', 'assigned', 'Buggy azul', 'Pousada Exemplo'])
  assert.ok(!('notes' in b), 'bookings não tem coluna notes')
  assert.equal(db.t.payments.length, 0)
})

test('já paga em dinheiro: um pagamento sem taxa, com a forma registrada', async () => {
  const db = banco(), r = await criar(db, { payment_status: 'paid', payment_method: 'dinheiro' }), p = db.t.payments[0]
  assert.equal(r.paga, true); assert.equal(db.t.bookings[0].status_commercial, 'paid')
  assert.deepEqual([p.gateway_name, p.payment_method, p.gateway_fee_amount, p.amount_gross, p.raw_response_json.forma], ['manual', null, 0, 600, 'dinheiro'])
})

test('formas de pagamento usam só valores que o banco aceita', () => {
  for (const v of Object.values(FORMAS_MANUAIS)) assert.ok([null, 'pix', 'credit_card', 'debit_card'].includes(v))
})

test('se o pagamento falha, a reserva não fica pela metade', async () => {
  const db = banco()
  await assert.rejects(criar(db, { payment_status: 'paid', payment_method: 'pix' }, { aprovar: async () => { throw new Error('falhou') } }), /falhou/)
  assert.equal(db.t.bookings.length, 0)
})

test('rota do catálogo, outro trajeto e cliente já cadastrado', async () => {
  const db = banco()
  await criar(db, { service_type: 'transfer', service_id: ROTA, origin_text: null, booking_mode: 'shared' })
  await criar(db, { service_type: 'transfer', service_id: '', origin_text: 'A', destination_text: 'B', customer_phone: '88 98888-7777', customer_name: 'Outro Nome' })
  const [a, b] = db.t.bookings
  assert.deepEqual([a.origin_text, a.destination_text, a.booking_mode], ['Aeroporto', 'Vila', 'private'])
  assert.deepEqual([b.service_id, b.origin_text, b.destination_text, b.special_notes], [TRANSFER, 'A', 'B', 'Cliente: Outro Nome'])
  assert.equal(db.t.users.filter((u) => u.phone === '+5588988887777').length, 1, 'não duplica o cadastro')
})

test('recusas em português claro', async () => {
  const db = banco()
  await recusa(criar(db, { service_time: '' }), /horário/)
  await recusa(criar(db, { customer_phone: '12345678' }), /WhatsApp inválido/)
  await recusa(criar(db, { service_date: '2030-01-04' }), /já passou/)
  await recusa(criar(db, { service_type: 'transfer', service_id: '', origin_text: '' }), /rota/)
  await recusa(criar(db, { service_id: DA_AGENCIA }), /só ela pode atender/)
  await recusa(criar(banco({ transfer_routes: [{ id: ROTA, origin_name: 'A', destination_name: 'B', owner_operator_id: AG, transfers: { region_id: 'R1' } }] }), { service_type: 'transfer', service_id: ROTA }), /só ela pode atender/)
  await recusa(criar(db, { operator_id: OUTRA }), /não está ativa/)
  assert.equal(db.t.bookings.length, 0)
  await criar(db, { service_date: '2030-01-04', payment_status: 'paid', payment_method: 'pix' })
  assert.equal(db.t.bookings.length, 1, 'serviço já feito e pago pode ser registrado')
})

test('baixa manual: só reserva do Admin aguardando pagamento, e uma vez só', async () => {
  const db = banco(); await criar(db); const id = db.t.bookings[0].id
  const dar = (o = {}) => baixaManual(db, { corpo: { booking_id: id, payment_method: 'transferencia', ...o }, admin: ADMIN, aprovar: aprovar(db) })
  await recusa(dar({ payment_method: 'cash' }), /forma de pagamento/)
  assert.equal((await dar()).ok, true)
  await recusa(dar(), /já foi registrado/)
  assert.equal(db.t.payments.length, 1)
  db.t.bookings.push({ id: AG, source_channel: 'app', status_commercial: 'awaiting_payment', total_amount: 10 })
  await recusa(dar({ booking_id: AG }), /criadas pelo Admin/)
})

test('baixa interrompida no meio retoma o mesmo pagamento', async () => {
  const db = banco(); await criar(db); const id = db.t.bookings[0].id, c = { corpo: { booking_id: id, payment_method: 'pix' }, admin: ADMIN }
  await assert.rejects(baixaManual(db, { ...c, aprovar: async () => { throw new Error('caiu') } }))
  await baixaManual(db, { ...c, aprovar: aprovar(db) })
  assert.deepEqual(db.t.payments.map((p) => p.status), ['approved'])
})

test('confirmar pagamento na mão é só do Admin, sem taxa de gateway', () => {
  const src = fs.readFileSync(new URL('../src/routes/payments.js', import.meta.url), 'utf8'), rota = src.slice(src.indexOf("router.post('/manual-confirm'"))
  assert.match(rota.slice(0, 700), /user_type !== 'admin'\) return res\.status\(403\)/)
  assert.match(src, /gateway_name === 'manual' \? 0/)
})

test('"1.500" na baixa do WhatsApp é mil e quinhentos, não R$ 1,50', () => {
  for (const [v, c] of [['1.500', 150000], ['1.500,50', 150050], ['1500', 150000], ['90,5', 9050], [600, 60000], ['12.5', 1250]]) assert.equal(emCentavos(v), c, String(v))
})

test('saldo da reserva: plano de sinal, com e sem recebimento', async () => {
  const db = banco({ booking_sinal_plans: [{ booking_id: 'a', total_centavos: 38050, sinal_centavos: 5708, saldo_centavos: 32342 }, { booking_id: 'b', total_centavos: 100, sinal_centavos: 15, saldo_centavos: 85 }], turiva_revisao_sinal: [{ booking_id: 'b', recebido_em: '2030-01-01' }] })
  const m = await saldosDasReservas(db, ['a', 'b', 'c'])
  assert.deepEqual([m.get('a').saldo_centavos, m.get('a').saldo_recebido, m.get('b').saldo_recebido, m.has('c')], [32342, false, true, false])
})

test('OS em PDF: saldo a receber, agência no cabeçalho e grupo grande em mais folhas', () => {
  const b = { booking_code: 'GJ-TESTE', service_type: 'tour', booking_mode: 'private', service_name: 'Passeio Exemplo', service_date: '2030-01-10', service_time: '10:00', people_count: 2,
    pickup_place_name: 'Pousada Exemplo', total_amount: 500, users: { full_name: 'Cliente Teste', phone: '+5588988887777' }, saldo: { sinal_centavos: 7500, saldo_centavos: 42500 } }
  const form = { executor_role: 'driver', real_vehicle_text: 'ABC-1D23', driver_name: 'Motorista Exemplo', driver_phone: '88966661111' }, op = { name: 'Agência Exemplo', cnpj: '12345678000195' }
  const doc = (x) => generateOrderPDF(x, form, op), txt = (d) => Buffer.from(d.output('arraybuffer')).toString('latin1')
  const sinal = txt(doc(b)), pago = txt(doc({ ...b, saldo: null }))
  assert.match(sinal, /SALDO A RECEBER NO EMBARQUE/); assert.doesNotMatch(sinal, /PAGAMENTO CONFIRMADO/)
  assert.match(pago, /PAGAMENTO CONFIRMADO/); assert.match(sinal, /CNPJ: 12\.345\.678\/0001-95/); assert.match(sinal, /\+55 88 98888-7777/)
  assert.deepEqual([doc(b).getNumberOfPages(), doc({ ...b, people_count: 30 }).getNumberOfPages()], [1, 2])
})

test('OS em PDF: passageiros na mesma folha, finalizada sem linhas em branco e texto limpo', () => {
  const p = (nome, cpf) => ({ nome, cpf }), form = { executor_role: 'pilot', driver_name: 'Piloto Exemplo' }
  const b = { booking_code: 'GJ-TESTE', service_type: 'transfer', service_name: 'Fortaleza → Vila 🚁 Exemplo', origin_text: 'Fortaleza', destination_text: 'Vila Exemplo', people_count: 2, total_amount: 800, users: { full_name: 'Cliente Teste' } }
  const gera = (x, op = null) => { const d = generateOrderPDF(x, form, op); return [d.getNumberOfPages(), Buffer.from(d.output('arraybuffer')).toString('latin1')] }
  const [folhas, ordem] = gera({ ...b, dados_ordem: { total_centavos: 80000, sinal_centavos: 12000, saldo_centavos: 68000, responsavel: p('Cliente Teste', '000.000.000-19'), responsavel_viaja: true, passageiros: [p('Pessoa Dois', '111.111.111-22')] } })
  assert.equal(folhas, 1); for (const t of [/Pessoa Dois/, /111\.111\.111-22/, /SINAL CONFIRMADO/, /SALDO DIRETO AO PRESTADOR/, /PILOTO/, /Fortaleza \x9b Vila Exemplo/]) assert.match(ordem, t)
  const [, aberta] = gera(b), [, fim] = gera({ ...b, status_operational: 'completed' }), [, cancelada] = gera({ ...b, status_commercial: 'cancelled' })
  assert.match(aberta, /Apresentar documento/); assert.doesNotMatch(fim, /Apresentar documento/); assert.match(fim, /FINALIZADO/)
  assert.match(cancelada, /RESERVA CANCELADA/); assert.doesNotMatch(cancelada, /PAGAMENTO CONFIRMADO/)
  assert.match(gera(b, { name: 'Agência', logoBase64: 'data:image/png;base64,quebrado' })[1], /GJ-TESTE/, 'logo inválido não derruba a OS')
})

test('telefone legível', () => {
  assert.equal(foneLegivel('5588977772222'), '+55 88 97777-2222'); assert.equal(foneLegivel('88977772222'), '+55 88 97777-2222'); assert.equal(foneLegivel(''), '')
})

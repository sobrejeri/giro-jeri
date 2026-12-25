import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpfCompletoNaOs, fechamentosWhatsapp, resumoOsWhatsapp } from '../src/services/fechamentoWhatsappOs.js'

const dados = { booking_id: 'cotacao-teste', total_centavos: '10000', pago_centavos: '1500', saldo_centavos: '8500', passageiros: [
  { nome: 'Cliente Fictício', cpf: '52998224725', telefone: 'nunca propagar' },
  { nome: 'Passageiro Fictício', cpf: '12345678900' },
], referencia: 'nunca propagar' }

test('OS das duas vias usa os centavos do fechamento e máscara, sem dados extras', () => {
  const ordem = resumoOsWhatsapp(dados)
  assert.deepEqual(ordem, {
    total_centavos: 10000, sinal_centavos: 1500, saldo_centavos: 8500, saldo_recebido: false,
    responsavel: { nome: 'Cliente Fictício', cpf: '***.***.***-25' }, responsavel_viaja: true,
    passageiros: [{ nome: 'Passageiro Fictício', cpf: '***.***.***-00' }],
  })
  assert.equal(resumoOsWhatsapp({ ...dados, saldo_recebido_em: '2026-12-16T19:00:00Z' }).saldo_recebido, true)
  assert.equal(resumoOsWhatsapp(null), null)
})

test('OS para fiscalização: CPF completo e formatado quando pedido, sem dados extras', () => {
  const ordem = resumoOsWhatsapp(dados, { cpfCompleto: true })
  assert.deepEqual(ordem.responsavel, { nome: 'Cliente Fictício', cpf: '529.982.247-25' })
  assert.deepEqual(ordem.passageiros, [{ nome: 'Passageiro Fictício', cpf: '123.456.789-00' }])
  assert.doesNotMatch(JSON.stringify(ordem), /nunca propagar/)
})

test('PDF da OS: CPF completo até o dia seguinte ao serviço, depois mascarado', () => {
  assert.equal(cpfCompletoNaOs('2026-12-17', new Date('2026-12-16T12:00:00-03:00')), true)
  assert.equal(cpfCompletoNaOs('2026-12-17', new Date('2026-12-18T23:00:00-03:00')), true)
  assert.equal(cpfCompletoNaOs('2026-12-17', new Date('2026-12-19T00:30:00-03:00')), false)
  assert.equal(cpfCompletoNaOs(null), false)
  const admin = readFileSync(new URL('../src/routes/admin.js', import.meta.url), 'utf8')
  assert.doesNotMatch(admin, /cpfCompleto:/)
})

test('não confunde reserva comum com fechamento e não oculta falha real do banco', async () => {
  const db = (error) => ({ from: () => ({ select: () => ({ in: (_campo, ids) =>
    ({ data: ids.includes(dados.booking_id) ? [dados] : [], error }) }) }) })
  const porReserva = await fechamentosWhatsapp(db(), ['reserva-comum', dados.booking_id], true)
  assert.equal(porReserva.has('reserva-comum'), false)
  assert.equal(porReserva.has(dados.booking_id), true)
  assert.equal((await fechamentosWhatsapp(db({ code: 'PGRST205' }), [dados.booking_id])).size, 0)
  await assert.rejects(fechamentosWhatsapp(db(new Error('Falha no banco')), [dados.booking_id]), /Falha no banco/)
})

test('despacho monta as duas vias, o recado interno só na do prestador, e informa falha de aceitação', async (t) => {
  const { notifyDispatchOS } = await import('../src/services/whatsapp.js')
  const { verifyOsToken } = await import('../src/lib/osToken.js')
  const { foneDespachoWhatsapp } = await import('../src/services/fechamentoWhatsappOs.js')
  assert.equal(foneDespachoWhatsapp('(88) 99999-0001'), '5588999990001')
  assert.equal(foneDespachoWhatsapp('+55 88 99999-0001'), '5588999990001')
  assert.equal(foneDespachoWhatsapp('8888'), null)
  process.env.SIGNUP_TOKEN_SECRET = 'exclusivo-para-teste-sem-envio-real'
  for (const k of ['ZAPI_INSTANCE_ID', 'ZAPI_INSTANCE_TOKEN', 'ZAPI_CLIENT_TOKEN']) process.env[k] = 'somente-teste'
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, opt) => {
    assert.match(url, /\/send-text$/)
    requests.push(JSON.parse(opt.body))
    return { ok: requests.at(-1).phone !== '5588999990002' }
  })
  const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () =>
    ({ data: { full_name: 'Cliente Fictício', phone: '88999990001' } }) }) }) }) }
  const result = await notifyDispatchOS(db, {
    booking: { id: '60000000-0000-4000-a000-000000000999', user_id: 'teste', booking_code: 'TESTE-OS',
      service_type: 'transfer', service_date: '2026-12-20', service_time: '09:40', people_count: 2,
      origin_text: 'Origem de teste', destination_text: 'Destino de teste' },
    assignment: { driver_name: 'Prestador de teste', driver_phone: '5588999990002', real_vehicle_text: 'Veículo teste', dispatch_notes: 'RECADO INTERNO' },
  })
  assert.deepEqual(result, { sent: false, clienteAceito: true, executorAceito: false })
  assert.deepEqual(requests.map(r => r.phone), ['5588999990001', '5588999990002'])
  const links = requests.map(r => r.message.match(/\/os\/([\w.-]+)/)?.[1])
  // Mesma OS, links diferentes: a via do cliente não abre o recado interno.
  assert.equal(verifyOsToken(links[0]).booking_id, verifyOsToken(links[1]).booking_id)
  assert.deepEqual([verifyOsToken(links[0]).via, verifyOsToken(links[1]).via], ['cliente', undefined])
  assert.deepEqual(requests.map(r => r.message.includes('RECADO INTERNO')), [false, true])
  assert.equal(verifyOsToken(links[1]).booking_id, '60000000-0000-4000-a000-000000000999')
  assert.ok(requests.every(r => /20\/12\/2026 às 09:40/.test(r.message) && /Origem de teste/.test(r.message) && /Destino de teste/.test(r.message)))
})

test('link assinado serve a OS sem login e sem CPF integral', async (t) => {
  const { createServer } = await import('node:http')
  const once = (await import('node:events')).once
  const express = (await import('express')).default
  const payloads = {
    bookings: [{ id: dados.booking_id, booking_code: 'TESTE-OS', service_type: 'transfer', origin_text: 'Fortaleza',
      destination_text: 'Jericoacoara', operator_id: 'operador', user_id: 'cliente' }],
    operational_assignments: [{ driver_name: 'Prestador Fictício', driver_phone: '5588999990002', real_vehicle_text: 'Veículo de teste', executor_role: 'driver' }],
    booking_vehicles: [], turiva_fechamentos_whatsapp: [dados],
  }
  const http = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const tabela = url.pathname.split('/').at(-1)
    res.setHeader('Content-Type', 'application/json')
    if (tabela === 'users') return res.end(JSON.stringify(
      url.searchParams.get('id') === 'eq.operador'
        ? [{ full_name: 'Operador Fictício', document_number: '12345678900' }]
        : [{ full_name: 'Cliente Fictício' }]))
    if (Object.hasOwn(payloads, tabela)) return res.end(JSON.stringify(payloads[tabela]))
    res.writeHead(500).end(JSON.stringify({ message: 'Consulta inesperada' }))
  }).listen(0, '127.0.0.1')
  t.after(() => http.close())
  await once(http, 'listening')
  process.env.SUPABASE_URL = `http://127.0.0.1:${http.address().port}`
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'somente-teste-local'
  const { signOsToken } = await import('../src/lib/osToken.js')
  const { default: rota } = await import('../src/routes/os.js')
  const server = express().use('/api/os', rota).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const base = `http://127.0.0.1:${server.address().port}/api/os/`
  const token = signOsToken(dados.booking_id)
  const response = await fetch(base + token)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'private, no-store')
  const raw = await response.text()
  assert.ok(!raw.includes('52998224725') && !raw.includes('12345678900'))
  const os = JSON.parse(raw)
  assert.equal(os.dados_ordem.saldo_centavos, 8500)
  assert.equal(os.dados_ordem.passageiros[0].nome, 'Passageiro Fictício')
  assert.equal(os.assignment.driver_name, 'Prestador Fictício')
  assert.equal((await fetch(base + token + 'x')).status, 400)
})

test('na conta do turista, sinal confirmado não aparece como total pago e não expõe passageiros', async () => {
  const { saldoPublicoWhatsapp } = await import('../src/services/fechamentoWhatsappOs.js')
  const { rotuloDoTotal } = await import('../../turista/src/lib/statusReserva.js')
  const saldo = saldoPublicoWhatsapp(dados)
  assert.deepEqual(Object.keys(saldo), ['total_centavos','sinal_centavos','saldo_centavos','saldo_recebido'])
  const reserva = { status_commercial: 'paid', saldo_whatsapp: saldo }
  assert.equal(rotuloDoTotal('confirmed', reserva), 'Total da reserva')
  assert.equal(rotuloDoTotal('confirmed', { ...reserva, saldo_whatsapp: { ...saldo, saldo_recebido: true } }), 'Total pago')
})

// Bugs achados simulando pelas telas uma reserva de cada serviço e uma cotação
// de cada tipo, do pedido à conclusão (dez/2026).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { sinalDe, restanteDe, reais } from '../../turista/src/lib/sinal.js'
import { sinalEmAberto, rotuloDoTotal, podeAvaliarServico } from '../../turista/src/lib/statusReserva.js'
import { antesDaData, emAndamento } from '../../operador/src/lib/agendaOperacao.js'
import { papelSugerido } from '../../operador/src/lib/papelExecutor.js'
import { nomesDasCotacoesDePasseio, attachServiceDetails } from '../src/services/serviceDetails.js'

const ler = (p) => readFile(new URL('../../' + p, import.meta.url), 'utf8')
const nbsp = (s) => s.replace(/\u00a0/g, ' ')

test('sinal e restante fecham o total em centavos', () => {
  for (const total of [80, 95, 209, 380.5, 330, 1749, 0.07]) {
    assert.equal(Math.round((sinalDe(total) + restanteDe(total)) * 100), Math.round(total * 100))
  }
  assert.equal(sinalDe(330), 49.5)
  assert.equal(sinalDe(209), 31.35)
  assert.equal(nbsp(reais(49.5)), 'R$ 49,50')
  assert.equal(nbsp(reais(1749)), 'R$ 1.749')
})

test('com sinal pago e saldo aberto a reserva não diz "Total pago"', () => {
  const b = { status_commercial: 'paid', payment_model: 'deposit', status_operational: 'dispatched' }
  assert.equal(sinalEmAberto(b), true)
  assert.equal(rotuloDoTotal('confirmed', b), 'Total da reserva')
  assert.equal(rotuloDoTotal('completed', { ...b, status_operational: 'completed' }), 'Total pago')
  assert.equal(rotuloDoTotal('confirmed', { ...b, payment_model: null }), 'Total pago')
  assert.equal(rotuloDoTotal('confirmed', { ...b, saldo_whatsapp: { saldo_centavos: 100, saldo_recebido: true } }), 'Total pago')
})

test('só avalia depois do serviço: nem antes, nem no próprio dia', async () => {
  const b = (service_date, extra = {}) => ({ status_commercial: 'paid', status_operational: 'assigned', service_date, ...extra })
  assert.equal(podeAvaliarServico(b('2026-12-24'), '2026-12-23'), false)
  assert.equal(podeAvaliarServico(b('2026-12-23'), '2026-12-23'), false)
  assert.equal(podeAvaliarServico(b('2026-12-22'), '2026-12-23'), true)
  assert.equal(podeAvaliarServico(b('2026-12-23', { status_operational: 'completed' }), '2026-12-23'), true)
  assert.equal(podeAvaliarServico(b('2026-12-22', { status_commercial: 'awaiting_payment' }), '2026-12-23'), false)
  assert.match(await ler('api/src/routes/reviews.js'), /booking\.service_date < todayIsoFortaleza\(\)/)
})

const banco = (tabelas) => ({ from: (t) => ({ select: () => ({ in: async (col, ids) => ({ data: (tabelas[t] || []).filter((x) => ids.includes(x[col])) }) }) }) })

test('reserva vinda de cotação de passeio tem nome', async () => {
  const db = banco({
    tour_quotes: [{ id: 'q1', tour_id: 't1' }, { id: 'q2', tour_id: null }],
    tours: [{ id: 't1', name: 'Litoral Leste' }],
  })
  const nomes = await nomesDasCotacoesDePasseio(db, ['q1', 'q2', 'x'])
  assert.deepEqual([...nomes], [['q1', 'Litoral Leste'], ['q2', 'Passeio personalizado']])
  const [a, c] = await attachServiceDetails(db, [
    { service_type: 'tour', service_id: 'q1' }, { service_type: 'tour', service_id: 't1' }])
  assert.equal(a.service_name, 'Litoral Leste')
  assert.equal(c.service_name, 'Litoral Leste')
  assert.equal((await nomesDasCotacoesDePasseio(db, [])).size, 0)
})

test('aceitar a cotação leva veículo, observações e recado do operador', async () => {
  const translado = await ler('api/src/routes/transfers.js'), passeio = await ler('api/src/routes/tourQuotes.js')
  assert.match(translado, /special_notes:\s+\[quote\.special_notes,\s+quote\.quote_notes \? `Combinado com o operador:/)
  assert.match(passeio, /quote\.quote_notes \? `Combinado com o operador:/)
  assert.match(passeio, /destination_text:\s+roteiroTexto\(\{ stops: quote\.stops \}\)/)
  assert.match(await ler('api/src/routes/operator.js'), /order_group_id, region_id,\s+special_notes/)
  for (const f of ['pages/Reservas.jsx', 'components/ResumoHoje.jsx', 'components/DespacharModal.jsx']) {
    assert.match(await ler('operador/src/' + f), /Pedido do cliente/, f)
  }
})

test('valor da cotação e do repasse usa o campo de dinheiro', async () => {
  const campo = await ler('operador/src/components/ui/InputDinheiro.jsx')
  assert.match(campo, /mascaraDinheiro/)
  for (const f of ['pages/Reservas.jsx', 'components/DespacharModal.jsx', 'components/RepassesMotoristas.jsx', 'pages/Estacionamento.jsx']) {
    assert.match(await ler('operador/src/' + f), /<InputDinheiro/, f)
  }
})

test('vaga paga: a lista não reabre pedindo pagamento', async () => {
  const pag = await ler('turista/src/pages/EstacionamentoPagamento.jsx')
  assert.match(pag, /removeQueries/)
  assert.match(pag, /onPago=\{pago\}/)
  assert.match(await ler('turista/src/pages/Bookings.jsx'), /Pagar \{reais\(r\.total_amount\)\}/)
})

test('editar um serviço não muda a ordem do carrinho', async () => {
  const c = await ler('turista/src/contexts/CartContext.jsx')
  assert.match(c, /prev\.map\(\(i\) => \(i\.id === item\.id \? novo : i\)\)/)
  assert.doesNotMatch(c, /\[\.\.\.rest,/)
})

test('aviso de versão nova não cobre o pagamento', async () => {
  assert.match(await ler('turista/src/components/UpdatePrompt.jsx'), /checkout\|pagar/)
})

test('voo sugere piloto no despacho', () => {
  assert.equal(papelSugerido({ service_name: 'Voo Panorâmico Jeri — 10 min' }), 'pilot')
  assert.equal(papelSugerido({ service_name: 'Litoral Leste Tradicional' }), 'driver')
})

test('painel do operador: em andamento e saldo antes de concluir', async () => {
  const r = [{ id: 1, status_operational: 'in_progress', status_commercial: 'paid' }, { id: 2, status_operational: 'dispatched', status_commercial: 'paid' }]
  assert.deepEqual(emAndamento(r).map((b) => b.id), [1])
  const ce = await ler('operador/src/components/ConfirmarExecutor.jsx')
  assert.match(ce, /acao: ?'receber'/)
  assert.match(ce, /conferido: ?true/)
})

test('lista do cliente recebe modelo de pagamento e sinal; despacho diz o papel', async () => {
  const b = await ler('api/src/routes/bookings.js')
  assert.match(b, /anexarSinal/)
  assert.match(b, /executor_role \|\| 'driver'/)
})

test('iniciar antes da data: avisa quantos dias faltam; hoje e atrasado não', async () => {
  const b = (service_date) => ({ service_date })
  assert.equal(antesDaData(b('2026-12-24'), '2026-12-23'), 'amanhã, 24/12')
  assert.equal(antesDaData(b('2026-12-28'), '2026-12-23'), 'em 28/12, daqui a 5 dias')
  assert.equal(antesDaData(b('2027-01-02'), '2026-12-31'), 'em 02/01, daqui a 2 dias')
  assert.equal(antesDaData(b('2026-12-23'), '2026-12-23'), null)
  assert.equal(antesDaData(b('2026-12-20'), '2026-12-23'), null)
  assert.equal(antesDaData(null, '2026-12-23'), null)
  const painel = await ler('operador/src/pages/Dashboard.jsx')
  assert.match(painel, /antesDaData\(confirmStart, TODAY\)/)
  assert.match(painel, /Iniciar mesmo assim/)
})

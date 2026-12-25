// Agenda (calendário) da tela de Operações do operador: o que é vencida,
// urgente e aguardando pagamento. Regras puras em operador/src/lib/agendaOperacao.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { situacaoReserva, marcasPorDia, resumoAlertas, semanasDoMes, ordenarPorAcao, proximasSaidas, proximaSaida } from '../../operador/src/lib/agendaOperacao.js'

const agora = new Date('2026-12-16T09:00:00')
const R = (x) => ({ status_commercial: 'paid', status_operational: 'assigned', service_date: '2026-12-20', service_time: '08:00:00', operational_assignments: [], ...x })
const os = [{ driver_name: 'Zé', real_vehicle_text: 'Buggy' }]

test('não paga: vence quando o dia do serviço acaba (mesma regra do servidor)', () => {
  const np = (d) => situacaoReserva(R({ status_commercial: 'awaiting_payment', service_date: d }), agora)
  assert.equal(np('2026-12-15').nivel, 'vencida')
  assert.deepEqual(np('2026-12-16'), { nivel: 'urgente', motivo: 'Pagamento vence hoje' })
  assert.deepEqual(np('2026-12-17'), { nivel: 'urgente', motivo: 'Pagamento vence amanhã' })
  assert.equal(np('2026-12-20').nivel, 'pagamento')
  assert.equal(situacaoReserva(R({ status_commercial: 'payment_failed', service_date: '2026-12-16' }), agora).nivel, 'urgente')
})

test('paga: horário passou sem iniciar = vencida; sem despacho nas próximas 24h = urgente', () => {
  assert.equal(situacaoReserva(R({ service_date: '2026-12-16', service_time: '08:00:00' }), agora).nivel, 'vencida')
  assert.equal(situacaoReserva(R({ service_date: '2026-12-16', service_time: '08:00:00', status_operational: 'in_progress' }), agora).nivel, 'ok')
  assert.equal(situacaoReserva(R({ service_date: '2026-12-17', service_time: '07:00:00' }), agora).nivel, 'urgente')
  assert.equal(situacaoReserva(R({ service_date: '2026-12-17', service_time: '07:00:00', operational_assignments: os }), agora).nivel, 'ok')
  assert.equal(situacaoReserva(R({ service_date: '2026-12-20' }), agora).nivel, 'ok')
})

test('fora da agenda: ainda não aceita; concluída e cancelada aparecem como tal', () => {
  assert.equal(situacaoReserva(R({ status_commercial: 'awaiting_acceptance' }), agora), null)
  assert.equal(situacaoReserva(R({ status_operational: 'completed' }), agora).nivel, 'concluida')
  assert.equal(situacaoReserva(R({ status_commercial: 'cancelled', status_operational: 'cancelled' }), agora).nivel, 'cancelada')
})

test('marcas por dia guardam a pior situação; alertas contam só o que pede ação', () => {
  const lista = [
    R({ id: 1, service_date: '2026-12-16', service_time: '08:00:00' }),                       // vencida
    R({ id: 2, service_date: '2026-12-16', service_time: '18:00:00', operational_assignments: os }), // ok
    R({ id: 3, status_commercial: 'awaiting_payment', service_date: '2026-12-22' }),          // pagamento
    R({ id: 4, status_commercial: 'awaiting_acceptance', service_date: '2026-12-22' }),       // fora
  ]
  const m = marcasPorDia(lista, agora)
  assert.deepEqual(m.get('2026-12-16'), { total: 2, niveis: { vencida: 1, ok: 1 }, pior: 'vencida' })
  assert.deepEqual(m.get('2026-12-22'), { total: 1, niveis: { pagamento: 1 }, pior: 'pagamento' })
  assert.deepEqual(resumoAlertas(lista, agora), { vencida: 1, urgente: 0, pagamento: 1 })
  assert.deepEqual(ordenarPorAcao(lista.slice(0, 3), agora).map((b) => b.id), [1, 3, 2])
})

test('calendário: semanas de domingo a sábado cobrindo o mês todo', () => {
  const dez = semanasDoMes(2026, 11)
  assert.equal(dez[0][0].iso, '2026-11-29'); assert.equal(dez[0][2].iso, '2026-12-01')
  assert.ok(dez.every((s) => s.length === 7))
  assert.equal(dez.flat().filter((d) => d.doMes).length, 31)
  assert.equal(dez.at(-1).at(-1).iso, '2027-01-02')
})

test('tela: agenda é a visão padrão, com a lista ainda disponível', () => {
  const tela = fs.readFileSync(new URL('../../operador/src/pages/Dashboard.jsx', import.meta.url), 'utf8')
  assert.match(tela, /<AgendaOperacao\b/)
  assert.match(tela, /visao === 'agenda'/)
  assert.match(tela, /operacoes_visao/)
  // Alertas na fileira de filtros (dono, 16/12/2026): sem os cartões grandes repetidos.
  assert.match(tela, /t\.key === 'active' && visao === 'agenda' && tab !== 'novas' && ALERTAS\.map/)
  assert.match(tela, /filtro=\{alerta\}\s*onFiltro=\{setAlerta\}/)
  const agenda = fs.readFileSync(new URL('../../operador/src/components/AgendaOperacao.jsx', import.meta.url), 'utf8')
  assert.match(agenda, /\.sort\(\(a, b\) => String\(a\.service_time \|\| ''\)\.localeCompare/, 'no dia, ordem de horário (linha do tempo)')
  assert.match(agenda, /NIVEIS\[m\.pior\]\.texto/, 'cada dia mostra quantas reservas tem, na cor da pior situação')
  assert.match(agenda, /localStorage\.getItem\('agenda_semana'\)/, 'mês ou só a semana, guardado no aparelho')
  assert.match(agenda, /onTouchEnd=\{fimDoToque\}/, 'deslizar troca de mês ou semana')
  assert.doesNotMatch(agenda, /aria-label="Reservas que pedem ação"/, 'os cartões grandes de alerta saíram')
})

test('topo de Operações: faixa Hoje, próxima saída e o que pede ação', async () => {
  const { resumoDoDia, proximaSaida, quandoSai } = await import('../../operador/src/lib/agendaOperacao.js')
  const agora = new Date('2026-12-16T09:00:00')
  const R = (x) => ({ status_commercial: 'paid', status_operational: 'assigned', service_time: '08:00:00', operational_assignments: [], total_amount: 100, ...x })
  const os = [{ driver_name: 'Zé' }]
  const lista = [
    R({ id: 'a', service_date: '2026-12-16', service_time: '06:30:00', total_amount: 480 }),                     // hoje, passou (vencida)
    R({ id: 'b', service_date: '2026-12-16', service_time: '10:15:00', operational_assignments: os }),           // hoje, despachada → próxima
    R({ id: 'c', service_date: '2026-12-16', service_time: '18:00:00', status_commercial: 'awaiting_payment' }), // hoje, não paga
    R({ id: 'd', service_date: '2026-12-16', status_commercial: 'cancelled', status_operational: 'cancelled' }), // não conta
    R({ id: 'e', service_date: '2026-12-16', status_commercial: 'awaiting_acceptance' }),                       // não conta
    R({ id: 'f', service_date: '2026-12-18', service_time: '07:00:00' }),
  ]
  assert.deepEqual(resumoDoDia(lista, agora), { servicos: 3, concluidos: 0, valor: 580, aReceber: 100, semDespacho: 1 }, 'não paga não entra no valor pago')
  const feita = R({ id: 'g', service_date: '2026-12-16', status_operational: 'completed', operational_assignments: os })
  assert.deepEqual(resumoDoDia([feita], agora), { servicos: 1, concluidos: 1, valor: 100, aReceber: 0, semDespacho: 0 })
  const zap = (saldo_recebido) => resumoDoDia([{ ...feita, dados_ordem: { saldo_centavos: 8500, saldo_recebido } }], agora)
  assert.deepEqual([zap(false).valor, zap(false).aReceber], [15, 85], 'saldo do embarque só conta depois de recebido')
  assert.deepEqual([zap(true).valor, zap(true).aReceber], [100, 0])
  const pix = (saldo_recebido) => resumoDoDia([{ ...feita, saldo: { saldo_centavos: 8500, saldo_recebido } }], agora)
  assert.deepEqual([pix(false).valor, pix(false).aReceber, pix(true).valor], [15, 85, 100], 'sinal por Pix segue a mesma regra')
  const ag = fs.readFileSync(new URL('../../operador/src/components/AgendaOperacao.jsx', import.meta.url), 'utf8')
  assert.match(ag, /aria-expanded=\{aberta\}/); assert.match(ag, /\{aberta && renderReserva\(b\)\}/, 'reserva começa recolhida')
  const p = proximaSaida(lista, agora)
  assert.equal(p.b.id, 'b'); assert.equal(p.acao, 'iniciar')
  assert.deepEqual(quandoSai(p.b, agora), { texto: 'Sai em 1h15', logo: true })
  assert.equal(proximaSaida([lista[2]], agora).acao, 'pagamento')
  assert.equal(proximaSaida([lista[5]], agora).acao, 'despachar')
  assert.equal(quandoSai(lista[5], agora).texto, 'Em 2 dias · 18/12 às 07:00')
  assert.equal(proximaSaida([lista[0], lista[3]], agora), null, 'nada daqui para frente')
  const tela = fs.readFileSync(new URL('../../operador/src/pages/Dashboard.jsx', import.meta.url), 'utf8')
  assert.match(tela, /<ResumoHoje reservas=\{listaFiltrada && agendaInteira \? filaSaidas : allBooks\}/, 'filtrar a lista não muda o resumo de hoje')
  assert.match(tela, /tab === 'active' && visao !== 'agenda'/, 'o calendário mostra as concluídas do dia, para bater com o valor')
  assert.doesNotMatch(tela, /\{stats\.map\(\(s\) => <StatCard/, 'os 4 cartões de contagem saíram')
  assert.match(tela, /semAvisoIndisponivel/, 'prévia indisponível não deixa quadro vazio')
  assert.match(tela, /<ControleSinais key=\{user\.id\}/, 'o quadro do teste do Pix (com o sinal externo) continua')
})

test('fila lateral mostra todas as saídas futuras uma vez, em ordem de data e horário', () => {
  const fila = [
    R({id:'mais-tarde', service_date:'2026-12-18', operational_assignments:os}),
    R({id:'de-manha', service_date:'2026-12-17', service_time:'08:00:00', status_commercial:'awaiting_payment'}),
    R({id:'de-tarde', service_date:'2026-12-17', service_time:'16:00:00'}),
    R({id:'de-manha', service_date:'2026-12-17', service_time:'08:00:00', status_commercial:'awaiting_payment'}),
    R({id:'passada', service_date:'2026-12-16', service_time:'08:59:00'}),
    R({id:'cancelada', status_operational:'cancelled'}),
    R({id:'iniciada', status_operational:'in_progress'}),
    R({id:'concluida', status_operational:'completed'}),
    R({id:'sem-aceite', status_commercial:'awaiting_acceptance'}),
  ]
  assert.deepEqual(proximasSaidas(fila,agora).map(({b,acao})=>[b.id,acao]),[
    ['de-manha','pagamento'],['de-tarde','despachar'],['mais-tarde','iniciar'],
  ])
  assert.equal(proximaSaida(fila,agora)?.b.id,'de-manha')
  assert.deepEqual(proximasSaidas([],agora),[])
})

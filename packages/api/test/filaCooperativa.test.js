import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aceitesDe, categoriaDe, categorias, conflita, contaNaFila, depoisDaFalta, depoisDaRecusa, emMinutos, horaDeDescanso, impedimento, juntarFilas, ocupacao, ordenar, pessoal, proximo, vezDe, vezNaPosicao } from '../src/lib/filaCooperativa.js'

const H = (h) => Date.parse('2027-02-01T00:00:00Z') + h * 3600_000
const quando = [ocupacao({ service_type: 'tour', service_date: '2027-02-10', service_time: '09:00' })]
const vaga = (x = {}) => ({ id: 'v1', pedido: 'p1', regiao: 'jeri', quando, chamados: new Set(), ...x })
const mot = (id, x = {}) => ({ driver_id: id, vez: H(1), disponivel: true, agenda: [], segurando: [], chamado_em: [], ...x })

test('na frente fica quem está esperando há mais tempo; o último é quem aceitou o serviço pago mais recente', () => {
  const fila = ordenar([{ driver_id: 'ana', vez: vezDe(H(1), [H(20)]) }, { driver_id: 'beto', vez: vezDe(H(2)) }, { driver_id: 'caio', vez: vezDe(H(3), [H(15), H(10)]) }])
  assert.deepEqual(fila.map((l) => [l.driver_id, l.posicao]), [['beto', 1], ['caio', 2], ['ana', 3]])
})

test('só serviço pago e não cancelado faz andar na fila', () => {
  assert.equal(contaNaFila({ status_commercial: 'paid', status_operational: 'assigned' }), true)
  assert.equal(contaNaFila({ status_commercial: 'awaiting_payment', status_operational: 'assigned' }), false)
  assert.equal(contaNaFila({ status_commercial: 'paid', status_operational: 'cancelled' }), false)
  assert.equal(contaNaFila({ status_commercial: 'refunded', status_operational: 'assigned' }), false)
  assert.equal(contaNaFila(null), false)
})

test('compartilhado: vários pedidos no mesmo carro contam uma vez, na hora do primeiro', () => {
  const m = aceitesDe([{ id: 'a', carro: 'x', aceito_em: new Date(H(5)) }, { id: 'b', carro: 'x', aceito_em: new Date(H(9)) }, { id: 'c', aceito_em: new Date(H(7)) }])
  assert.deepEqual([m.get('a'), m.get('b'), m.get('c')], [H(5), H(5), H(7)])
})

test('pedido que aceita vários veículos: cada pessoa entra uma vez, pela fila em que está melhor', () => {
  const f = juntarFilas([{ driver_id: 'ana', vehicle_id: 'buggy', vez: H(9) }, { driver_id: 'ana', vehicle_id: 'hilux', vez: H(2) }, { driver_id: 'beto', vehicle_id: 'buggy', vez: H(4) }])
  assert.deepEqual(f.map((l) => [l.driver_id, l.vehicle_id, l.posicao]), [['ana', 'hilux', 1], ['beto', 'buggy', 2]])
})

test('agenda: passeio ocupa o dia; translado, só o horário com folga', () => {
  const passeio = ocupacao({ service_type: 'tour', service_date: '2027-02-10', service_time: '09:00' })
  const manha = ocupacao({ service_type: 'transfer', service_date: '2027-02-10', service_time: '08:00:00', duracao_min: 60 })
  const colado = ocupacao({ service_type: 'transfer', service_date: '2027-02-10', service_time: '10:30', duracao_min: 60 })
  const tarde = ocupacao({ service_type: 'transfer', service_date: '2027-02-10', service_time: '15:00', duracao_min: 60 })
  const madrugada = ocupacao({ service_type: 'transfer', service_date: '2027-02-11', service_time: '00:30' }), noite = ocupacao({ service_type: 'transfer', service_date: '2027-02-10', service_time: '23:00' })
  assert.equal(conflita(passeio, tarde), true)
  assert.equal(conflita(passeio, { ...passeio, data: '2027-02-11' }), false)
  assert.equal(conflita(manha, colado), true)
  assert.equal(conflita(manha, tarde), false)
  assert.equal(conflita(noite, madrugada), true, 'virada do dia')
  assert.equal(ocupacao({ service_type: 'transfer', service_date: '2027-02-10' }).dia, true, 'sem hora, o dia inteiro')
})

test('quem não pode é pulado, com o motivo', () => {
  assert.equal(impedimento(mot('a'), vaga()), null)
  assert.equal(impedimento(mot('a', { disponivel: false }), vaga()), 'indisponivel')
  assert.equal(impedimento(mot('a'), vaga({ chamados: new Set(['a']) })), 'respondeu')
  assert.equal(impedimento(mot('a', { agenda: quando }), vaga()), 'ocupado')
  assert.equal(impedimento(mot('a', { segurando: ['outro'] }), vaga()), 'segurando')
  assert.equal(impedimento(mot('a', { segurando: ['p1'] }), vaga()), null, 'outro serviço do mesmo pedido')
  assert.equal(impedimento(mot('a', { chamado_em: ['v9'] }), vaga()), 'chamado')
  assert.equal(impedimento(mot('a', { lugares: 2 }), vaga({ pessoas: 4 })), 'sem_lugar')
  assert.equal(impedimento(mot('a', { cidades: ['prea'] }), vaga()), 'fora')
  assert.equal(impedimento(mot('a', { cidades: ['jeri'] }), vaga()), null)
})

test('chama o primeiro livre; se só falta quem está com outro pedido na tela, espera', () => {
  const fila = [mot('ana', { agenda: quando }), mot('beto'), mot('caio')]
  assert.equal(proximo(fila, vaga()).pessoa.driver_id, 'beto')
  assert.equal(proximo(fila, vaga({ chamados: new Set(['beto']) })).pessoa.driver_id, 'caio')
  assert.deepEqual(proximo([mot('ana', { chamado_em: ['v9'] })], vaga()), { esperar: true })
  assert.deepEqual(proximo([mot('ana', { disponivel: false })], vaga()), {})
})

test('três recusas seguidas vão para o final; três sem resposta guardam o lugar', () => {
  assert.deepEqual(depoisDaRecusa(0, 3), { recusas: 1, final: false })
  assert.deepEqual(depoisDaRecusa(2, 3), { recusas: 0, final: true })
  assert.deepEqual(depoisDaRecusa(9, 0), { recusas: 10, final: false }, 'sem limite')
  assert.deepEqual(depoisDaFalta(1, 3), { faltas: 2, parar: false })
  assert.deepEqual(depoisDaFalta(2, 3), { faltas: 0, parar: true })
})

test('de madrugada o silêncio não conta', () => {
  assert.equal(horaDeDescanso(Date.parse('2027-02-10T23:30:00-03:00')), true)
  assert.equal(horaDeDescanso(Date.parse('2027-02-10T05:59:00-03:00')), true)
  assert.equal(horaDeDescanso(Date.parse('2027-02-10T06:00:00-03:00')), false)
  assert.equal(horaDeDescanso(Date.parse('2027-02-10T21:59:00-03:00')), false)
})

test('mudar a posição acha uma hora entre os vizinhos', () => {
  assert.equal(vezNaPosicao([H(1), H(3)], 1), H(2))
  assert.equal(vezNaPosicao([H(1), H(3)], 0), H(1) - 1000)
  assert.equal(vezNaPosicao([H(1), H(3)], 2, H(8)), H(8))
  assert.equal(vezNaPosicao([H(1), H(1)], 1), null, 'mesma hora: grava a ordem inteira')
})

test('tempo por extenso', () => { assert.deepEqual([1, 3, 60, 90, 120].map(emMinutos), ['1 minuto', '3 minutos', '1 hora', '90 minutos', '2 horas']) })

test('categoria: motorista tem placa, guia não; a que a cooperativa escreve sai com o nome dela', () => {
  const guias = { papel: 'guide' }
  assert.deepEqual(categoriaDe(null, null), { nome: 'Motorista', papel: 'driver', com_veiculo: true, titulo: null })
  assert.deepEqual(categoriaDe({ categoria: null }, guias), { nome: 'Guia', papel: 'guide', com_veiculo: false, titulo: null })
  assert.deepEqual(categoriaDe({ categoria: 'Motorista' }, guias).papel, 'driver', 'motorista numa cooperativa de guias')
  assert.deepEqual(categoriaDe({ categoria: 'piloto' }, guias).papel, 'pilot')
  assert.deepEqual(categoriaDe({ categoria: 'Fotógrafo' }, guias), { nome: 'Fotógrafo', papel: 'guide', com_veiculo: false, titulo: 'Fotógrafo' })
  assert.deepEqual(categoriaDe({ categoria: 'Condutor', com_veiculo: true }, null), { nome: 'Condutor', papel: 'driver', com_veiculo: true, titulo: 'Condutor' })
  assert.deepEqual(categoriaDe({}, { papel: 'outro' }), { nome: 'Profissional', papel: 'guide', com_veiculo: false, titulo: 'Profissional' })
  assert.deepEqual(categorias([{ categoria: 'fotografo' }, { categoria: 'Fotógrafo' }, { categoria: 'guia' }, {}]).map((c) => c.nome), ['Motorista', 'Guia', 'fotografo'])
  assert.deepEqual([pessoal().Varios, pessoal('guide').um, pessoal('outro').varios], ['Motoristas', 'guia', 'profissionais'])
})

test('pedido com dois veículos: o que menos gente tem chama primeiro; pedidos diferentes seguem a ordem', async () => {
  const { porEscassez } = await import('../src/lib/filaCooperativa.js')
  const v = [{ id: 'buggy', pedido: 'a' }, { id: 'outro', pedido: 'b' }, { id: 'hilux', pedido: 'a' }], n = { buggy: 4, hilux: 1, outro: 0 }
  assert.deepEqual(porEscassez(v, (x) => n[x.id]).map((x) => x.id), ['hilux', 'buggy', 'outro'])
  assert.deepEqual(porEscassez([v[0], { id: 'buggy2', pedido: 'a' }], () => 2).map((x) => x.id), ['buggy', 'buggy2'], 'empate mantém a ordem')
})

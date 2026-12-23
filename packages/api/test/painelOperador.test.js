// Revisão do painel do operador: datas no fuso de Jeri, textos e avisos.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { iniciosDoPeriodo, diaDoLancamento } from '../src/services/periodos.js'
import { pessoas, plural, dataBR, quandoBR, nomeServico } from '../../operador/src/lib/textos.js'

const ler = (c) => readFileSync(new URL('../../operador/src/' + c, import.meta.url), 'utf8')

test('períodos do financeiro começam à meia-noite de Jeri (03:00 UTC)', () => {
  assert.deepEqual(iniciosDoPeriodo('2026-12-23'), {
    day: '2026-12-23T03:00:00.000Z', week: '2026-12-20T03:00:00.000Z',
    month: '2026-12-01T03:00:00.000Z', year: '2026-01-01T03:00:00.000Z',
  })
})

test('venda feita à noite sai no gráfico do dia certo', () => {
  // 22h do dia 23 em Jeri = 01h do dia 24 em UTC (data gravada: 24).
  assert.equal(diaDoLancamento({ effective_date: '2026-12-24', created_at: '2026-12-24T01:00:00+00:00' }), '2026-12-23')
  assert.equal(diaDoLancamento({ effective_date: '2026-12-24', created_at: '2026-12-24T15:00:00+00:00' }), '2026-12-24')
  // Data ajustada à mão (não veio do created_at) não é mexida.
  assert.equal(diaDoLancamento({ effective_date: '2026-11-02', created_at: '2026-12-24T01:00:00+00:00' }), '2026-11-02')
  assert.equal(diaDoLancamento({}), '')
})

test('textos: plural, datas do jeito daqui e nome do serviço', () => {
  assert.equal(pessoas(1), '1 pessoa'); assert.equal(pessoas(4), '4 pessoas')
  assert.equal(plural(5, 'avaliação', 'avaliações'), '5 avaliações')
  assert.equal(dataBR('2026-12-29'), '29/12/2026'); assert.equal(dataBR(null), '')
  assert.equal(quandoBR('2026-12-29', '14:00:00'), '29/12/2026 às 14:00')
  assert.equal(nomeServico({ service_type: 'tour', service_name: 'Litoral Leste' }), 'Litoral Leste')
  assert.equal(nomeServico({ service_type: 'transfer' }), 'Transfer')
})

test('Operações: paga sem motorista é "Aguardando despacho"; operador de vagas não recebe passeio', () => {
  const d = ler('pages/Dashboard.jsx')
  assert.match(d, /return hasOS\(b\) \? 'dispatched' : 'awaiting_dispatch'/)
  assert.match(d, /busca=\{search\.trim\(\)\}/, 'a busca procura em todas as datas')
  assert.match(d, /if\(operador&&!lista\.length&&!q\.isError&&!erro\)return null/, 'saldos presenciais só com item na lista')
  assert.match(ler('components/NovaSolicitacaoPopup.jsx'), /const lista = soVagas \? \[\] : data\?\.pending/)
})

test('repasses: o filtro de situação não zera o "Já repassado"', () => {
  const r = readFileSync(new URL('../src/routes/operator.js', import.meta.url), 'utf8')
  const i = r.indexOf("router.get('/driver-payouts'")
  assert.match(r.slice(i, i + 4500), /paraSomar\.reduce/)
})

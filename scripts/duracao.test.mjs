import { test } from 'node:test'
import assert from 'node:assert/strict'
import { partesDuracao, horasDecimais, duracaoCurta } from '../packages/shared/duracao.mjs'
import { duracao as turista } from '../packages/turista/src/lib/formato.js'
import { duracao as operador } from '../packages/operador/src/lib/duracao.js'

test('00:05 salva como 0.08h, aparece 5min; 01:40 aparece 1h40', () => {
  for (const [h,m,decimal,label] of [[0,5,.08,'5min'],[0,10,.17,'10min'],[0,15,.25,'15min'],[0,22,.37,'22min'],[0,25,.42,'25min'],[0,30,.50,'30min'],[1,40,1.67,'1h40'],[20,0,20,'20h'],[25,15,25.25,'25h15']]) {
    assert.equal(horasDecimais(h,m),decimal)
    assert.deepEqual(partesDuracao(decimal.toFixed(2)),{horas:h,minutos:m})
    for (const fmt of [duracaoCurta,turista,operador]) assert.equal(fmt(decimal),label)
  }
})
test('Todos os minutos sobrevivem à precisão do banco, inclusive acima de 24h', () => {
  for (const h of [0,1,23,24,239]) for(let m=0;m<60;m++){
    assert.deepEqual(partesDuracao(horasDecimais(h,m)),{horas:h,minutos:m})
  }
})
test('Vazio, inválido e arredondamento na virada da hora', () => {
  assert.equal(horasDecimais(0,0),null)
  assert.equal(horasDecimais(0,60),null)
  assert.equal(horasDecimais(-1,30),null)
  assert.equal(duracaoCurta(null),null)
  assert.deepEqual(partesDuracao(1.999),{horas:2,minutos:0})
})

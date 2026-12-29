import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aoEscolherVeiculo, aoTrocarModo, quantidadeDoItem, quantosVeiculos, totalDoItem, valorDoVeiculo, valorInicial } from '../../operador/src/lib/valorDoVeiculo.js'
import { combina, estadoDaCelula, itemParaSalvar, mapaDeCelulas, PESSOA, resumoDaGrade } from '../../operador/src/lib/gradePrecos.js'

const OP = { precos: { leste: { b: 500, g: 150 }, rota: { b: 260 } }, veiculos: [{ id: 'b', nome: 'Buggy', lugares: 4 }, { id: 'h', nome: 'Hilux', lugares: 5 }], opcionais: [{ id: 'g', nome: 'Guia' }] }
const cesta = (x = {}) => ({ service_id: 'leste', qty: 3, modo: 'pessoa', pessoa: 90, ...x })

test('balcão: escolher o veículo traz o valor da tabela, por veículo', () => {
  const i = { ...cesta(), ...aoEscolherVeiculo(cesta(), { veiculo: 'Buggy' }, OP) }
  assert.deepEqual([i.modo, i.valor, quantosVeiculos(i), totalDoItem(i, 500)], ['veiculo', 500, 1, 500]); assert.deepEqual(quantidadeDoItem(i), { qty: 1, pessoas: 3 })
  const seis = { ...i, qty: 6 }; assert.deepEqual([quantosVeiculos(seis), totalDoItem(seis, 500)], [2, 1000]); assert.equal(quantosVeiculos({ ...seis, nv: 3 }), 3)
  const g = { ...cesta(), ...aoEscolherVeiculo(cesta(), { opcional: 'Guia' }, OP) }; assert.deepEqual([g.valor, quantosVeiculos({ ...g, qty: 9 })], [150, 1])
})
test('balcão: veículo sem valor volta ao por pessoa; o digitado à mão não muda', () => {
  const b = { ...cesta(), ...aoEscolherVeiculo(cesta(), { veiculo: 'Buggy' }, OP) }
  assert.deepEqual((({ modo, valor }) => [modo, valor])(aoEscolherVeiculo(b, { veiculo: 'Hilux' }, OP)), ['pessoa', 90])
  const mao = aoEscolherVeiculo(cesta({ manual: true }), { veiculo: 'Buggy' }, OP); assert.equal('valor' in mao, false); assert.equal('modo' in mao, false)
  assert.equal(aoTrocarModo(b, 'pessoa', OP).valor, 90); assert.equal(aoTrocarModo({ ...cesta(), veiculo: 'Buggy' }, 'veiculo', OP).valor, 500)
  assert.deepEqual(quantidadeDoItem(cesta()), { qty: 3 }, 'por pessoa segue como antes')
})
test('balcão: servidor antigo, sem a tabela, funciona como sempre', () => {
  const velho = { veiculos: OP.veiculos, opcionais: OP.opcionais }
  assert.equal(valorDoVeiculo(velho, 'leste', { veiculo: 'Buggy' }), null); assert.equal('modo' in aoEscolherVeiculo(cesta(), { veiculo: 'Buggy' }, velho), false)
  assert.deepEqual([valorInicial({ price: 90 }), valorInicial({ price: null }), valorInicial({ price: 200, pessoa: null, a_partir: 200 }), valorInicial({ price: 90, pessoa: 95 }), valorInicial({ price: 40, pessoa: null, a_partir: null })], [90, null, null, 95, 40])
})

const passeio = { id: 's', tipo: 'tour', modal: 'terrestre', por_pessoa: true }, rota = { id: 'r', tipo: 'transfer', modal: 'terrestre' }
const buggy = { id: 'b', modal: 'terrestre', passeios: true, translados: true }, heli = { id: 'h', modal: 'aereo', passeios: true, translados: true }, guia = { id: 'g', opcional: true, modal: 'terrestre', passeios: true, translados: true }, pessoa = { id: PESSOA }
test('grade: que linha serve a que coluna', () => {
  assert.deepEqual([combina(buggy, passeio), combina(heli, passeio), combina(guia, passeio), combina(guia, rota), combina(pessoa, passeio), combina(pessoa, rota)], [true, false, true, false, true, false])
  assert.equal(combina({ ...buggy, translados: false }, rota), false)
})
test('grade: situação e contagem', () => {
  const m = mapaDeCelulas([{ s: 's', v: 'b', turiva: 500, meu: 600, ativo: true }, { s: 's', v: 'g', turiva: 150, meu: null, ativo: true }, { s: 'r', v: 'b', turiva: 200, meu: null, ativo: false }])
  assert.equal(estadoDaCelula(m.get('s:b'), buggy, passeio), 'minha'); assert.equal(estadoDaCelula(m.get('s:g'), guia, passeio), 'turiva'); assert.equal(estadoDaCelula(m.get('r:b'), buggy, rota), 'desligada')
  assert.deepEqual(resumoDaGrade([pessoa, buggy, guia, heli], [passeio, rota], m), { total: 4, minha: 1, turiva: 1, vazia: 1, cotacao: 0, desligada: 1 })
})
test('grade: o que vai para o servidor', () => {
  const t = { turiva: 500, meu: null, ativo: true }
  assert.equal(itemParaSalvar(passeio, buggy, t, { valor: 500, ativo: true }), null, 'sem mudar, nada é gravado: segue acompanhando a Turiva')
  assert.deepEqual(itemParaSalvar(passeio, buggy, t, { valor: 600, ativo: true }), { tipo: 'tour', servico_id: 's', veiculo_id: 'b', preco: 600, ativo: true })
  assert.deepEqual(itemParaSalvar(passeio, buggy, t, { valor: 500, ativo: false }), { tipo: 'tour', servico_id: 's', veiculo_id: 'b', preco: null, ativo: false })
  assert.equal(itemParaSalvar(passeio, pessoa, null, { valor: 80, ativo: true }).veiculo_id, null)
  assert.equal(itemParaSalvar({ ...passeio, proprio: true }, buggy, { turiva: null, meu: 80, ativo: true }, { valor: 80, ativo: true }), null)
})

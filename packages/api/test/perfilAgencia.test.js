import test from 'node:test'
import assert from 'node:assert/strict'
import { conferir, conferirPix, documento, foneParaSalvar, resumoRegioes, verFone, verPix } from '../../operador/src/lib/perfil.js'

test('perfil: celular é lido com DDD e salvo com +55', () => {
  for (const v of ['(88) 99999-0002', '88999990002', '+55 88 99999-0002', '+5588999990002']) assert.equal(foneParaSalvar(v), '+5588999990002')
  assert.equal(foneParaSalvar('8899'), null)
  assert.equal(foneParaSalvar('+55 '), null)
  assert.equal(foneParaSalvar('+351912345678'), '+351912345678')
  assert.equal(verFone('+5588999990002'), '(88) 99999-0002')
  assert.equal(verFone('+351912345678'), '+351912345678')
})

test('perfil: cada dado é conferido antes de salvar', () => {
  assert.deepEqual(conferir('full_name', '  Agência Exemplo '), { valor: 'Agência Exemplo' })
  assert.ok(conferir('full_name', 'A').erro)
  assert.ok(conferir('username', 'ab').erro)
  assert.deepEqual(conferir('username', 'jeri.aventura'), { valor: 'jeri.aventura' })
  assert.ok(conferir('email', 'nome@').erro)
  assert.deepEqual(conferir('email', 'Nome@Example.test'), { valor: 'nome@example.test' })
  assert.deepEqual(conferir('birth_date', ''), { valor: null })
})

test('perfil: chave Pix confere o tipo e apaga os dois campos juntos', () => {
  assert.deepEqual(conferirPix('cnpj', '11.222.333/0001-81').valor, { pix_key_type: 'cnpj', pix_key: '11222333000181' })
  assert.ok(conferirPix('cnpj', '11.222.333/0001-80').erro)
  assert.ok(conferirPix('cpf', '111.111.111-11').erro)
  assert.deepEqual(conferirPix('phone', '88 99999-0088').valor, { pix_key_type: 'phone', pix_key: '+5588999990088' })
  assert.ok(conferirPix('random_key', 'abc').erro)
  assert.ok(conferirPix('random_key', '123e4567-e89b-12d3-a456-426614174000').valor)
  assert.deepEqual(conferirPix('cpf', '  ').valor, { pix_key_type: null, pix_key: null })
  assert.equal(verPix('cnpj', '11222333000181'), '11.222.333/0001-81')
  assert.equal(verPix('phone', '+5588999990088'), '(88) 99999-0088')
})

test('perfil: documento pelo tamanho, mesmo com o tipo antigo errado', () => {
  assert.deepEqual(documento({ document_type: 'cpf', document_number: '11222333000181' }), { rotulo: 'CNPJ', valor: '11.222.333/0001-81', login: '11222333000181' })
  assert.equal(documento({ document_type: 'passport', document_number: 'TESTE000001' }).login, null)
  assert.equal(documento({}), null)
})

test('perfil: resumo das regiões conta só as ativas', () => {
  const r = (id, name, is_active = true) => ({ id, name, is_active }), regioes = [r(1, 'Jericoacoara'), r(2, 'Praia do Preá'), r(3, 'Cruz'), r(4, 'Antiga', false)]
  assert.equal(resumoRegioes({ regioes, minhas: [] }), '')
  assert.equal(resumoRegioes({ regioes, minhas: [1, 4] }), 'Jericoacoara')
  assert.equal(resumoRegioes({ regioes, minhas: [1, 2] }), 'Jericoacoara e Praia do Preá')
  assert.equal(resumoRegioes({ regioes, minhas: [1, 2, 3] }), 'Jericoacoara e mais 2')
})

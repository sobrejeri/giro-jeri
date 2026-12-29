import assert from 'node:assert/strict'
import { test } from 'node:test'
import { enviarAvisoCotacaoRecebida } from '../src/services/cotacaoRecebidaWhatsapp.js'

async function ensaio(data, ativo = true, error = null) {
  const chamadas = [], envios = []
  const db = { from(tabela) {
    chamadas.push(tabela)
    return {select(s) { chamadas.push(s); return this },
      eq(k,v) { chamadas.push([k,v]); return this },
      maybeSingle() { return {data,error} }}
  }}
  const resultado = await enviarAvisoCotacaoRecebida(db, 'cliente-da-cotacao', {
    ativo, enviar(...args) { envios.push(args) },
  })
  return {chamadas,envios,resultado}
}

test('aviso confirma apenas recebimento do pedido, no WhatsApp verificado do solicitante', async () => {
  const r = await ensaio({phone_e164:'+5585987654321',phone:'(85) 98765-4321'})
  assert.deepEqual(r.chamadas,['users','phone_e164, phone',['id','cliente-da-cotacao'],['is_active',true],['phone_verified',true]])
  assert.equal(r.envios.length,1)
  assert.deepEqual(r.envios[0][0],['5585987654321'])
  assert.equal(r.envios[0][1],'Recebemos seu pedido de cotação! Você receberá por aqui a proposta da Turiva, com um link para visualizar, aceitar e pagar. A reserva ainda não está confirmada.')
  assert.equal(r.resultado.skipped,false)
})

test('aviso não sai sem canal ativo, contato verificado, ou diante de telefone divergente', async () => {
  for (const args of [[null],[{phone:'inválido'}],[{phone_e164:'+5585987654321',phone:'(85) 98765-4312'}],[{phone_e164:'+5585987654321'},false],[{phone_e164:'+5585987654321'},true,new Error('db')]]) {
    const r = await ensaio(...args)
    assert.deepEqual(r.envios,[])
    assert.equal(r.resultado.skipped,true)
  }
})

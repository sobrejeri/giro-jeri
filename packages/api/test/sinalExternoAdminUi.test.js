import test from 'node:test'
import assert from 'node:assert/strict'
import { corpoSinalExterno, pctDoTotal, temDivisaoExterna } from '../../operador/src/lib/sinalExterno.js'

const row = { id:'00000000-0000-4000-8000-000000000001', estado:'elegivel', total:45000, sinal:6750, saldo:38250 }
test('preparo só com combinação WhatsApp atestada, cartão 1x ou Pix e divisão exata', ()=>{
  for (const meio of ['pix_externo','cartao_externo_1x']) {
    assert.deepEqual(corpoSinalExterno(row,{meio,atestado:true,referencia:'ignorada'}),
      {acao:'preparar',meio,valor_centavos:6750,conferido:true})
  }
  assert(temDivisaoExterna({...row,total:667,sinal:100,saldo:567}))
  assert.equal(corpoSinalExterno(row,{meio:'pix_externo'}),null)
  assert.equal(corpoSinalExterno(row,{meio:'cartao_2x',atestado:true}),null)
  assert(temDivisaoExterna({...row,sinal:3375,saldo:41625}), 'o sinal pode ser outro, de 7,5%')
  assert.equal(pctDoTotal(3375,45000),'7,5%'); assert.equal(pctDoTotal(6750,45000),'15%')
  for (const x of [{sinal:6700},{sinal:0,saldo:45000},{saldo:-1}]) assert.equal(corpoSinalExterno({...row,...x},{meio:'pix_externo',atestado:true}),null,'a conta precisa fechar')
})
test('confirmação usa meio já preparado e só a referência aprovada; sem repetir estados', ()=>{
  const pendente={...row,estado:'pendente',meio:'pix_externo'}
  assert.deepEqual(corpoSinalExterno(pendente,{meio:'cartao_externo_1x',atestado:true,referencia:'E1234567890123456789012345678901'}),
    {acao:'confirmar',meio:'pix_externo',valor_centavos:6750,referencia:'E1234567890123456789012345678901',conferido:true})
  assert.deepEqual(corpoSinalExterno({...pendente,meio:'cartao_externo_1x'},{atestado:true,referencia:'123456'}),
    {acao:'confirmar',meio:'cartao_externo_1x',valor_centavos:6750,referencia:'NSU:123456',conferido:true})
  assert.equal(corpoSinalExterno({...row,estado:'disponivel'},{meio:'pix_externo',atestado:true}).acao,'preparar')
  for (const referencia of ['', 'https://banco.example/pagamento', '12345678901', '4111111111111111']) {
    assert.equal(corpoSinalExterno(pendente,{atestado:true,referencia}),null)
  }
  assert.equal(corpoSinalExterno(pendente,{referencia:'E1234567890123456789012345678901'}),null)
  for (const estado of ['confirmado','revisao','indisponivel','bloqueado','desconhecido'])
    assert.equal(corpoSinalExterno({...pendente,estado},{atestado:true,referencia:'E1234567890123456789012345678901'}),null)
})

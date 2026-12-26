import {test} from 'node:test'
import assert from 'node:assert/strict'
import {anexarDevolucaoCliente} from '../src/services/devolucaoCliente.js'
const cancelada = (id, payment_status='approved') => ({id,status_commercial:'cancelled',payment_status})
function db(rows, error) {
 let ids, fields
 return { get ids(){return ids}, get fields(){return fields}, from(t){
  assert.equal(t,'turiva_reembolsos_manuais')
  return {select(f){fields=f;return this},in(k,v){assert.equal(k,'booking_id');ids=v;return this},order(){return {data:rows,error}}}
 }}}
test('Histórico do cliente: só canceladas autorizadas, devolução real registrada, parcial e análise sem inferir pelo total',async()=>{
 const bs=[cancelada('a'),cancelada('b'),cancelada('c'),cancelada('d','pending'),{id:'e',status_commercial:'paid'}]
 const row=(booking_id,valor_centavos,teto_centavos,data_reembolso)=>({booking_id,valor_centavos,teto_centavos,data_reembolso,referencia:'secreta',registrado_por:'admin'})
 const d=db([row('a',100,100,'2026-12-25'),row('b',30,100,'2026-12-24'),row('b',20,100,'2026-12-25'),row('e',100,100,'2026-12-25'),row('outro',999,999,'2026-12-25')])
 await anexarDevolucaoCliente(d,bs)
 assert.deepEqual(d.ids,['a','b','c','d'])
 assert.equal(d.fields,'booking_id,valor_centavos,teto_centavos,data_reembolso')
 assert.deepEqual(bs[0].devolucao,{estado:'integral',valor_centavos:100,registros:[{valor_centavos:100,data:'2026-12-25'}]})
 assert.equal(bs[1].devolucao.estado,'parcial')
 assert.equal(bs[1].devolucao.valor_centavos,50)
 assert.deepEqual(bs[2].devolucao,{estado:'em_analise'})
 assert.equal(bs[3].devolucao,undefined)
 assert.equal(bs[4].devolucao,undefined)
})
test('Erro de leitura não vira falsa indicação de reembolso ou análise',async()=>{
 const b=cancelada('a')
 await assert.rejects(anexarDevolucaoCliente(db([],new Error('offline')),[b]))
 assert.equal(b.devolucao,undefined)
})
test('Sem reserva cancelada não consulta histórico de devolução',async()=>{
 await anexarDevolucaoCliente({from(){throw Error('não deve consultar')}},[{id:'a',status_commercial:'paid'}])
})

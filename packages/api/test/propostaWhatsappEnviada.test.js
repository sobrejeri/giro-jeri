import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRegistrarPropostaEnviada, comPropostasEnviadas } from '../src/services/propostaWhatsappEnviada.js'
const id = '8ce9d71a-703d-407e-bf0a-d4e040cddfed'
const q = {id, status:'pending_quote', service_date:'2030-12-18', service_time:'08:00:00'}
async function chamar({ tipo = 'translado', role = 'admin', quote = q, body = {envio_confirmado:true,total_centavos:25000,sinal_centavos:2500} } = {}) {
  const acessos = [], gravacoes = []
  const db = {from(table) {
    acessos.push(table)
    return {select(){return this},eq(){return this},maybeSingle(){return {data:quote}},
      upsert(row, opts){gravacoes.push({row,opts}); return {error:null}}}
  }}
  const res = {code:200,set(){},status(n){this.code=n;return this},json(o){this.body=o;return this}}
  await createRegistrarPropostaEnviada({db,now:() => new Date('2030-12-17T12:00:00Z')})({user:{id,user_type:role},params:{id,tipo},body},res,e=>{throw e})
  return {res,acessos,gravacoes}
}

test('registro manual salva apenas metadados no trecho indicado, sem alterar status da cotação ou pagamento', async () => {
  const {res,acessos,gravacoes} = await chamar()
  assert.equal(res.code,200)
  assert.deepEqual(acessos,['transfer_quotes','turiva_propostas_whatsapp'])
  assert.deepEqual(gravacoes,[{row:{tipo:'translado',cotacao_id:id,registrado_por:id,total_centavos:25000,sinal_centavos:2500,taxa_bps:null},
    opts:{onConflict:'tipo,cotacao_id',ignoreDuplicates:true}}])
  assert.equal((await chamar({tipo:'passeio'})).acessos[0],'tour_quotes')
})
test('só Admin pode marcar; rejeita pedido passado, reservado ou sem confirmação', async () => {
  for (const args of [{role:'operator'},{body:{total_centavos:25000,sinal_centavos:null}},{quote:{...q,booking_id:id}},
    {quote:{...q,service_date:'2030-12-16'}},{body:{envio_confirmado:true,total_centavos:25000,sinal_centavos:25001}}]) {
    const {res,gravacoes} = await chamar(args)
    assert.ok(res.code >= 400)
    assert.deepEqual(gravacoes,[])
  }
})
test('a fila só marca a cotação que tem registro, sem alterar o status comercial', async () => {
  const outra = {...q,id:'outro-trecho'}
  const db = {from(){return {select(){return this},eq(){return this},
    in(){return {data:[{cotacao_id:id,total_centavos:25000,sinal_centavos:2500}]}}}}}
  const lista = await comPropostasEnviadas(db,'translado',[q,outra])
  assert.equal(lista[0].status,'pending_quote')
  assert.equal(lista[0].proposta_whatsapp.total_centavos,25000)
  assert.equal(lista[1].proposta_whatsapp,undefined)
})

test('grava o percentual junto ao valor e recusa divergências', async () => {
  const body = {envio_confirmado:true,total_centavos:20000,sinal_centavos:3000,taxa_bps:1500}
  assert.equal((await chamar({body})).gravacoes[0].row.taxa_bps,1500)
  const invalida = await chamar({body:{...body,sinal_centavos:2999}})
  assert.equal(invalida.res.code,400)
  assert.deepEqual(invalida.gravacoes,[])
})

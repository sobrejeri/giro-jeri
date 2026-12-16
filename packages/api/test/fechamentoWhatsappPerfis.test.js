import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import { comPropostasEnviadas } from '../src/services/propostaWhatsappEnviada.js'

process.env.SUPABASE_URL = 'http://127.0.0.1:1'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'somente-teste-local'
const { supabase } = await import('../src/supabase.js')
const { default: whatsapp } = await import('../src/routes/fechamentoWhatsapp.js')
const { default: passeios } = await import('../src/routes/tourQuotes.js')
const { default: translados } = await import('../src/routes/transfers.js')

test('Admin pode consultar fechamento mascarado; operador não acessa o fluxo direto e mantém a rota da cotação comum', async t => {
  const id = 'aaaaaaaa-0000-4000-8000-000000000010'
  const read = []
  t.mock.method(supabase.auth, 'getUser', async token => ({ data:{user:{id:token}}, error:null }))
  t.mock.method(supabase, 'from', table => {
    read.push(table)
    let role
    const q = {select:()=>q,eq:(_k,v)=>{role=v;return q},
      single:async()=>({data:{id,user_type:role,is_active:true}}),
      maybeSingle:async()=>({data:table === 'bookings' ? {id} : table === 'tour_quotes' ? {id,people_count:1} : {
        total_centavos:20000,pago_centavos:3000,saldo_centavos:17000,passageiros:[{nome:'Cliente fictício',cpf:'00000000019'}],
      }})}
    return q
  })
  const rpc = t.mock.method(supabase, 'rpc', async () => ({data:{estado:'ja_respondida'},error:null}))
  const app = express()
  app.use(express.json(),)
  app.use('/wa',whatsapp)
  app.use('/passeio',passeios)
  app.use('/translado',translados)
  const server = app.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const url = `http://127.0.0.1:${server.address().port}`
  const req = (path,user,method='GET',body) => fetch(url+path,{method,headers:{
    'Content-Type':'application/json',...(user?{Authorization:'Bearer '+user}:{})},
    body:body?JSON.stringify(body):undefined})
  for(const [method,path] of [
    ['GET','/wa/operadores'],['GET',`/wa/passeio/${id}/contato-proposta`],
    ['POST',`/wa/translado/${id}/proposta-enviada-com-taxa`],['POST',`/wa/passeio/${id}/fechar`],
    ['GET',`/wa/reservas/${id}`],['POST',`/wa/reservas/${id}/saldo`],
  ]) {
    const r = await req(path,'operator',method)
    assert.equal(r.status,403,method+' '+path);await r.text()
  }
  assert.deepEqual([...new Set(read)],['users'])
  const detalhes = await req(`/wa/reservas/${id}`,'admin')
  assert.equal(detalhes.status,200)
  const f=(await detalhes.json()).fechamento
  assert.equal(f.passageiros[0].cpf,'***.***.***-19')
  const payload = {valor_cobrado:'200,00',valor_pago:'30,00',meio:'cartao_externo_1x',referencia:'123456',conferido:true,
    passageiros:[{nome:'Pessoa Ficticia',cpf:'52998224725'}]}
  for (const body of [payload, {...payload,operador_id:'bbbbbbbb-0000-4000-8000-000000000020'}]) {
    const fechamento = await req(`/wa/passeio/${id}/fechar`,'admin','POST',body)
    assert.equal(fechamento.status,409)
    await fechamento.text()
  }
  assert.equal(rpc.mock.calls.length,2)
  for(const {arguments:[nome,args]} of rpc.mock.calls) {
    assert.equal(nome,'turiva_fechar_cotacao_whatsapp')
    assert.equal(args.p_operador,args.p_ator)
    assert.equal(args.p_operador,id)
  }
  for(const path of [`/passeio/${id}/quote`,`/translado/quotes/${id}/quote`]) {
    const normal=await req(path,'operator','PATCH',{quoted_price:0})
    assert.equal(normal.status,400)
    assert.match((await normal.json()).error,/preço válido/)
    const manual=await req(path,'operator','PATCH',{quoted_price:200,entrega_whatsapp_manual:true})
    assert.equal(manual.status,403);await manual.text()
  }
})
test('fila comum não recebe os valores da proposta privada e mantém cotações normais', async () => {
  const rows=[{id:'whatsapp',status:'pending_quote'},{id:'normal',status:'pending_quote'}]
  const db={from:()=>({select(){return this},eq(){return this},in:async()=>({data:[{cotacao_id:'whatsapp',total_centavos:20000}]})})}
  assert.deepEqual(await comPropostasEnviadas(db,'passeio',rows,{admin:false}),[rows[1]])
  const admin=await comPropostasEnviadas(db,'passeio',rows,{admin:true})
  assert.equal(admin[0].proposta_whatsapp.total_centavos,20000)
  assert.deepEqual(admin[1],rows[1])
})

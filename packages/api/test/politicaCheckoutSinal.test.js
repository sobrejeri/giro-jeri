import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import express from 'express'
import {bloquearCobrancaIntegral} from '../src/services/politicaCheckoutSinal.js'

test('Pix, cartão, Checkout Pro e combo legados não chegam ao emissor',async()=>{
 const app=express()
 app.use(express.json())
 let emissor=0
 app.post('/intent',bloquearCobrancaIntegral,(_req,res)=>{emissor++;res.status(201).end()})
 const server=app.listen(0,'127.0.0.1')
 await new Promise(r=>server.on('listening',r))
 try{
  const url='http://127.0.0.1:'+server.address().port+'/intent'
  for(const body of [{payment_method:'pix',service_type:'tour'}, {payment_method:'credit_card',checkout_pro:true},{payment_method:'credit_card',service_type:'transfer'},{payment_method:'pix',order_group_id:'grupo-ficticio'}]){
   const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})
   assert.equal(r.status,409);assert.equal((await r.json()).code,'pagamento_integral_bloqueado')
  }
  assert.equal(emissor,0)
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r))}
})
test('bloqueio ligado à rota real; Pix do sinal tem rota própria',()=>{
 const src=readFileSync(new URL('../src/routes/payments.js',import.meta.url),'utf8')
 assert.match(src,/router\.post\('\/intent', authenticate, bloquearCobrancaIntegral,/)
 assert.match(src,/instalarSinal\(router,authenticate,supabase/)
 const tela=readFileSync(new URL('../../turista/src/pages/checkout/CheckoutPayment.jsx',import.meta.url),'utf8')
 assert.match(tela,/<PixSinal key=\{existing_booking_id\} reserva=\{existing_booking_id\} \/>/)
 assert.doesNotMatch(tela,/<\/PixSinal>/)
})

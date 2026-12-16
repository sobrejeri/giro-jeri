import { createHash } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { notifyPrivateAdminQuote, notifyOperatorsNewQuote, notifyOperatorsNewTourQuote } from '../src/services/whatsapp.js'

const admin = '11111111-2222-3333-4444-555555555555'
const adminPhone = '+5588999990001'
const quote = { id: 'pedido-teste', user_id: 'cliente-teste', origin_place_name: 'Jeri', destination_place_name: 'Aeroporto', service_date: '2026-12-20', service_time: '10:30:00', people_count: 2, special_notes: 'Volta 21/12 às 13h. https://example.invalid/' }
function banco(rows) {
 const consultas = []
 return { consultas, from(table) {
  const f = {table}; consultas.push(f)
  return {select() {return this}, eq(k,v) {f[k]=v;return this},
    async maybeSingle() {return {data:rows.shift() ?? null}}
  }
 } }
}
test('somente admin designado e verificado recebe o WhatsApp verificado', async t => {
 const original=process.env.TURIVA_COTACAO_WHATSAPP_ADMIN_ID
 process.env.TURIVA_COTACAO_WHATSAPP_ADMIN_ID=admin
 t.after(()=> {if(original===undefined) delete process.env.TURIVA_COTACAO_WHATSAPP_ADMIN_ID; else process.env.TURIVA_COTACAO_WHATSAPP_ADMIN_ID=original})
 const db=banco([{phone:adminPhone},{phone:'+5588999990002',full_name:'Turista teste'}]), enviados=[]
 await notifyPrivateAdminQuote(db,quote,'Translado',{enviar:async (...args)=>enviados.push(args)})
 assert.deepEqual(db.consultas[0],{table:'users',id:admin,user_type:'admin',is_active:true,phone_verified:true})
 assert.deepEqual(db.consultas[1],{table:'users',id:'cliente-teste',is_active:true,phone_verified:true})
 assert.equal(enviados.length,1)
 assert.deepEqual(enviados[0][0],['5588999990001'])
 assert.match(enviados[0][1],/WhatsApp verificado: \+5588999990002/)
 assert.match(enviados[0][1],/Volta 21\/12/)
 assert.doesNotMatch(enviados[0][1],/example\.invalid/)
 const semContato=banco([{phone:adminPhone},null]), msg=[]
 await notifyPrivateAdminQuote(semContato,{...quote,phone:'+5588999990123'},'Passeio',{enviar:async (_phones, m)=>msg.push(m)})
 assert.match(msg[0],/não verificado/)
 assert.doesNotMatch(msg[0],/99990123/)
 const semAdmin=banco([null])
 assert.deepEqual(await notifyPrivateAdminQuote(semAdmin,quote,'Translado',{enviar:async()=>assert.fail('não enviar')}),{skipped:true})
 assert.equal(semAdmin.consultas.length,1)
})
test('modo explícito sem admin não retorna ao disparo de operadores', async t => {
 const keys=['TURIVA_COTACAO_WHATSAPP_PRIVADO','TURIVA_COTACAO_WHATSAPP_ADMIN_ID','ZAPI_INSTANCE_ID','ZAPI_INSTANCE_TOKEN','ZAPI_CLIENT_TOKEN']
 const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 t.after(()=>keys.forEach(k=>{if(old[k]===undefined) delete process.env[k];else process.env[k]=old[k]}))
 for(const k of keys) process.env[k]='1'
 delete process.env.TURIVA_COTACAO_WHATSAPP_ADMIN_ID
 const db={from:()=>assert.fail('não deve procurar operadores')}
 assert.deepEqual(await notifyOperatorsNewQuote(db,quote),{skipped:true})
 assert.deepEqual(await notifyOperatorsNewTourQuote(db,quote),{skipped:true})
})

test('contato de avisos independente não muda login e não segue um número alterado', async t => {
 const idContato='22222222-1111-3333-4444-555555555555'
 const env={
  TURIVA_COTACAO_WHATSAPP_ADMIN_ID:admin,
  TURIVA_COTACAO_WHATSAPP_CONTATO_ID:idContato,
  TURIVA_COTACAO_WHATSAPP_CONTATO_HASH:createHash('sha256').update('5588999990001').digest('hex'),
 }
 const old=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]))
 Object.assign(process.env,env)
 t.after(()=>Object.entries(old).forEach(([k,v])=>{if(v===undefined)delete process.env[k];else process.env[k]=v}))
 const db=banco([{id:admin,phone:null},{phone_e164:adminPhone},null]), out=[]
 await notifyPrivateAdminQuote(db,quote,'Passeio',{enviar:async (alvos)=>out.push(alvos)})
 assert.deepEqual(out,[['5588999990001']])
 assert.deepEqual(db.consultas[0],{table:'users',id:admin,user_type:'admin',is_active:true})
 assert.deepEqual(db.consultas[1],{table:'users',id:idContato,is_active:true,phone_verified:true})
 const mudou=banco([{id:admin,phone:null},{phone_e164:'+5588999990003'}])
 assert.deepEqual(await notifyPrivateAdminQuote(mudou,quote,'Passeio',{enviar:async()=>assert.fail('número diferente não deve receber')}),{skipped:true})
 const desativado=banco([null])
 assert.deepEqual(await notifyPrivateAdminQuote(desativado,quote,'Passeio',{enviar:async()=>assert.fail('Admin inativo não deve receber')}),{skipped:true})
})

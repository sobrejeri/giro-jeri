import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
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

test('mensagem organizada em blocos: data brasileira com dia da semana, pedido e cliente em seções, referência no fim', async t => {
 const orig=process.env.TURIVA_COTACAO_WHATSAPP_ADMIN_ID
 t.after(()=>orig===undefined?delete process.env.TURIVA_COTACAO_WHATSAPP_ADMIN_ID:process.env.TURIVA_COTACAO_WHATSAPP_ADMIN_ID=orig)
 process.env.TURIVA_COTACAO_WHATSAPP_ADMIN_ID='11111111-2222-3333-4444-555555555555'
 const db={from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:{id:'x',phone:'5588999990002',full_name:'Cliente Teste'}})})}
 const msgs=[]
 await notifyPrivateAdminQuote(db,{id:'ref-1',user_id:'c',tour_name:'Litoral Leste',origin_place_name:'A combinar',service_date:'2026-12-16',service_time:'14:21:00',
   people_count:2,vehicle_type:'1× Helicóptero',special_notes:'Paradas: Buraco Azul.'},'Passeio',{enviar:async (_t,m)=>msgs.push(m)})
 const m=msgs[0]
 assert.match(m,/^🧡 \*TURIVA · Nova cotação\*\n🚁 Passeio: \*Litoral Leste\*\n\n/)
 assert.match(m,/📅 \*Qua, 16\/12\/2026 às 14:21\* \(Fortaleza\)\n👥 2 passageiros\n🚙 Veículo desejado: 1× Helicóptero/)
 assert.match(m,/📍 \*Roteiro\*\nPartida: A combinar/)
 assert.match(m,/📝 \*Pedido do cliente\*\nParadas: Buraco Azul\./)
 assert.match(m,/👤 \*Cliente\*\nCliente Teste\nWhatsApp verificado: \+5588999990002/)
 assert.match(m,/⚠️ _Negocie manualmente\. Este aviso não confirma serviço nem pagamento\._\nReferência: ref-1$/)
 assert.doesNotMatch(m,/2026-12-16/, 'sem data no formato de sistema')
})

test('observações do app viram linhas no bloco certo: serviços com o veículo, descrição no roteiro', async t => {
 const orig=process.env.TURIVA_COTACAO_WHATSAPP_ADMIN_ID
 t.after(()=>orig===undefined?delete process.env.TURIVA_COTACAO_WHATSAPP_ADMIN_ID:process.env.TURIVA_COTACAO_WHATSAPP_ADMIN_ID=orig)
 process.env.TURIVA_COTACAO_WHATSAPP_ADMIN_ID='11111111-2222-3333-4444-555555555555'
 const db={from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:{id:'x',phone:'5588999990002',full_name:'Cliente Teste'}})})}
 const envia=async (q)=>{const msgs=[];await notifyPrivateAdminQuote(db,{id:'r',user_id:'c',tour_name:'Litoral Leste',origin_place_name:'Ponto de partida a combinar',service_date:'2026-12-17',service_time:'08:00',people_count:2,...q},'Passeio',{enviar:async (_t,m)=>msgs.push(m)});return msgs[0]}
 const m=await envia({vehicle_type:'1× Buggy',special_notes:'Descrição do passeio: Árvore da Preguiça, Lagoa Azul. · Serviços: GUIA TURISTICO · Levar cadeirinha'})
 assert.match(m,/🚙 Veículo desejado: 1× Buggy\n🧑‍🏫 Serviços: Guia turistico/)
 assert.match(m,/📍 \*Roteiro\*\nPartida: Ponto de partida a combinar\nParadas: Árvore da Preguiça, Lagoa Azul\./)
 assert.match(m,/📝 \*Pedido do cliente\*\nLevar cadeirinha/)
 assert.doesNotMatch(m,/Serviços: GUIA|Lagoa Azul\. · /)
 const so=await envia({vehicle_type:null,special_notes:'Serviços: Guia turístico (sem transporte)'})
 assert.match(so,/🚙 Sem transporte\n🧑‍🏫 Serviços: Guia turístico/)
 assert.doesNotMatch(so,/Pedido do cliente/)
})

test('turista: depois do pedido, negociação segue no WhatsApp oficial da Turiva', () => {
 const pp=readFileSync(new URL('../../turista/src/pages/PasseioPersonalizado.jsx',import.meta.url),'utf8')
 assert.match(pp,/import \{ TURIVA_WHATSAPP, waSupportLink \} from '\.\.\/lib\/support'/)
 assert.match(pp,/WhatsApp oficial da Turiva/)
 assert.match(pp,/A Turiva te chama no WhatsApp/)
 assert.doesNotMatch(pp,/Operador te chama|contato do operador/)
})

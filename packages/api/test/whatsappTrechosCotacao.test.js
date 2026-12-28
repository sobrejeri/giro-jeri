import test from 'node:test'
import assert from 'node:assert/strict'
import { voltaSolicitadaWhatsApp, notifyPrivateAdminQuote } from '../src/services/whatsapp.js'

const q={id:'cotacao-teste',route_id:'rota',user_id:'cliente',service_date:'2026-12-16',service_time:'20:00:00',people_count:2,origin_place_name:'Jeri',destination_place_name:'Cruz',special_notes:'Veículos desejados: Hilux\nIda e volta (mesmos passageiros, veículos e adicionais). Volta: Cruz → Jeri, 17/12/2026 às 19:00 (Fortaleza).'}
test('só interpreta volta válida, invertida e posterior como preferência',()=>{
 assert.deepEqual(voltaSolicitadaWhatsApp(q),{origem:'Cruz',destino:'Jeri',data:'17/12/2026',hora:'19:00'})
 for(const notes of [q.special_notes.replace('17/12','16/12'), q.special_notes.replace('Cruz → Jeri','Jeri → Cruz'), 'texto livre\n'+q.special_notes]) {
  assert.equal(voltaSolicitadaWhatsApp({...q,special_notes:notes}),null)
 }
})

test('WhatsApp privado distingue ida e volta sob cotação e mantém cada parada do passeio', async t=>{
 const nomes=['TURIVA_COTACAO_WHATSAPP_ADMIN_ID','TURIVA_COTACAO_WHATSAPP_CONTATO_ID','TURIVA_COTACAO_WHATSAPP_CONTATO_HASH']
 const orig=nomes.map(n=>process.env[n])
 t.after(()=>nomes.forEach((n,i)=>orig[i]===undefined?delete process.env[n]:process.env[n]=orig[i]))
 process.env[nomes[0]]='11111111-2222-3333-4444-555555555555'
 delete process.env[nomes[1]]; delete process.env[nomes[2]]
 const db={from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:{id:process.env[nomes[0]],phone:'5588999990001',full_name:'Teste'}})})}
 const mensagens=[]
 const args={enviar:async (_telefones,msg)=>mensagens.push(msg)}
 await notifyPrivateAdminQuote(db,q,'Translado',args)
 const stops=Array.from({length:20},(_,i)=>({name:'Parada de teste '+(i+1)}))
 await notifyPrivateAdminQuote(db,{...q,route_id:null,special_notes:null,stops},'Passeio',args)
 assert.match(mensagens[0],/Ida solicitada: Jeri → Cruz/)
 assert.match(mensagens[0],/Volta solicitada: Cruz → Jeri, 17\/12\/2026 às 19:00 \(Fortaleza\)\. Ainda não confirmada\./)
 assert.match(mensagens[0],/não confirma serviço nem pagamento/)
 for (let i=1;i<=20;i++) assert.ok(mensagens[1].includes(i+'. Parada de teste '+i))
 await notifyPrivateAdminQuote(db,{...q,special_notes:null,quote_round_trip:{ group_id:'grupo-fixture',
   service_date:'2026-12-18',service_time:'14:00' }},'Translado',args)
 assert.equal(mensagens.length,3)
 assert.match(mensagens[2],/Referência: grupo-fixture/)
 assert.match(mensagens[2],/Ida solicitada: Jeri → Cruz/)
 assert.match(mensagens[2],/Volta solicitada: Cruz → Jeri, 18\/12\/2026 às 14:00/)
 assert.match(mensagens[2],/Defina os dois valores no mesmo pedido.*não confirma serviço nem pagamento/)

})

test('grupo usa volta gravada estruturalmente e não interpreta preferência textual conflitante', () => {
  assert.deepEqual(voltaSolicitadaWhatsApp({ ...q, quote_round_trip: {
    group_id: 'grupo-fixture', service_date: '2026-12-18', service_time: '14:00',
  } }), { origem:'Cruz', destino:'Jeri', data:'18/12/2026', hora:'14:00' })
  assert.equal(voltaSolicitadaWhatsApp({ ...q, quote_round_trip: {
    group_id: 'grupo-fixture', service_date: '2026-12-15', service_time: '14:00',
  } }), null)
})


test('aviso de sinal externo confirmado é curto e só usa o trecho reservado',async()=>{
 const {mensagemSinalExternoConfirmado} = await import('../src/services/whatsapp.js')
 const m=mensagemSinalExternoConfirmado({
  service_type:'transfer',booking_code:'TESTE',origin_text:'Jeri',destination_text:'Cruz',
  service_date:'2026-12-16',service_time:'20:00:00',special_notes:'Volta Cruz → Jeri dia 17',
 },17000)
 assert.match(m,/Turiva · Sinal confirmado/)
 assert.match(m,/Jeri → Cruz/)
 assert.match(m,/16\/12\/2026 às 20:00/)
 assert.match(m,/170,00/)
 assert.doesNotMatch(m,/Volta|17\/12|Pagamento integral/)
})


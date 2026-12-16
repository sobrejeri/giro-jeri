import test from 'node:test'
import assert from 'node:assert/strict'
import {voltaDoTransfer,rascunhosIdaEVolta,ordemIdaEVoltaValida,juntarRascunhosDeIdaEVolta} from '../packages/turista/src/lib/transferRoundTrip.js'
const ida={id:'ida',transfer_id:'rodoviario',origin_name:'Fortaleza',destination_name:'Jeri',default_price:700}
const volta={id:'volta',transfer_id:'rodoviario',origin_name:'Jeri',destination_name:'Fortaleza',default_price:740}
test('só emparelha uma rota inversa publicada do mesmo serviço, sem cotação',()=>{
 assert.equal(voltaDoTransfer(ida,[ida,volta]),volta)
 for(const invalid of [{...volta,transfer_id:'aereo'},{...volta,is_active:false},{...volta,quote_only:true},{...volta,origin_name:'Preá'}])assert.equal(voltaDoTransfer(ida,[invalid]),null)
 assert.equal(voltaDoTransfer(ida,[volta,{...volta,id:'volta2'}]),null)
 assert.deepEqual(rascunhosIdaEVolta(ida,{...volta,quote_only:true}),[])
})
test('preserva o preço de cada rota, os rascunhos já preenchidos e os itens alheios',()=>{
 const r=rascunhosIdaEVolta(ida,volta,{region_id:'regiao'})
 assert.deepEqual(r.map(i=>[i.id,i.unit_price,i.round_trip_leg]),[['ida',700,'outbound'],['volta',740,'return']])
 assert.deepEqual(r.map(i=>i.dateIso),['',''])
 const items=juntarRascunhosDeIdaEVolta([{id:'outro'},{...r[0],dateIso:'2027-01-10',time:'08:00'}],r)
 assert.equal(items.length,3)
 assert.equal(items[1].dateIso,'2027-01-10')
 assert.equal(items[2].dateIso,'')
 assert.equal(juntarRascunhosDeIdaEVolta(items,r).length,3)
})
test('não aceita volta simultânea ou anterior à ida',()=>{
 const [a,b]=rascunhosIdaEVolta(ida,volta)
 const outbound={...a,dateIso:'2027-01-10',time:'14:00'}
 assert.equal(ordemIdaEVoltaValida([outbound,{...b,dateIso:'2027-01-10',time:'13:59'}]),false)
 assert.equal(ordemIdaEVoltaValida([outbound,{...b,dateIso:'2027-01-10',time:'14:00'}]),false)
 assert.equal(ordemIdaEVoltaValida([outbound,{...b,dateIso:'2027-01-11',time:'08:00'}]),true)
})

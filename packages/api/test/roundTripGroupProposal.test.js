import test from 'node:test'
import assert from 'node:assert/strict'
import {operatorQuoteRows,completeTransferGroup} from '../../operador/src/lib/operatorQuoteGroups.mjs'
import {montarPropostaGrupoWhatsapp} from '../../operador/src/lib/propostaWhatsapp.mjs'
import {groupedQuotePriceInput,groupedQuoteReadyMessage} from '../src/services/roundTripQuotes.js'
const ida={_kind:'transfer',id:'ida',group_id:'group',group_leg:'ida',direction:'ida',origin_place_name:'Fortaleza',destination_place_name:'Jericoacoara',service_date:'2090-02-18',service_time:'06:00',people_count:2}
const volta={...ida,id:'volta',group_leg:'volta',direction:'volta',origin_place_name:ida.destination_place_name,destination_place_name:ida.origin_place_name,service_time:'16:00'}
test('ida e volta do mesmo grupo em uma unidade; nunca agrupa pela data ou nome do cliente',()=>{
 const rows=operatorQuoteRows([volta,{...ida,id:'single',group_id:null},ida])
 assert.equal(rows.length,2);assert.equal(completeTransferGroup(rows[0]),true)
 assert.deepEqual(rows[0].quotes.map(q=>q.id),['ida','volta'])
 assert.equal(completeTransferGroup(operatorQuoteRows([ida])[0]),false)
})
test('proposta manual contém valores por trecho, total, taxa, e não confirma nenhum serviço',()=>{
 const m=montarPropostaGrupoWhatsapp([volta,ida],{ida:30000,volta:40000},1500).replace(/\u00a0/g,' ')
 assert.match(m,/Ida:\* Fortaleza → Jericoacoara\n18\/02\/2090 às 06:00 · R\$ 300,00/)
 assert.match(m,/Volta:\* Jericoacoara → Fortaleza\n18\/02\/2090 às 16:00 · R\$ 400,00/)
 assert.match(m,/Total dos dois serviços: R\$ 700,00/)
 assert.match(m,/Taxa de Reserva \(15%\): R\$ 105,00/)
 assert.match(m,/não confirma pagamento nem reserva/)
 assert.equal(montarPropostaGrupoWhatsapp([ida,{...volta,group_id:'other'}],{ida:100,volta:100}), '')
 assert.equal(montarPropostaGrupoWhatsapp([ida,volta],{ida:100,volta:0}), '')
})
test('payload exige os dois valores; proposta manual exige confirmação explícita',()=>{
 assert.equal(groupedQuotePriceInput({ida_centavos:100,volta_centavos:0}),null)
 assert.equal(groupedQuotePriceInput({ida_centavos:100,volta_centavos:100,entrega_whatsapp_manual:true}),null)
 assert.equal(groupedQuotePriceInput({ida_centavos:100,volta_centavos:100,taxa_bps:100}),null)
 assert.deepEqual(groupedQuotePriceInput({ida_centavos:30000,volta_centavos:40000}),{ida:30000,volta:40000,manual:false,bps:null,notes:null})
})
test('mensagem de cotação pronta inclui os dois valores e o total, sem confundir o aceite',()=>{
 const m=groupedQuoteReadyMessage([volta,ida],{ida:30000,volta:40000},'group').replace(/\u00a0/g,' ')
 assert.match(m,/Ida: Fortaleza → Jericoacoara, 18\/02\/2090 às 06:00 · R\$ 300,00/)
 assert.match(m,/Volta: Jericoacoara → Fortaleza, 18\/02\/2090 às 16:00 · R\$ 400,00/)
 assert.match(m,/Total dos dois serviços: R\$ 700,00/)
 assert.match(m,/pagamento continuam por trecho/)
 assert.equal(groupedQuoteReadyMessage([ida],{ida:30000,volta:40000},'group'),'')
})

test('carrossel usa unidade do grupo e painel oferece ação de dois valores', async ()=>{
 const {readFile}=await import('node:fs/promises')
 const carousel=await readFile(new URL('../../operador/src/components/NovasSolicitacoes.jsx',import.meta.url),'utf8')
 const reservas=await readFile(new URL('../../operador/src/pages/Reservas.jsx',import.meta.url),'utf8')
 assert.match(carousel,/operatorQuoteRows\(cot\)/)
 assert.match(carousel,/Definir os 2 valores/)
 assert.match(reservas,/Definir os dois valores/)
 assert.match(reservas,/api\.setQuoteGroupPrice\(row\.groupId/)
 assert.match(reservas,/Abrir WhatsApp do cliente/)
})

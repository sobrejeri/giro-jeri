import {test} from 'node:test'
import assert from 'node:assert/strict'
import { criarTrava } from '../portal.mjs'
test('trava não deixa evento financeiro passar por página desconhecida ou consulta',()=>{
 const t=criarTrava(),base='https://speedgov.com.br/satjij/servlet/com.satweb.',p=e=>JSON.stringify({events:[e]})
 for(const path of ['novapagina','consultataxa','gerataxatur2','formtaxatur']) assert.equal(t.avaliar('POST',base+path,p("'GERAR O BOLETO'")),'barrado')
 assert.equal(t.avaliar('POST',base+'consultataxa',p("'IMPRIMIR BOLETO'")),'barrado')
 t.iniciarImpressao('boleto')
 assert.equal(t.avaliar('POST',base+'consultataxa',p("'IMPRIMIR BOLETO'")),'livre')
 assert.equal(t.avaliar('POST',base+'consultataxa',p("'GERAR O BOLETO'")),'barrado')
 t.terminarImpressao()
 assert.equal(t.avaliar('POST',base+'formtaxatur',p('VALIDV_VISITANTEUF')),'livre')
 t.permitir('GERAR O BOLETO')
 assert.equal(t.avaliar('POST',base+'formtaxatur',JSON.stringify({events:["'GERAR O BOLETO'","'OUTRA ACAO'"]})),'barrado')
 assert.equal(t.avaliar('POST',base+'formtaxatur',p("'GERAR O BOLETO'")),'unico')
 assert.equal(t.avaliar('POST',base+'formtaxatur',p("'GERAR O BOLETO'")),'barrado')
})

test('diagnóstico não registra corpo, parâmetros nem evento com nome pessoal',()=>{
 const t=criarTrava(); t.iniciarImpressao('boleto')
 const url='https://speedgov.com.br/satjij/servlet/com.satweb.consultataxa?cpf=52998224725'
 assert.equal(t.avaliar('POST',url,JSON.stringify({events:["E'CLIENTE DE TESTE'."],doc:'52998224725'})),'barrado')
 assert.match(t.diagnosticos[0],/POST\/consultataxa\/json-events-texto\/nome-nao-tecnico/)
 assert.doesNotMatch(t.diagnosticos[0],/52998224725|CLIENTE/)
 assert.equal(t.avaliar('POST',url,new URLSearchParams({GXState:JSON.stringify({_EventName:"E'IMPRIMIR TAXA'."})}).toString()),'barrado')
 assert.match(t.diagnosticos[1],/form-GXState\/E'IMPRIMIR TAXA'/)
})

test('sufixo de linha só libera impressão do controle verificado, nunca evento financeiro',()=>{
 const t=criarTrava(), base='https://speedgov.com.br/satjij/servlet/com.satweb.',post=e=>new URLSearchParams({GXState:JSON.stringify({_EventName:e})}).toString()
 t.iniciarImpressao('boleto','0002');const check=(e,p='consultataxa')=>t.avaliar('POST',base+p,post(e))
 for(const e of ["E'IMPRIMIR BOLETO'.0002", "E'imprimir_boleto'.0002.", "EVIMP.CLICK.45_0002"])assert.equal(check(e),'livre')
 for(const e of ["E'IMPRIMIR BOLETO'.0003","EVIMP.CLICK.45_0001","E'IMPRIMIR VOUCHER'.0002","E'GERAR O BOLETO'.0002","E'PAGAMENTO'.0002"])assert.equal(check(e),'barrado')
 assert.equal(check("E'IMPRIMIR BOLETO'.0002",'formtaxatur'),'barrado')
 t.terminarImpressao();assert.equal(check("E'IMPRIMIR BOLETO'.0002"),'barrado')
 t.iniciarImpressao('voucher','0002');assert.equal(check('EVVOUCHER.CLICK.0002'),'livre');assert.equal(check('EVIMP.CLICK.0002'),'barrado')
})

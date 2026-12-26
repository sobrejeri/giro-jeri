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

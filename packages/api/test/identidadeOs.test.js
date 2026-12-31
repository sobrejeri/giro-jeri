import test from 'node:test'
import assert from 'node:assert/strict'
import { identidadeOs } from '../../operador/src/lib/identidadeOs.js'
import { generateOrderPDF, orderPDFBase64 } from '../../operador/src/lib/orderPDF.js'
import { dadosPublicosPrestadorOs } from '../src/services/prestadorOs.js'
const agencia = { id:'agencia', full_name:'Agência Horizonte', document_type:'cnpj', document_number:'12345678000195', user_type:'operator', address:'Rua Modelo, 15', cep:'00000-000' }
const booking = { booking_code:'DEMO-OS', service_type:'transfer', booking_mode:'private', service_date:'2030-01-01', people_count:2, total_amount:800, saldo:{sinal_centavos:12000,saldo_centavos:68000,saldo_recebido:false}, operator:dadosPublicosPrestadorOs(agencia) }
const pdfText = (d)=>Buffer.from(d.output('arraybuffer')).toString('latin1')
test('marca e identificação pertencem ao prestador: agência, cooperativa ou Admin',()=>{
  const id=identidadeOs(agencia)
  assert.equal(id.cnpj,'12.345.678/0001-95')
  assert.equal(id.turiva,false)
  assert.deepEqual(id.cor,[31,41,55])
  assert.equal(identidadeOs({user_type:'admin',full_name:'Pessoa Interna'}).nome,'Turiva Passeios & Transfers')
  assert.equal(identidadeOs(null).nome,'Prestador não identificado')
  assert.equal(identidadeOs({name:'Sem documento'}).documento,'CNPJ não cadastrado')
  assert.equal(identidadeOs({name:'Pessoa',document_type:'cpf'}).documento,'Prestador pessoa física · CNPJ não aplicável')
  assert.equal(identidadeOs({name:'Inválida',cnpj:'00000000000000'}).cnpj,null)
  assert.doesNotMatch(JSON.stringify(dadosPublicosPrestadorOs({full_name:'Pessoa',document_number:'12345678900',address:'Privado'})),/12345678900|Privado/)
})
test('PDF personalizado conserva valores, CNPJ e nome; não imprime marca Turiva',()=>{
  const txt=pdfText(generateOrderPDF(booking,{executor_role:'pilot'},booking.operator))
  assert.match(txt,/CNPJ: 12\.345\.678\/0001-95/)
  assert.match(txt,/PILOTO/)
  assert.match(txt,/SALDO A RECEBER NO EMBARQUE/)
  assert.match(txt,/Ag.ncia Horizonte/)
  assert.doesNotMatch(txt,/Turiva|TURIVA|PAGAMENTO CONFIRMADO|Jericoacoara/)
  assert.match(txt,/documento fiscal/)
})
test('PDF gerado pelo Admin ou vendedor é da agência, não de quem abriu',async()=>{
  for(const perfil of [{user_type:'admin',full_name:'Admin Fictício'},{user_type:'seller',full_name:'Vendedor Fictício'}]){
    const b64=await orderPDFBase64(booking,{},perfil,{noLogo:true,timeoutMs:150})
    const txt=Buffer.from(b64,'base64').toString('latin1')
    assert.match(txt,/CNPJ: 12\.345\.678\/0001-95/)
    assert.doesNotMatch(txt,/Turiva|TURIVA|Admin Fict.cio|Vendedor Fict.cio/)
  }
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createContatoPropostaWhatsapp } from '../src/services/contatoPropostaWhatsapp.js'
import { abrirPropostaWhatsappUrl, calcularTaxaReservaCentavos, montarPropostaWhatsapp, percentualReservaBps, valorPropostaCentavos } from '../../operador/src/lib/propostaWhatsapp.mjs'

const id = '894d1111-aaaa-4111-8111-123453123456'
const quote = {user_id:'cliente-da-cotacao',status:'pending_quote', service_date:'2026-12-17',service_time:'08:00:00'}
const now = () => new Date('2026-12-16T21:00:00Z')
function executar({ user_type='admin',q=quote, cliente={phone_e164:'+5585987654321',phone:'(85) 98765-4321'} }={}) {
  const consultas = []
  const db = { from(tabela) {
    const calls = []; consultas.push([tabela,calls])
    return {select(colunas){calls.push(['select',colunas]);return this},
      eq(k,v){calls.push([k,v]);return this},
      maybeSingle(){return {data:tabela==='users'?cliente:q}}}
  }}
  const resposta = {codigo:200,headers:{},set(k,v){this.headers[k]=v;return this},
    status(n){this.codigo=n;return this},json(d){this.body=d;return this}}
  return createContatoPropostaWhatsapp({db,now})({user:{user_type},params:{id,tipo:'passeio'}},resposta,e=>{throw e})
    .then(()=>({resposta,consultas}))
}

test('somente Admin consulta o telefone ativo e verificado vinculado a esta cotação', async () => {
  const {resposta,consultas} = await executar()
  assert.deepEqual(resposta.body,{estado:'contato_verificado',numero:'5585987654321'})
  assert.equal(resposta.headers['Cache-Control'],'private, no-store')
  assert.deepEqual(consultas[1],['users',[['select','phone_e164, phone'],['id','cliente-da-cotacao'],['is_active',true],['phone_verified',true]]])
  const bloqueio = await executar({user_type:'operator'})
  assert.equal(bloqueio.resposta.codigo,403)
  assert.deepEqual(bloqueio.consultas,[])
})
test('cotação passada ou já fechada não permite consultar destinatário; telefone divergente não vira link', async () => {
  for (const q of [{...quote,service_time:'17:00:00',service_date:'2026-12-16'},{...quote,booking_id:id},null]) {
    const r = await executar({q})
    assert.ok(r.resposta.codigo >= 400)
    assert.equal(r.consultas.length,1)
  }
  for (const cliente of [null,{phone_e164:'+5585987654321',phone:'(85) 98765-4311'}]) {
    const r = await executar({cliente})
    assert.deepEqual(r.resposta.body,{estado:'sem_contato_verificado'})
  }
})
test('proposta opcional separa valores sem marcar recebimento, sem link de cobrança e sem incluir a volta', () => {
  const q = {...quote,_kind:'transfer',group_id:'grupo',group_leg:'ida',origin_place_name:'Fortaleza',destination_place_name:'Jeri',people_count:2}
  const texto = montarPropostaWhatsapp(q,valorPropostaCentavos('450,00'),valorPropostaCentavos('67,50'))
  assert.match(texto,/🚐 \*Translado da ida:\* Fortaleza → Jeri/)
  assert.match(texto,/📅 17\/12\/2026 às 08:00\n👥 2 passageiros/)
  assert.match(texto,/Valor total da ida: R\$\s*450,00/)
  assert.match(texto,/Para garantir agora:\* só R\$\s*67,50 \(Taxa de Reserva\), pago à Turiva/)
  assert.match(texto,/No dia da ida:\* R\$\s*382,50, pago direto a quem vai realizar o serviço/)
  assert.match(texto,/A volta não está incluída nesta proposta/)
  assert.match(texto,/reserva ainda não está confirmada/)
  assert.doesNotMatch(texto,/https:|já recebido|\d{3}\.?\d{3}\.?\d{3}-?\d{2}/, 'pede o CPF, mas nunca traz número de CPF no texto')
  const url = new URL(abrirPropostaWhatsappUrl('5585987654321',texto))
  assert.equal(url.origin,'https://wa.me')
  assert.equal(url.searchParams.get('text'),texto)
  assert.equal(abrirPropostaWhatsappUrl('https://outro.site',texto),null)
  assert.equal(montarPropostaWhatsapp(q,45000,45001),'')
  assert.doesNotMatch(montarPropostaWhatsapp(q,45000,null),/No dia da ida|Taxa de Reserva/)
})

test('prévia agrupa dados em blocos e não repete valor quando o pagamento é integral', () => {
  const q = {...quote,_kind:'tour',tour_name:'Litoral Leste Tradicional',people_count:2}
  const blocos = montarPropostaWhatsapp(q,25000,25000).replace(/\u00a0/g,' ').split('\n\n')
  assert.equal(blocos[0],'🧡 *Turiva Brasil · Sua proposta chegou!*')
  assert.equal(blocos[2],'🏝️ *Passeio:* Litoral Leste Tradicional\n📅 17/12/2026 às 08:00\n👥 2 passageiros')
  assert.equal(blocos[3],'💰 *Valor total: R$ 250,00*\n✅ *Para garantir:* R$ 250,00 (valor total, Taxa de Reserva), pago à Turiva')
  assert.doesNotMatch(blocos.join('\n'),/No dia do passeio/)
})

test('o exemplo do passeio convida a fechar: quanto agora, quanto no dia e o pedido de ACEITO', () => {
  const q = {...quote,_kind:'tour',tour_name:'Litoral Leste Tradicional',people_count:2}
  const texto = montarPropostaWhatsapp(q,20000,9800).replace(/\u00a0/g,' ')
  assert.match(texto,/💰 \*Valor total: R\$ 200,00\*\n✅ \*Para garantir agora:\* só R\$ 98,00 \(Taxa de Reserva\), pago à Turiva\n🚙 \*No dia do passeio:\* R\$ 102,00, pago direto a quem vai realizar o serviço/)
  assert.match(texto,/Reservando com a Turiva você tem/)
  assert.match(texto,/Responda \*ACEITO\* com o \*nome completo e o CPF de cada passageiro\*\. Com os dados em mãos, te enviamos o pagamento da Taxa de Reserva\./)
  assert.match(texto,/📝 \*Modelo para responder:\*\nACEITO\n1\. Nome completo – CPF\n2\. Nome completo – CPF/)
  assert.ok(texto.indexOf('CPF de cada passageiro') > texto.indexOf('Para garantir agora'), 'pede os dados junto do aceite, antes da cobrança')
  assert.match(texto,/A reserva ainda não está confirmada: ela é confirmada depois do pagamento da Taxa de Reserva/)
  assert.doesNotMatch(texto,/\bsinal\b|\bsaldo\b|últimas vagas|https:/i)
  const tudoNoDia = montarPropostaWhatsapp(q,20000,0).replace(/\u00a0/g,' ')
  assert.match(tudoNoDia,/No dia do passeio:\* R\$ 200,00/)
  assert.match(tudoNoDia,/Com os dados em mãos, a Turiva confirma sua reserva/)
  assert.doesNotMatch(tudoNoDia,/Para garantir agora/)
})

test('taxa percentual: 15% de R$ 200,00 é R$ 30,00 e deixa R$ 170,00', () => {
  const q = {...quote,_kind:'tour',tour_name:'Litoral Leste Tradicional'}
  const bps = percentualReservaBps('15')
  const valor = calcularTaxaReservaCentavos(20000,bps)
  assert.equal(valor,3000)
  assert.match(montarPropostaWhatsapp(q,20000,valor,bps).replace(/\u00a0/g,' '), /Para garantir agora:\* só R\$ 30,00 \(Taxa de Reserva de 15%\), pago à Turiva\n🚙 \*No dia do passeio:\* R\$ 170,00/)
  assert.equal(percentualReservaBps('12,50%'),1250)
  assert.equal(calcularTaxaReservaCentavos(101,1250),13)
  assert.equal(montarPropostaWhatsapp(q,20000,3001,1500),'')
  assert.ok(Number.isNaN(percentualReservaBps('101')))
  assert.ok(Number.isNaN(calcularTaxaReservaCentavos(1,5000)))
})

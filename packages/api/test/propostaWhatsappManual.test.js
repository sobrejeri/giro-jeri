import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createContatoPropostaWhatsapp } from '../src/services/contatoPropostaWhatsapp.js'
import { abrirPropostaWhatsappUrl, montarPropostaWhatsapp, valorPropostaCentavos } from '../../operador/src/lib/propostaWhatsapp.mjs'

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
  assert.match(texto,/Translado da ida: Fortaleza → Jeri/)
  assert.match(texto,/17\/12\/2026 às 08:00 · 2 passageiros/)
  assert.match(texto,/Total da ida: R\$\s*450,00/)
  assert.match(texto,/Sinal para reservar: R\$\s*67,50/)
  assert.match(texto,/Saldo no embarque: R\$\s*382,50/)
  assert.match(texto,/A volta não está incluída nesta proposta/)
  assert.match(texto,/reserva ainda não está confirmada/)
  assert.doesNotMatch(texto,/https:|já recebido|CPF/)
  const url = new URL(abrirPropostaWhatsappUrl('5585987654321',texto))
  assert.equal(url.origin,'https://wa.me')
  assert.equal(url.searchParams.get('text'),texto)
  assert.equal(abrirPropostaWhatsappUrl('https://outro.site',texto),null)
  assert.equal(montarPropostaWhatsapp(q,45000,45001),'')
  assert.doesNotMatch(montarPropostaWhatsapp(q,45000,null),/Saldo no embarque|Sinal para reservar/)
})

test('prévia agrupa dados e não repete valor quando o pagamento é integral', () => {
  const q = {...quote,_kind:'tour',tour_name:'Litoral Leste Tradicional',people_count:2}
  const texto = montarPropostaWhatsapp(q,25000,25000)
  assert.deepEqual(texto.replace(/\u00a0/g,' ').split('\n\n'),[
    'Proposta | Turiva Brasil',
    'Passeio: Litoral Leste Tradicional\n17/12/2026 às 08:00 · 2 passageiros',
    'Valor total para reservar: R$ 250,00',
    'Se estiver de acordo, responda por aqui. A reserva ainda não está confirmada.',
  ])
})

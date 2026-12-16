import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createOsHandler } from '../src/routes/os.js'

const booking = { id:'fake-booking', booking_code:'TESTE-OS', service_date:'2026-12-17', service_type:'transfer',
  booking_mode:'private', origin_text:'Origem', destination_text:'Destino', operator_id:'operador-itinerario' }
const cpf = '000.000.000-19'
const fakeTables = {
  bookings: booking,
  turiva_fechamentos_whatsapp: [{ booking_id:booking.id, total_centavos:45000, pago_centavos:6750, saldo_centavos:38250,
    passageiros:[{ nome:'Cliente Teste', cpf:'00000000019' }] }],
}
function dbFake() {
  const read = []
  const db = { from(table) {
    read.push(table)
    const result = { data: fakeTables[table] ?? null }
    const q = { select:()=>q, eq:()=>q, in:()=>q, order:()=>q, limit:()=>q, maybeSingle:async()=>result,
      then:(f,r)=>Promise.resolve(result).then(f,r) }
    return q
  } }
  return { db, read }
}
async function call(options, req) {
  const { db, read } = dbFake()
  const reply = { headers: {}, statusCode:200 }
  const res = {
    set(key,value) { reply.headers[key]=value;return res },
    status(value) { reply.statusCode=value;return res },
    attachment(name) { reply.headers['Content-Type']='application/pdf'; reply.attachment=name;return res },
    json(value) { reply.body=value;return res },
    send(value) { reply.body=value;return res },
  }
  await createOsHandler({ db, verify: () => ({ booking_id:booking.id }), agora:()=>new Date('2026-12-18T10:00:00-03:00'),
    attach:async(_db, rows)=>rows, ...options })(req || { params:{token:'signed-test-only'} }, res, err => { throw err })
  return { ...reply, read }
}
test('a tela não recebe CPF integral mesmo com uma OS ativa', async () => {
  const res = await call({})
  assert.equal(res.body.dados_ordem.responsavel.cpf,'***.***.***-19')
  assert.doesNotMatch(JSON.stringify(res.body), /00000000019|000\.000\.000-19/)
  assert.equal(res.headers['Cache-Control'],'private, no-store')
})
test('PDF é anexo binário, com CPF completo apenas no prazo autorizado', async () => {
  const res = await call({pdf:true})
  assert.equal(res.attachment,'OS-TESTE-OS.pdf')
  assert.equal(res.headers['Content-Type'],'application/pdf')
  assert.equal(res.headers['Cache-Control'],'private, no-store')
  assert.ok(res.body.toString('latin1').startsWith('%PDF'))
  assert.ok(res.body.toString('latin1').includes(cpf))
  const antigo = await call({pdf:true,agora:()=>new Date('2026-12-19T00:00:00-03:00')})
  assert.ok(antigo.body.toString('latin1').includes('***.***.***-19'))
  assert.ok(!antigo.body.toString('latin1').includes(cpf))
})
test('download exige token válido ou operador vinculado à reserva', async () => {
  const invalido = await call({pdf:true,verify:()=>{ throw new Error('Link inválido') }})
  assert.equal(invalido.statusCode,400)
  assert.deepEqual(invalido.read,[])
  const req = { params:{id:booking.id}, user:{id:'outro-operador',user_type:'operator'} }
  const proibido = await call({pdf:true,operadorAutenticado:true},req)
  assert.equal(proibido.statusCode,403)
  assert.deepEqual(proibido.read,['bookings'])
  const permitido = await call({pdf:true,operadorAutenticado:true},{...req,user:{id:booking.operator_id,user_type:'operator'}})
  assert.ok(permitido.body.toString('latin1').includes(cpf))
})

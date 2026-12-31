import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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
    const q = { select:()=>q, eq:(col,id)=>{ if(table==='users'&&col==='id'&&fakeTables.byUser) result.data=fakeTables.byUser[id]||null;return q }, in:()=>q, order:()=>q, limit:()=>q, maybeSingle:async()=>result,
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
  const daAgencia = {...req,user:{id:booking.operator_id,user_type:'operator'}}
  // Antes do pagamento a OS não sai: ela traz nome e telefone do cliente.
  booking.status_commercial = 'awaiting_payment'
  const semPagar = await call({pdf:true,operadorAutenticado:true},daAgencia)
  assert.equal(semPagar.statusCode,409)
  assert.deepEqual(semPagar.read,['bookings'])
  booking.status_commercial = 'paid'
  const permitido = await call({pdf:true,operadorAutenticado:true},daAgencia)
  assert.ok(permitido.body.toString('latin1').includes(cpf))
})

test('via do cliente: só o dono, só com o serviço finalizado e sem o recado interno do despacho', async () => {
  const guardado = { ...booking }
  const recado = 'RECADO INTERNO DA EQUIPE'
  fakeTables.operational_assignments = { driver_name:'Motorista Teste', driver_phone:'88900000000', real_vehicle_text:'TST-0A00', dispatch_notes:recado }
  Object.assign(booking, { user_id:'dono', status_operational:'completed', status_commercial:'paid' })
  const pedir = (user, extra = {}) => call({ cliente:true, ...extra }, { params:{ id:booking.id }, user })
  const dono = { id:'dono', user_type:'tourist' }
  try {
    const tela = await pedir(dono)
    assert.equal(tela.statusCode, 200)
    assert.equal(tela.body.assignment.driver_name, 'Motorista Teste')
    assert.doesNotMatch(JSON.stringify(tela.body), new RegExp(recado))
    const pdf = await pedir(dono, { pdf:true })
    assert.equal(pdf.attachment, 'OS-TESTE-OS.pdf')
    assert.ok(!pdf.body.toString('latin1').includes(recado))
    assert.ok((await call({ pdf:true })).body.toString('latin1').includes(recado), 'a via do operador continua com o recado')

    const outro = await pedir({ id:'outro', user_type:'tourist' })
    assert.equal(outro.statusCode, 404)
    assert.deepEqual(outro.read, ['bookings'])
    assert.equal((await pedir({ id:booking.operator_id, user_type:'operator' })).statusCode, 404)
    assert.equal((await pedir(null)).statusCode, 401)

    for (const muda of [{ status_operational:'in_progress' }, { status_commercial:'cancelled' }]) {
      const antes = { ...booking }
      Object.assign(booking, muda)
      const cedo = await pedir(dono, { pdf:true })
      assert.equal(cedo.statusCode, 409)
      assert.deepEqual(cedo.read, ['bookings'])
      Object.assign(booking, antes)
    }
  } finally {
    delete fakeTables.operational_assignments
    for (const k of Object.keys(booking)) if (!(k in guardado)) delete booking[k]
    Object.assign(booking, guardado)
  }
})

test('link do WhatsApp do cliente abre a OS sem o recado; o do motorista e os antigos, completa', async () => {
  const recado = 'RECADO INTERNO DA EQUIPE'
  fakeTables.operational_assignments = { driver_name:'Motorista Teste', dispatch_notes:recado }
  process.env.JWT_SECRET ||= 'segredo-de-teste-com-mais-de-32-caracteres'
  const { signOsToken, verifyOsToken } = await import('../src/lib/osToken.js')
  try {
    const abrir = (token, extra = {}) => call({ verify:verifyOsToken, ...extra }, { params:{ token } })
    const doCliente = signOsToken(booking.id, { via:'cliente' }), doMotorista = signOsToken(booking.id)
    assert.deepEqual([verifyOsToken(doCliente), verifyOsToken(doMotorista)], [{ booking_id:booking.id, via:'cliente' }, { booking_id:booking.id }])
    assert.equal((await abrir(doCliente)).body.assignment.dispatch_notes, null)
    assert.equal((await abrir(doMotorista)).body.assignment.dispatch_notes, recado)
    assert.ok(!(await abrir(doCliente, { pdf:true })).body.toString('latin1').includes(recado))
    assert.ok((await abrir(doMotorista, { pdf:true })).body.toString('latin1').includes(recado))
    const [cab, corpo] = doCliente.split('.'), semVia = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(corpo, 'base64url')), via:undefined })).toString('base64url')
    assert.equal((await abrir([cab, semVia, doCliente.split('.')[2]].join('.'))).statusCode, 400, 'tirar a marca do link invalida a assinatura')
  } finally { delete fakeTables.operational_assignments }
})

test('rotas da OS do cliente exigem login e o app só mostra o botão quando o servidor libera', () => {
  const ler = (f) => readFileSync(new URL(f, import.meta.url), 'utf8')
  const rotas = ler('../src/routes/bookings.js')
  assert.match(rotas, /'\/:id\/os', authenticate, createOsHandler\(\{ cliente: true \}\)/)
  assert.match(rotas, /'\/:id\/os\/pdf', authenticate, createOsHandler\(\{ cliente: true, pdf: true \}\)/)
  assert.match(ler('../../turista/src/pages/BookingDetail.jsx'), /concluida && booking\.os_disponivel && <OsDaReserva/)
  for (const f of ['../../operador/src/pages/OsPublica.jsx', '../../turista/src/components/OsDaReserva.jsx']) assert.match(ler(f), /<FolhaOs dados=/)
})

test('OS pública e PDF usam o prestador da reserva, CNPJ de empresa, sem marca Turiva ou CPF pessoal', async () => {
  const opId=booking.operator_id, guardado=booking.user_id
  booking.user_id='cliente-ficticio'
  fakeTables.byUser={
    [opId]:{id:opId,full_name:'Cooperativa Horizonte',user_type:'operator',document_type:'cnpj',document_number:'12345678000195',phone:'00000000000',address:'Rua Exemplo, 12',cep:'00000-000'},
    'cliente-ficticio':{full_name:'Cliente Fictício',phone:'00000000000'},
  }
  try {
    const tela = await call({})
    assert.equal(tela.body.operador.name,'Cooperativa Horizonte')
    assert.equal(tela.body.operador.cnpj,'12.345.678/0001-95')
    assert.equal(tela.body.operador.address,'Rua Exemplo, 12')
    assert.equal(tela.body.pdf_no_servidor,true)
    const pdf=(await call({pdf:true})).body.toString('latin1')
    assert.match(pdf,/Cooperativa Horizonte/)
    assert.match(pdf,/12\.345\.678\/0001-95/)
    assert.doesNotMatch(pdf,/Turiva|TURIVA/)
    fakeTables.byUser[opId]={...fakeTables.byUser[opId],document_type:'cpf',document_number:'12345678900'}
    const pf=(await call({})).body.operador
    assert.equal(pf.cnpj,null)
    assert.equal(pf.document_type,'cpf')
    assert.equal(pf.address,null)
    assert.doesNotMatch(JSON.stringify(pf),/12345678900/)
    assert.doesNotMatch((await call({pdf:true})).body.toString('latin1'),/12345678900|123\.456\.789-00/)
  } finally {
    delete fakeTables.byUser
    if(guardado===undefined)delete booking.user_id;else booking.user_id=guardado
  }
})

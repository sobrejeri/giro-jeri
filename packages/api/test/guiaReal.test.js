import { test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { readFileSync } from 'node:fs'
import { cofre, guiaRealLigada, limiteGuias, prepararGuiaReal, tokenDoRoboConfere } from '../src/services/taxaJeri/guiaReal.js'
import { createGuiaRealRouter } from '../src/routes/taxaGuiaReal.js'

const lists = JSON.parse(readFileSync(new URL('../src/services/taxaJeri/portal-lists.json', import.meta.url)))
const TOKEN = 'chave-de-teste-com-mais-de-32-letras-ok', AGORA = Date.parse('2026-12-26T15:00:00Z'), ID = '11111111-1111-4111-8111-111111111111'
const ENV = { TAXA_JERI_HOMOLOGACAO: 'true', TAXA_GUIA_REAL: 'true', ROBO_TAXA_TOKEN: TOKEN }
const pedido = (x = {}) => ({ consent: true, arrival: '2027-01-10', departure: '2027-01-14', shared: { countryId: '76', state: 'CE', city: lists.cities.CE.find((c) => /^Fortaleza$/i.test(c)), streetType: 'RUA', street: 'Exemplo', number: '10', phone: '(85) 90000-0000', hotelId: '0', hotelOther: 'Pousada Exemplo', motive: 'Turismo e Lazer', ...x.shared }, travelers: [{ name: 'Cliente Teste', docType: 'CPF', docNumber: '529.982.247-25', birth: '1990-05-20', gender: 'NaoInfo', condition: '1', ...x.t }], ...x.p })
const prep = (x) => prepararGuiaReal(pedido(x), lists, AGORA)

test('só liga com as duas chaves e um token forte; limite padrão é uma guia', () => {
  assert.equal(guiaRealLigada(ENV), true)
  for (const falta of [{ TAXA_GUIA_REAL: '' }, { TAXA_JERI_HOMOLOGACAO: '' }, { ROBO_TAXA_TOKEN: 'curto' }]) assert.equal(guiaRealLigada({ ...ENV, ...falta }), false)
  for (const [v, n] of [[undefined, 1], ['0', 1], ['99', 1], ['x', 1], ['2', 2]]) assert.equal(limiteGuias({ TAXA_GUIA_REAL_MAX: v }), n)
  assert.equal(tokenDoRoboConfere('Bearer ' + TOKEN, TOKEN), true); assert.equal(tokenDoRoboConfere('Bearer ' + TOKEN + 'x', TOKEN), false); assert.equal(tokenDoRoboConfere('Bearer ', ''), false)
})
test('cofre: ilegível no banco e preso ao próprio lugar', () => {
  const c = cofre(TOKEN), t = c.fechar('a:dados', 'CPF 52998224725')
  assert.ok(!Buffer.from(t, 'base64').toString('latin1').includes('52998224725')); assert.equal(c.abrir('a:dados', t).toString(), 'CPF 52998224725')
  assert.throws(() => c.abrir('b:dados', t)); assert.throws(() => cofre(TOKEN + 'x').abrir('a:dados', t)); assert.notEqual(t, c.fechar('a:dados', 'CPF 52998224725'))
})
test('uma pessoa, com autorização, pagante e de fora de Jijoca', () => {
  const ok = prep(); assert.equal(ok.error, undefined); assert.equal(ok.dados.visitante.phone, '5585900000000'); assert.equal(ok.dados.valor, 4150)
  assert.deepEqual(ok.resumo, { nome: 'CLIENTE T.', documento: 'CPF •••• 25', chegada: '2027-01-10', saida: '2027-01-14', valor: 4150 })
  for (const [x, m] of [[{ p: { consent: false } }, /autorizou/], [{ p: { travelers: [] } }, /uma pessoa/], [{ t: { birth: '2018-01-01' } }, /isenta/], [{ t: { birth: '1950-01-01' } }, /isenta/], [{ t: { condition: '2' } }, /isenta/], [{ t: { birth: '2018-01-01', include: true } }, /isenta/],
    [{ shared: { city: lists.cities.CE.find((c) => /^jijoca/i.test(c)) } }, /Jijoca/], [{ p: { departure: '2027-01-30' } }, /10 dias/], [{ t: { docNumber: '11111111111' } }, /CPF inválido/], [{ shared: { phone: '123' } }, /telefone/]]) assert.match(prep(x).error || '', m)
})

async function com(env, rpc, fn) {
  const app = express(); app.use(express.json({ limit: '8mb' }))
  app.use('/r', createGuiaRealRouter({ env, now: () => AGORA, db: { rpc: async (n, a) => { try { return { data: await rpc(n.replace('turiva_guia_real_', ''), a) } } catch (error) { return { error } } } },
    authenticate(q, r, next) { const t = q.get('x-papel'); if (!t) return r.status(401).end(); q.user = { id: 'adm', user_type: t }; next() }, requireAdmin(q, r, next) { q.user.user_type === 'admin' ? next() : r.status(403).end() } }))
  const s = app.listen(0), base = `http://127.0.0.1:${s.address().port}/r`
  const ir = (m, c, { papel, token, corpo } = {}) => fetch(base + c, { method: m, headers: { 'content-type': 'application/json', ...(papel && { 'x-papel': papel }), ...(token && { authorization: 'Bearer ' + token }) }, body: m === 'POST' ? JSON.stringify(corpo || {}) : undefined }).then(async (r) => ({ s: r.status, b: await r.json().catch(() => null) }))
  try { await fn(ir) } finally { s.close() }
}
const ADMIN = [['GET', '/'], ['POST', '/'], ['POST', `/${ID}/liberar-dados`], ['POST', `/${ID}/liberar-guia`], ['POST', `/${ID}/cancelar`], ['GET', `/${ID}/arquivos/boleto`]], ROBO = ['/robo/proximo', `/robo/${ID}/pulso`, `/robo/${ID}/permissao`, `/robo/${ID}/progresso`]
test('ninguém além do Admin e do robô chega ao banco', async () => {
  let n = 0
  await com(ENV, () => { n++ }, async (ir) => {
    for (const [papel, s] of [[null, 401], ['tourist', 403], ['operator', 403]]) for (const [m, c] of ADMIN) assert.equal((await ir(m, c, { papel, token: papel ? undefined : TOKEN })).s, s)
    for (const c of ROBO) for (const o of [{}, { papel: 'admin' }, { token: 'x'.repeat(40) }]) assert.equal((await ir('POST', c, o)).s, 401)
  }); assert.equal(n, 0)
})
test('desligado: o Admin só vê que está desligado', async () => {
  let n = 0
  await com({ TAXA_JERI_HOMOLOGACAO: 'true' }, () => { n++ }, async (ir) => {
    assert.deepEqual((await ir('GET', '/', { papel: 'admin' })).b, { ligada: false }); assert.equal((await ir('POST', '/', { papel: 'admin', corpo: pedido() })).s, 404); assert.equal((await ir('POST', '/robo/proximo', { token: TOKEN })).s, 404)
  }); assert.equal(n, 0)
})
test('o banco recebe os dados cifrados e o robô os recebe abertos', async () => {
  let salvo
  await com(ENV, (n, a) => { if (n === 'criar') { salvo = a; return null } if (n === 'robo') return { id: salvo.p_id, etapa: 'preencher', dados: salvo.p_dados } }, async (ir) => {
    assert.equal((await ir('POST', '/', { papel: 'admin', corpo: pedido() })).s, 201)
    assert.doesNotMatch(JSON.stringify(salvo), /52998224725|CLIENTE TESTE|90000/i); assert.equal(salvo.p_max, 1)
    assert.equal((await ir('POST', '/robo/proximo', { token: TOKEN })).b.tarefa.dados.visitante.docNumber, '52998224725')
  })
})
test('gerar exige ciência do Admin; arquivo falso é recusado; depois da guia só fica o documento', async () => {
  const chamadas = []
  await com(ENV, (n, a) => { chamadas.push([n, a]); return { ok: true } }, async (ir) => {
    assert.equal((await ir('POST', `/${ID}/liberar-guia`, { papel: 'admin' })).s, 400); assert.equal(chamadas.length, 0)
    assert.equal((await ir('POST', `/${ID}/liberar-guia`, { papel: 'admin', corpo: { ciente: true } })).s, 200); assert.equal(chamadas[0][1].p_acao, 'liberar_guia')
    assert.equal((await ir('POST', `/robo/${ID}/progresso`, { token: TOKEN, corpo: { para: 'boleto', arquivos: { boleto: Buffer.from('<html>' + 'x'.repeat(200)).toString('base64') } } })).s, 400)
    const pdf = Buffer.from('%PDF-1.4 ' + 'x'.repeat(200))
    assert.equal((await ir('POST', `/robo/${ID}/progresso`, { token: TOKEN, corpo: { para: 'boleto', portal: { ref: '900 101', campos: [{ campo: 'Nome', ok: true, valor: 'CLIENTE TESTE' }], cpf: '52998224725' }, visitante: { docType: 'CPF', docNumber: '52998224725', name: 'CLIENTE TESTE' }, arquivos: { boleto: pdf.toString('base64') } } })).s, 200)
    const a = chamadas.at(-1)[1].p_args; assert.deepEqual(a.portal, { campos: [{ campo: 'Nome', ok: true }], ref: '900101' }); assert.doesNotMatch(JSON.stringify(a), /52998224725|CLIENTE/)
    const c = cofre(TOKEN); assert.deepEqual(JSON.parse(c.abrir(ID + ':dados', a.dados)).visitante, { docType: 'CPF', docNumber: '52998224725' }); assert.deepEqual(c.abrir(ID + ':boleto', a.arquivos.boleto), pdf)
  })
})

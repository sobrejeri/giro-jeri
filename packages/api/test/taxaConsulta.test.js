import { test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { consultaLigada, criarFila, lerDocumento, limparItens } from '../src/services/taxaJeri/consulta.js'
import { createTaxaConsultaRouter } from '../src/routes/taxaConsulta.js'

const TOKEN = 'chave-de-teste-com-mais-de-32-letras-ok', ENV = { TAXA_JERI_HOMOLOGACAO: 'true', ROBO_TAXA_TOKEN: TOKEN }
const CPF = { docType: 'CPF', docNumber: '529.982.247-25' }, PDF = Buffer.from('%PDF-1.4\n' + 'x'.repeat(200) + '\n%%EOF')
const ITEM = { ref: '900101', nome: 'CLIENTE T.', valor: 4150, situacao: 'Aberto', paga: false, boleto: true, voucher: false }

// `robo` responde cada tarefa como o robô de verdade: pergunta, trabalha e devolve.
async function com({ env = ENV, fila = criarFila({ prazo: 400 }), espera = 150, robo } = {}, fn) {
  const app = express(), vistas = []; app.use(express.json({ limit: '8mb' }))
  app.use('/c', createTaxaConsultaRouter({ env, fila, espera, authenticate(q, r, next) { const t = q.get('x-papel'); if (!t) return r.status(401).end(); q.user = { id: q.get('x-id') || 'adm', user_type: t }; next() }, requireAdmin(q, r, next) { q.user.user_type === 'admin' ? next() : r.status(403).end() } }))
  const s = app.listen(0), base = `http://127.0.0.1:${s.address().port}/c`; let ligado = !!robo
  const ir = async (c, corpo, { papel = 'admin', id, token, signal } = {}) => { const r = await fetch(base + c, { method: 'POST', signal, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : papel ? { 'x-papel': papel } : {}), ...(id && { 'x-id': id }) }, body: JSON.stringify(corpo || {}) }); return { s: r.status, b: await r.json().catch(() => null), h: r.headers } }
  const laco = (async () => { while (ligado) { const { b } = await ir('/robo/proxima', {}, { token: TOKEN }); if (b?.tarefa) { vistas.push(b.tarefa); const r = await robo(b.tarefa); if (r) await ir('/robo/' + b.tarefa.id, r, { token: TOKEN }) } } })()
  if (robo) await new Promise((ok) => setTimeout(ok, 40))
  try { await fn(ir, vistas, fila) } finally { ligado = false; await laco; s.close() }
}

test('liga só com a homologação e um token forte', () => {
  assert.equal(consultaLigada(ENV), true)
  for (const x of [{ TAXA_JERI_HOMOLOGACAO: '' }, { ROBO_TAXA_TOKEN: 'curto' }]) assert.equal(consultaLigada({ ...ENV, ...x }), false)
})
test('documento: CPF com dígitos certos ou passaporte', () => {
  assert.deepEqual(lerDocumento(CPF), { docType: 'CPF', docNumber: '52998224725' }); assert.deepEqual(lerDocumento({ docType: 'PASSAPORTE', docNumber: 'ab-123456' }), { docType: 'PASSAPORTE', docNumber: 'AB123456' })
  for (const ruim of [undefined, {}, { docNumber: '11111111111' }, { docNumber: '529.982.247-26' }, { docType: 'PASSAPORTE', docNumber: 'A1' }]) assert.equal(lerDocumento(ruim).codigo, 'documento')
})
test('só passa adiante os campos conhecidos', () => {
  assert.deepEqual(limparItens([{ ...ITEM, doc: '52998224725', extra: 1 }, { ref: 'abc' }, null]), [ITEM]); assert.deepEqual(limparItens('x'), [])
})
test('só o Admin busca e só o robô atende', async () => {
  await com({ robo: () => ({ itens: [ITEM] }) }, async (ir) => {
    for (const c of ['/', '/pdf']) for (const [papel, s] of [[null, 401], ['tourist', 403], ['operator', 403]]) assert.equal((await ir(c, CPF, { papel })).s, s)
    for (const o of [{ papel: null }, { papel: 'admin' }, { token: 'x'.repeat(40) }]) assert.equal((await ir('/robo/proxima', {}, o)).s, 401)
  })
  await com({ env: { TAXA_JERI_HOMOLOGACAO: 'true' } }, async (ir) => { assert.equal((await ir('/', CPF)).s, 404); assert.equal((await ir('/robo/proxima', {}, { token: TOKEN })).s, 404) })
})
test('busca: o robô recebe o documento limpo, a tela recebe a lista e a fila fica vazia', async () => {
  await com({ robo: () => ({ itens: [{ ...ITEM, doc: '52998224725' }] }) }, async (ir, vistas, fila) => {
    const r = await ir('/', CPF); assert.equal(r.s, 200); assert.deepEqual(r.b, { itens: [ITEM] }); assert.match(r.h.get('cache-control'), /no-store/)
    assert.deepEqual({ ...vistas[0], id: 0 }, { id: 0, tipo: 'lista', docType: 'CPF', docNumber: '52998224725' }); assert.equal(fila.tamanho(), 0)
  })
})
test('PDF: entrega o arquivo e recusa o que não é PDF ou pedido malfeito', async () => {
  await com({ robo: (t) => t.tipo === 'boleto' ? { pdf: PDF.toString('base64') } : { pdf: Buffer.from('<html>'.repeat(50)).toString('base64') } }, async (ir) => {
    const r = await ir('/pdf', { ...CPF, ref: '900101', tipo: 'boleto' }); assert.equal(r.s, 200); assert.deepEqual(Buffer.from(r.b.content, 'base64'), PDF)
    assert.equal((await ir('/pdf', { ...CPF, ref: '900101', tipo: 'voucher' })).b.codigo, 'semPdf')
    for (const x of [{ ref: '1;2', tipo: 'boleto' }, { ref: '1', tipo: 'cartao' }, {}]) assert.equal((await ir('/pdf', { ...CPF, ...x })).s, 400)
  })
})
test('CPF errado não chega ao robô; robô desligado avisa na hora', async () => {
  await com({ robo: () => ({ itens: [] }) }, async (ir, vistas) => { assert.equal((await ir('/', { docType: 'CPF', docNumber: '123' })).b.codigo, 'documento'); assert.equal(vistas.length, 0) })
  await com({}, async (ir) => { const r = await ir('/', CPF); assert.equal(r.s, 503); assert.equal(r.b.codigo, 'desligado') })
})
test('erro do portal, robô que some e erro desconhecido viram recado claro', async () => {
  let resposta = { erro: 'portal' }
  await com({ robo: () => resposta }, async (ir, _v, fila) => {
    assert.equal((await ir('/', CPF)).b.codigo, 'portal'); resposta = { erro: 'toString' }; assert.equal((await ir('/', CPF)).b.codigo, 'portal')
    resposta = null; const r = await ir('/', CPF); assert.equal(r.b.codigo, 'demorou'); assert.equal(fila.tamanho(), 0)
  })
})
test('uma busca por vez por pessoa, com teto de uso; fechar a tela tira da fila', async () => {
  await com({ fila: criarFila({ prazo: 400, porPessoa: 2 }), robo: async () => { await new Promise((ok) => setTimeout(ok, 120)); return { itens: [] } } }, async (ir, _v, fila) => {
    const c = new AbortController(), a = ir('/', CPF, { signal: c.signal }).catch(() => 'saiu'); await new Promise((ok) => setTimeout(ok, 40))
    assert.equal((await ir('/', CPF)).b.codigo, 'andamento'); c.abort(); assert.equal(await a, 'saiu'); await new Promise((ok) => setTimeout(ok, 30)); assert.equal(fila.tamanho(), 0)
    assert.equal((await ir('/', CPF)).s, 200); assert.equal((await ir('/', CPF)).s, 429); assert.equal((await ir('/', CPF, { id: 'outra' })).s, 200)
  })
})
test('robô que cai com a tela esperando: avisa logo, sem segurar até o prazo', async () => {
  await com({ fila: criarFila({ prazo: 5000, folga: 120 }), espera: 5000 }, async (ir) => {
    const c = new AbortController(), linha = ir('/robo/proxima', {}, { token: TOKEN, signal: c.signal }).catch(() => 'caiu'); await new Promise((ok) => setTimeout(ok, 40)); c.abort(); await linha; await new Promise((ok) => setTimeout(ok, 30))
    assert.equal((await ir('/', CPF)).b.codigo, 'desligado')
    await ir('/robo/proxima', {}, { token: TOKEN, signal: AbortSignal.timeout(20) }).catch(() => {})
  })
  const f = criarFila({ prazo: 5000, folga: 80 }); f.proxima(1); await new Promise((ok) => setTimeout(ok, 10)) // perguntou e sumiu
  const i = Date.now(); await assert.rejects(f.pedir('a', { tipo: 'lista' }).resposta, /desligado/); assert.ok(Date.now() - i < 1000); assert.equal(f.tamanho(), 0)
})

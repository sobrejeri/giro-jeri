import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { readFileSync } from 'node:fs'
import express from 'express'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { assistenteLigado, criarCatalogo, criarCodigos, guiaEmTexto, lerFim, montarCatalogo, montarPedidoDoCliente, SEM_CATALOGO } = await import('../src/services/assistenteCliente.js')
const { criarCliente, criarLimites } = await import('../src/services/ajudaChat.js')
const { createAssistenteRouter } = await import('../src/routes/assistente.js')
const { destinoSeguro, linkDoCartao, mostraBolinha, TELAS } = await import('../../turista/src/lib/assistente.js')
const { ehCodigo, lerFluxo, lerResposta } = await import('../../shared/chat.js')

const jeri = { regions: { name: 'Jericoacoara' }, is_private_enabled: true }
const PASSEIOS = [
  { ...jeri, id: 'a', name: 'Litoral Leste', from_price: 420, is_shared_enabled: true, shared_price_per_person: 90, duration_hours: 7, difficulty_level: 'Fácil', short_description: 'Lagoas [e](x) praias | dia\ninteiro', cover_image_url: 'https://example.test/a.png' },
  { ...jeri, id: 'b', name: 'Voo', from_price: 1590, duration_hours: 0.17, min_advance_hours: 24, booking_cutoff_time: '08:00:00' },
  { ...jeri, id: 'c', name: 'Sob medida', quote_only: true, from_price: 10 },
  { ...jeri, id: 'd', name: 'Sem preço', from_price: null },
  { id: 'e', regions: { name: 'Preá' }, name: 'Kite', is_private_enabled: false, is_shared_enabled: true, shared_price_per_person: 85.5, from_price: 300 },
]
const ROTAS = [
  { id: 'r1', origin_name: 'Fortaleza', destination_name: 'Jericoacoara', from_price: 700, default_price: 650, transfers: { name: 'Transfer', is_exclusive: false } },
  { id: 'r2', origin_name: 'Jericoacoara', destination_name: 'Sobral', from_price: 7600, transfers: { name: 'Helicóptero', is_exclusive: true } },
  { id: 'r3', origin_name: 'Jericoacoara', destination_name: 'Atins', quote_only: true, default_price: 5 },
]
const linhaDe = (c, cod) => c.texto.split('\n').find((l) => l.startsWith(cod + ' '))

test('começa só para o Admin; ASSISTENTE_CLIENTE libera ou desliga; sem chave, nada', () => {
  const adm = { user_type: 'admin' }, tur = { user_type: 'tourist' }, env = { GROQ_API_KEY: 'x' }
  assert.deepEqual([adm, tur, undefined].map((u) => assistenteLigado(u, env)), [true, false, false])
  assert.deepEqual([adm, tur, undefined].map((u) => assistenteLigado(u, { ...env, ASSISTENTE_CLIENTE: 'true' })), [true, true, true])
  assert.deepEqual([adm, tur, undefined].map((u) => assistenteLigado(u, { ...env, ASSISTENTE_CLIENTE: 'false' })), [false, false, false])
  assert.equal(assistenteLigado(adm, { ASSISTENTE_CLIENTE: 'true' }), false)
})
test('o catálogo leva o mesmo preço da vitrine e nada além dele', () => {
  const c = montarCatalogo(PASSEIOS, ROTAS)
  assert.equal(linhaDe(c, 'P1'), 'P1 Litoral Leste | privativo a partir de R$ 420 por veículo | compartilhado R$ 90 por pessoa | 7h | fácil | Lagoas e x praias dia inteiro')
  assert.equal(linhaDe(c, 'P2'), 'P2 Voo | privativo a partir de R$ 1.590 por veículo | 10 min | pedir com 24h de antecedência | para o mesmo dia só até 08:00')
  assert.equal(linhaDe(c, 'P3'), 'P3 Sob medida | sob cotação')
  assert.ok(!c.texto.includes('Sem preço')); assert.match(c.texto, /Passeios em Preá:\nP5 Kite \| compartilhado R\$ 85,5 por pessoa/)
  assert.equal(linhaDe(c, 'R1'), 'R1 Fortaleza → Jericoacoara | a partir de R$ 700')
  assert.equal(linhaDe(c, 'R2'), 'R2 Jericoacoara → Sobral | Helicóptero | a partir de R$ 7.600')
  assert.equal(linhaDe(c, 'R3'), 'R3 Jericoacoara → Atins | sob cotação')
  assert.deepEqual(c.cartoes.get('P1'), { codigo: 'P1', tipo: 'passeio', id: 'a', nome: 'Litoral Leste', foto: 'https://example.test/a.png', preco: 90, por_pessoa: true })
  assert.deepEqual(c.cartoes.get('P3').preco, null); assert.equal(c.cartoes.get('R3').preco, null)
})
test('catálogo grande demais perde as descrições, não os serviços', () => {
  const muitos = Array.from({ length: 90 }, (_, i) => ({ ...PASSEIOS[0], id: 'x' + i, name: 'Passeio ' + i, short_description: 'descrição longa '.repeat(10) }))
  const c = montarCatalogo(muitos, []); assert.equal(c.cartoes.size, 90); assert.ok(!c.texto.includes('descrição longa')); assert.match(c.texto, /P90 Passeio 89 \| privativo/)
})
test('o código do serviço não muda quando a lista muda', () => {
  const codigo = criarCodigos(); montarCatalogo(PASSEIOS, ROTAS, codigo)
  const c = montarCatalogo([PASSEIOS[4], PASSEIOS[0]], [ROTAS[2]], codigo)
  assert.equal(c.cartoes.get('P1').id, 'a'); assert.equal(c.cartoes.get('P5').id, 'e'); assert.equal(c.cartoes.get('R3').id, 'r3'); assert.equal(c.cartoes.has('P2'), false)
})
test('o catálogo é lido uma vez a cada 10 minutos e sobrevive a falha do banco', async () => {
  let agora = 0, vezes = 0, cai = false
  const ler = criarCatalogo({ agora: () => agora, passeios: async () => { vezes += 1; if (cai) throw new Error('banco'); return PASSEIOS }, rotas: async () => ROTAS })
  const [a, b] = await Promise.all([ler(), ler()]); assert.equal(a, b); assert.equal(vezes, 1); await ler(); assert.equal(vezes, 1)
  agora = 11 * 60e3; cai = true; assert.equal(await ler(), a); assert.equal(vezes, 2)
  const vazio = criarCatalogo({ passeios: async () => { throw new Error('banco') }, rotas: async () => [] }); assert.equal(await vazio(), SEM_CATALOGO)
})
test('o texto fixo vem antes do que muda, para o limite do provedor render', () => {
  const c = montarCatalogo(PASSEIOS, ROTAS), m = [{ role: 'user', content: 'oi' }]
  const pt = montarPedidoDoCliente({ mensagens: m, catalogo: c, idioma: 'pt' }), en = montarPedidoDoCliente({ mensagens: m, catalogo: c, idioma: 'en' })
  const s = pt.messages[0].content, fixo = s.indexOf('Catálogo de hoje\n'), resto = en.messages[0].content
  assert.equal(s.slice(0, fixo), resto.slice(0, fixo)); assert.ok(fixo > 5000 && s.indexOf('Idioma do site aberto') > fixo)
  assert.match(resto, /Idioma do site aberto: inglês/); assert.equal(pt.messages[1].content, 'oi'); assert.equal(pt.stream, true)
  assert.ok(s.length < 21000, 'cabe no plano gratuito com folga')
})
test('as regras do assistente são as mesmas que o site publica', () => {
  const s = montarPedidoDoCliente({ mensagens: [], catalogo: SEM_CATALOGO }).messages[0].content
  const legal = readFileSync(new URL('../../turista/src/pages/Legal.jsx', import.meta.url), 'utf8'), sinal = readFileSync(new URL('../../turista/src/lib/sinal.js', import.meta.url), 'utf8')
  assert.match(sinal, /SINAL_PADRAO = 15\b/); assert.match(s, /Taxa de Reserva exibida na tela \(uma porcentagem do total, que depende do serviço e da agência\)/); assert.match(s, /Estacionamento está desativado/);
  for (const t of ['Solicitar análise', 'continua ativa', 'não é automática', 'remarcação']) { assert.ok(legal.includes(t), t); assert.ok(s.includes(t), t) }
  assert.match(s, /só paga depois que um operador aceitar/)
})
test('todo endereço citado nas instruções existe na lista que a tela aceita', () => {
  const s = montarPedidoDoCliente({ mensagens: [], catalogo: SEM_CATALOGO }).messages[0].content
  const usados = [...s.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]); assert.ok(usados.length > 10)
  for (const h of usados) assert.ok(ehCodigo(h) || destinoSeguro(h), h)
  for (const [, h] of guiaEmTexto().matchAll(/\((\/destinos\/[^)]+)\)/g)) assert.ok(TELAS.includes(h), h)
  const app = readFileSync(new URL('../../turista/src/App.jsx', import.meta.url), 'utf8')
  for (const h of TELAS.filter((x) => !x.startsWith('/destinos/'))) assert.ok(app.includes(`path="${h.slice(1)}"`), h)
  for (const h of ['/login', '/checkout/pagamento', 'https://outro.com/passeios', 'javascript:alert(1)', '//x.com', '/perfil/../admin']) assert.equal(destinoSeguro(h), null, h)
  assert.equal(destinoSeguro('https://turivabrasil.com/passeios/'), '/passeios'); assert.equal(destinoSeguro('/destinos/pedra-furada/'), '/destinos/pedra-furada')
})
test('no fim, vão os cartões dos serviços citados e o alerta de preço que não é do catálogo', () => {
  const c = montarCatalogo(PASSEIOS, ROTAS), eu = (content) => [{ role: 'user', content }], fim = (t, p = 'oi') => lerFim(t, eu(p), c)
  assert.deepEqual(fim('Vá de [Leste](P1), [Voo](P2), de novo [Leste](P1), [X](P99) e [Fort](R1), [S](R3)').cartoes.map((x) => x.codigo), ['P1', 'P2', 'R1'])
  assert.equal(fim('Custa a partir de R$ 420,00 ou R$ 90 por pessoa. Voo: R$ 1.590.').conferir, false)
  assert.equal(fim('Custa R$ 99').conferir, true); assert.equal(fim('It costs R$1,590 or 420 reais').conferir, false); assert.equal(fim('São 180 reais para dois').conferir, true)
  assert.equal(fim('Com R$ 500 dá para ir no [Leste](P1).', 'Tenho 500 reais').conferir, false); assert.equal(fim('São 7h de passeio para 4 pessoas').conferir, false)
})
test('na tela, o código vira cartão: sozinho some do texto, na frase fica em negrito', () => {
  const d = (h) => (ehCodigo(h) ? h : destinoSeguro(h))
  const r = lerResposta('Comece por aqui:\n\n- [Leste](P1): lagoas.\n- **[Voo](P2)**: do alto.\n\n[Fort → Jeri](R1)\n\n[Ver passeios](/passeios)', false, d)
  assert.deepEqual(r.blocos, [{ tipo: 'p', itens: ['Comece por aqui:'] }, { tipo: 'ul', itens: ['**Leste**: lagoas.', '**Voo**: do alto.'] }])
  assert.deepEqual(r.links.map((l) => l.para), ['P1', 'P2', 'R1', '/passeios'])
  assert.deepEqual(lerResposta('[Antigo](P998)', false, () => null).blocos, [{ tipo: 'p', itens: ['**Antigo**'] }])
  assert.deepEqual(lerResposta('Vá no [Leste](P', true, d).blocos, [{ tipo: 'p', itens: ['Vá no'] }])
  assert.equal(linkDoCartao({ tipo: 'passeio', id: 'a' }), '/passeios/a'); assert.equal(linkDoCartao({ tipo: 'translado', id: 'r1' }), '/transfers?rota=r1')
})
test('a bolinha fica fora de carrinho, pagamento, login e publicações', () => {
  for (const p of ['/', '/passeios', '/passeios/', '/passeios/abc', '/transfers', '/destinos/serrote', '/perfil']) assert.equal(mostraBolinha(p), true, p)
  for (const p of ['/carrinho', '/checkout/pagamento', '/login', '/eventos', '/explorar', '/minhas-reservas/abc', '/estacionamento/1/pagar', '/passeio-personalizado', '/taxa-turismo']) assert.equal(mostraBolinha(p), false, p)
})
test('os textos existem nos três idiomas, com um para cada erro do servidor', () => {
  const chaves = (o, k = '') => Object.entries(o).flatMap(([a, b]) => (typeof b === 'object' ? chaves(b, `${k}${a}.`) : [k + a])).sort()
  const L = ['pt', 'en', 'es'].map((l) => JSON.parse(readFileSync(new URL(`../../turista/src/i18n/locales/${l}.json`, import.meta.url), 'utf8')).assistentePg)
  assert.deepEqual(chaves(L[1]), chaves(L[0])); assert.deepEqual(chaves(L[2]), chaves(L[0]))
  const rota = readFileSync(new URL('../src/routes/assistente.js', import.meta.url), 'utf8')
  for (const c of ['andamento', 'pessoa', 'dia', 'conta', 'pedido', 'cheio', 'recusou', 'desligado', 'longa']) { assert.ok(L[0].erros[c], c); if (!['desligado', 'longa'].includes(c)) assert.match(rota, new RegExp(`\\b${c}:`)) }
})

// ── Rota, com o provedor simulado ──────────────────────────────────────────
const pedidos = []
const falso = http.createServer((q, r) => { let c = ''; q.on('data', (d) => { c += d }); q.on('end', () => {
  const b = JSON.parse(c), t = b.messages.at(-1).content; pedidos.push(b)
  if (t === 'cheio') { r.writeHead(429); return r.end('{}') }
  r.writeHead(200, { 'content-type': 'text/event-stream' })
  for (const p of ['Vá no ', '[Leste](P1).']) r.write('data: ' + JSON.stringify({ choices: [{ delta: { content: p } }] }) + '\n\n')
  r.write('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + '\n\n'); r.end('data: [DONE]\n\n')
}) })
await new Promise((ok) => falso.listen(0, ok)); after(() => { falso.closeAllConnections(); falso.close() })
const ENV = { GROQ_API_KEY: 'chave-de-teste' }
const cliente = criarCliente(ENV, (_u, o) => fetch(`http://127.0.0.1:${falso.address().port}/`, o))
async function com(op, fn) {
  const app = express(); app.use(express.json())
  app.use('/a', createAssistenteRouter({ env: ENV, cliente, catalogo: async () => montarCatalogo(PASSEIOS, ROTAS), ...op,
    authenticate(q, r, n) { const [, t, id] = q.get('authorization').split(' '); if (t === 'ruim') return r.status(401).end(); q.user = { id: id || t, user_type: t }; n() } }))
  const s = app.listen(0), base = `http://127.0.0.1:${s.address().port}/a`
  const ir = async (texto, quem, extra = {}) => {
    const r = await fetch(base, { method: texto ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(quem ? { authorization: 'Bearer ' + quem } : {}) }, body: texto ? JSON.stringify({ mensagens: [{ de: 'eu', texto }], ...extra }) : undefined })
    return { s: r.status, l: (await r.text()).trim().split('\n').filter(Boolean).map((x) => JSON.parse(x)) }
  }
  try { await fn(ir) } finally { s.closeAllConnections(); s.close() }
}
test('antes de liberar, só o Admin vê e pergunta', async () => {
  await com({}, async (ir) => {
    for (const q of [undefined, 'tourist', 'operator']) { assert.deepEqual((await ir(null, q)).l, [{ ligado: false, restantes: 0 }]); assert.equal((await ir('oi', q)).s, 404) }
    assert.deepEqual((await ir(null, 'admin')).l, [{ ligado: true, restantes: 20 }]); assert.equal((await ir(null, 'ruim')).s, 401)
    const r = await ir('Que passeio?', 'admin', { idioma: 'es' })
    assert.deepEqual(r.l.slice(0, 2), [{ t: 'Vá no ' }, { t: '[Leste](P1).' }])
    assert.deepEqual({ ...r.l[2], cartoes: r.l[2].cartoes.map((c) => c.nome) }, { fim: true, cortou: false, restantes: 19, cartoes: ['Litoral Leste'], conferir: false })
    assert.match(pedidos.at(-1).messages[0].content, /site aberto: espanhol/)
  })
})
test('liberado, vale sem login e com limite próprio, por pessoa e por dia', async () => {
  const env = { ...ENV, ASSISTENTE_CLIENTE: 'true', ASSISTENTE_POR_PESSOA: '2', ASSISTENTE_POR_DIA: '3', AJUDA_POR_DIA: '1' }
  await com({ env }, async (ir) => {
    assert.deepEqual((await ir()).l, [{ ligado: true, restantes: 2 }]); assert.equal((await ir('oi')).s, 200); assert.equal((await ir('oi')).s, 200)
    const r = await ir('oi'); assert.equal(r.s, 429); assert.equal(r.l[0].code, 'pessoa')
    assert.equal((await ir('oi', 'tourist t9')).s, 200); assert.equal((await ir('oi', 'tourist t8')).l[0].code, 'dia')
  })
  const l = criarLimites({ env: { ASSISTENTE_POR_PESSOA: '999' }, chave: 'ASSISTENTE', pessoa: 20 }); assert.equal(l.restantes('x'), 20)
})
test('documento some antes do envio; falha do provedor não gasta a pergunta e vem com código', async () => {
  await com({}, async (ir) => {
    await ir('Meu CPF é 529.982.247-25', 'admin'); assert.equal(pedidos.at(-1).messages.at(-1).content, 'Meu CPF é [documento]')
    const r = await ir('cheio', 'admin'); assert.equal(r.l[0].code, 'cheio'); assert.equal((await ir(null, 'admin')).l[0].restantes, 19)
  })
  const res = new Response('{"t":"a"}\n{"erro":"x","code":"cheio"}\n'); await assert.rejects(lerFluxo(res, () => {}), (e) => e.dados.code === 'cheio')
})


test('rota pública devolve cartões e quatro passos sem gastar cota nem chamar Groq', async () => {
  const n = pedidos.length;
  await com({ env: { ...ENV, ASSISTENTE_CLIENTE: 'true' } }, async (ir) => {
    const antes = (await ir()).l[0].restantes;
    const r = await ir('Tem transfer Fortaleza para Jericoacoara?');
    assert.equal(r.s, 200); assert.equal(r.l.at(-1).fonte,'faq');
    assert.deepEqual(r.l.at(-1).cartoes.map(c=>[c.id,c.preco]),[['r1',700]]);
    assert.equal(r.l.at(-1).restantes, antes);
    const passos = await ir('Como funciona a reserva e o pagamento do sinal?');
    assert.equal(passos.l[0].t.match(/^\d\./gm).length,4);
    assert.equal(passos.l.at(-1).fonte,'faq');
    assert.equal((await ir()).l[0].restantes,antes);
  });
  assert.equal(pedidos.length,n);
});

import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import express from 'express'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { ajudaLigada, criarLimites, montarMensagens, montarPedido, criarCliente, MODELO_PADRAO, ocultarDados, textoDosDados } = await import('../src/services/ajudaChat.js')
const { createAjudaRouter } = await import('../src/routes/ajuda.js')
const { destinoSeguro, lerFluxo, lerResposta } = await import('../../operador/src/lib/ajuda.js')
const { MANUAL_EM_TEXTO, MANUAL_EM_TEXTO_ADMIN, MANUAL_EM_TEXTO_VENDEDOR, TELAS } = await import('../src/lib/manualAgencia.js')

// Servidor Groq simulado, sem acesso à internet.
const pedidos = []
const falso = http.createServer((q, r) => { let c = ''; q.on('data', (d) => { c += d }); q.on('end', async () => {
  const b = JSON.parse(c), t = b.messages.at(-1).content; pedidos.push({ b, h: q.headers, url: q.url })
  const erro = (status) => { r.writeHead(status, { 'content-type': 'application/json' }); r.end(JSON.stringify({ error: { message: 'detalhe interno' } })) }
  if (t === 'chave') return erro(401); if (t === 'cheio') return erro(429); if (t === 'saldo') return erro(400)
  r.writeHead(200, { 'content-type': 'text/event-stream' });
  const ev = (delta, fim = null) => r.write('data: ' + JSON.stringify({ choices: [{ delta, finish_reason: fim }] }) + '\n\n');
  if (t === 'cai') { ev({ content: 'Come' }); return setTimeout(() => r.destroy(), 20) }
  if (t === 'lento') { q.socket.on('close', () => { pedidos.fechou = true }); await new Promise((k) => setTimeout(k, 400)) }
  ev({ reasoning: 'segredo' });
  if (t !== 'recusa') for (const p of ['Toque em ', '**Aceitar**.']) ev({ content: p });
  ev({}, t === 'recusa' ? 'content_filter' : t === 'longo' ? 'length' : 'stop');
  r.end('data: [DONE]\n\n')
}) })
await new Promise((ok) => falso.listen(0, ok)); after(() => { falso.closeAllConnections(); falso.close() })
const ENV = { GROQ_API_KEY: 'chave-de-teste', AJUDA_CHAT: 'true' }
const cliente = criarCliente(ENV, (url, opts) => {
  assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
  return fetch(`http://127.0.0.1:${falso.address().port}/openai/v1/chat/completions`, opts);
})

async function com(op, fn) {
  const app = express(); app.use(express.json())
  app.use('/a', createAjudaRouter({ env: ENV, cliente, plano: async () => ({ controlada: false }), ...op, authenticate(q, r, n) { const t = q.get('x-papel'); if (!t) return r.status(401).end(); q.user = { id: q.get('x-id') || 'ag1', user_type: t }; n() } }))
  const s = app.listen(0), base = `http://127.0.0.1:${s.address().port}/a`
  const ir = async (corpo, { papel = 'operator', id = '', signal } = {}) => {
    const r = await fetch(base, { method: corpo ? 'POST' : 'GET', signal, headers: { 'content-type': 'application/json', ...(papel ? { 'x-papel': papel } : {}), 'x-id': id }, body: corpo ? JSON.stringify(typeof corpo === 'string' ? { mensagens: [{ de: 'eu', texto: corpo }] } : corpo) : undefined })
    const t = await r.text(), l = t.trim().split('\n').filter(Boolean).map((x) => { try { return JSON.parse(x) } catch { return x } }); return { s: r.status, l, tipo: r.headers.get('content-type') }
  }
  try { await fn(ir) } finally { s.closeAllConnections(); s.close() }
}

test('sem a chave o chat fica desligado e a tela só esconde o botão', async () => {
  assert.equal(ajudaLigada({}), false); assert.equal(ajudaLigada({ ...ENV, AJUDA_CHAT: 'false' }), false); assert.equal(ajudaLigada(ENV), true)
  await com({ env: {} }, async (ir) => { assert.deepEqual((await ir()).l, [{ ligado: false, restantes: 0 }]); assert.equal((await ir('oi')).s, 404) })
})
test('com a chave, o chat vale para o Admin e as agências; AJUDA_CHAT=false desliga para todos', async () => {
  for (const papel of ['admin', 'operator']) {
    await com({ env: { ...ENV, AJUDA_CHAT: undefined } }, async (ir) => { assert.equal((await ir(null, { papel })).l[0].ligado, true); assert.equal((await ir('oi', { papel })).s, 200) })
    await com({ env: { ...ENV, AJUDA_CHAT: 'false' } }, async (ir) => { assert.equal((await ir(null, { papel })).l[0].ligado, false); assert.equal((await ir('oi', { papel })).s, 404) })
  }
})
test('só agência e administração usam', async () => {
  await com({}, async (ir) => { for (const [papel, s] of [[null, 401], ['tourist', 403], ['operator', 200], ['admin', 200]]) assert.equal((await ir('oi', { papel, id: 'p' + papel })).s, s) })
})
test('a resposta chega aos poucos e só o texto vai para a tela', async () => {
  await com({}, async (ir) => {
    const r = await ir('Como aceito?'); assert.match(r.tipo, /ndjson/)
    assert.deepEqual(r.l, [{ t: 'Toque em ' }, { t: '**Aceitar**.' }, { fim: true, cortou: false, restantes: 9 }])
    assert.equal((await ir('longo')).l.at(-1).cortou, true)
  })
})
test('pedido ao modelo: manual e dados da agência, somente Groq e sem fallback pago', async () => {
  pedidos.length = 0
  await com({ plano: async () => ({ controlada: true, plano: 'mensal', nome: 'Completo', vence_em: '2027-01-20', precos: [{ nome: 'Completo', valor: 299 }], comissao: { min: 10, max: 15 } }) }, (ir) => ir({ mensagens: [{ de: 'eu', texto: 'Meu CPF é 529.982.247-25, e aí?' }], tela: '/manual/caixa' }))
  const { b, h, url } = pedidos[0]
  assert.equal(url, '/openai/v1/chat/completions'); assert.equal(h.authorization, 'Bearer chave-de-teste')
  assert.equal(b.model, 'openai/gpt-oss-20b'); assert.equal(b.stream, true); assert.equal(b.include_reasoning, false);
  assert.equal(b.max_completion_tokens, 1024); assert.equal(b.reasoning_effort, 'low');
  for (const k of ['tools', 'fallbacks', 'betas']) assert.equal(k in b, false)
  assert.equal(b.messages[0].role, 'system'); assert.ok(b.messages[0].content.includes(MANUAL_EM_TEXTO))
  assert.match(b.messages[0].content, /Plano atual: Completo/); assert.match(b.messages[0].content, /R\$\s?299,00/); assert.match(b.messages[0].content, /de 10% a 15%/); assert.match(b.messages[0].content, /\/manual\/caixa/)
  assert.deepEqual(b.messages.slice(1), [{ role: 'user', content: 'Meu CPF é [documento], e aí?' }])
  assert.equal(montarPedido({ mensagens: [], dados: {}, modelo: 'pago' }).model, MODELO_PADRAO)
  assert.equal(ajudaLigada({ ANTHROPIC_API_KEY: 'antiga' }), false)

})
test('falha do modelo vira aviso simples, sem detalhe técnico, e a pergunta não conta', async () => {
  const erro = console.error; console.error = () => {}
  try {
    await com({}, async (ir) => {
      for (const [t, re] of [['chave', /fora do ar/], ['saldo', /fora do ar/], ['cheio', /Limite gratuito/], ['recusa', /Não posso responder/]]) { const r = await ir(t); assert.equal(r.s, 200); assert.match(r.l.at(-1).erro, re, t); assert.doesNotMatch(JSON.stringify(r.l), /detalhe interno|Bearer|segredo/) }
      const c = await ir('cai'); assert.equal(c.l[0].t, 'Come'); assert.match(c.l.at(-1).erro, /Tente de novo/)
      // chave, saldo e cheio foram devolvidas; recusa e resposta pela metade contam.
      assert.equal((await ir()).l[0].restantes, 8)
    })
  } finally { console.error = erro }
})
test('limites: por pessoa, por dia, uma de cada vez e virada do dia em Fortaleza', async () => {
  let agora = Date.parse('2026-12-27T12:00:00Z'); const l = criarLimites({ env: { AJUDA_POR_PESSOA: '2', AJUDA_POR_DIA: '3' }, agora: () => agora })
  assert.equal(l.entrar('a'), null); assert.equal(l.entrar('a'), 'andamento'); l.sair('a'); assert.equal(l.entrar('a'), null); l.sair('a'); assert.equal(l.entrar('a'), 'pessoa')
  assert.equal(l.entrar('b'), null); l.sair('b', true); assert.equal(l.restantes('b'), 1); assert.equal(l.entrar('b'), null); l.sair('b'); assert.equal(l.entrar('c'), 'dia')
  agora = Date.parse('2026-12-28T02:59:00Z'); assert.equal(l.restantes('c'), 0); agora += 2 * 60_000; assert.equal(l.restantes('a'), 2)
  await com({ limites: criarLimites({ env: { AJUDA_POR_PESSOA: '1' } }) }, async (ir) => { await ir('oi'); const r = await ir('oi'); assert.equal(r.s, 429); assert.equal(r.l[0].code, 'pessoa'); assert.equal((await ir('oi', { id: 'outra' })).s, 200) })
})
test('fechar o chat no meio interrompe o pedido e libera a próxima pergunta', async () => {
  await com({}, async (ir) => {
    const c = new AbortController(), p = ir('lento', { signal: c.signal }).catch(() => 'parou'); setTimeout(() => c.abort(), 120)
    assert.equal(await p, 'parou'); await new Promise((k) => setTimeout(k, 150)); assert.equal(pedidos.fechou, true); assert.equal((await ir('oi')).s, 200)
  })
})
test('conversa inválida é recusada antes de gastar', async () => {
  pedidos.length = 0
  await com({}, async (ir) => { for (const ruim of [{}, { mensagens: [] }, { mensagens: [{ de: 'sistema', texto: 'x' }] }, { mensagens: [{ de: 'eu', texto: '   ' }] }, { mensagens: [{ de: 'ajuda', texto: 'x' }] }, { mensagens: [{ de: 'eu', texto: 'x'.repeat(1001) }] }]) assert.equal((await ir(ruim)).s, 400) })
  assert.equal(pedidos.length, 0)
  const longa = montarMensagens(Array.from({ length: 30 }, (_, i) => ({ de: i % 2 ? 'ajuda' : 'eu', texto: 'm' + i })).concat({ de: 'eu', texto: 'fim' })); assert.ok(longa.length <= 5); assert.equal(longa[0].role, 'user'); assert.equal(longa.at(-1).content, 'fim')
})
test('dados pessoais saem antes do envio e números comuns ficam', () => {
  for (const [a, b] of [['529.982.247-25', '[documento]'], ['52998224725', '[documento]'], ['12.345.678/0001-95', '[documento]'], ['cliente@example.test', '[e-mail]'], ['(88) 99999-0000', '[telefone]'], ['+55 88 99999-0000', '[telefone]'], ['123e4567-e89b-12d3-a456-426614174000', '[chave]']]) assert.equal(ocultarDados(a), b, a)
  for (const t of ['R$ 1.450,00 às 9h', 'dia 27/12/2026', 'reserva GJ29JV9L', '00:59', 'sinal de 30%', '12 pessoas']) assert.equal(ocultarDados(t), t)
})
test('dados da agência: só o que ela já vê, sem inventar número', () => {
  assert.match(textoDosDados({ plano: { controlada: false } }), /não tem mensalidade/); assert.equal(textoDosDados({ plano: null }), 'Dados desta agência')
  const t = textoDosDados({ plano: { controlada: true, plano: 'teste', nome: 'Completo', vence_em: '2026-12-01', bloqueada: true, precos: [], comissao: null } }); assert.match(t, /teste grátis/); assert.match(t, /01\/12\/2026 \(vencida/); assert.doesNotMatch(t, /R\$|%|null|undefined/)
  assert.match(textoDosDados({ plano: { controlada: true, plano: 'cortesia' } }), /liberado pela Turiva/)
})
test('tela: links só para telas que existem', () => {
  assert.equal(destinoSeguro('/servicos'), '/servicos'); assert.equal(destinoSeguro('https://turivabrasil.com/operador/caixa'), '/caixa'); assert.equal(destinoSeguro('whatsapp'), 'whatsapp')
  for (const x of ['https://exemplo.test', 'javascript:alert(1)', '//x', '/admin', '/servicos/../x', '']) assert.equal(destinoSeguro(x), null)
  assert.ok(TELAS.includes('/dashboard?tab=novas'))
})
test('tela: parágrafo, passos, lista, negrito e botões', () => {
  const r = lerResposta('Faça assim:\n\n1. Abra **Serviços**.\n\n2. Ligue.\n\n- a\n- b\n\n[Abrir Serviços](/servicos)\n[Site](https://exemplo.test)')
  assert.deepEqual(r.blocos, [{ tipo: 'p', itens: ['Faça assim:'] }, { tipo: 'ol', itens: ['Abra **Serviços**.', 'Ligue.'] }, { tipo: 'ul', itens: ['a', 'b'] }, { tipo: 'p', itens: ['Site'] }]); assert.deepEqual(r.links, [{ nome: 'Abrir Serviços', para: '/servicos' }])
  assert.deepEqual(lerResposta('Veja [Meu plano](/plano) hoje.').blocos, [{ tipo: 'p', itens: ['Veja Meu plano hoje.'] }])
  for (const p of ['Toque em **Ace', 'Toque em *', 'Veja [Abrir', 'Veja [Abrir](/serv', 'Veja [Abrir]']) assert.doesNotMatch(lerResposta(p, true).blocos[0].itens[0], /[*[\]()]/, p)
})
test('tela: lê o fluxo mesmo com acento ou linha cortada no meio', async () => {
  const bytes = new TextEncoder().encode('{"t":"Opera"}\n{"t":"ções"}\n{"fim":true,"cortou":false}\n'); let t = ''
  const res = (b, n) => new Response(new ReadableStream({ start(c) { for (let i = 0; i < b.length; i += n) c.enqueue(b.slice(i, i + n)); c.close() } }))
  assert.equal((await lerFluxo(res(bytes, 1), (x) => { t += x })).fim, true); assert.equal(t, 'Operações')
  await assert.rejects(lerFluxo(res(new TextEncoder().encode('{"t":"a"}\n{"erro":"Caiu"}\n'), 4), () => {}), /Caiu/); await assert.rejects(lerFluxo(res(bytes.slice(0, 14), 5), () => {}), /interrompida/)
})

test('limite gratuito é limitado mesmo quando env pede mais', () => {
  const l = criarLimites({ env: { AJUDA_POR_PESSOA: '999', AJUDA_POR_DIA: '999' } });
  assert.equal(l.restantes('a'), 10);
  for (let p=0; p<10; p++) for (let i=0; i<10; i++) { assert.equal(l.entrar('p'+p), null); l.sair('p'+p); }
  assert.equal(l.entrar('outra'), 'dia');
})

test('prompt do modelo usa apenas o manual do perfil autenticado', () => {
  const sist = dados => montarPedido({ mensagens: [], dados }).messages[0].content;
  assert.ok(sist({}).includes(MANUAL_EM_TEXTO));
  assert.ok(sist({ vendedor: true }).includes(MANUAL_EM_TEXTO_VENDEDOR));
  assert.ok(sist({ admin: true }).includes(MANUAL_EM_TEXTO_ADMIN));
  assert.doesNotMatch(sist({vendedor:true}), /Adicionar outra cidade|Não promova uma conta/);
  assert.doesNotMatch(sist({}), /Não promova uma conta/);
})

import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
process.env.SUPABASE_URL ||= 'http://x';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x';
const { FAQ_TURIVA } = await import('../src/lib/faqTurivaDados.js');
const { normalizarPergunta, responderFAQ, perfilPainelFAQ } = await import('../src/lib/faqTuriva.js');
const { TELAS: PAINEL } = await import('../src/lib/manualAgencia.js');
const { TELAS: SITE } = await import('../../turista/src/lib/assistente.js');
const { createAjudaRouter } = await import('../src/routes/ajuda.js');
const { createAssistenteRouter } = await import('../src/routes/assistente.js');
const { criarLimites, criarOrcamentoGroq } = await import('../src/services/ajudaChat.js');

test('todas as perguntas cadastradas têm resposta, perfil e link permitido', () => {
  const counts = Object.fromEntries(['turista', 'agencia', 'operador'].map(p => [p, 0]));
  const vistos = new Set();
  let perguntas = 0;
  for (const item of FAQ_TURIVA) {
    assert.ok(item.id && item.resposta && item.perfis.length);
    perguntas += item.perguntas.length;
    for (const perfil of item.perfis) for (const pergunta of item.perguntas) {
      const chave = perfil + ':' + normalizarPergunta(pergunta);
      assert.ok(!vistos.has(chave), chave); vistos.add(chave);
      const resposta = responderFAQ(perfil, pergunta);
      assert.ok(resposta?.startsWith(item.resposta), chave);
      assert.equal(responderFAQ(perfil, pergunta.toUpperCase().replace(/[?!.,]/g, '')), resposta);
      if (item.link) assert.ok(item.link[1] === 'whatsapp' || (perfil === 'turista' ? SITE : PAINEL).includes(item.link[1]), item.id + ' ' + item.link[1]);
      counts[perfil]++;
    }
  }
  assert.equal(perguntas, 612);
  assert.deepEqual(counts, { turista: 351, agencia: 224, operador: 155 });
});

test('perfis e correspondência conservadora: não vaza procedimento para turista/agência', () => {
  assert.equal(perfilPainelFAQ({user_type:'admin'}), 'operador');
  assert.equal(perfilPainelFAQ({user_type:'operator'}), 'agencia');
  assert.equal(perfilPainelFAQ({user_type:'tourist'}), null);
  assert.match(responderFAQ('agencia', 'COMO ENVIO UMA COTACAO?'), /\/dashboard\?tab=novas/);
  assert.match(responderFAQ('agencia', 'Quando posso falar com o cliente?'), /contato fica protegido até a confirmação do pagamento, inclusive na loja própria/);
  assert.match(responderFAQ('agencia', 'O cliente mostrou o comprovante, mas aparece Aguardando pagamento. Posso despachar?'), /Não despache/);
  assert.match(responderFAQ('operador', 'Como registrar Pix externo de uma cotação?'), /ID PIX/);
  assert.equal(responderFAQ('agencia', 'Como registrar Pix externo de uma cotação?'), null);
  assert.equal(responderFAQ('turista', 'Como registrar Pix externo de uma cotação?'), null);
  assert.equal(responderFAQ('turista', 'Como enviar uma cotação?'), null);
  assert.equal(responderFAQ('agencia', 'Como reservar um passeio?'), null);
  assert.equal(responderFAQ('agencia', 'Como envio uma cotação? mas não quero enviar'), null);
  assert.equal(responderFAQ('operador', 'Qual a senha de um cliente?'), null);
  assert.equal(responderFAQ('turista', 'What tours do you have?'), null);
  assert.match(responderFAQ('operador', 'Quanto custa o plano Completo?'), /Meu plano/);
  assert.match(responderFAQ('agencia', 'Vocês aceitam pagamento em dólar?'), /Falar com a Turiva/);
});

const ENV = { GROQ_API_KEY:'teste', ASSISTENTE_CLIENTE:'true', AJUDA_CHAT:'true' };
const authenticate = (req,res,next) => {
  const papel = req.get('authorization')?.split(' ')[1];
  if (!papel) return res.status(401).end();
  req.user = { user_type:papel === 'seller' ? 'operator' : papel, id:papel };
  if (papel === 'seller') req.vendedor = { id: 'vendedor-teste' };
  next();
};
async function com(fn, { env = ENV, orcamento } = {}) {
  const counts = { groq:0, plano:0, catalogo:0 };
  const cliente = { enviar: async () => {
    counts.groq++;
    return new Response('data: {"choices":[{"delta":{"content":"Resposta IA de teste"}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', {headers:{'content-type':'text/event-stream'}});
  }};
  const app=express();app.use(express.json());
  app.use('/api/ajuda', createAjudaRouter({authenticate,env,cliente,orcamento,limites:criarLimites({env:{AJUDA_POR_PESSOA:'1'}}),
    plano:async()=>{counts.plano++;return {controlada:false};}}));
  app.use('/api/assistente', createAssistenteRouter({authenticate,env,cliente,orcamento,limites:criarLimites({env:{ASSISTENTE_POR_PESSOA:'1'},chave:'ASSISTENTE'}),
    catalogo:async()=>{counts.catalogo++;return {texto:'Catálogo fictício',cartoes:new Map(),valores:new Set()};}}));
  const s=app.listen(0), url='http://127.0.0.1:'+s.address().port;
  const ir=async (rota, texto, papel, extras={})=>{
    const r=await fetch(url+rota,{method:texto?'POST':'GET',headers:{'content-type':'application/json',...(papel?{authorization:'Bearer '+papel}:{})},...(texto?{body:JSON.stringify({mensagens:[{de:'eu',texto}],...extras})}:{})});
    const t=await r.text();
    return {status:r.status,linhas:t.trim().split('\n').filter(Boolean).map(s=>JSON.parse(s))};
  };
  try{await fn(ir,counts);}finally{s.closeAllConnections();s.close();}
}

test('FAQ chega pelo mesmo NDJSON, sem consulta de plano/catálogo/IA e sem gastar cota', async()=>{
  await com(async(ir,c)=>{
    for(const [rota, papel, pergunta] of [
      ['/api/ajuda','operator','Como envio uma cotação?'],
      ['/api/ajuda','admin','Como registrar Pix externo de uma cotação?'],
      ['/api/assistente','tourist','O que é Taxa de Reserva?'],
      ['/api/assistente','admin','Como reservar um passeio?'],
      ['/api/assistente',null,'Como reservar um passeio?'],
    ]){
      const r=await ir(rota,pergunta,papel,{publico:'operador'});
      assert.equal(r.status,200);assert.ok(r.linhas[0].t);assert.equal(r.linhas.at(-1).fonte,'faq');
      assert.equal(r.linhas.at(-1).restantes,1);
      if(rota==='/api/assistente')assert.deepEqual(r.linhas.at(-1).cartoes,[]);
    }
    assert.deepEqual(c,{groq:0,plano:0,catalogo:0});
    assert.equal((await ir('/api/ajuda','Uma pergunta nova sobre o painel','operator')).linhas.at(-1).fonte,undefined);
    assert.equal((await ir('/api/ajuda','Outra pergunta nova','operator')).status,429);
    const local=await ir('/api/ajuda','Como envio uma cotação?','operator');
    assert.equal(local.linhas.at(-1).fonte,'faq');assert.equal(local.linhas.at(-1).restantes,0);
    assert.equal(c.groq,1);assert.equal(c.plano,1);
    const separado=await ir('/api/assistente','Como registrar Pix externo de uma cotação?','tourist',{publico:'operador'});
    assert.equal(separado.status,200);assert.equal(separado.linhas.at(-1).fonte,undefined);
    assert.equal(c.catalogo,1); assert.equal(c.groq,2);
  });
});

test('FAQ respeita bloqueios existentes do servidor',async()=>{
  await com(async(ir,c)=>{
    assert.equal((await ir('/api/assistente','Como reservar um passeio?','tourist')).status,404);
    assert.equal((await ir('/api/assistente','Como reservar um passeio?',null)).status,404);
    assert.equal((await ir('/api/assistente','Como reservar um passeio?','admin')).linhas.at(-1).fonte,'faq');
    assert.equal((await ir('/api/ajuda','Como envio uma cotação?',null)).status,401);
    assert.equal((await ir('/api/ajuda','Como envio uma cotação?','tourist')).status,403);
    assert.equal((await ir('/api/ajuda','Como envio uma cotação?','operator')).status,404);
    assert.deepEqual(c,{groq:0,plano:0,catalogo:0});
  },{env:{GROQ_API_KEY:'teste',AJUDA_CHAT:'false'}});
});

test('orçamento Groq compartilhado protege os dois chats e deixa FAQ funcionar com cota esgotada',async()=>{
  let agora=0;const orcamento=criarOrcamentoGroq({env:{GROQ_LIMITE_MINUTO:'1',GROQ_LIMITE_DIA:'2'},agora:()=>agora});
  await com(async(ir,c)=>{
    assert.equal((await ir('/api/ajuda','Questão complexa do painel','operator')).status,200);
    const bloqueado=await ir('/api/assistente','Questão complexa do turista','tourist');
    assert.equal(bloqueado.status,429);assert.equal(bloqueado.linhas[0].code,'cheio');
    assert.equal((await ir('/api/assistente','Como reservar um passeio?','tourist')).linhas.at(-1).fonte,'faq');
    agora+=60001;
    assert.equal((await ir('/api/assistente','Questão complexa do turista','tourist')).status,200);
    agora+=60001;
    const dia=await ir('/api/ajuda','Outra questão complexa','admin');assert.equal(dia.status,429);assert.equal(dia.linhas[0].code,'dia');
    assert.equal((await ir('/api/ajuda','Como registrar Pix externo de uma cotação?','admin')).linhas.at(-1).fonte,'faq');
    assert.equal(c.groq,2);
    agora+=86400001;
    assert.equal(orcamento.reservar(),null);
  },{orcamento});
});

test('FAQ específico de vendedor é local, segregado e funciona com cota esgotada', async () => {
  const perguntas = [
    ['Onde vejo minha comissão?', /Financeiro/],
    ['Quando minha comissão conta?', /serviço é concluído/],
    ['Quem pode recusar um pedido?', /Só a agência/],
    ['O Pix da venda cai na minha conta?', /pagamento do cliente vai para a agência/],
  ];
  for (const [pergunta, esperado] of perguntas) {
    assert.match(responderFAQ('agencia', pergunta, true), esperado);
    assert.equal(responderFAQ('turista', pergunta, true), null);
    assert.equal(responderFAQ('operador', pergunta, true), null);
  }
  assert.equal(responderFAQ('agencia', 'Onde vejo minha comissão?'), null);
  assert.equal(responderFAQ('agencia', 'Quanto custa o plano Completo?', true), null);
  assert.match(responderFAQ('agencia', 'Como envio uma cotação?', true), /dashboard/);
  await com(async (ir, c) => {
    await ir('/api/ajuda', 'Pergunta nova do vendedor', 'seller');
    assert.equal(c.groq, 1);
    for (const [pergunta, esperado] of perguntas) {
      const r = await ir('/api/ajuda', pergunta, 'seller');
      assert.equal(r.status, 200);
      assert.match(r.linhas[0].t, esperado);
      assert.equal(r.linhas.at(-1).fonte, 'faq');
      assert.equal(r.linhas.at(-1).restantes, 0);
    }
    assert.equal(c.groq, 1);
    assert.equal(c.plano, 0);
  });
});

test('novidades do dia ficam no FAQ local e separado por perfil', async () => {
  await com(async (ir, c) => {
    const casos = [
      ['/api/assistente', 'tourist', 'Por que a cidade está bloqueada?', /cidade sem serviço/i],
      ['/api/assistente', 'tourist', 'Por que não pede meu nome?', /número novo/i],
      ['/api/assistente', 'tourist', 'Recebo uma proposta única de ida e volta?', /valores de cada sentido/i],
      ['/api/ajuda', 'operator', 'Como defino as cidades onde minha agência atende?', /Salvar regiões/],
      ['/api/ajuda', 'operator', 'Por que não aparece Pagar.me?', /oculto temporariamente/],
      ['/api/ajuda', 'operator', 'Posso cadastrar como vendedor alguém que já é cliente?', /permanece separada/],
      ['/api/ajuda', 'seller', 'Como entro como vendedor pelo WhatsApp?', /CPF do cadastro/],
      ['/api/ajuda', 'seller', 'Sou vendedor. Como funciona a minha comissão?', /Financeiro/],
      ['/api/ajuda', 'seller', 'Quais cidades eu posso atender?', /cobertura vem da agência/],
      ['/api/ajuda', 'admin', 'Como recebo avisos de novos cadastros?', /Usuários/],
      ['/api/ajuda', 'admin', 'Como promover cliente a agência?', /CNPJ/],
    ];
    for (const [rota,papel,pergunta,esperado] of casos) {
      const r=await ir(rota,pergunta,papel); assert.equal(r.status,200); assert.match(r.linhas[0].t,esperado); assert.equal(r.linhas.at(-1).fonte,'faq'); assert.equal(r.linhas.at(-1).restantes,1);
    }
    assert.deepEqual(c,{groq:0,plano:0,catalogo:0});
    assert.equal(responderFAQ('agencia','Como promover cliente a agência?'),null);
    assert.equal(responderFAQ('turista','Como recebo avisos de novos cadastros?'),null);
    assert.equal(responderFAQ('agencia','Como defino as cidades onde minha agência atende?',true),null);
  });
});

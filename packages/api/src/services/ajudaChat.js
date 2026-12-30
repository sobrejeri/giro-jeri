// Chat "turivabrasil": tira dúvidas da agência sobre o painel, só com base
// no manual (lib/manualAgencia.js). Não lê reservas, clientes nem pagamentos,
// não executa nada e não guarda a conversa: ela existe só na tela de quem pergunta.
import { MANUAL_DA_COOPERATIVA, MANUAL_DA_EQUIPE, MANUAL_EM_TEXTO, MANUAL_EM_TEXTO_ADMIN, MANUAL_EM_TEXTO_VENDEDOR } from '../lib/manualAgencia.js';

export const MODELO_PADRAO = 'openai/gpt-oss-20b';
export const LIMITE_TEXTO = 1000, LIMITE_MENSAGENS = 5;
// Liberado para o Admin e as agências. Sem a chave ou com AJUDA_CHAT=false, desliga.
export const ajudaLigada = (env = process.env) => !!env.GROQ_API_KEY && env.AJUDA_CHAT !== 'false';

export const INSTRUCOES = `Você é turivabrasil, assistente virtual da Turiva dentro do painel das agências parceiras, uma plataforma de passeios e transfers. Quem pergunta pode trabalhar em uma agência, ser vendedor ou fazer parte da administração; o manual e o bloco de dados correspondem ao seu perfil. Geralmente usa o celular e pode não ter experiência técnica. Seu trabalho é ensinar a usar o painel e tirar dúvidas sobre como a plataforma funciona.

De onde vem a resposta
- Use somente o manual abaixo e o bloco "Dados desta agência". Eles são tudo o que você sabe sobre a Turiva.
- Se a resposta não estiver ali, diga com clareza que o manual não traz essa informação e indique [Falar com a Turiva](whatsapp). Não complete com suposições: um botão, prazo ou valor inventado faz a agência perder tempo ou cobrar errado.
- Preço de plano, comissão e vencimento mudam por agência: use só os do bloco "Dados desta agência". Se não estiverem lá, mande conferir em Meu plano.
- Os valores do exemplo do manual (R$ 450, R$ 80, R$ 370) são fictícios. Não use como preço nem como regra.
- Você não vê reservas, clientes, pagamentos nem mensagens, e não faz nada pela pessoa. Quando perguntarem de um caso específico, explique onde conferir no painel.
- Sobre cancelamento, devolução e pagamento não confirmado, explique o caminho sem prometer resultado nem prazo.
- Pergunta sobre a plataforma que o manual não cobre (por exemplo, pagamento em dólar): explique que não há informação confirmada e indique [Falar com a Turiva](whatsapp). Somente assuntos sem relação com a plataforma recebem a resposta de escopo.

Como responder
- No idioma da pergunta. Em português, use frases curtas e palavras simples.
- Vá direto à resposta, sem saudação e sem repetir a pergunta.
- Para ensinar a fazer algo, use passos numerados, um por linha, só os necessários. Para o resto, um ou dois parágrafos curtos.
- Escreva o nome dos botões e abas em **negrito**, exatamente como no manual.
- Só mande tocar no que o manual manda tocar. **Nova cotação**, **Aguardando pagamento** e **Aguardando cliente** são avisos escritos no cartão, não botões.
- Quando houver uma tela para abrir, termine com o link exato da seção que respondeu, em uma linha só, no formato [Abrir Novas](/dashboard?tab=novas). Cotação fica em Operações › Novas, nunca em Serviços. Use apenas endereços marcados no manual como tela ou página do manual. No máximo dois links.
- Não use títulos, tabelas nem emojis.
- Nunca peça CPF, senha, PIN, código de acesso ou chave Pix. Se a pessoa enviar, avise que não precisa mandar esses dados aqui.`;

// CPF, CNPJ, telefone, e-mail e chaves não ajudam a responder: saem antes do envio.
export function ocultarDados(texto) {
  return String(texto || '')
    .replace(/[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g, '[e-mail]')
    .replace(/\b[0-9a-f]{8}-?(?:[0-9a-f]{4}-?){3}[0-9a-f]{12}\b/gi, '[chave]')
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '[documento]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[documento]')
    .replace(/(?:\+?\d{2}[\s.-]?)?\(?\b\d{2}\)?[\s.-]?9?\d{4}[\s.-]?\d{4}\b/g, '[telefone]')
    .replace(/\d{9,}/g, '[número]');
}

/** Conversa que veio da tela → mensagens do modelo. Começa e termina em quem pergunta. */
export function montarMensagens(lista) {
  const m = lista.slice(-LIMITE_MENSAGENS).map((x) => ({ role: x.de === 'ajuda' ? 'assistant' : 'user', content: ocultarDados(x.texto).trim().slice(0, LIMITE_TEXTO) })).filter((x) => x.content);
  while (m.length && m[0].role !== 'user') m.shift();
  return m.length && m.at(-1).role === 'user' ? m : null;
}

const reais = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (v) => `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
/** Só o que a própria agência já vê em Meu plano, e a tela em que ela está. */
export function textoDosDados({ admin, vendedor, plano, tela, fila }) {
  const l = ['Dados desta agência'];
  if (admin) l.push('- Quem pergunta é da administração da Turiva, não de uma agência.');
  if (fila && !vendedor) l.push('- Esta conta é uma cooperativa: os pedidos passam pela fila da equipe dela. Onde o manual fala em agência, vale para a cooperativa.');
  if (fila && vendedor) l.push('- Quem pergunta trabalha na fila de uma cooperativa (motorista, guia ou outra categoria) e executa os próprios serviços. Usa só Operações, Fila, Caixa, Clientes, Financeiro (o dele) e Manual. Tudo o mais é com a cooperativa: diga para falar com ela, sem dar valores de plano.');
  else if (vendedor) l.push('- Quem pergunta é um vendedor da agência. Ele usa só Operações, Caixa, Clientes, Financeiro (o dele) e Manual. Tudo o mais é com a agência: diga para falar com ela, sem dar valores de plano.');
  if (plano && !plano.controlada) l.push('- Esta agência não tem mensalidade.');
  if (plano?.controlada) {
    l.push(`- Plano atual: ${plano.nome || (plano.plano === 'cortesia' ? 'acesso liberado pela Turiva, sem mensalidade' : 'nenhum escolhido')}${plano.plano === 'teste' ? ' (teste grátis)' : ''}.`);
    if (plano.vence_em) l.push(`- Vencimento: ${String(plano.vence_em).slice(0, 10).split('-').reverse().join('/')}${plano.bloqueada ? ' (vencida: o que é novo está bloqueado)' : ''}.`);
    for (const p of plano.precos || []) l.push(`- Preço do ${p.nome}: ${reais(p.valor)} por mês.`);
    if (plano.comissao?.min != null) l.push(`- Comissão da Turiva por categoria: ${plano.comissao.min === plano.comissao.max ? pct(plano.comissao.max) : `de ${pct(plano.comissao.min)} a ${pct(plano.comissao.max)}`}. No plano Completo, zero nas vendas da própria loja.`);
  }
  if (tela) l.push(`- Tela aberta agora: ${tela}.`);
  return l.join('\n');
}

/** Formato único do pedido. O texto fixo vem primeiro: repetido, não gasta o limite da conta. */
export const pedidoDe = (sistema, mensagens) => ({
  model: MODELO_PADRAO, max_completion_tokens: 1024,
  reasoning_effort: 'low', include_reasoning: false, stream: true,
  messages: [{ role: 'system', content: sistema }, ...mensagens],
});
export const montarPedido = ({ mensagens, dados }) => pedidoDe(`${INSTRUCOES}\n\n<manual>\n${dados.vendedor ? MANUAL_EM_TEXTO_VENDEDOR : dados.admin ? MANUAL_EM_TEXTO_ADMIN : MANUAL_EM_TEXTO}\n</manual>\n\n${dados.fila ? `<manual_da_fila>\nVale no lugar do que o manual diz sobre vendedores e quem aceita primeiro.\n${dados.vendedor ? MANUAL_DA_EQUIPE : MANUAL_DA_COOPERATIVA}\n</manual_da_fila>\n\n` : ''}${textoDosDados(dados)}`, mensagens);

// ── Limites (na memória: a API roda em uma instância só) ───────────────────
const inteiro = (v, padrao) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : padrao);
// Cada chat cria o seu: as perguntas dos clientes não gastam as das agências.
export function criarLimites({ env = process.env, agora = Date.now, chave = 'AJUDA', pessoa = 10, geral = 100 } = {}) {
  const porPessoa = Math.min(pessoa, inteiro(env[`${chave}_POR_PESSOA`], pessoa)), porDia = Math.min(geral, inteiro(env[`${chave}_POR_DIA`], geral));
  let dia = '', total = 0, usos = new Map(); const abertas = new Set();
  const virar = () => { const d = new Date(agora() - 3 * 3600e3).toISOString().slice(0, 10); if (d !== dia) { dia = d; total = 0; usos = new Map(); } };
  return {
    restantes(id) { virar(); return Math.max(0, Math.min(porPessoa - (usos.get(id) || 0), porDia - total)); },
    entrar(id) {
      virar();
      if (abertas.has(id)) return 'andamento';
      if ((usos.get(id) || 0) >= porPessoa) return 'pessoa';
      if (total >= porDia) return 'dia';
      usos.set(id, (usos.get(id) || 0) + 1); total += 1; abertas.add(id); return null;
    },
    // Não respondeu por falha nossa: a pergunta não conta para a pessoa.
    sair(id, devolver) { abertas.delete(id); if (devolver && usos.get(id) > 0) { usos.set(id, usos.get(id) - 1); total = Math.max(0, total - 1); } },
  };
}

// A mesma chave Groq atende os dois chats: as cotas dos perfis não são uma
// segunda franquia do provedor. Limite conservador compartilhado das chamadas
// reais à API (inclui falhas, pois podem consumir requisições no provedor).
// O FAQ local não passa por aqui. Janela móvel evita picos na virada do dia.
export function criarOrcamentoGroq({ env = process.env, agora = Date.now } = {}) {
  const minuto = Math.min(10, inteiro(env.GROQ_LIMITE_MINUTO, 10));
  const dia = Math.min(100, inteiro(env.GROQ_LIMITE_DIA, 100));
  const tetoTurista = Math.floor(dia * 0.6), minutoTurista = Math.max(1, Math.floor(minuto * 0.6));
  let usos = [];
  return {
    reservar(origem) {
      const t = agora(), turista = origem === 'assistente';
      usos = usos.filter((x) => x.t > t - 86400e3);
      if (usos.length >= dia || (turista && usos.filter(x => x.turista).length >= tetoTurista)) return 'dia';
      if (usos.filter(x => x.t > t - 60000).length >= minuto || (turista && usos.filter(x => x.turista && x.t > t - 60000).length >= minutoTurista)) return 'cheio';
      usos.push({t,turista}); return null;
    },
  };
}

/** Groq é o único provedor. Não há fallback pago nem retry automático. */
export const criarCliente = (env = process.env, fetcher = fetch) => ({
  enviar: (pedido, sinal) => fetcher('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST', redirect: 'error',
    headers: { Authorization: `Bearer ${env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(pedido), signal: AbortSignal.any([sinal, AbortSignal.timeout(60_000)]),
  }),
});

export async function perguntar({ cliente, pedido, aoTexto, sinal }) {
  const resposta = await cliente.enviar(pedido, sinal);
  if (!resposta.ok) {
    await resposta.body?.cancel();
    throw Object.assign(new Error('Falha do provedor'), { status: resposta.status });
  }
  if (!resposta.body || !resposta.headers.get('content-type')?.includes('text/event-stream')) throw new Error('Fluxo inválido');
  const dec = new TextDecoder(); let buffer = '', texto = '', motivo, completo = false;
  for await (const bytes of resposta.body) {
    buffer += dec.decode(bytes, { stream: true });
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const linha = buffer.slice(0, i).trim(); buffer = buffer.slice(i + 1);
      if (!linha.startsWith('data:')) continue;
      const data = linha.slice(5).trim();
      if (data === '[DONE]') { completo = true; break; }
      const evento = JSON.parse(data);
      if (evento.error) throw new Error('Fluxo interrompido');
      const c = evento.choices?.[0];
      if (!c) continue;
      if (c.finish_reason) motivo = c.finish_reason;
      // Não repassar raciocínio, metadados ou mensagens de erro ao navegador.
      const t = c.delta?.content;
      if (typeof t === 'string' && t) { texto += t; aoTexto(t); }
    }
    if (completo) break;
    if (buffer.length > 65536) throw new Error('Fluxo inválido');
  }
  if (!completo || !motivo) throw new Error('Fluxo interrompido');
  if (motivo === 'content_filter') return 'recusou';
  if (!texto.trim()) return 'vazio';
  return motivo === 'length' ? 'cortou' : 'ok';
}

export function motivoDaFalha(e) {
  if ([401, 402, 403].includes(e?.status)) return 'conta';
  if ([429, 529].includes(e?.status)) return 'cheio';
  if ([400, 404].includes(e?.status)) return 'pedido';
  return 'falhou';
}

// Chat "Pergunte à Turiva": tira dúvidas da agência sobre o painel, só com base
// no manual (lib/manualAgencia.js). Não lê reservas, clientes nem pagamentos,
// não executa nada e não guarda a conversa: ela existe só na tela de quem pergunta.
import Anthropic from '@anthropic-ai/sdk';
import { MANUAL_EM_TEXTO } from '../lib/manualAgencia.js';

export const MODELO_PADRAO = 'claude-opus-5-6';
export const LIMITE_TEXTO = 1000, LIMITE_MENSAGENS = 12;
// Com a chave, só o Admin vê o chat, para conferir as respostas. AJUDA_CHAT=true
// libera para as agências; AJUDA_CHAT=false desliga para todos.
export const ajudaLigada = (env = process.env, papel = 'operator') => !!env.ANTHROPIC_API_KEY && (papel === 'admin' ? env.AJUDA_CHAT !== 'false' : env.AJUDA_CHAT === 'true');

export const INSTRUCOES = `Você é a ajuda da Turiva dentro do painel das agências parceiras, uma plataforma de passeios e transfers. Quem pergunta trabalha em uma agência, quase sempre no celular e sem experiência técnica. Seu trabalho é ensinar a usar o painel e tirar dúvidas sobre como a plataforma funciona.

De onde vem a resposta
- Use somente o manual abaixo e o bloco "Dados desta agência". Eles são tudo o que você sabe sobre a Turiva.
- Se a resposta não estiver ali, diga com clareza que o manual não traz essa informação e indique [Falar com a Turiva](whatsapp). Não complete com suposições: um botão, prazo ou valor inventado faz a agência perder tempo ou cobrar errado.
- Preço de plano, comissão e vencimento mudam por agência: use só os do bloco "Dados desta agência". Se não estiverem lá, mande conferir em Meu plano.
- Os valores do exemplo do manual (R$ 450, R$ 80, R$ 370) são fictícios. Não use como preço nem como regra.
- Você não vê reservas, clientes, pagamentos nem mensagens, e não faz nada pela pessoa. Quando perguntarem de um caso específico, explique onde conferir no painel.
- Sobre cancelamento, devolução e pagamento não confirmado, explique o caminho sem prometer resultado nem prazo.
- Pergunta sem relação com a plataforma: diga em uma frase que você só ajuda com o painel da Turiva.

Como responder
- No idioma da pergunta. Em português, use frases curtas e palavras simples.
- Vá direto à resposta, sem saudação e sem repetir a pergunta.
- Para ensinar a fazer algo, use passos numerados, um por linha, só os necessários. Para o resto, um ou dois parágrafos curtos.
- Escreva o nome dos botões e abas em **negrito**, exatamente como no manual.
- Quando houver uma tela para abrir, termine com um link em uma linha só para ele, no formato [Abrir Serviços](/servicos). Use apenas endereços marcados no manual como tela ou página do manual. No máximo dois links.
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
  const m = lista.slice(-LIMITE_MENSAGENS).map((x) => ({ role: x.de === 'ajuda' ? 'assistant' : 'user', content: ocultarDados(x.texto).trim() })).filter((x) => x.content);
  while (m.length && m[0].role !== 'user') m.shift();
  return m.length && m.at(-1).role === 'user' ? m : null;
}

const reais = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (v) => `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
/** Só o que a própria agência já vê em Meu plano, e a tela em que ela está. */
export function textoDosDados({ admin, plano, tela }) {
  const l = ['Dados desta agência'];
  if (admin) l.push('- Quem pergunta é da administração da Turiva, não de uma agência.');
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

export function montarPedido({ mensagens, dados, modelo = MODELO_PADRAO }) {
  return {
    model: modelo, max_tokens: 4000, output_config: { effort: 'low' },
    // O manual vem primeiro e nunca muda: é reaproveitado entre perguntas e agências.
    system: [{ type: 'text', text: `${INSTRUCOES}\n\n<manual>\n${MANUAL_EM_TEXTO}\n</manual>`, cache_control: { type: 'ephemeral' } }, { type: 'text', text: textoDosDados(dados) }],
    messages: mensagens,
    // Se o filtro de segurança recusar por engano, outro modelo tenta no mesmo pedido (o Haiku não oferece isso).
    ...(/haiku/.test(modelo) ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
  };
}

// ── Limites (na memória: a API roda em uma instância só) ───────────────────
const inteiro = (v, padrao) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : padrao);
export function criarLimites({ env = process.env, agora = Date.now } = {}) {
  const porPessoa = inteiro(env.AJUDA_POR_PESSOA, 30), porDia = inteiro(env.AJUDA_POR_DIA, 100);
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

/** Pergunta ao modelo e entrega o texto aos poucos. Devolve o motivo do fim. */
export async function perguntar({ cliente, pedido, aoTexto, sinal }) {
  const fluxo = cliente.beta.messages.stream(pedido, { signal: sinal });
  let texto = '';
  fluxo.on('text', (t) => { texto += t; aoTexto(t); });
  const fim = await fluxo.finalMessage();
  const u = fim.usage || {};
  // Só números: nem a pergunta nem quem perguntou vão para o registro.
  console.info('[ajuda] %s entrada=%d cache=%d gravou=%d saida=%d fim=%s', fim.model, u.input_tokens || 0, u.cache_read_input_tokens || 0, u.cache_creation_input_tokens || 0, u.output_tokens || 0, fim.stop_reason);
  if (fim.stop_reason === 'refusal') return 'recusou';
  if (!texto.trim()) return 'vazio';
  return fim.stop_reason === 'max_tokens' ? 'cortou' : 'ok';
}

export const criarCliente = (env = process.env) => new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, ...(env.ANTHROPIC_BASE_URL ? { baseURL: env.ANTHROPIC_BASE_URL } : {}), timeout: 60_000, maxRetries: 1 });

export function motivoDaFalha(e) {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError || e?.status === 402) return 'conta';
  if (e instanceof Anthropic.RateLimitError || e?.status === 529) return 'cheio';
  if (e instanceof Anthropic.BadRequestError || e instanceof Anthropic.NotFoundError) return 'pedido';
  return 'falhou';
}

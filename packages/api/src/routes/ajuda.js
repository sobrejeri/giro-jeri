// Chat de ajuda da agência (/api/ajuda). Sem GROQ_API_KEY, fica desligado e
// a tela mostra só o manual.
import { Router } from 'express';
import { perfilPainelFAQ, responderFAQ } from '../lib/faqTuriva.js';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { requireRole } from '../middleware/auth.js';
import { PACOTES, precoDoPacote, situacao } from '../lib/mensalidade.js';
import { lerMensalidade } from '../services/mensalidade.js';
import { comissaoDaTuriva } from '../services/comissaoTuriva.js';
import { cooperativaDe } from '../services/cooperativa.js';
import { ajudaLigada, criarCliente, criarLimites, LIMITE_TEXTO, montarMensagens, montarPedido, motivoDaFalha, perguntar } from '../services/ajudaChat.js';

const corpo = z.object({
  mensagens: z.array(z.object({ de: z.enum(['eu', 'ajuda']), texto: z.string().max(8000) })).min(1).max(60),
  idioma: z.enum(['pt', 'en', 'es']).optional().catch(undefined),
  tela: z.string().regex(/^\/[a-z-]*(\/[a-z-]+)*$/).max(60).optional().catch(undefined),
});
const AVISOS = {
  andamento: 'Espere a resposta anterior terminar.',
  pessoa: 'Você chegou ao limite de perguntas de hoje. O manual continua disponível.',
  dia: 'O chat chegou ao limite de hoje. O manual continua disponível.',
};
const FALHAS = {
  conta: 'O chat está fora do ar agora. Use o manual ou fale com a Turiva.', pedido: 'O chat está fora do ar agora. Use o manual ou fale com a Turiva.',
  cheio: 'Limite gratuito atingido ou serviço ocupado. Tente mais tarde ou consulte o manual.', falhou: 'Não consegui responder agora. Tente de novo.',
  recusou: 'Não posso responder essa pergunta aqui. Tente perguntar de outro jeito ou fale com a Turiva.', vazio: 'Não consegui responder agora. Tente de novo.',
};

/** O plano da agência, como ela vê em Meu plano. Se falhar, o chat segue sem ele. */
export async function dadosDoPlano(id, db = supabase) {
  try {
    const linha = await lerMensalidade(id), s = situacao(linha);
    if (!s.controlada) return s;
    const { data } = await db.from('system_settings').select('setting_key, setting_value').in('setting_key', ['mensalidade_valor_essencial', 'mensalidade_valor_completo']);
    const a = Object.fromEntries((data || []).map((x) => [x.setting_key.replace('mensalidade_', ''), x.setting_value]));
    const precos = s.plano === 'cortesia' ? [] : Object.entries(PACOTES).map(([k, nome]) => ({ nome, valor: precoDoPacote(linha, a, k) })).filter((p) => p.valor);
    return { ...s, nome: PACOTES[s.pacote] || null, precos, comissao: await comissaoDaTuriva(id).catch(() => null) };
  } catch (e) { console.warn('[ajuda] sem os dados do plano: %s', e?.message); return null; }
}

/**
 * A conversa em si, igual para o chat da agência e o do cliente: confere a pergunta
 * e o limite, repassa a resposta aos poucos e termina com { fim } ou { erro, code }.
 */
export function criarConversa({ ligada, limites, cliente, env, avisos, falhas, quem, montar, extras, faq, extrasFAQ, orcamento, nome }) {
  let conta = cliente;
  return async (req, res) => {
    if (!ligada(req)) return res.status(404).json({ error: 'O chat ainda não está disponível.', code: 'desligado' });
    const p = corpo.safeParse(req.body), mensagens = p.success && montarMensagens(p.data.mensagens);
    if (!mensagens) return res.status(400).json({ error: 'Escreva a sua pergunta.', code: 'vazia' });
    if (p.data.mensagens.at(-1).texto.length > LIMITE_TEXTO) return res.status(400).json({ error: `Pergunta muito longa. Use até ${LIMITE_TEXTO} letras.`, code: 'longa' });
    // Pergunta conhecida: resposta do servidor (catálogo público quando útil),
    // sem consultar plano nem reservar cota e sem enviar conversa ao provedor. A trava de acesso
    // e a validação do corpo acima também valem para o FAQ.
    const id = quem(req);
    const respostaLocal = await faq?.(req, mensagens.at(-1).content);
    if (respostaLocal) {
      const fim = { fim: true, cortou: false, restantes: limites.restantes(id), fonte: 'faq', ...extrasFAQ, ...respostaLocal?.extras };
      return res.status(200).set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no' })
        .end(JSON.stringify({ t: typeof respostaLocal === 'string' ? respostaLocal : respostaLocal.texto }) + '\n' + JSON.stringify(fim) + '\n');
    }
    const barrou = limites.entrar(id);
    if (barrou) return res.status(429).json({ error: avisos[barrou], code: barrou });

    const parar = new AbortController(); let texto = '', devolver = false;
    res.on('close', () => { if (!res.writableEnded) parar.abort(); });
    const linha = (o) => { if (!res.destroyed) res.write(JSON.stringify(o) + '\n'); };
    try {
      const pedido = await montar(req, p.data, mensagens);
      if (parar.signal.aborted) { devolver = true; return; }
      const semCota = orcamento?.reservar(nome);
      if (semCota) {
        devolver = true;
        return res.status(429).json({ error: avisos[semCota] || falhas[semCota], code: semCota });
      }
      res.status(200).set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no' }); res.flushHeaders();
      conta ||= criarCliente(env);
      const fim = await perguntar({ cliente: conta, pedido, sinal: parar.signal, aoTexto: (t) => { texto += t; linha({ t }); } });
      if (falhas[fim]) { devolver = fim === 'vazio'; linha({ erro: falhas[fim], code: fim }); }
      else linha({ fim: true, cortou: fim === 'cortou', restantes: limites.restantes(id), ...extras?.(req, texto, mensagens) });
    } catch (e) {
      if (!parar.signal.aborted) {
        const m = motivoDaFalha(e); devolver = !texto;
        console.error('[%s] falhou (%s) %s', nome, m, e?.status || '');
        linha({ erro: falhas[m], code: m });
      }
    } finally { limites.sair(id, devolver); if (!res.destroyed && !res.writableEnded) res.end(); }
  };
}

export function createAjudaRouter({ authenticate, env = process.env, cliente, limites = criarLimites({ env }), plano = dadosDoPlano, orcamento }) {
  const router = Router(), ligada = () => ajudaLigada(env);
  router.use(authenticate, requireRole('operator', 'admin'));
  router.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
  router.get('/', (req, res) => res.json({ ligado: ligada(), restantes: ligada() ? limites.restantes(req.vendedor?.id || req.user.id) : 0 }));
  router.post('/', criarConversa({
    ligada, limites, cliente, env, orcamento, faq: (req, pergunta) => responderFAQ(perfilPainelFAQ(req.user), pergunta, !!req.vendedor), nome: 'ajuda', avisos: AVISOS, falhas: FALHAS, quem: (req) => req.vendedor?.id || req.user.id,
    montar: async (req, p, mensagens) => {
      const admin = req.user.user_type === 'admin';
      return montarPedido({ mensagens, dados: { admin, vendedor: !!req.vendedor, plano: admin || req.vendedor ? null : await plano(req.user.id), tela: p.tela, fila: !admin && !!(await cooperativaDe(req.user.id).catch(() => null)) } });
    },
  }));
  return router;
}

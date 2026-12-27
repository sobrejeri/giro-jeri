// Chat de ajuda da agência (/api/ajuda). Sem ANTHROPIC_API_KEY, fica desligado e
// a tela mostra só o manual.
import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { requireRole } from '../middleware/auth.js';
import { PACOTES, precoDoPacote, situacao } from '../lib/mensalidade.js';
import { lerMensalidade } from '../services/mensalidade.js';
import { comissaoDaTuriva } from '../services/comissaoTuriva.js';
import { ajudaLigada, criarCliente, criarLimites, LIMITE_TEXTO, MODELO_PADRAO, montarMensagens, montarPedido, motivoDaFalha, perguntar } from '../services/ajudaChat.js';

const corpo = z.object({
  mensagens: z.array(z.object({ de: z.enum(['eu', 'ajuda']), texto: z.string().max(8000) })).min(1).max(60),
  tela: z.string().regex(/^\/[a-z-]*(\/[a-z-]+)*$/).max(60).optional().catch(undefined),
});
const AVISOS = {
  andamento: [429, 'Espere a resposta anterior terminar.'],
  pessoa: [429, 'Você chegou ao limite de perguntas de hoje. O manual continua disponível.'],
  dia: [429, 'O chat chegou ao limite de hoje. O manual continua disponível.'],
};
const FALHAS = {
  conta: 'O chat está fora do ar agora. Use o manual ou fale com a Turiva.', pedido: 'O chat está fora do ar agora. Use o manual ou fale com a Turiva.',
  cheio: 'Muita gente perguntando agora. Tente de novo em um minuto.', falhou: 'Não consegui responder agora. Tente de novo.',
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

export function createAjudaRouter({ authenticate, env = process.env, cliente, limites = criarLimites({ env }), plano = dadosDoPlano }) {
  const router = Router(), ligada = (req) => ajudaLigada(env, req.user.user_type), modelo = env.AJUDA_MODELO || MODELO_PADRAO;
  let conta = cliente;
  router.use(authenticate, requireRole('operator', 'admin'));
  router.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
  router.get('/', (req, res) => res.json({ ligado: ligada(req), restantes: ligada(req) ? limites.restantes(req.user.id) : 0 }));

  router.post('/', async (req, res) => {
    if (!ligada(req)) return res.status(404).json({ error: 'O chat ainda não está disponível.', code: 'desligado' });
    const p = corpo.safeParse(req.body), mensagens = p.success && montarMensagens(p.data.mensagens);
    if (!mensagens) return res.status(400).json({ error: 'Escreva a sua pergunta.' });
    if (p.data.mensagens.at(-1).texto.length > LIMITE_TEXTO) return res.status(400).json({ error: `Pergunta muito longa. Use até ${LIMITE_TEXTO} letras.` });
    const id = req.user.id, barrou = limites.entrar(id);
    if (barrou) return res.status(AVISOS[barrou][0]).json({ error: AVISOS[barrou][1], code: barrou });

    const parar = new AbortController(); let respondeu = false, devolver = false;
    res.on('close', () => { if (!res.writableEnded) parar.abort(); });
    const linha = (o) => { if (!res.destroyed) res.write(JSON.stringify(o) + '\n'); };
    try {
      const admin = req.user.user_type === 'admin';
      const pedido = montarPedido({ mensagens, modelo, dados: { admin, plano: admin ? null : await plano(id), tela: p.data.tela } });
      if (parar.signal.aborted) { devolver = true; return; }
      res.status(200).set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no' }); res.flushHeaders();
      conta ||= criarCliente(env);
      const fim = await perguntar({ cliente: conta, pedido, sinal: parar.signal, aoTexto: (t) => { respondeu = true; linha({ t }); } });
      if (FALHAS[fim]) { devolver = fim === 'vazio'; linha({ erro: FALHAS[fim] }); } else linha({ fim: true, cortou: fim === 'cortou', restantes: limites.restantes(id) });
    } catch (e) {
      if (!parar.signal.aborted) {
        const m = motivoDaFalha(e); devolver = !respondeu;
        console.error('[ajuda] falhou (%s) %s %s', m, e?.status || '', String(e?.message || '').slice(0, 200));
        linha({ erro: FALHAS[m] });
      }
    } finally { limites.sair(id, devolver); if (!res.destroyed) res.end(); }
  });
  return router;
}

// Mensalidade da agência no banco: situação (com memória curta, porque é
// conferida a cada chamada do painel) e lembretes automáticos.
import { supabase } from '../supabase.js';
import { situacao, lembrete, hojeFortaleza } from '../lib/mensalidade.js';

export const semTabela = (e) => ['42P01', 'PGRST205'].includes(e?.code);
const memoria = new Map(); // operator_id → { ate, linha }
export const esquecer = (id) => memoria.delete(id);

export async function lerMensalidade(id, db = supabase) {
  const { data, error } = await db.from('agencia_mensalidades').select('*').eq('operator_id', id).maybeSingle();
  if (error) throw error;
  return data || null;
}

// Na dúvida (banco fora, tabela ainda não criada) NÃO bloqueia: ninguém que
// está em dia pode parar de trabalhar por uma falha nossa.
export async function agenciaBloqueada(id, db = supabase) {
  if (!id) return false;
  const m = memoria.get(id);
  if (m && m.ate > Date.now()) return situacao(m.linha).bloqueada;
  let linha = null;
  try { linha = await lerMensalidade(id, db); } catch (e) { if (!semTabela(e)) console.error('[mensalidade] leitura falhou:', e.message); }
  if (memoria.size > 5000) memoria.clear();
  memoria.set(id, { ate: Date.now() + 30_000, linha });
  return situacao(linha).bloqueada;
}

// Agências bloqueadas não recebem aviso de solicitação nova (não poderiam aceitar).
export async function semBloqueadas(pessoas, db = supabase) {
  try {
    const { data, error } = await db.from('agencia_mensalidades').select('operator_id')
      .lt('vence_em', hojeFortaleza());
    if (error || !data?.length) return pessoas;
    const fora = new Set(data.map((d) => d.operator_id));
    return pessoas.filter((p) => !fora.has(p.id));
  } catch { return pessoas; }
}

// De hora em hora, só entre 8h e 20h. Cada lembrete sai uma vez por vencimento:
// quem conseguir gravar a marca é quem envia.
export async function lembrarVencimentos({ db = supabase, avisar, agora = Date.now() } = {}) {
  const hora = new Date(agora - 3 * 3600e3).getUTCHours();
  if (hora < 8 || hora >= 20) return 0;
  const { data, error } = await db.from('agencia_mensalidades').select('*').not('vence_em', 'is', null);
  if (error) { if (semTabela(error)) return 0; throw error; }
  let n = 0;
  for (const linha of data || []) {
    const l = lembrete(situacao(linha, hojeFortaleza(agora)));
    if (!l) continue;
    const marca = `${linha.vence_em}:${l.marco}`;
    if (linha.ultimo_aviso === marca) continue;
    let q = db.from('agencia_mensalidades').update({ ultimo_aviso: marca }).eq('operator_id', linha.operator_id).eq('vence_em', linha.vence_em);
    q = linha.ultimo_aviso ? q.eq('ultimo_aviso', linha.ultimo_aviso) : q.is('ultimo_aviso', null);
    const { data: ok } = await q.select('operator_id');
    if (!ok?.length) continue;
    await avisar({ userId: linha.operator_id, title: l.title, body: l.body, templateKey: 'mensalidade', onlyApps: ['operador'], url: '/dashboard' });
    n += 1;
  }
  return n;
}

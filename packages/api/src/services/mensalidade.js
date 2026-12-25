// Mensalidade da agência no banco: situação (com memória curta, porque é
// conferida a cada chamada do painel) e lembretes automáticos.
import { supabase } from '../supabase.js';
import { situacao, lembrete, hojeFortaleza, opcoesDeRenovacao } from '../lib/mensalidade.js';

export const semTabela = (e) => ['42P01', 'PGRST205'].includes(e?.code);
const memoria = new Map(); // operator_id → { ate, linha }
export const esquecer = (id) => { memoria.delete(id); essenciais.ate = 0; };

export async function lerMensalidade(id, db = supabase) {
  const { data, error } = await db.from('agencia_mensalidades').select('*').eq('operator_id', id).maybeSingle();
  if (error) throw error;
  return data || null;
}

// Na dúvida (banco fora, tabela ainda não criada) NÃO bloqueia: ninguém que
// está em dia pode parar de trabalhar por uma falha nossa.
async function linhaDaAgencia(id, db) {
  const m = memoria.get(id);
  if (m && m.ate > Date.now()) return m.linha;
  let linha = null;
  try { linha = await lerMensalidade(id, db); } catch (e) { if (!semTabela(e)) console.error('[mensalidade] leitura falhou:', e.message); }
  if (memoria.size > 5000) memoria.clear();
  memoria.set(id, { ate: Date.now() + 30_000, linha });
  return linha;
}
export const agenciaBloqueada = async (id, db = supabase) => !!id && situacao(await linhaDaAgencia(id, db)).bloqueada;

// ── Planos (migração 20261227100000) ────────────────────────────────────────
// Só o Essencial fica sem cotação personalizada. Agência sem plano, ou leitura
// que falhou: como sempre foi.
export const semCotacao = async (user, db = supabase) => {
  const id = user?.id ?? user;
  return !!id && (!user?.user_type || user.user_type === 'operator') && (await linhaDaAgencia(id, db))?.pacote === 'essencial';
};
// Plano Completo em dia: vale para o que só ele tem (sinal escolhido pela agência).
export const noCompleto = async (id, db = supabase) => {
  const linha = id ? await linhaDaAgencia(id, db) : null;
  return linha?.pacote === 'completo' && !situacao(linha).bloqueada;
};
export const NO_COMPLETO = 'Serviço sob cotação faz parte do plano Completo. No Essencial, cadastre com valor fixo.';
export const COTACAO_NO_COMPLETO = 'Responder cotações do site oficial faz parte do plano Completo.';
let essenciais = { ate: 0, ids: [] };
export async function agenciasSemCotacao(db = supabase) {
  if (db === supabase && Date.now() < essenciais.ate) return essenciais.ids;
  const { data, error } = await db.from('agencia_mensalidades').select('operator_id').eq('pacote', 'essencial');
  if (error && error.code !== '42703' && !semTabela(error)) console.error('[mensalidade] planos:', error.message);
  const ids = error ? [] : (data || []).map((m) => m.operator_id);
  if (db === supabase) essenciais = { ate: Date.now() + 30_000, ids };
  return ids;
}
// Pedido de cotação do site oficial não é oferecido a quem está no Essencial.
export async function comCotacao(pessoas, db = supabase) {
  try { const fora = new Set(await agenciasSemCotacao(db)); return fora.size ? pessoas.filter((p) => !fora.has(p.id)) : pessoas; } catch { return pessoas; }
}
let prontos = false, conferir = 0;
export async function planosProntos(db = supabase) {
  if (db === supabase && (prontos || Date.now() < conferir)) return prontos;
  const { error } = await db.from('agencia_mensalidades').select('pacote').limit(1);
  if (db !== supabase) return !error;
  prontos = !error; conferir = Date.now() + 60_000;
  return prontos;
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

async function tabelaDePrecos(db) {
  const { data, error } = await db.from('system_settings').select('setting_key, setting_value')
    .in('setting_key', ['padrao', 'essencial', 'completo'].map((p) => 'mensalidade_valor_' + p).concat('mensalidade_desconto_anual'));
  if (error) throw error;
  return Object.fromEntries((data || []).map((s) => [s.setting_key.replace('mensalidade_', ''), s.setting_value || null]));
}

// De hora em hora, só entre 8h e 20h. Cada lembrete sai uma vez por vencimento:
// quem conseguir gravar a marca é quem envia.
export async function lembrarVencimentos({ db = supabase, avisar, zap, agora = Date.now() } = {}) {
  const hora = new Date(agora - 3 * 3600e3).getUTCHours();
  if (hora < 8 || hora >= 20) return 0;
  const { data, error } = await db.from('agencia_mensalidades').select('*').not('vence_em', 'is', null);
  if (error) { if (semTabela(error)) return 0; throw error; }
  let n = 0, precos = null;
  for (const linha of data || []) {
    const s = situacao(linha, hojeFortaleza(agora)), l = lembrete(s);
    if (!l) continue;
    const marca = `${linha.vence_em}:${l.marco}`;
    if (linha.ultimo_aviso === marca) continue;
    let q = db.from('agencia_mensalidades').update({ ultimo_aviso: marca }).eq('operator_id', linha.operator_id).eq('vence_em', linha.vence_em);
    q = linha.ultimo_aviso ? q.eq('ultimo_aviso', linha.ultimo_aviso) : q.is('ultimo_aviso', null);
    const { data: ok } = await q.select('operator_id');
    if (!ok?.length) continue;
    await avisar({ userId: linha.operator_id, title: l.title, body: l.body, templateKey: 'mensalidade', onlyApps: ['operador'], url: '/dashboard' });
    // WhatsApp fora do ar não pode travar o lembrete das outras agências.
    if (l.zap && zap) {
      try { precos ||= await tabelaDePrecos(db); await zap({ userId: linha.operator_id, situacao: s, opcoes: opcoesDeRenovacao(linha, precos) }); }
      catch (e) { console.error('[mensalidade] WhatsApp do vencimento:', e.message); }
    }
    n += 1;
  }
  return n;
}

// Mensalidade da agência.
//   Agência (/api/operator/mensalidade): situação, como pagar e "já paguei".
//   Admin   (/api/admin/mensalidades): iniciar, registrar pagamento, dar prazo.
// O pagamento é feito por fora; quem libera é o admin, ao registrar.
import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { situacao, hojeFortaleza, somarDias, vendaEmAberto } from '../lib/mensalidade.js';
import { lerMensalidade, esquecer, semTabela } from '../services/mensalidade.js';
import { notifyAdmins, notifyUser } from '../services/notify.js';

const AJUSTES = { mensalidade_pix_chave: 'pix_chave', mensalidade_pix_nome: 'pix_nome', mensalidade_valor_padrao: 'valor_padrao' };
async function ajustes(extra = []) {
  const { data } = await supabase.from('system_settings').select('setting_key, setting_value').in('setting_key', [...Object.keys(AJUSTES), ...extra]);
  return Object.fromEntries((data || []).map((s) => [AJUSTES[s.setting_key] || s.setting_key, s.setting_value || null]));
}
const INDISPONIVEL = { error: 'A mensalidade ainda não foi liberada no banco. Rode o comando no Supabase.' };

// Se a contagem falhar, conta como "tem": é melhor deixar a agência conferir do
// que esconder um serviço de um cliente.
async function servicosEmAberto(id) {
  const [r, v] = await Promise.all([
    supabase.from('bookings').select('id', { count: 'exact', head: true }).eq('operator_id', id)
      .in('status_operational', ['assigned', 'awaiting_dispatch', 'confirmed', 'en_route', 'in_progress']),
    supabase.from('pdv_movimentos').select('*').eq('operator_id', id).neq('status', 'cancelled').neq('kind', 'despesa')
      .order('created_at', { ascending: false }).limit(1000),
  ]);
  if (r.error) console.error('[mensalidade] contagem de reservas falhou:', r.error.message);
  return { reservas: r.error ? 1 : r.count || 0, vendas: (v.data || []).filter((m) => vendaEmAberto(m)).length };
}

export const operatorMensalidade = Router();

operatorMensalidade.get('/mensalidade', async (req, res, next) => {
  try {
    if (req.user.user_type !== 'operator') return res.json({ controlada: false, bloqueada: false });
    let linha;
    try { linha = await lerMensalidade(req.user.id); } catch (e) { if (semTabela(e)) return res.json({ controlada: false, bloqueada: false }); throw e; }
    const s = situacao(linha);
    if (!s.controlada) return res.json(s);
    const a = await ajustes(['whatsapp_support_number']);
    // Vencida, o que já foi assumido precisa ser concluído: quantos faltam.
    const abertos = s.bloqueada ? await servicosEmAberto(req.user.id) : null;
    res.json({ ...s, valor: s.valor ?? (Number(a.valor_padrao) || null), pix: a.pix_chave ? { chave: a.pix_chave, nome: a.pix_nome } : null, whatsapp: a.whatsapp_support_number || null, abertos });
  } catch (err) { next(err); }
});

operatorMensalidade.post('/mensalidade/ja-paguei', async (req, res, next) => {
  try {
    if (req.user.user_type !== 'operator') return res.status(403).json({ error: 'Só a agência avisa o pagamento.' });
    // Um aviso a cada 6 horas: tocar de novo não enche o celular do admin.
    const agora = new Date().toISOString(), limite = new Date(Date.now() - 6 * 3600e3).toISOString();
    const { data, error } = await supabase.from('agencia_mensalidades').update({ avisou_pagamento_em: agora })
      .eq('operator_id', req.user.id).or(`avisou_pagamento_em.is.null,avisou_pagamento_em.lt."${limite}"`).select('operator_id');
    if (error) throw error;
    if (data?.length) notifyAdmins({ title: 'Mensalidade: agência avisou que pagou', body: `${req.user.full_name} informou o pagamento. Confira e registre em Mensalidade e lojas.` });
    res.json({ ok: true, avisou_pagamento_em: agora });
  } catch (err) { next(err); }
});

export const adminMensalidades = Router();
const uuid = z.string().uuid();
const dinheiro = z.number().positive().max(99999).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Valor com mais de duas casas');
const inicioSchema = z.object({ plano: z.enum(['teste', 'mensal', 'cortesia']), dias: z.number().int().min(1).max(366).optional(), valor: dinheiro.nullable().optional() }).strict()
  .refine((d) => d.plano === 'cortesia' || d.dias, 'Informe os dias');
const pagamentoSchema = z.object({ valor: dinheiro, dias: z.number().int().min(1).max(366), forma: z.enum(['pix', 'cartao', 'dinheiro', 'outro']), observacao: z.string().trim().max(300).optional(), chave: uuid }).strict();
const prazoSchema = z.object({ dias: z.number().int().min(1).max(60) }).strict();
const ajustesSchema = z.object({ pix_chave: z.string().trim().max(140), pix_nome: z.string().trim().max(80), valor_padrao: dinheiro.nullable() }).strict();
const ler = (schema, corpo, res) => {
  const r = schema.safeParse(corpo || {});
  if (!r.success) res.status(400).json({ error: 'Confira os dados: ' + (r.error.issues[0]?.message || 'inválidos') });
  return r.success ? r.data : null;
};
const anotar = (req, id, acao, valores) => supabase.from('audit_logs').insert({ user_id: req.user.id, entity_type: 'agencia_mensalidades', entity_id: id, action_type: 'update', new_values_json: { acao, ...valores } });

adminMensalidades.param('id', (req, res, next, id) => (uuid.safeParse(id).success ? next() : res.status(400).json({ error: 'Agência inválida' })));

adminMensalidades.get('/', async (_req, res, next) => {
  try {
    const { data, error } = await supabase.from('agencia_mensalidades').select('*');
    if (semTabela(error)) return res.json({ available: false, agencias: {}, recebido_mes: 0, ajustes: {} });
    if (error) throw error;
    const mes = hojeFortaleza().slice(0, 7) + '-01T03:00:00Z'; // meia-noite em Fortaleza
    const { data: pagos, error: pErr } = await supabase.from('agencia_mensalidade_pagamentos').select('valor').gte('created_at', mes);
    if (pErr) throw pErr;
    res.json({ available: true, agencias: Object.fromEntries((data || []).map((l) => [l.operator_id, situacao(l)])),
      recebido_mes: (pagos || []).reduce((t, p) => t + Math.round(Number(p.valor) * 100), 0) / 100, ajustes: await ajustes() });
  } catch (err) { next(err); }
});

adminMensalidades.put('/ajustes', async (req, res, next) => {
  try {
    const d = ler(ajustesSchema, req.body, res); if (!d) return;
    const { error } = await supabase.from('system_settings').upsert(Object.entries(AJUSTES).map(([k, campo]) => ({ setting_key: k, setting_value: d[campo] == null ? '' : String(d[campo]), updated_by_user_id: req.user.id })), { onConflict: 'setting_key' });
    if (error) throw error;
    await anotar(req, null, 'mensalidade_ajustes', d);
    res.json(await ajustes());
  } catch (err) { next(err); }
});

adminMensalidades.get('/:id/pagamentos', async (req, res, next) => {
  try {
    const { data, error } = await supabase.from('agencia_mensalidade_pagamentos').select('id, valor, dias, forma, observacao, vence_em, created_at')
      .eq('operator_id', req.params.id).order('created_at', { ascending: false }).limit(24);
    if (error) throw error;
    res.json(data || []);
  } catch (err) { next(err); }
});

// Iniciar ou trocar o plano (teste, mensal ou cortesia sem vencimento).
adminMensalidades.put('/:id', async (req, res, next) => {
  try {
    const d = ler(inicioSchema, req.body, res); if (!d) return;
    const { data: u, error: uErr } = await supabase.from('users').select('id, operator_segment').eq('id', req.params.id).eq('user_type', 'operator').maybeSingle();
    if (uErr) throw uErr;
    if (u?.operator_segment === 'parking') return res.status(409).json({ error: 'A mensalidade é só para agências de passeio.' });
    if (!u) return res.status(404).json({ error: 'Agência não encontrada' });
    const linha = { operator_id: u.id, plano: d.plano, valor: d.valor ?? null, vence_em: d.plano === 'cortesia' ? null : somarDias(hojeFortaleza(), d.dias),
      avisou_pagamento_em: null, ultimo_aviso: null, updated_at: new Date().toISOString() };
    const { data, error } = await supabase.from('agencia_mensalidades').upsert(linha, { onConflict: 'operator_id' }).select('*').single();
    if (semTabela(error)) return res.status(503).json(INDISPONIVEL);
    if (error) throw error;
    esquecer(u.id); await anotar(req, u.id, 'mensalidade_plano', d);
    res.json(situacao(data));
  } catch (err) { next(err); }
});

adminMensalidades.post('/:id/pagamentos', async (req, res, next) => {
  try {
    const d = ler(pagamentoSchema, req.body, res); if (!d) return;
    const id = req.params.id;
    const { data: vence, error } = await supabase.rpc('registrar_mensalidade', { p_operator: id, p_valor: d.valor, p_dias: d.dias, p_forma: d.forma, p_observacao: d.observacao || null, p_admin: req.user.id, p_chave: d.chave });
    if (/mensalidade_nao_iniciada/.test(error?.message || '')) return res.status(409).json({ error: 'Inicie a mensalidade desta agência primeiro.' });
    if (error) throw error;
    esquecer(id); await anotar(req, id, 'mensalidade_pagamento', d);
    notifyUser({ userId: id, title: 'Pagamento confirmado ✅', body: `Mensalidade em dia até ${String(vence).split('-').reverse().join('/')}. Bom trabalho!`, onlyApps: ['operador'], url: '/dashboard' });
    res.json(situacao(await lerMensalidade(id)));
  } catch (err) { next(err); }
});

// Mais prazo sem pagamento. Se já venceu, conta a partir de hoje.
adminMensalidades.post('/:id/prazo', async (req, res, next) => {
  try {
    const d = ler(prazoSchema, req.body, res); if (!d) return;
    const id = req.params.id, atual = await lerMensalidade(id);
    if (!atual?.vence_em) return res.status(409).json({ error: 'Esta agência não tem vencimento.' });
    const hoje = hojeFortaleza(), vence_em = somarDias(atual.vence_em > hoje ? atual.vence_em : hoje, d.dias);
    // Só grava se ninguém mexeu no meio (dois cliques não somam duas vezes).
    const { data, error } = await supabase.from('agencia_mensalidades').update({ vence_em, ultimo_aviso: null, updated_at: new Date().toISOString() })
      .eq('operator_id', id).eq('vence_em', atual.vence_em).select('*');
    if (error) throw error;
    if (!data?.length) return res.status(409).json({ error: 'O vencimento acabou de mudar. Confira e tente de novo.' });
    esquecer(id); await anotar(req, id, 'mensalidade_prazo', { ...d, vence_em });
    res.json(situacao(data[0]));
  } catch (err) { next(err); }
});

// Parar de cobrar: some o contador; o histórico de pagamentos fica.
adminMensalidades.delete('/:id', async (req, res, next) => {
  try {
    const { error } = await supabase.from('agencia_mensalidades').delete().eq('operator_id', req.params.id);
    if (error) throw error;
    esquecer(req.params.id); await anotar(req, req.params.id, 'mensalidade_encerrada', {});
    res.json({ controlada: false, bloqueada: false });
  } catch (err) { next(err); }
});

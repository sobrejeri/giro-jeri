// Taxas da Turiva no painel do admin (montado em /api/admin/taxas, exige admin).
//   GET /taxas       padrão da casa, por tipo de serviço e por agência
//   PUT /taxas       { padrao, sinal, categorias?: { slug: % | null }, sinais?: { slug: % | null } }
//   PUT /taxas/direto { ligado }   agência com conta conectada recebe a parte dela na hora
//   PUT /taxas/:id   { pct: % | null, sinal?: % | null }   null = volta para o padrão
// Taxa própria (da agência ou do tipo) guarda sempre as duas: mudar o padrão não mexe nela.
// `pct`/`padrao` é a parte da Turiva e `sinal` é ela mais a da agência. Tudo é % do valor
// TOTAL da reserva, com qualquer valor até 100. A parte da Turiva sai do sinal.
import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { SINAL_PADRAO, textoPct } from '../lib/taxas.js';
import { fracaoDoPix, guardarTaxasDasVendas } from '../services/razaoSinal.js';
import { guardarRepassesFeitos } from '../services/repassesCooperativa.js';
import { CHAVE_SINAL, sinalLivre } from '../services/sinal.js';
import { isMarketplaceConfigured } from '../services/mercadoPago.js';
import { CHAVE_DIRETO, diretoLigado, diretoNoBanco } from '../services/recebimentoDireto.js';

const CHAVE = 'payment_split_admin_pct';
const numero = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const duasCasas = [(v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Use no máximo duas casas'];
const pct = z.number().min(0, 'A taxa não pode ser negativa').max(100, 'A taxa não pode passar de 100%').refine(...duasCasas);
const doSinal = z.number().min(1, 'O sinal precisa ser de pelo menos 1%').max(100, 'Turiva e agência somam no máximo 100%').refine(...duasCasas);
const porTipo = (v) => z.record(z.string().max(60), v.nullable()).optional();
const padraoSchema = z.object({ padrao: pct, sinal: doSinal.optional(), categorias: porTipo(pct), sinais: porTipo(doSinal) }).strict();
const agenciaSchema = z.object({ pct: pct.nullable(), sinal: doSinal.nullable().optional() }).strict();
const NAO_CABE = (turiva, sinal, onde = '') => `A parte da Turiva${onde} (${textoPct(turiva)}) não cabe no sinal de ${textoPct(sinal)}. Aumente a parte da agência.`;
const SEM_SQL = 'Para usar um sinal diferente de 15%, rode antes o comando do sinal ajustável no Supabase.';
const recusa = (status, message) => Object.assign(new Error(message), { status });

// Divisão na hora: o que está ligado, o que falta e quem já conectou a conta.
async function lerDireto() {
  const [banco, ligado, { data, error }] = await Promise.all([diretoNoBanco(), diretoLigado(),
    supabase.from('users').select('id, mp_token_expires_at').eq('user_type', 'operator').not('mp_user_id', 'is', null).not('mp_access_token', 'is', null)]);
  if (error) throw error;
  const contas = Object.fromEntries((data || []).map((u) => [u.id, !u.mp_token_expires_at || Date.parse(u.mp_token_expires_at) > Date.now() ? 'conectada' : 'vencida']));
  return { banco, aplicativo: isMarketplaceConfigured(), turiva: !!process.env.TURIVA_SINAL_REAL_RECEBEDOR_MP, ligado: banco && ligado, contas };
}
async function ler() {
  const livre = await sinalLivre(), mais = livre ? ', sinal_pct' : '';
  const [cfg, meios, ops] = await Promise.all([
    supabase.from('system_settings').select('setting_key, setting_value').in('setting_key', [CHAVE, CHAVE_SINAL, 'affiliate_commission_percent', 'gateway_fee_pct_pix']),
    supabase.from('service_modals').select(`slug, name, platform_commission_pct${mais}`).eq('is_active', true).order('sort_order', { ascending: true }),
    livre ? supabase.from('users').select('id, platform_split_pct, sinal_pct').eq('user_type', 'operator').or('platform_split_pct.not.is.null,sinal_pct.not.is.null')
      : supabase.from('users').select('id, platform_split_pct').eq('user_type', 'operator').not('platform_split_pct', 'is', null),
  ]);
  for (const r of [cfg, meios, ops]) if (r.error) throw r.error;
  const s = Object.fromEntries((cfg.data || []).map((x) => [x.setting_key, x.setting_value]));
  const de = (campo) => Object.fromEntries((ops.data || []).filter((u) => u[campo] != null).map((u) => [u.id, Number(u[campo])]));
  return {
    livre, sinal: (livre ? numero(s[CHAVE_SINAL]) : null) ?? SINAL_PADRAO, padrao: numero(s[CHAVE]), afiliado: numero(s.affiliate_commission_percent) ?? 5, pix: fracaoDoPix(s.gateway_fee_pct_pix),
    categorias: (meios.data || []).map((m) => ({ slug: m.slug, nome: m.name, pct: numero(m.platform_commission_pct), sinal: numero(m.sinal_pct) })),
    agencias: de('platform_split_pct'), sinais: de('sinal_pct'), direto: await lerDireto(),
  };
}
const validar = (schema, corpo) => {
  const r = schema.safeParse(corpo || {});
  if (!r.success) throw recusa(400, r.error.issues[0]?.message || 'Confira as taxas.');
  return r.data;
};
const anotar = (req, linha) => supabase.from('audit_logs').insert({ user_id: req.user.id, action_type: 'update', ...linha });
const rota = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (err) {
  if (err.code === 'TAXA_PENDENTE') return res.status(409).json({ error: err.message });
  if (err.status) return res.status(err.status).json({ error: err.message });
  next(err);
} };
const certo = async (consulta) => { const { data, error } = await consulta; if (error) throw error; return data; };

export const adminTaxas = Router();

adminTaxas.get('/', rota(async (_req, res) => { res.json(await ler()); }));

adminTaxas.put('/', rota(async (req, res) => {
  const d = validar(padraoSchema, req.body), antes = await ler();
  const slugs = [...new Set([...Object.keys(d.categorias || {}), ...Object.keys(d.sinais || {})])];
  if (slugs.some((slug) => !antes.categorias.some((c) => c.slug === slug))) throw recusa(400, 'Tipo de serviço não encontrado. Atualize a tela.');
  const sinal = d.sinal ?? antes.sinal, de = (mapa, c, campo) => (mapa && c.slug in mapa ? mapa[c.slug] : c[campo]);
  if (!antes.livre && (sinal !== SINAL_PADRAO || Object.values(d.sinais || {}).some((v) => v != null && v !== SINAL_PADRAO))) throw recusa(503, SEM_SQL);
  if (d.padrao > sinal) throw recusa(400, NAO_CABE(d.padrao, sinal));
  const tipos = antes.categorias.map((c) => { const novo = { pct: de(d.categorias, c, 'pct'), sinal: de(d.sinais, c, 'sinal') }; return { ...c, novo: antes.livre && novo.pct != null && novo.sinal == null ? { ...novo, sinal } : novo }; });
  for (const c of tipos) { const t = c.novo.pct ?? d.padrao, s = c.novo.sinal ?? sinal; if (t > s) throw recusa(400, NAO_CABE(t, s, ` em ${c.nome}`)); }
  await guardarTaxasDasVendas();
  if (sinal !== antes.sinal) await guardarRepassesFeitos();
  const agora = [[CHAVE, d.padrao], ...(antes.livre && d.sinal != null ? [[CHAVE_SINAL, sinal]] : [])];
  await certo(supabase.from('system_settings').upsert(agora.map(([setting_key, v]) => ({ setting_key, setting_value: String(v), updated_by_user_id: req.user.id })), { onConflict: 'setting_key' }));
  for (const c of tipos) {
    const linha = { ...(c.novo.pct !== c.pct ? { platform_commission_pct: c.novo.pct } : {}), ...(antes.livre && c.novo.sinal !== c.sinal ? { sinal_pct: c.novo.sinal } : {}) };
    if (Object.keys(linha).length) await certo(supabase.from('service_modals').update(linha).eq('slug', c.slug));
  }
  await anotar(req, { entity_type: 'system_settings', entity_id: null, old_values_json: { padrao: antes.padrao, sinal: antes.sinal, categorias: antes.categorias }, new_values_json: { acao: 'taxa_padrao', ...d } });
  res.json(await ler());
}));

adminTaxas.put('/direto', rota(async (req, res) => {
  const { ligado } = validar(z.object({ ligado: z.boolean() }).strict(), req.body), d = await lerDireto();
  if (ligado && !d.banco) throw recusa(503, 'Para dividir na hora, rode antes o comando do recebimento direto no Supabase.');
  if (ligado && !d.aplicativo) throw recusa(503, 'Falta configurar o aplicativo do Mercado Pago no Render: MP_CLIENT_ID e MP_CLIENT_SECRET.');
  await certo(supabase.from('system_settings').upsert([{ setting_key: CHAVE_DIRETO, setting_value: String(ligado), updated_by_user_id: req.user.id }], { onConflict: 'setting_key' }));
  await anotar(req, { entity_type: 'system_settings', entity_id: null, old_values_json: { ligado: d.ligado }, new_values_json: { acao: 'sinal_recebimento_direto', ligado } });
  res.json(await ler());
}));

adminTaxas.put('/:id', rota(async (req, res) => {
  if (!z.string().uuid().safeParse(req.params.id).success) throw recusa(400, 'Agência inválida');
  const d = validar(agenciaSchema, req.body), t = await ler();
  if (!t.livre && d.sinal != null && d.sinal !== SINAL_PADRAO) throw recusa(503, SEM_SQL);
  const sinal = d.pct == null && d.sinal === undefined ? null : d.sinal ?? (d.pct == null ? null : t.sinais[req.params.id] ?? t.sinal);
  if (d.pct != null && d.pct > (sinal ?? t.sinal)) throw recusa(400, NAO_CABE(d.pct, sinal ?? t.sinal));
  const u = await certo(supabase.from('users').select(`id, platform_split_pct${t.livre ? ', sinal_pct' : ''}`).eq('id', req.params.id).eq('user_type', 'operator').maybeSingle());
  if (!u) throw recusa(404, 'Agência não encontrada');
  await guardarTaxasDasVendas({ operadorId: u.id });
  if (t.livre && sinal !== numero(u.sinal_pct)) await guardarRepassesFeitos(u.id);
  await certo(supabase.from('users').update({ platform_split_pct: d.pct, ...(t.livre ? { sinal_pct: sinal } : {}), updated_at: new Date().toISOString() }).eq('id', u.id));
  await anotar(req, { entity_type: 'users', entity_id: u.id, old_values_json: { platform_split_pct: numero(u.platform_split_pct), sinal_pct: numero(u.sinal_pct) }, new_values_json: { acao: 'taxa_agencia', platform_split_pct: d.pct, sinal_pct: sinal } });
  res.json(await ler());
}));

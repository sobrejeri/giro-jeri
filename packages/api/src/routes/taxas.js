// Taxas da Turiva no painel do admin (montado em /api/admin/taxas, exige admin).
//   GET /taxas       padrão da casa, por tipo de serviço e por agência
//   PUT /taxas       { padrao, categorias?: { slug: % | null } }
//   PUT /taxas/:id   { pct: % | null }   null = volta para o padrão
// Toda taxa é % do valor TOTAL da reserva e sai do sinal, então não passa dele.
import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { SINAL_PADRAO, textoPct } from '../lib/taxas.js';
import { fracaoDoPix, guardarTaxasDasVendas } from '../services/razaoSinal.js';

const CHAVE = 'payment_split_admin_pct';
const numero = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const pct = z.number().min(0, 'A taxa não pode ser negativa').max(SINAL_PADRAO, `A taxa sai do sinal de ${textoPct(SINAL_PADRAO)}, então não pode passar disso`)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Use no máximo duas casas');
const padraoSchema = z.object({ padrao: pct, categorias: z.record(z.string().max(60), pct.nullable()).optional() }).strict();
const agenciaSchema = z.object({ pct: pct.nullable() }).strict();

async function ler() {
  const [cfg, meios, ops] = await Promise.all([
    supabase.from('system_settings').select('setting_key, setting_value').in('setting_key', [CHAVE, 'affiliate_commission_percent', 'gateway_fee_pct_pix']),
    supabase.from('service_modals').select('slug, name, platform_commission_pct').eq('is_active', true).order('sort_order', { ascending: true }),
    supabase.from('users').select('id, platform_split_pct').eq('user_type', 'operator').not('platform_split_pct', 'is', null),
  ]);
  for (const r of [cfg, meios, ops]) if (r.error) throw r.error;
  const s = Object.fromEntries((cfg.data || []).map((x) => [x.setting_key, x.setting_value]));
  return {
    sinal: SINAL_PADRAO, padrao: numero(s[CHAVE]), afiliado: numero(s.affiliate_commission_percent) ?? 5, pix: fracaoDoPix(s.gateway_fee_pct_pix),
    categorias: (meios.data || []).map((m) => ({ slug: m.slug, nome: m.name, pct: numero(m.platform_commission_pct) })),
    agencias: Object.fromEntries((ops.data || []).map((u) => [u.id, Number(u.platform_split_pct)])),
  };
}
const validar = (schema, corpo, res) => {
  const r = schema.safeParse(corpo || {});
  if (!r.success) res.status(400).json({ error: r.error.issues[0]?.message || 'Confira as taxas.' });
  return r.success ? r.data : null;
};
const anotar = (req, linha) => supabase.from('audit_logs').insert({ user_id: req.user.id, action_type: 'update', ...linha });

export const adminTaxas = Router();

adminTaxas.get('/', async (_req, res, next) => {
  try { res.json(await ler()); } catch (err) {
    if (err.code === 'TAXA_PENDENTE') return res.status(409).json({ error: err.message });
    next(err);
  }
});

adminTaxas.put('/', async (req, res, next) => {
  try {
    const d = validar(padraoSchema, req.body, res); if (!d) return;
    const antes = await ler(), novas = Object.entries(d.categorias || {});
    if (novas.some(([slug]) => !antes.categorias.some((c) => c.slug === slug))) return res.status(400).json({ error: 'Tipo de serviço não encontrado. Atualize a tela.' });
    await guardarTaxasDasVendas();
    const { error } = await supabase.from('system_settings').upsert({ setting_key: CHAVE, setting_value: String(d.padrao), updated_by_user_id: req.user.id }, { onConflict: 'setting_key' });
    if (error) throw error;
    for (const [slug, valor] of novas) {
      if (antes.categorias.find((c) => c.slug === slug).pct === valor) continue;
      const { error: e } = await supabase.from('service_modals').update({ platform_commission_pct: valor }).eq('slug', slug);
      if (e) throw e;
    }
    await anotar(req, { entity_type: 'system_settings', entity_id: null, old_values_json: { padrao: antes.padrao, categorias: antes.categorias }, new_values_json: { acao: 'taxa_padrao', ...d } });
    res.json(await ler());
  } catch (err) {
    if (err.code === 'TAXA_PENDENTE') return res.status(409).json({ error: err.message });
    next(err);
  }
});

adminTaxas.put('/:id', async (req, res, next) => {
  try {
    if (!z.string().uuid().safeParse(req.params.id).success) return res.status(400).json({ error: 'Agência inválida' });
    const d = validar(agenciaSchema, req.body, res); if (!d) return;
    const { data: u, error } = await supabase.from('users').select('id, platform_split_pct').eq('id', req.params.id).eq('user_type', 'operator').maybeSingle();
    if (error) throw error;
    if (!u) return res.status(404).json({ error: 'Agência não encontrada' });
    await guardarTaxasDasVendas({ operadorId: u.id });
    const { error: e } = await supabase.from('users').update({ platform_split_pct: d.pct, updated_at: new Date().toISOString() }).eq('id', u.id);
    if (e) throw e;
    await anotar(req, { entity_type: 'users', entity_id: u.id, old_values_json: { platform_split_pct: numero(u.platform_split_pct) }, new_values_json: { acao: 'taxa_agencia', platform_split_pct: d.pct } });
    res.json(await ler());
  } catch (err) {
    if (err.code === 'TAXA_PENDENTE') return res.status(409).json({ error: err.message });
    next(err);
  }
});

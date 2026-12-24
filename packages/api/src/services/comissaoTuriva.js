// Quanto a Turiva cobra de comissão, para mostrar nos planos com o número de
// verdade. Mesma ordem usada na conta das reservas (`pctDaPlataforma`): acordo com
// a agência, regra da categoria (terra, água, ar) e, por fim, o padrão da casa.
// Sem `operatorId` (cadastro público) nunca aparece o acordo de uma agência.
import { supabase } from '../supabase.js';

const numero = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** @returns {Promise<{min:number, max:number, categorias:{nome:string,pct:number}[]}|null>} null = não sabemos: a tela não inventa. */
export async function comissaoDaTuriva(operatorId = null, db = supabase) {
  try {
    if (operatorId) {
      const { data, error } = await db.from('users').select('platform_split_pct').eq('id', operatorId).maybeSingle();
      if (error) throw error;
      const proprio = numero(data?.platform_split_pct);
      if (proprio != null) return { min: proprio, max: proprio, categorias: [] };
    }
    const [cfg, meios] = await Promise.all([
      db.from('system_settings').select('setting_value').eq('setting_key', 'payment_split_admin_pct').maybeSingle(),
      db.from('service_modals').select('name, platform_commission_pct').eq('is_active', true).order('sort_order', { ascending: true }),
    ]);
    if (cfg.error || meios.error) throw cfg.error || meios.error;
    const geral = numero(cfg.data?.setting_value);
    const categorias = (meios.data || []).map((m) => ({ nome: m.name, pct: numero(m.platform_commission_pct) ?? geral }));
    const pcts = categorias.length ? categorias.map((c) => c.pct) : [geral];
    if (pcts.includes(null)) return null;
    const min = Math.min(...pcts), max = Math.max(...pcts);
    return { min, max, categorias: min === max ? [] : categorias };
  } catch (err) {
    console.error('[comissão] percentual indisponível:', err?.message);
    return null;
  }
}

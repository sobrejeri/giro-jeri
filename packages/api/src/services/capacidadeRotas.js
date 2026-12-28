// Quantas pessoas cabem no maior veículo de cada rota ("Até 7 por veículo").
// Segue a lista de veículos que o cliente vê ao reservar (/routes/:id/vehicles):
// os que têm preço na rota; sem nenhum, a frota da Turiva do mesmo meio.
import { supabase } from '../supabase.js';

/** `meios`: categoria → terrestre, aéreo ou aquático. `fora`: veículos que a loja
    aberta não usa. @returns {Map<string, number>} */
export function maiorCapacidade(rotas, { veiculos, regras, meios = new Map(), fora = [] }) {
  const porId = new Map((veiculos || []).map((v) => [v.id, v])), desligados = new Set(fora), maior = new Map();
  for (const r of rotas || []) {
    const meio = meios.get(r.transfer_id) || null, doMeio = (v) => v && (!meio || !v.modal || v.modal === meio);
    let lista = (regras || []).filter((p) => p.service_id === r.id && Number(p.base_price) > 0).map((p) => porId.get(p.vehicle_id)).filter(doMeio);
    if (!lista.length && !r.owner_operator_id) {
      lista = (veiculos || []).filter((v) => !v.owner_operator_id && doMeio(v) && (meio === 'aereo' || !v.requires_opt_in));
    }
    const lugares = Math.max(0, ...lista.filter((v) => !desligados.has(v.id)).map((v) => Number(v.seat_capacity) || 0));
    if (lugares) maior.set(r.id, lugares);
  }
  return maior;
}

/** Falhou a leitura: a rota sai sem o número, nunca com um inventado. */
export async function capacidadeDasRotas(rotas, { fora = [], db = supabase } = {}) {
  if (!rotas?.length) return new Map();
  const [veiculos, regras, categorias] = await Promise.all([
    db.from('vehicles').select('*').eq('is_active', true).eq('is_transfer_allowed', true),
    db.from('vehicle_pricing_rules').select('service_id, vehicle_id, base_price').eq('is_active', true).eq('service_type', 'transfer').in('service_id', rotas.map((r) => r.id)),
    db.from('transfers').select('id, modal').in('id', [...new Set(rotas.map((r) => r.transfer_id))]),
  ]);
  const error = veiculos.error || regras.error || categorias.error;
  if (error) { console.warn('[transfers] capacidade das rotas:', error.message); return new Map(); }
  return maiorCapacidade(rotas, { veiculos: (veiculos.data || []).filter((v) => v.is_transport !== false), regras: regras.data,
    meios: new Map((categorias.data || []).map((c) => [c.id, c.modal])), fora });
}

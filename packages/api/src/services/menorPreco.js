// Preço "a partir de": o menor valor entre os veículos que o cliente pode mesmo
// escolher em cada serviço. Uma regra só, usada na lista de passeios, na de
// translados e nos anúncios.
//
// Fica de fora o serviço opcional (guia, fotógrafo): ele custa menos que o
// veículo e virava o preço do passeio inteiro. Fica de fora também o veículo
// desligado ou que ainda espera aprovação.
import { supabase } from '../supabase.js';

const PERMITIDO = { tour: 'is_tour_allowed', transfer: 'is_transfer_allowed' };

/** @returns {Promise<Map<string, number>>} id do serviço → menor preço */
export async function menoresPrecos(tipo, ids, db = supabase) {
  const minimo = new Map();
  if (!ids?.length) return minimo;
  const buscar = (transporte) => {
    const q = db.from('vehicle_pricing_rules')
      .select(`service_id, base_price, vehicles!inner ( is_active, ${PERMITIDO[tipo]}${transporte ? ', is_transport' : ''} )`)
      .eq('service_type', tipo).eq('is_active', true)
      .eq('vehicles.is_active', true).eq(`vehicles.${PERMITIDO[tipo]}`, true)
      .in('service_id', ids);
    return transporte ? q.eq('vehicles.is_transport', true) : q;
  };
  let { data, error } = await buscar(true);
  if (error?.code === '42703') ({ data, error } = await buscar(false));   // is_transport (089) pendente
  if (error) throw error;
  for (const r of data || []) {
    const v = Number(r.base_price);
    if (v > 0 && !(minimo.get(r.service_id) <= v)) minimo.set(r.service_id, v);
  }
  return minimo;
}

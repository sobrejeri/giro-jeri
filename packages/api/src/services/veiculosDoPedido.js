// O pedido vai para quem tem o veículo escolhido, então a agência vê qual é antes de aceitar.
import { supabase } from '../supabase.js';

/** Junta a cada reserva `veiculos_pedidos` ("1× Buggy + 1× Guia"). Falha de leitura não esconde o pedido. */
export async function comVeiculosPedidos(reservas, db = supabase) {
  const ids = [...new Set((reservas || []).map((b) => b.id).filter(Boolean))], por = new Map();
  try {
    for (let i = 0; i < ids.length; i += 150) {
      const { data, error } = await db.from('booking_vehicles').select('booking_id, vehicle_name_snapshot, quantity').in('booking_id', ids.slice(i, i + 150));
      if (error) throw error;
      for (const v of data || []) por.set(v.booking_id, [...(por.get(v.booking_id) || []), `${v.quantity || 1}× ${v.vehicle_name_snapshot}`]);
    }
  } catch (e) { console.error('[pedidos] veículos escolhidos:', e?.message); return reservas; }
  return reservas.map((b) => (por.has(b.id) ? { ...b, veiculos_pedidos: por.get(b.id).join(' + ') } : b));
}

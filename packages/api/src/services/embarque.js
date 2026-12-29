// Leitura do local de embarque. Falha ou coluna ausente nunca impede a venda:
// segue como passeio sem local definido.
import { supabase } from '../supabase.js';
import { COLUNAS_EMBARQUE, embarqueDe } from '../lib/embarque.js';

/** Map id do passeio → { nome, lat, lon, orientacao }. Só entra quem tem local definido. */
export async function embarquesDosPasseios(ids, db = supabase) {
  const lista = [...new Set((ids || []).filter(Boolean))], mapa = new Map();
  try {
    for (let i = 0; i < lista.length; i += 100) {
      const ler = (campos) => db.from('tours').select(campos).in('id', lista.slice(i, i + 100));
      let { data, error } = await ler(`id, ${COLUNAS_EMBARQUE}, meeting_instructions`);
      if (error) ({ data, error } = await ler(`id, ${COLUNAS_EMBARQUE}`));
      if (error) throw error;
      for (const t of data || []) { const e = embarqueDe(t); if (e) mapa.set(t.id, e); }
    }
  } catch (e) { console.warn('[embarque] leitura falhou:', e.message); }
  return mapa;
}
export const embarqueDoPasseio = async (id, db = supabase) => (id ? (await embarquesDosPasseios([id], db)).get(id) || null : null);

/** Local definido da reserva, se é nele que ela embarca. Cotação aceita guarda o passeio no pedido. */
export async function embarqueDaReserva(b, db = supabase) {
  if (b?.service_type !== 'tour' || !b.service_id) return null;
  let e = await embarqueDoPasseio(b.service_id, db);
  if (!e) {
    try {
      const { data } = await db.from('tour_quotes').select('tour_id').eq('id', b.service_id).maybeSingle();
      e = await embarqueDoPasseio(data?.tour_id, db);
    } catch { /* não veio de cotação */ }
  }
  return e && [b.pickup_place_name, b.origin_text].includes(e.nome) ? e : null;
}

// A tela da agência só mostra o campo com as colunas no banco (migração 124).
let pronto = false;
export async function embarquePronto(db = supabase) {
  if (!pronto) pronto = !(await db.from('tours').select(COLUNAS_EMBARQUE).limit(1)).error;
  return pronto;
}

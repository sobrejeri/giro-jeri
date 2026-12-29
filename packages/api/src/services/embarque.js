// Leitura do local de embarque. Falha ou coluna ausente nunca impede a venda:
// segue como passeio sem local definido.
import { supabase } from '../supabase.js';
import { COLUNAS_EMBARQUE, COLUNA_OUTROS, embarquesDe, escolherEmbarque } from '../lib/embarque.js';

const CAMPOS = [`${COLUNAS_EMBARQUE}, meeting_instructions, ${COLUNA_OUTROS}`, `${COLUNAS_EMBARQUE}, meeting_instructions`, COLUNAS_EMBARQUE];

/** Map id do passeio → locais [{ nome, lat, lon, orientacao }]. Só entra quem tem local definido. */
export async function embarquesDosPasseios(ids, db = supabase) {
  const lista = [...new Set((ids || []).filter(Boolean))], mapa = new Map();
  try {
    for (let i = 0; i < lista.length; i += 100) {
      let data, error;
      for (const campos of CAMPOS) {
        ({ data, error } = await db.from('tours').select(`id, ${campos}`).in('id', lista.slice(i, i + 100)));
        if (!error) break;
      }
      if (error) throw error;
      for (const t of data || []) { const locais = embarquesDe(t); if (locais.length) mapa.set(t.id, locais); }
    }
  } catch (e) { console.warn('[embarque] leitura falhou:', e.message); }
  return mapa;
}
export const embarquesDoPasseio = async (id, db = supabase) => (id ? (await embarquesDosPasseios([id], db)).get(id) || [] : []);

/**
 * O local em que o pedido embarca. null = passeio sem local definido (vale o do cliente).
 * Com vários e sem escolha reconhecida, recusa: escolher pelo cliente mandaria ele ao lugar errado.
 */
export function embarqueDoPedido(locais, pedido, nome) {
  if (!locais?.length) return null;
  const escolhido = escolherEmbarque(locais, pedido?.pickup_place_name, pedido?.origin_text, pedido?.origin_place_name);
  if (escolhido) return escolhido;
  throw Object.assign(new Error(`Escolha o local de embarque${nome ? ` de "${nome}"` : ''} para continuar.`), { status: 422, code: 'EMBARQUE_ESCOLHER' });
}

/** Local definido da reserva, se é nele que ela embarca. Cotação aceita guarda o passeio no pedido. */
export async function embarqueDaReserva(b, db = supabase) {
  if (b?.service_type !== 'tour' || !b.service_id) return null;
  let locais = await embarquesDoPasseio(b.service_id, db);
  if (!locais.length) {
    try {
      const { data } = await db.from('tour_quotes').select('tour_id').eq('id', b.service_id).maybeSingle();
      locais = await embarquesDoPasseio(data?.tour_id, db);
    } catch { /* não veio de cotação */ }
  }
  return locais.find((e) => [b.pickup_place_name, b.origin_text].includes(e.nome)) || null;
}

// A tela só mostra o campo com as colunas no banco (migração 124 e a dos vários locais).
const pronto = {};
async function temColunas(colunas, db) {
  if (!pronto[colunas]) pronto[colunas] = !(await db.from('tours').select(colunas).limit(1)).error;
  return pronto[colunas];
}
export const embarquePronto = (db = supabase) => temColunas(COLUNAS_EMBARQUE, db);
export const variosEmbarquesProntos = (db = supabase) => temColunas(`${COLUNAS_EMBARQUE}, ${COLUNA_OUTROS}`, db);

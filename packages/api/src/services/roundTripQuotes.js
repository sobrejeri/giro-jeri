const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HOUR = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const validDate = value => {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const dt = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+dt) && dt.toISOString().slice(0, 10) === value;
};
const validHour = h => typeof h === 'string' && HOUR.test(h);
export function readRoundTripQuote(input) {
  const keys = ['volta_data', 'volta_hora', 'chave_grupo'];
  if (!keys.some(k => Object.hasOwn(input, k))) return null;
  const { volta_data, volta_hora, chave_grupo, service_date, service_time, route_id } = input;
  if (!validDate(service_date) || !validHour(service_time) || !validDate(volta_data) || !validHour(volta_hora)
    || typeof chave_grupo !== 'string' || !UUID.test(chave_grupo) || !route_id) {
    return { error: 'Informe a rota da vitrine, data e hora válidas dos dois trechos e a referência do pedido.' };
  }
  if (volta_data + volta_hora <= service_date + service_time) {
    return { error: 'A volta precisa ser depois da ida.' };
  }
  return { volta_data, volta_hora, chave_grupo };
}

export function roundTripQuoteResult(result) {
  const row = Array.isArray(result) ? result.length === 1 && result[0] : result;
  const states = ['pending_quote', 'quoted', 'accepted', 'paid', 'expired', 'rejected', 'cancelled'];
  const project = direction => {
    const leg = row?.trechos?.find?.(t => t?.direcao === direction);
    if (!leg || typeof leg.cotacao_id !== 'string' || !UUID.test(leg.cotacao_id)
      || !states.includes(leg.estado)) throw new Error('Trecho de cotação inválido');
    return { id: leg.cotacao_id, estado: leg.estado, status: leg.estado };
  };
  if (row?.estado !== 'agrupado' || typeof row.novo !== 'boolean'
    || typeof row.grupo_id !== 'string' || !UUID.test(row.grupo_id)
    || !Array.isArray(row.trechos) || row.trechos.length !== 2) {
    throw new Error('Resposta da criação do grupo inválida');
  }
  const ida = project('ida'), volta = project('volta');
  if (ida.id === volta.id) throw new Error('Os trechos precisam ser distintos');
  return { group_id:row.grupo_id, ida, volta, ida_id:ida.id, volta_id:volta.id,
    ida_status:ida.status, volta_status:volta.status, novo:row.novo };
}

export async function tryGroupedQuoteNotification(group, payload, send, onError) {
  if (group?.novo !== true) return;
  try { await send(payload); }
  catch { onError?.(); }
}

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


export function groupedQuotePriceInput(body) {
  const { ida_centavos: ida, volta_centavos: volta, entrega_whatsapp_manual: manual = false,
    taxa_bps: bps = null, envio_confirmado, quote_notes: notes = null } = body || {};
  if (![ida,volta].every(v=>Number.isSafeInteger(v)&&v>=1&&v<=999999999) ||
    typeof manual !== 'boolean' || (notes !== null && (typeof notes !== 'string' || notes.length > 2000)) ||
    (manual && envio_confirmado !== true) || (!manual && bps !== null) ||
    (bps !== null && (!Number.isInteger(bps) || bps<0 || bps>10000 ||
      (bps>0&&bps<10000&&[ida,volta].some(v=>Math.floor((v*bps+5000)/10000)<=0||Math.floor((v*bps+5000)/10000)>=v))))) return null;
  return { ida, volta, manual, bps, notes };
}

export function groupedQuoteReadyMessage(legs, prices, groupId) {
  const limpar = s => String(s||'').replace(/\b(?:https?:\/\/|www\.)\S+/gi,'[link removido]').replace(/[\p{Cc}\p{Cf}]/gu,' ').trim().slice(0,150);
  const brl = n => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n/100);
  const linhas = ['ida','volta'].map(direction=>{
    const q=legs.find(x=>x.direction===direction);
    if(!q || !Number.isSafeInteger(prices[direction]) || !validDate(q.service_date) || !validHour(String(q.service_time).slice(0,5))) return null;
    return (direction==='ida'?'Ida':'Volta')+': '+limpar(q.origin_place_name)+' → '+limpar(q.destination_place_name)+
      ', '+q.service_date.split('-').reverse().join('/')+' às '+q.service_time.slice(0,5)+' · '+brl(prices[direction]);
  });
  if(linhas.some(x=>!x)) return '';
  return ['Sua cotação de ida e volta está pronta! 💸', ...linhas, legs[0]?.people_count ? 'Passageiros: '+Number(legs[0].people_count) : '', 'Total dos dois serviços: '+brl(prices.ida+prices.volta),
    prices.notes ? 'Observações: '+limpar(prices.notes) : '', 'Confira os dois trechos no app. O aceite e o pagamento continuam por trecho.', 'Referência: '+limpar(groupId)].filter(Boolean).join('\n');
}

// O contato de pedidos do site oficial só é liberado à agência responsável
// depois do pagamento confirmado no servidor. Aceite e booking_id não bastam.
const TABELAS = new Set(['tour_quotes', 'transfer_quotes']);
const blocos = (ids) => {
  const out = [];
  for (let i = 0; i < ids.length; i += 100) out.push(ids.slice(i, i + 100));
  return out;
};
export const CONTATO_NA_PROPOSTA = 'Não inclua telefone, WhatsApp, e-mail ou links na proposta. A Turiva envia a cotação e o link de pagamento.';
export function ocultarContatoTexto(value) {
  if (typeof value !== 'string') return value;
  return value
    .replace(/\b(?:https?:\/\/|www\.|wa\.me\/|api\.whatsapp\.com\/|t\.me\/)\S+/gi, '[contato protegido]')
    .replace(/[\p{L}\d._%+-]+@[\p{L}\d.-]+\.[\p{L}]{2,}/gu, '[contato protegido]')
    .replace(/(^|[^\d])(?:\+?55[ .-]*)?(?:\(\d{2}\)|\d{2})[ .-]*\d{4,5}[ .-]*\d{4}(?!\d)/g, '$1[contato protegido]');
}
export const temContatoNaProposta = (txt) => typeof txt === 'string' && ocultarContatoTexto(txt) !== txt;

// A loja própria mantém sua regra de atendimento até decisão comercial.
export const contatoDiretoLoja = (q) => q?.da_loja === true;
export async function contatosLiberados(db, tabela, linhas, usuario) {
  const permitidos = new Set((linhas || []).filter(contatoDiretoLoja).map(q => q.id));
  if (!TABELAS.has(tabela) || !usuario?.id) return permitidos;
  const aceitas = [...new Set((linhas || []).filter(q => q.status === 'accepted' && !permitidos.has(q.id)).map(q => q.id).filter(Boolean))];
  if (!aceitas.length) return permitidos;
  try {
    const vinculos = [];
    for (const ids of blocos(aceitas)) {
      const { data, error } = await db.from(tabela).select('id,booking_id,user_id,status').in('id', ids);
      if (error) throw error;
      vinculos.push(...(data || []).filter(q => q.status === 'accepted' && q.booking_id));
    }
    const reservas = new Map();
    for (const ids of blocos([...new Set(vinculos.map(q => q.booking_id))])) {
      const { data, error } = await db.from('bookings').select('id,user_id,operator_id,status_commercial').in('id', ids);
      if (error) throw error;
      for (const b of data || []) reservas.set(b.id, b);
    }
    for (const q of vinculos) {
      const b = reservas.get(q.booking_id);
      if (b?.status_commercial === 'paid' && b.user_id === q.user_id &&
          (usuario.user_type === 'admin' || b.operator_id === usuario.id)) permitidos.add(q.id);
    }
  } catch {
    // Falha de leitura jamais libera o contato. A fila continua operando.
    console.warn('[cotacao] contato protegido: pagamento não pôde ser conferido');
  }
  return permitidos;
}
export function protegerContato(q, usuario, liberados) {
  if (liberados.has(q.id)) return { ...q, customer_locked: false };
  const { client_phone, client_name, client_email, user_name, users, customer, ...resto } = q;
  const admin = usuario?.user_type === 'admin';
  // Observações e endereços continuam disponíveis, exceto contatos explícitos.
  if (!admin) {
    for (const k of ['special_notes','client_notes','quote_notes','origin_place_name','destination_place_name','origin_description','destination_description','origin_address_text','destination_address_text']) {
      if (typeof resto[k] === 'string') resto[k] = ocultarContatoTexto(resto[k]);
    }
    if (Array.isArray(resto.stops)) resto.stops = resto.stops.map(s => ({ ...s, name: ocultarContatoTexto(s.name) }));
  }
  return { ...resto, ...(admin ? { client_name } : {}), customer_locked: true };
}
export async function protegerCotacoes(db, tabela, linhas, usuario) {
  const liberados = await contatosLiberados(db, tabela, linhas, usuario);
  return (linhas || []).map(q => protegerContato(q, usuario, liberados));
}

// A reserva nasce antes do Pix. A rota de detalhes não pode contornar o corte
// aplicado na fila de cotações, inclusive para links abertos pelo cliente.
export function protegerPartesReserva(booking, usuario, lojaDireta = false) {
  if (booking?.status_commercial === 'paid' || lojaDireta || ['admin','finance'].includes(usuario?.user_type)) return booking;
  const out = { ...booking };
  if (['operator','agency'].includes(usuario?.user_type) && booking.user_id !== usuario.id) {
    out.users = null;
    out.customer_locked = true;
    // Resposta bruta do gateway pode conter e-mail, nome e outros dados do
    // pagador. O operador vê só os dados financeiros necessários.
    if (Array.isArray(out.payments)) out.payments = out.payments.map(({raw_response_json, card_holder_name, receipt_url, gateway_checkout_url, ...seguro}) => seguro);
    for (const k of ['special_notes','origin_text','destination_text','pickup_place_name','destination_place_name']) {
      if (typeof out[k] === 'string') out[k] = ocultarContatoTexto(out[k]);
    }
  }
  if (usuario?.user_type === 'tourist' && booking.operator_id !== usuario.id) {
    out.operator = null;
  }
  return out;
}

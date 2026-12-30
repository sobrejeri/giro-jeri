// Serviço criado por uma agência e vendido no site oficial, ou serviço da Turiva em que
// ela tem o menor valor (precoDeMercado.js): ela tem 15 minutos para aceitar sozinha. Sem resposta, as outras agências veem o pedido, pelo
// mesmo preço. Empate de menor valor: as empatadas recebem juntas, nesses 15 minutos, e
// quem aceitar primeiro atende. Se o cliente escolheu veículo ou opcional DELA, o pedido nasce no
// nome dela e nunca abre (ver payments.js).
import { supabase } from '../supabase.js';
import { primeirasDaFila } from './precoDeMercado.js';

export const PRIORIDADE_MIN = 15;
// A janela antiga (45 s, operador preferido do cliente) avisa todos na hora;
// só a longa precisa de um segundo aviso.
const LONGA = 5 * 60_000;
const semColuna = (e) => e?.code === '42703';

/** `donos`: uma agência ou a lista de quem empatou (aí a reserva não guarda nenhuma). */
export const prioridadeDoDono = (donos, agora = Date.now()) => ({
  preferred_operator_id: [donos].flat().length === 1 ? [donos].flat()[0] : null, priority_until: new Date(agora + PRIORIDADE_MIN * 60_000).toISOString(),
});

/** Prioridade de 15 min (quem criou ou quem tem o menor valor), e não a de 45 s. */
export const prioridadeLonga = (b) => !!b?.priority_until && new Date(b.priority_until) - new Date(b.created_at) >= LONGA;

// Quem está no empate de cada pedido. Fica na memória do servidor; se ele reiniciar dentro
// dos 15 minutos, vale a mesma conta com os preços de agora. Sem ninguém, está aberto.
const empates = new Map();
export function lembrarEmpate(ids, agencias) {
  if (empates.size > 1000) empates.clear();
  for (const id of ids) empates.set(id, agencias);
}
/** Map(reserva → [agência]), só das que nasceram empatadas e ainda guardam o prazo. */
export async function empatadas(reservas, db = supabase) {
  const lista = (reservas || []).filter((b) => !b.preferred_operator_id && prioridadeLonga(b)), faltam = lista.filter((b) => !empates.has(b.id));
  try {
    const { data, error } = faltam.length ? await db.from('booking_vehicles').select('booking_id, vehicle_id').in('booking_id', faltam.map((b) => b.id)) : {};
    if (error) throw error;
    await Promise.all(faltam.map(async (b) => lembrarEmpate([b.id], await primeirasDaFila({ ...b, service_date_iso: b.service_date, vehicles: (data || []).filter((v) => v.booking_id === b.id) }, b.region_id, db))));
  } catch (e) { console.error('[prioridade] quem está no empate:', e?.message); }
  return new Map(lista.map((b) => [b.id, empates.get(b.id) || []]));
}
/** Os únicos que podem aceitar agora: Map(reserva → [agência]). As abertas não entram. */
export async function soPara(reservas, db = supabase, agora = Date.now()) {
  const noPrazo = (reservas || []).filter((b) => b.priority_until && new Date(b.priority_until).getTime() > agora), mapa = await empatadas(noPrazo, db);
  for (const b of noPrazo) if (b.preferred_operator_id) mapa.set(b.id, [b.preferred_operator_id]); else if (!mapa.get(b.id)?.length) mapa.delete(b.id);
  return mapa;
}

// Para quem a reserva vai ao nascer.
//   parceiro   loja da agência (`aceite`: ela ainda confirma) ou link de venda
//   dono       serviço criado por uma agência, comprado no site oficial. Com
//              veículo ou opcional dela (`exclusivo`), só ela atende.
//   nenhum     fila de todos
const PARA_ACEITAR = { status_commercial: 'awaiting_acceptance', status_operational: 'new' };
const PARA_PAGAR = { status_commercial: 'awaiting_payment', status_operational: 'assigned' };
export function destinoDaReserva({ parceiro, aceite, dono, exclusivo, pernas }) {
  if (parceiro) return { operator_id: parceiro.id, ...(aceite ? PARA_ACEITAR : PARA_PAGAR) };
  if (dono && exclusivo) return { operator_id: dono, ...(pernas ? PARA_PAGAR : PARA_ACEITAR) };
  return PARA_ACEITAR;
}

// Quais destas reservas são de serviços que este operador criou. Set(service_id).
const TABELAS = [['tour', 'tours'], ['transfer', 'transfer_routes']];
export async function servicosDoOperador(operatorId, reservas, db = supabase) {
  const meus = new Set();
  for (const [tipo, tabela] of TABELAS) {
    const ids = [...new Set((reservas || []).filter((b) => b.service_type === tipo && b.service_id).map((b) => b.service_id))];
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await db.from(tabela).select('id').eq('owner_operator_id', operatorId).in('id', ids.slice(i, i + 100));
      if (semColuna(error)) break;
      if (error) throw error;
      for (const s of data || []) meus.add(s.id);
    }
  }
  return meus;
}

// Alguma destas reservas ainda é só de outra agência? Mensagem ou null.
export async function reservadaParaOutra(ids, operatorId, db = supabase, agora = Date.now()) {
  const { data, error } = await db.from('bookings').select('id, service_type, service_id, booking_mode, region_id, service_date, created_at, preferred_operator_id, priority_until').in('id', ids);
  if (semColuna(error)) return null;
  if (error) throw error;
  const donas = await soPara(data, db, agora);
  const falta = Math.max(0, ...(data || []).filter((b) => donas.has(b.id) && !donas.get(b.id).includes(operatorId))
    .map((b) => new Date(b.priority_until).getTime() - agora));
  if (!falta) return null;
  if (falta <= 60_000) return 'Reservada por alguns segundos para outro operador. Tente de novo em instantes.';
  return `Outra agência tem prioridade neste pedido por mais ${Math.ceil(falta / 60_000)} min. Se ela não aceitar, ele abre para você.`;
}

// Passou o tempo sem aceite: avisa as outras agências. Cada pedido é liberado
// uma vez só — quem conseguir limpar o prazo é quem avisa.
export async function liberarPrioridades({ db = supabase, avisar, agora = Date.now() } = {}) {
  const { data, error } = await db.from('bookings').select('*')
    .eq('status_commercial', 'awaiting_acceptance').is('operator_id', null)
    .lt('priority_until', new Date(agora).toISOString())
    // Só os recentes: depois de 24h o pedido já é do admin, e os antigos não
    // podem ocupar o lugar dos novos nesta leitura.
    .gte('created_at', new Date(agora - 24 * 3600_000).toISOString()).limit(200);
  if (error) { if (semColuna(error)) return 0; throw error; }
  let n = 0;
  const pedidos = new Map(); // serviços do mesmo pedido: um aviso só
  for (const b of data || []) {
    if (!prioridadeLonga(b)) continue;
    const { data: ok, error: e } = await db.from('bookings').update({ priority_until: null }).eq('id', b.id)
      .eq('status_commercial', 'awaiting_acceptance').is('operator_id', null).not('priority_until', 'is', null).select('id');
    if (e) throw e;
    if (!ok?.length) continue;
    const chave = b.order_group_id || b.id;
    pedidos.set(chave, [...(pedidos.get(chave) || []), b]);
    n += 1;
  }
  for (const reservas of pedidos.values()) {
    try { await avisar(reservas[0], reservas); } catch (err) { console.error('[prioridade] aviso falhou:', err.message); }
  }
  return n;
}

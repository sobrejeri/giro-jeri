// Catálogo próprio da agência: passeios, rotas, veículos, temporadas, cupons e
// dias fechados que ela cria. Regra única, aplicada aqui: o que é de uma agência
// vale só na loja dela, com o preço dela; o catálogo da Turiva não muda.
import { supabase } from '../supabase.js';
import { semTabela } from './mensalidade.js';

const erro = (status, message) => Object.assign(new Error(message), { status, cliente: true });
const semColuna = (e) => e?.code === '42703';

// A migração 20261225100000 já rodou? Enquanto não, ninguém é dono de rota nem
// de veículo, e as consultas não podem citar a coluna.
let pronto = false, conferir = 0;
export async function catalogoPronto(db = supabase) {
  if (db === supabase && (pronto || Date.now() < conferir)) return pronto;
  let error;
  for (const t of ['vehicles', 'transfer_routes', 'transfers', 'coupons']) {
    ({ error } = await db.from(t).select('owner_operator_id').limit(1));
    if (error) break;
  }
  if (!error) ({ error } = await db.from('agencia_temporadas').select('id').limit(1));
  if (!error) ({ error } = await db.from('agencia_dias_fechados').select('dia').limit(1));
  if (db !== supabase) return !error;
  // Só a falta da coluna/tabela quer dizer "não rodou". Falha de rede não pode
  // liberar uma lista sem o filtro.
  if (error && !semColuna(error) && !semTabela(error)) throw error;
  pronto = !error; conferir = Date.now() + 60_000;
  return pronto;
}

// Filtros das listas do site oficial. Passeio de agência "sob cotação" já
// aparecia para todos e continua; com preço próprio, só na loja dela.
// Uso: const { soDaTuriva } = await filtrosDaTuriva(); query = soDaTuriva(query).
// (Devolver a consulta de uma função async a executaria antes da hora.)
export async function filtrosDaTuriva() {
  const sim = await catalogoPronto();
  return {
    passeiosDaTuriva: (q) => (sim ? q.or('owner_operator_id.is.null,quote_only.is.true') : q),
    soDaTuriva: (q) => (sim ? q.is('owner_operator_id', null) : q),
  };
}

// Dono do serviço ou null (catálogo da Turiva).
const TABELA = { tour: 'tours', transfer: 'transfer_routes' };
export async function donoDoServico(tipo, id, db = supabase) {
  if (!id || !TABELA[tipo]) return null;
  const { data, error } = await db.from(TABELA[tipo]).select('owner_operator_id').eq('id', id).maybeSingle();
  if (semColuna(error)) return null;
  if (error) throw error;
  return data?.owner_operator_id || null;
}

// ── Temporadas e datas especiais ────────────────────────────────────────────
const md = (d) => { const [, m, dia] = String(d).slice(0, 10).split('-').map(Number); return m * 100 + dia; };
const vale = (r, data) => {
  if (r.tipo === 'data') return data >= String(r.start_date).slice(0, 10) && data <= String(r.end_date).slice(0, 10);
  const a = md(data), i = md(r.start_date), f = md(r.end_date);
  return i <= f ? a >= i && a <= f : a >= i || a <= f;
};
// Data exata ganha da temporada; entre iguais, a mexida por último. Nunca somam.
export function regraDaData(regras, data) {
  const servem = (regras || []).filter((r) => r.is_active !== false && vale(r, String(data).slice(0, 10)))
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  return servem.find((r) => r.tipo === 'data') || servem[0] || null;
}
export function valorDaRegra(regra, subtotal) {
  if (!regra) return 0;
  const v = Number(regra.additional_value) || 0;
  return regra.additional_type === 'fixed' ? v : Math.round(subtotal * (v / 100) * 100) / 100;
}
export async function temporadasDaAgencia(operatorId, db = supabase) {
  const { data, error } = await db.from('agencia_temporadas').select('*').eq('operator_id', operatorId).order('start_date');
  if (semTabela(error)) return [];
  if (error) throw error;
  return data || [];
}
export async function acrescimoDaAgencia(operatorId, data, subtotal, db = supabase) {
  return valorDaRegra(regraDaData(await temporadasDaAgencia(operatorId, db), data), subtotal);
}
// No formato que o calendário do app já entende: data especial vira um "feriado"
// por dia; a ordem é a mesma do desempate do servidor.
export function regrasParaCalendario(regras) {
  const linhas = [];
  for (const r of [...(regras || [])].sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))) {
    if (r.is_active === false) continue;
    const base = { id: r.id, name: r.name, rotulo: r.name, additional_type: r.additional_type, additional_value: Number(r.additional_value), region_id: null };
    if (r.tipo !== 'data') { linhas.push({ ...base, kind: 'season', start_date: r.start_date, end_date: r.end_date }); continue; }
    const d = new Date(String(r.start_date).slice(0, 10) + 'T12:00:00Z'), fim = String(r.end_date).slice(0, 10);
    for (let i = 0; i < 61 && d.toISOString().slice(0, 10) <= fim; i++, d.setUTCDate(d.getUTCDate() + 1)) {
      const dia = d.toISOString().slice(0, 10);
      linhas.push({ ...base, kind: 'holiday', holiday_date: dia, start_date: dia, end_date: dia });
    }
  }
  return linhas;
}

// ── Dias fechados ───────────────────────────────────────────────────────────
export async function diasFechados(operatorId, desde, db = supabase) {
  const { data, error } = await db.from('agencia_dias_fechados').select('dia').eq('operator_id', operatorId).gte('dia', desde).order('dia');
  if (semTabela(error)) return [];
  if (error) throw error;
  return (data || []).map((d) => String(d.dia).slice(0, 10));
}
export async function conferirDia(operatorId, dia, db = supabase) {
  if (!operatorId || !dia) return;
  const { data, error } = await db.from('agencia_dias_fechados').select('dia').eq('operator_id', operatorId).eq('dia', dia).maybeSingle();
  if (semTabela(error)) return;
  if (error) throw error;
  if (data) throw erro(409, `A agência não atende em ${dia.split('-').reverse().join('/')}. Escolha outra data.`);
}

// ── Compra ──────────────────────────────────────────────────────────────────
// Última palavra antes de criar a reserva: item de agência só sai pela loja
// dela, no ar, e o veículo de uma agência só serve aos serviços dela.
export async function conferirCompra(itens, agenciaId = null, db = supabase) {
  const fora = () => erro(409, 'Um dos itens não está mais disponível. Remova e escolha outro.');
  const lista = (itens || []).filter((i) => i?.service_id);
  const donos = new Map();
  for (const [tipo, tabela] of Object.entries(TABELA)) {
    const ids = [...new Set(lista.filter((i) => i.service_type === tipo).map((i) => i.service_id))];
    if (!ids.length) continue;
    const { data, error } = await db.from(tabela).select('id, owner_operator_id, approval_status, is_active').in('id', ids).not('owner_operator_id', 'is', null);
    if (semColuna(error)) continue;
    if (error) throw error;
    for (const s of data || []) {
      if (s.owner_operator_id !== agenciaId || s.approval_status !== 'approved' || s.is_active === false) throw fora();
      donos.set(s.id, s.owner_operator_id);
    }
  }
  const veiculos = [...new Set(lista.flatMap((i) => (i.vehicles || []).map((v) => v.vehicle_id || v.vehicleId)).filter(Boolean))];
  if (veiculos.length) {
    const { data, error } = await db.from('vehicles').select('id, owner_operator_id, approval_status, is_active').in('id', veiculos).not('owner_operator_id', 'is', null);
    if (error && !semColuna(error)) throw error;
    const daAgencia = new Map((error ? [] : data || []).map((v) => [v.id, v]));
    for (const i of lista) for (const v of i.vehicles || []) {
      const x = daAgencia.get(v.vehicle_id || v.vehicleId);
      if (x && (donos.get(i.service_id) !== x.owner_operator_id || x.approval_status !== 'approved' || x.is_active === false)) throw fora();
    }
  }
  return donos;
}

// Cupom da agência só desconta do que ela criou; o da Turiva, só do catálogo dela.
export const cupomServe = (cupom, dono) => (cupom?.owner_operator_id || null) === (dono || null);

// O sinal de cada venda, em % do total: Turiva + agência, com qualquer valor. A regra mora
// no banco (turiva_sinal_da_agencia, migração 20270109100000), que também grava o sinal da
// reserva no aceite. Aqui só se lê. Sem o SQL, tudo segue como antes: 15%, e 30, 50 ou
// 100% na loja do plano Completo (lojaPedidos.js).
import { supabase } from '../supabase.js';
import { lerLoja } from '../lib/lojaAgencia.js';
import { SINAL_PADRAO } from '../lib/taxas.js';
import { agenciasParadas } from './catalogoAgencia.js';
import { cooperativaDe } from './cooperativa.js';
import { leitorDaFrota } from './frotaDaCotacao.js';
import { anexarPctDoSinal, anexarPctNasCotacoes, sinalDaLoja } from './lojaPedidos.js';
import { noCompleto } from './mensalidade.js';
import { agenciasQueFazem, modalDosServicos } from './modalidades.js';

export const CHAVE_SINAL = 'payment_sinal_pct';
const numero = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

let livre = false, conferir = 0;
/** O SQL do sinal ajustável já foi rodado? */
export async function sinalLivre(db = supabase) {
  if (db === supabase && (livre || Date.now() < conferir)) return livre;
  const { error } = await db.from('agencia_sinais').select('sinal_pct').limit(1);
  if (db !== supabase) return !error;
  livre = !error; conferir = Date.now() + 60_000;
  return livre;
}

async function emLotes(ids, chamar) {
  const mapa = new Map(), lista = [...new Set((ids || []).filter(Boolean))];
  for (let i = 0; i < lista.length; i += 200) {
    const { data, error } = await chamar(lista.slice(i, i + 200));
    if (error) throw error;
    for (const l of data || []) mapa.set(l.id, l.bps / 100);
  }
  return mapa;
}

/** O padrão da casa (sem acordo nem tipo de serviço). */
export async function sinalDaCasa(db = supabase) {
  const { data } = await db.from('system_settings').select('setting_value').eq('setting_key', CHAVE_SINAL).maybeSingle();
  return numero(data?.setting_value) ?? SINAL_PADRAO;
}

/** Põe `sinal_pct` em cada reserva: é o que o cliente paga no Pix para confirmar. */
export async function comSinal(reservas, db = supabase) {
  if (!await sinalLivre(db)) return anexarPctDoSinal(reservas, db);
  const mapa = await emLotes((reservas || []).filter((b) => ['tour', 'transfer', 'rental'].includes(b?.service_type)).map((b) => b.id), (p_ids) => db.rpc('turiva_sinais_das_reservas', { p_ids }));
  for (const b of reservas || []) if (mapa.has(b?.id)) b.sinal_pct = mapa.get(b.id);
  return reservas;
}
/** O mesmo nas cotações com valor, antes de o cliente aceitar. A lista abre mesmo se falhar. */
export async function comSinalNasCotacoes(tipo, cotacoes, db = supabase) {
  if (!await sinalLivre(db)) return anexarPctNasCotacoes(cotacoes, db);
  try {
    const mapa = await emLotes((cotacoes || []).filter((q) => ['quoted', 'accepted'].includes(q.status)).map((q) => q.id), (p_ids) => db.rpc('turiva_sinais_das_cotacoes', { p_tipo: tipo, p_ids }));
    for (const q of cotacoes || []) if (mapa.has(q.id)) q.sinal_pct = mapa.get(q.id);
  } catch (e) { console.error('[sinal] cotações:', e?.message); }
  return cotacoes;
}

/** O sinal que cada agência pede neste serviço, no site oficial: Map(agência → %). */
export const sinaisDasAgencias = (agencias, tipo, servico, db = supabase) =>
  emLotes(agencias, (l) => db.rpc('turiva_sinais_das_agencias', { p_agencias: l, p_tipo: tipo, p_servico: servico }));

/**
 * No site oficial o cliente vê o sinal antes de saber quem vai atender: { min, max } entre
 * as agências que podem aceitar o pedido (`dono`: só ela atende; `veiculos`: quem tem todos).
 * Null = sem o SQL ou sem resposta: vale o de sempre. O `max` fica na reserva, e o aceite
 * nunca passa dele.
 */
export async function faixaDoSinal({ service_type, service_id, cidade, dono = null, veiculos = [] }, db = supabase) {
  try {
    if (!service_id || !['tour', 'transfer'].includes(service_type) || !await sinalLivre(db)) return null;
    const servico = { service_type, service_id };
    let quem = dono ? [dono] : cidade ? await agenciasQueFazem(cidade, [...(await modalDosServicos([servico], db)).values()], servico, agenciasParadas, db) : [];
    if (quem.length > 1 && veiculos.length) {
      const trabalha = await leitorDaFrota(quem, db), com = quem.filter((a) => veiculos.every((v) => trabalha(a, v)));
      if (com.length) quem = com;
    }
    // Sem ninguém: a conta de uma agência que não existe é a da casa.
    const pcts = [...(await sinaisDasAgencias(quem.length ? quem : ['00000000-0000-0000-0000-000000000000'], service_type, service_id, db)).values()];
    return pcts.length ? { min: Math.min(...pcts), max: Math.max(...pcts) } : null;
  } catch (e) { console.error('[sinal] faixa:', e?.message); return null; }
}

// ── A escolha da agência ────────────────────────────────────────────────────
/** Quem muda o próprio sinal: plano Completo em dia ou cooperativa. As outras, com o Admin. */
export const escolheSinal = async (agencia, db = supabase) => (await noCompleto(agencia, db)) || !!(await cooperativaDe(agencia, db));

/** O sinal da agência sem escolha dela: o acordo com o Admin ou o padrão da casa. */
export async function sinalPadraoDe(agencia, db = supabase) {
  const [{ data, error }, casa] = await Promise.all([db.from('users').select('sinal_pct').eq('id', agencia).maybeSingle(), sinalDaCasa(db)]);
  if (error) throw error;
  return numero(data?.sinal_pct) ?? casa;
}
/** Quanto a agência pede neste serviço: na loja dela (Completo, sem comissão) ou fora. */
export async function sinalNaLoja(agencia, loja, { service_type = 'tour', service_id = null } = {}, db = supabase) {
  if (!await sinalLivre(db)) return sinalDaLoja(agencia, loja, db);
  const { data, error } = await db.rpc('turiva_sinal_da_agencia', { p_agencia: agencia, p_tipo: service_type, p_servico: service_id, p_loja: await noCompleto(agencia, db) });
  if (error) throw error;
  return data / 100;
}
/** O sinal que ela escolheu para a loja toda (plano Completo em dia), ou null. */
export async function sinalEscolhidoNaLoja(agencia, db = supabase) {
  if (!await noCompleto(agencia, db)) return null;
  const { data, error } = await db.from('users').select('store_settings').eq('id', agencia).maybeSingle();
  if (error) throw error;
  return lerLoja(data?.store_settings).sinal_loja;
}
/** Os serviços em que a agência escolheu outro sinal: { 'tour:<id>': % }. */
export async function escolhasDeSinal(agencia, db = supabase) {
  const { data, error } = await db.from('agencia_sinais').select('service_type, service_id, sinal_pct').eq('operator_id', agencia);
  if (error) throw error;
  return Object.fromEntries((data || []).map((l) => [`${l.service_type}:${l.service_id}`, Number(l.sinal_pct)]));
}

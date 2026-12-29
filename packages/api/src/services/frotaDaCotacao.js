// Cotação de um serviço da Turiva que tem valor, pedida para um veículo que não tem:
// só vai para a agência que trabalha com os veículos escolhidos. O pedido guarda os
// nomes ("2× Buggy + 1× Hilux"), e é por eles que se confere. O serviço que já é sob
// cotação no cadastro segue a regra de sempre (a modalidade).
import { supabase } from '../supabase.js';
import { lerTudo } from './escolhas.js';

const limpo = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
const unicos = (l) => [...new Set((l || []).filter(Boolean))];

/** (agência, veículo) → ela trabalha com ele? O restrito, só liberado; o comum, se não desligou. */
export async function leitorDaFrota(agencias, db = supabase) {
  const linhas = agencias.length ? await lerTudo(() => db.from('operator_service_preferences').select('id, operator_id, entity_id, is_active').eq('entity_type', 'vehicle').in('operator_id', agencias)) : [];
  const linha = new Map(linhas.map((p) => [`${p.operator_id}|${p.entity_id}`, p.is_active !== false]));
  return (agencia, v) => (v.owner_operator_id ? v.owner_operator_id === agencia : linha.get(`${agencia}|${v.id}`) ?? !v.requires_opt_in);
}

/** Os nomes dos veículos (e, no passeio, dos opcionais) que o pedido traz. */
export function nomesPedidos({ service_type, vehicle_type, special_notes }) {
  const notas = String(special_notes || ''), campo = (r) => notas.match(new RegExp(`(?:^|\\n| · )${r}: (.+?)(?= · |\\n|$)`))?.[1] || '';
  const textos = service_type === 'tour' ? [vehicle_type, campo('Veículos'), campo('Serviços').replace(/ \(sem transporte\)$/, '')] : [campo('Veículos desejados')];
  return unicos(textos.flatMap((t) => String(t || '').split(/ \+ |, /)).map((n) => limpo(n.replace(/^\s*\d+×\s*/, ''))));
}

/**
 * Quais destas agências não têm algum dos veículos pedidos: Map(cotação → Set(agência)).
 * Nome que não está no cadastro não conta. Falha de leitura nunca esconde pedido.
 */
export async function semOsVeiculos(cotacoes, agencias, db = supabase) {
  const fora = new Map();
  try {
    const pedidos = (cotacoes || []).filter((q) => q.service_id).map((q) => ({ ...q, nomes: nomesPedidos(q) })).filter((q) => q.nomes.length);
    if (!pedidos.length || !agencias.length) return fora;
    const comValor = new Set();
    for (const [tipo, tabela] of [['tour', 'tours'], ['transfer', 'transfer_routes']]) {
      const ids = unicos(pedidos.filter((q) => q.service_type === tipo).map((q) => q.service_id));
      for (let i = 0; i < ids.length; i += 100) {
        for (const s of await lerTudo(() => db.from(tabela).select('*').in('id', ids.slice(i, i + 100)))) if (!s.quote_only && !s.owner_operator_id) comValor.add(s.id);
      }
    }
    const conferir = pedidos.filter((q) => comValor.has(q.service_id));
    if (!conferir.length) return fora;
    const [frota, trabalha] = await Promise.all([lerTudo(() => db.from('vehicles').select('*').eq('is_active', true)), leitorDaFrota(agencias, db)]);
    const por = new Map();
    for (const v of frota) por.set(limpo(v.name), [...(por.get(limpo(v.name)) || []), v]);
    for (const q of conferir) {
      const opcoes = q.nomes.map((n) => por.get(n)).filter(Boolean);
      fora.set(q.id, new Set(agencias.filter((a) => !opcoes.every((l) => l.some((v) => trabalha(a, v))))));
    }
  } catch (e) { console.error('[cotacao] veículos do pedido — sem filtrar:', e?.message); }
  return fora;
}

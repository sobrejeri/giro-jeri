// Cotação só vai para a agência que trabalha com os veículos e os opcionais escolhidos:
// sob medida, serviço sob cotação ou serviço com valor pedido para um veículo sem valor.
// O pedido guarda os nomes ("2× Buggy + 1× Hilux"), e é por eles que se confere. O
// serviço criado por uma agência é sempre dela e não passa por aqui.
import { supabase } from '../supabase.js';
import { lerTudo } from './escolhas.js';
import { meiosExclusivos, modaisDesligados } from './modalidades.js';

const limpo = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
const unicos = (l) => [...new Set((l || []).filter(Boolean))];

/** (agência, veículo) → ela trabalha com ele? O restrito, só liberado; o comum, se não desligou. */
export async function leitorDaFrota(agencias, db = supabase) {
  const linhas = agencias.length ? await lerTudo(() => db.from('operator_service_preferences').select('id, operator_id, entity_id, is_active').eq('entity_type', 'vehicle').in('operator_id', agencias)) : [];
  const linha = new Map(linhas.map((p) => [`${p.operator_id}|${p.entity_id}`, p.is_active !== false]));
  const trabalha = (agencia, v) => (v.owner_operator_id ? v.owner_operator_id === agencia : linha.get(`${agencia}|${v.id}`) ?? !v.requires_opt_in);
  trabalha.escolheu = (agencia, v) => linha.has(`${agencia}|${v.id}`);
  return trabalha;
}

/** Os nomes dos veículos e dos serviços opcionais que o pedido traz. */
export const nomesPedidos = (q) => unicos(itensPedidos(q).map((i) => i.nome));
function textosPedidos({ service_type, vehicle_type, special_notes }) {
  const notas = String(special_notes || ''), campo = (r) => notas.match(new RegExp(`(?:^|\\n| · )${r}: (.+?)(?= · |\\n|$)`))?.[1] || '';
  return service_type === 'tour' ? [vehicle_type, campo('Veículos'), campo('Serviços').replace(/ \(sem transporte\)$/, '')] : [campo('Veículos desejados'), campo('Serviços adicionais')];
}
/** "2× Buggy + 1× Guia" → [{ nome: 'buggy', quantidade: 2 }, …]. */
export const itensDoTexto = (t) => String(t || '').split(/ \+ |, /).map((n) => ({ nome: limpo(n.replace(/^\s*\d+\s*×\s*/, '')), quantidade: Number(/^\s*(\d+)\s*×/.exec(n)?.[1]) || 1 })).filter((i) => i.nome);
/** Os mesmos nomes, com a quantidade de cada um. */
export const itensPedidos = (q) => textosPedidos(q).flatMap(itensDoTexto);

/**
 * Quais destas agências não têm algum dos veículos pedidos: Map(cotação → Set(agência)).
 * Nome que não está no cadastro não conta. Falha de leitura nunca esconde pedido.
 */
export async function semOsVeiculos(cotacoes, agencias, db = supabase) {
  const fora = new Map();
  try {
    const pedidos = (cotacoes || []).map((q) => ({ ...q, nomes: nomesPedidos(q) })).filter((q) => q.nomes.length);
    if (!pedidos.length || !agencias.length) return fora;
    const comValor = new Set(), deAgencia = new Set();
    for (const [tipo, tabela] of [['tour', 'tours'], ['transfer', 'transfer_routes']]) {
      const ids = unicos(pedidos.filter((q) => q.service_type === tipo).map((q) => q.service_id));
      for (let i = 0; i < ids.length; i += 100) {
        for (const s of await lerTudo(() => db.from(tabela).select('*').in('id', ids.slice(i, i + 100)))) if (s.owner_operator_id) deAgencia.add(s.id); else if (!s.quote_only) comValor.add(s.id);
      }
    }
    const conferir = pedidos.filter((q) => !deAgencia.has(q.service_id));
    if (!conferir.length) return fora;
    const [frota, trabalha, { exclusivos }, semMeio] = await Promise.all([lerTudo(() => db.from('vehicles').select('*').eq('is_active', true)), leitorDaFrota(agencias, db), meiosExclusivos(db), modaisDesligados(agencias, db)]);
    const por = new Map(), soLiberado = new Set(exclusivos.map((m) => m.slug));
    for (const v of frota) por.set(limpo(v.name), [...(por.get(limpo(v.name)) || []), v]);
    for (const q of conferir) {
      const opcoes = q.nomes.map((n) => por.get(n)).filter(Boolean);
      const combinado = new Set(opcoes.flat().filter((v) => v.is_transport !== false && v.modal).map((v) => v.modal)).size > 1;
      // Fora do serviço com valor, o voo já é conferido pela modalidade: a agência que faz
      // aquele meio, ou que recebe pedido combinado, não precisa da liberação veículo a veículo.
      const peloMeio = (a, v) => !comValor.has(q.service_id) && v.requires_opt_in && !v.owner_operator_id && !trabalha.escolheu(a, v)
        && (combinado || (soLiberado.has(v.modal) && !semMeio.get(a)?.has(v.modal)));
      fora.set(q.id, new Set(agencias.filter((a) => !opcoes.every((l) => l.some((v) => trabalha(a, v) || peloMeio(a, v))))));
    }
  } catch (e) { console.error('[cotacao] veículos do pedido — sem filtrar:', e?.message); }
  return fora;
}

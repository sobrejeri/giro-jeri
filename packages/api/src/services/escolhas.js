// O que cada agência ligou ou desligou na tela Serviços. Duas regras:
//   • agência nova (store_settings.servicos_por_escolha) começa com tudo desligado:
//     só faz o que ela ligou, e serviço novo da Turiva também espera a escolha dela;
//   • as que já trabalhavam antes dessa regra: sem linha na tabela, está ligado.
// Acima das duas, o que a Turiva não liberou para a agência (lib/tiposLiberados.js):
// passeios, translados ou aluguel inteiros, inclusive o que ela mesma criou.
// Todos os que precisam saber "esta agência faz este serviço?" perguntam aqui.
import { supabase } from '../supabase.js';
import { lerLoja } from '../lib/lojaAgencia.js';

const semColuna = (e) => ['42703', '42P01', 'PGRST204', 'PGRST205'].includes(e?.code);
const unicos = (l) => [...new Set((l || []).filter(Boolean))];
const PAGINA = 1000;   // o banco devolve no máximo mil linhas por consulta
export async function lerTudo(consulta) {
  const linhas = [];
  for (let i = 0; ; i += PAGINA) {
    const { data, error } = await consulta().order('id').range(i, i + PAGINA - 1);
    if (semColuna(error)) return linhas;
    if (error) throw error;
    linhas.push(...(data || []));
    if ((data || []).length < PAGINA) return linhas;
  }
}

/**
 * Destas agências (ou de todas): `escolhem`, as que só fazem o que escolheram: Set(id); e
 * `bloqueios`, os tipos que a Turiva não liberou: Map(id → Set('tour' | 'transfer' | 'rental')).
 */
export async function regrasDasAgencias(ids = null, db = supabase) {
  const linhas = await lerTudo(() => { const q = db.from('users').select('id, store_settings').eq('user_type', 'operator'); return ids ? q.in('id', ids) : q; });
  const lojas = linhas.map((u) => [u.id, lerLoja(u.store_settings)]);
  return { escolhem: new Set(lojas.filter(([, l]) => l.servicos_por_escolha).map(([id]) => id)),
    bloqueios: new Map(lojas.filter(([, l]) => l.servicos_bloqueados.length).map(([id, l]) => [id, new Set(l.servicos_bloqueados)])) };
}
export const agenciasPorEscolha = async (ids = null, db = supabase) => (await regrasDasAgencias(ids, db)).escolhem;
export const bloqueiosDasAgencias = async (ids = null, db = supabase) => (await regrasDasAgencias(ids, db)).bloqueios;
/** A Turiva não liberou este tipo ('tour' | 'transfer' | 'rental') para a agência? */
export const tipoBloqueado = async (operatorId, tipo, db = supabase) => !!(await bloqueiosDasAgencias([operatorId], db)).get(operatorId)?.has(tipo);

/** Todo o catálogo da Turiva: { passeios: [id], rotas: [id] }. */
export async function catalogoDaTuriva(db = supabase) {
  const dos = async (tabela) => {
    const linhas = await lerTudo(() => db.from(tabela).select('id, owner_operator_id').is('owner_operator_id', null));
    return linhas.map((x) => x.id);
  };
  const [passeios, rotas] = await Promise.all([dos('tours'), dos('transfer_routes')]);
  return { passeios, rotas };
}

/**
 * As preferências da agência, como o painel e a loja leem. Para quem começa pela
 * escolha, o que ela ainda não ligou entra como desligado.
 */
export async function preferenciasDa(operatorId, db = supabase) {
  const [linhas, { escolhem, bloqueios }] = await Promise.all([
    lerTudo(() => db.from('operator_service_preferences').select('id, entity_type, entity_id, is_active, notes').eq('operator_id', operatorId)),
    regrasDasAgencias([operatorId], db),
  ]);
  // O que ela tinha ligado num tipo bloqueado fica guardado: volta quando a Turiva liberar.
  const semTipo = bloqueios.get(operatorId) || new Set();
  const prefs = linhas.map(({ entity_type, entity_id, is_active, notes = null }) => (semTipo.has(entity_type) ? { entity_type, entity_id, is_active: false, notes: null } : { entity_type, entity_id, is_active, notes }));
  if (!escolhem.size && !semTipo.has('tour') && !semTipo.has('transfer')) return prefs;
  const tem = new Set(prefs.map((p) => `${p.entity_type}:${p.entity_id}`)), todos = await catalogoDaTuriva(db);
  const falta = (tipo, ids) => (escolhem.size || semTipo.has(tipo) ? ids : []).filter((id) => !tem.has(`${tipo}:${id}`)).map((entity_id) => ({ entity_type: tipo, entity_id, is_active: false, notes: null }));
  return [...prefs, ...falta('tour', todos.passeios), ...falta('transfer', todos.rotas)];
}

/**
 * Leitor de várias agências de uma vez: (agência, 'tour' | 'transfer', id) → está
 * desligado? Sem `id`, só se o tipo inteiro está bloqueado (sob medida e o que ela criou).
 * Não olha de quem é o serviço: quem chama já separa.
 */
export async function leitorDeEscolhas(ids = null, db = supabase) {
  const [linhas, { escolhem, bloqueios }] = await Promise.all([
    lerTudo(() => { const q = db.from('operator_service_preferences').select('id, operator_id, entity_type, entity_id, is_active').in('entity_type', ['tour', 'transfer']); return ids ? q.in('operator_id', ids) : q; }),
    regrasDasAgencias(ids, db),
  ]);
  const linha = new Map(linhas.map((p) => [`${p.operator_id}|${p.entity_type}:${p.entity_id}`, p.is_active !== false]));
  return (agencia, tipo, id) => !!bloqueios.get(agencia)?.has(tipo) || (!!id && !(linha.get(`${agencia}|${tipo}:${id}`) ?? !escolhem.has(agencia)));
}

/** Tudo o que esta agência não pode vender por ser de um tipo bloqueado: o catálogo da Turiva e o que ela criou. */
export async function servicosBloqueados(operatorId, db = supabase) {
  const tipos = [...(await bloqueiosDasAgencias([operatorId], db)).get(operatorId) || []];
  const dos = async (tipo, tabela, daTuriva) => (tipos.includes(tipo) ? [...daTuriva, ...(await lerTudo(() => db.from(tabela).select('id').eq('owner_operator_id', operatorId))).map((x) => x.id)] : []);
  const todos = tipos.some((t) => t !== 'rental') ? await catalogoDaTuriva(db) : { passeios: [], rotas: [] };
  const [passeios, rotas] = await Promise.all([dos('tour', 'tours', todos.passeios), dos('transfer', 'transfer_routes', todos.rotas)]);
  return { tipos, passeios, rotas };
}

/** De quem é cada serviço criado por agência: Map('tour:<id>' → agência). */
export async function donosDosServicos(servicos, db = supabase) {
  const donos = new Map();
  for (const [tipo, tabela] of [['tour', 'tours'], ['transfer', 'transfer_routes']]) {
    const ids = unicos((servicos || []).filter((s) => s.service_type === tipo).map((s) => s.service_id));
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await db.from(tabela).select('id, owner_operator_id').in('id', ids.slice(i, i + 100)).not('owner_operator_id', 'is', null);
      if (semColuna(error)) break;
      if (error) throw error;
      for (const s of data || []) donos.set(`${tipo}:${s.id}`, s.owner_operator_id);
    }
  }
  return donos;
}

// ── Começo da agência ───────────────────────────────────────────────────────
const MARCA = '__agencia';   // desligado pela agência: ela mesma liga (routes/operator.js)

/**
 * Nunca ligou a loja, não mexeu nos serviços e não atendeu ninguém: pode começar do
 * zero. Quem já trabalha não perde pedido por abrir a montagem da loja.
 */
export async function nuncaTrabalhou(operatorId, db = supabase) {
  const um = async (q) => { const { data, error } = await q.limit(1); if (semColuna(error)) return false; if (error) throw error; return !!data?.length; };
  const { data: u, error } = await db.from('users').select('id, store_settings').eq('id', operatorId).maybeSingle();
  if (error) throw error;
  const loja = lerLoja(u?.store_settings);
  if (!u || loja.active || loja.frota_conferida || loja.servicos_por_escolha) return false;
  const usado = await Promise.all([
    um(db.from('operator_service_preferences').select('id').eq('operator_id', operatorId).in('entity_type', ['tour', 'transfer'])),
    um(db.from('bookings').select('id').eq('operator_id', operatorId)),
    um(db.from('tour_quotes').select('id').eq('quoted_by_user_id', operatorId)),
    um(db.from('transfer_quotes').select('id').eq('quoted_by_user_id', operatorId)),
    um(db.from('tours').select('id').eq('owner_operator_id', operatorId)),
    um(db.from('transfer_routes').select('id').eq('owner_operator_id', operatorId)),
  ]);
  return !usado.some(Boolean);
}

/**
 * Tudo desligado para a agência escolher: passeios e rotas pela marca na conta;
 * modalidades, veículos e opcionais com uma linha cada, que ela mesma liga. O que a
 * administração já bloqueou ou liberou fica como está. Veículo que depende de
 * liberação não ganha linha: segue "Não liberado".
 */
export async function comecarPelaEscolha(operatorId, db = supabase) {
  const { data: u, error } = await db.from('users').select('store_settings').eq('id', operatorId).maybeSingle();
  if (error) throw error;
  const [modais, veiculos] = await Promise.all([
    lerTudo(() => db.from('service_modals').select('id').eq('is_active', true)),
    lerTudo(() => db.from('vehicles').select('id, requires_opt_in, owner_operator_id').eq('is_active', true).is('owner_operator_id', null)),
  ]);
  const linhas = [...modais.map((m) => ['modal', m.id]), ...veiculos.filter((v) => !v.requires_opt_in).map((v) => ['vehicle', v.id])]
    .map(([entity_type, entity_id]) => ({ operator_id: operatorId, entity_type, entity_id, is_active: false, notes: MARCA }));
  if (linhas.length) {
    const r = await db.from('operator_service_preferences').upsert(linhas, { onConflict: 'operator_id,entity_type,entity_id', ignoreDuplicates: true });
    if (r.error) throw r.error;
  }
  const r = await db.from('users').update({ store_settings: { ...lerLoja(u?.store_settings), servicos_por_escolha: true }, updated_at: new Date().toISOString() }).eq('id', operatorId);
  if (r.error) throw r.error;
}

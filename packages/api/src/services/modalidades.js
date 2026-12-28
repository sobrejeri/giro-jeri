// Modalidade (terrestre, aéreo, aquático…) que a agência desligou em Meu
// catálogo → Veículos: tudo o que é daquele meio sai do ar para ela, na loja, no
// balcão, nas cotações e nos pedidos. O meio do passeio é o da categoria dele; o
// da rota, o do translado. Sem categoria não há meio: nada é escondido.
import { supabase } from '../supabase.js';

const semColuna = (e) => e?.code === '42703' || e?.code === '42P01';
const unicos = (l) => [...new Set((l || []).filter(Boolean))];
async function ler(consulta) {
  const { data, error } = await consulta;
  if (semColuna(error)) return [];
  if (error) throw error;
  return data || [];
}
async function emLotes(ids, consulta) {
  const linhas = [];
  for (let i = 0; i < ids.length; i += 100) linhas.push(...await ler(consulta(ids.slice(i, i + 100))));
  return linhas;
}

/** O que cada agência desligou: Map(agência → Set('aereo', …)). Sem `ids`, todas. */
export async function modaisDesligados(ids = null, db = supabase) {
  let q = db.from('operator_service_preferences').select('operator_id, entity_id').eq('entity_type', 'modal').eq('is_active', false);
  if (ids) q = q.in('operator_id', ids);
  const linhas = await ler(q), fora = new Map();
  if (!linhas.length) return fora;
  const slug = new Map((await ler(db.from('service_modals').select('id, slug').in('id', unicos(linhas.map((l) => l.entity_id))))).map((m) => [m.id, m.slug]));
  for (const l of linhas) if (slug.has(l.entity_id)) fora.set(l.operator_id, (fora.get(l.operator_id) || new Set()).add(slug.get(l.entity_id)));
  return fora;
}

/** Todos os passeios e rotas destes meios: { passeios: [id], rotas: [id] }. */
export async function servicosDosModais(slugs, db = supabase) {
  if (!slugs.length) return { passeios: [], rotas: [] };
  const dos = async (pais, filhos, coluna) => (await emLotes((await ler(db.from(pais).select('id').in('modal', slugs))).map((x) => x.id), (l) => db.from(filhos).select('id').in(coluna, l))).map((x) => x.id);
  const [passeios, rotas] = await Promise.all([dos('categories', 'tours', 'category_id'), dos('transfers', 'transfer_routes', 'transfer_id')]);
  return { passeios, rotas };
}

/** O meio de cada serviço: Map('tour:<id>' | 'transfer:<id>' → 'aereo'). */
export async function modalDosServicos(servicos, db = supabase) {
  const meios = new Map();
  for (const [tipo, tabela, coluna, pais] of [['tour', 'tours', 'category_id', 'categories'], ['transfer', 'transfer_routes', 'transfer_id', 'transfers']]) {
    const ids = unicos((servicos || []).filter((s) => s?.service_type === tipo).map((s) => s.service_id));
    if (!ids.length) continue;
    const linhas = await emLotes(ids, (l) => db.from(tabela).select(`id, ${coluna}`).in('id', l));
    const modal = new Map((await emLotes(unicos(linhas.map((x) => x[coluna])), (l) => db.from(pais).select('id, modal').in('id', l))).map((p) => [p.id, p.modal]));
    for (const x of linhas) if (modal.get(x[coluna])) meios.set(`${tipo}:${x.id}`, modal.get(x[coluna]));
  }
  return meios;
}

/**
 * Os meios que cada cotação pede: Map(id → Set). Com passeio ou rota do catálogo,
 * é o dele. Passeio sob medida: o dos veículos que o cliente escolheu (o pedido
 * guarda os nomes: "1× Buggy, 1× Helicóptero"). O resto é de rua.
 */
export async function modaisDasCotacoes(cotacoes, db = supabase) {
  const doServico = await modalDosServicos(cotacoes, db);
  const veiculos = cotacoes.some((q) => q.vehicle_type && !doServico.has(`${q.service_type}:${q.service_id}`))
    ? (await ler(db.from('vehicles').select('name, modal, is_transport'))).filter((v) => v.is_transport !== false && v.modal && v.name) : [];
  return new Map(cotacoes.map((q) => {
    const servico = doServico.get(`${q.service_type}:${q.service_id}`), texto = String(q.vehicle_type || '').toLowerCase();
    const pedidos = servico ? [servico] : texto ? veiculos.filter((v) => texto.includes(v.name.toLowerCase())).map((v) => v.modal) : [];
    return [q.id, new Set(pedidos.length ? pedidos : ['terrestre'])];
  }));
}

// ── Site oficial ────────────────────────────────────────────────────────────
// Meios que nenhuma agência em dia faz na cidade: ninguém executaria o pedido.
// `paradas`: quais agências não contam (cada lista guarda a própria resposta).
const VALE_POR = 30_000, guardados = new Map();
export async function modaisSemQuemFaca(cidade, paradas, db = supabase) {
  const guardado = guardados.get(paradas) || new Map(), antes = guardado.get(cidade);
  if (db === supabase && antes && Date.now() < antes.ate) return antes.meios;
  const parada = new Set(await paradas());
  const agencias = (await ler(db.from('users').select('id').eq('user_type', 'operator').eq('is_active', true).contains('region_ids', [cidade]))).filter((a) => !parada.has(a.id));
  const fora = agencias.length ? await modaisDesligados(agencias.map((a) => a.id), db) : new Map();
  const [primeira, ...outras] = agencias.map((a) => fora.get(a.id) || new Set());
  const meios = new Set([...(primeira || [])].filter((m) => outras.every((o) => o.has(m))));
  if (db === supabase) guardados.set(paradas, guardado.set(cidade, { ate: Date.now() + VALE_POR, meios }));
  return meios;
}

/**
 * Tira da vitrine oficial o serviço da Turiva cujo meio ninguém faz na cidade e o
 * que a agência criou num meio que ela mesma desligou. Falha de leitura não
 * esvazia a vitrine.
 */
export async function semModalOrfao(tipo, linhas, cidade, paradas, db = supabase) {
  if (!linhas?.length) return linhas || [];
  try {
    const donos = unicos(linhas.map((l) => l.owner_operator_id));
    const [sem, dono] = await Promise.all([cidade ? modaisSemQuemFaca(cidade, paradas, db) : new Set(), donos.length ? modaisDesligados(donos, db) : new Map()]);
    if (!sem.size && !dono.size) return linhas;
    const meios = await modalDosServicos(linhas.map((l) => ({ service_type: tipo, service_id: l.id })), db);
    return linhas.filter((l) => !(l.owner_operator_id ? dono.get(l.owner_operator_id) : sem)?.has(meios.get(`${tipo}:${l.id}`)));
  } catch (e) { console.error('[modalidade] vitrine sem o filtro:', e?.message); return linhas; }
}

export const SEM_QUEM_FACA = 'Nenhuma agência faz este serviço nesta cidade agora. Escolha outro serviço ou outra cidade.';
/** Compra ou cotação de um meio que ninguém faz ali. `itens`: [{ cidade, meios }]. */
export async function exigirQuemFaca(itens, paradas, db = supabase) {
  for (const { cidade, meios } of itens) {
    if (!cidade) continue;
    const sem = await modaisSemQuemFaca(cidade, paradas, db).catch((e) => { console.error('[modalidade] quem faz na cidade:', e?.message); return new Set(); });
    if ([...meios].some((m) => sem.has(m))) throw Object.assign(new Error(SEM_QUEM_FACA), { status: 409, cliente: true });
  }
}
/** O mesmo, a partir dos itens da compra: [{ service_type, service_id, cidade }]. */
export async function exigirQuemFacaCompra(itens, paradas, db = supabase) {
  const meios = await modalDosServicos(itens, db).catch(() => new Map());
  await exigirQuemFaca(itens.map((i) => ({ cidade: i.cidade, meios: [meios.get(`${i.service_type}:${i.service_id}`)].filter(Boolean) })), paradas, db);
}

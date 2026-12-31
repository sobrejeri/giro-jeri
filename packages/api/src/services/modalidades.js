import { locaisPadraoDosServicos, mapaPersonalizacoes } from './locaisServico.js';
// Modalidade (terrestre, aéreo, aquático…) que a agência desligou em Meu
// catálogo → Veículos: tudo o que é daquele meio sai do ar para ela, na loja, no
// balcão, nas cotações e nos pedidos. O meio do passeio é o da categoria dele; o
// da rota, o do translado. Sem categoria não há meio: nada é escondido.
//
// Meio EXCLUSIVO: todo veículo da Turiva nele depende de liberação (hoje, o
// helicóptero). Só trabalha com ele quem foi liberado; para as outras é como se
// estivesse desligado.
import { supabase } from '../supabase.js';
import { bloqueiosDasAgencias, leitorDeEscolhas } from './escolhas.js';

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

// Os meios exclusivos e quem pode com cada um: [{ slug, liberadas: Set }]. Liberada que
// desligou o próprio veículo (':lib') segue liberada. `comuns`: os meios com veículo que
// qualquer agência usa.
const VALE_POR = 30_000;
let exclusivosLidos = null;
/** Alguém mudou o que faz (serviço, veículo ou modalidade): o site já responde pela escolha nova. */
export const esquecerExclusivos = () => { exclusivosLidos = null; guardados.clear(); };
export async function meiosExclusivos(db = supabase) {
  if (db === supabase && exclusivosLidos && Date.now() < exclusivosLidos.ate) return exclusivosLidos.meios;
  const frota = (await ler(db.from('vehicles').select('id, modal, is_transport, requires_opt_in, owner_operator_id, approval_status').eq('is_active', true))).filter((v) => v.modal && v.is_transport !== false);
  const daTuriva = frota.filter((v) => !v.owner_operator_id), slugs = unicos(daTuriva.map((v) => v.modal));
  const exclusivos = slugs.filter((s) => daTuriva.filter((v) => v.modal === s).every((v) => v.requires_opt_in === true));
  const meios = { exclusivos: [], comuns: slugs.filter((s) => !exclusivos.includes(s)) };
  if (exclusivos.length) {
    const restritos = daTuriva.filter((v) => exclusivos.includes(v.modal));
    const [prefs, modais] = await Promise.all([
      ler(db.from('operator_service_preferences').select('operator_id, entity_id, is_active, notes').eq('entity_type', 'vehicle').in('entity_id', restritos.map((v) => v.id))),
      ler(db.from('service_modals').select('slug, executor_operator_id').in('slug', exclusivos)),
    ]);
    meios.exclusivos = exclusivos.map((slug) => {
      const ids = new Set(restritos.filter((v) => v.modal === slug).map((v) => v.id));
      return { slug, liberadas: new Set([...prefs.filter((p) => ids.has(p.entity_id) && (p.is_active === true || p.notes === '__agencia:lib')).map((p) => p.operator_id),
        ...frota.filter((v) => v.owner_operator_id && v.modal === slug && v.approval_status === 'approved').map((v) => v.owner_operator_id),
        ...modais.filter((m) => m.slug === slug && m.executor_operator_id).map((m) => m.executor_operator_id)]) };
    });
  }
  if (db === supabase) exclusivosLidos = { ate: Date.now() + VALE_POR, meios };
  return meios;
}

/**
 * O que cada agência não faz: Map(agência → Set('aereo', …)). Sem `ids`, todas.
 * `exclusivos: false` conta só o que ela desligou: no pedido combinado (buggy +
 * helicóptero) quem fecha é a agência que faz tudo, e ela contrata o voo.
 */
export async function modaisDesligados(ids = null, db = supabase, { exclusivos = true } = {}) {
  let q = db.from('operator_service_preferences').select('operator_id, entity_id').eq('entity_type', 'modal').eq('is_active', false);
  if (ids) q = q.in('operator_id', ids);
  const [linhas, meios] = await Promise.all([ler(q), exclusivos ? meiosExclusivos(db) : { exclusivos: [], comuns: [] }]), fora = new Map();
  if (linhas.length) {
    const slug = new Map((await ler(db.from('service_modals').select('id, slug').in('id', unicos(linhas.map((l) => l.entity_id))))).map((m) => [m.id, m.slug]));
    for (const l of linhas) if (slug.has(l.entity_id)) fora.set(l.operator_id, (fora.get(l.operator_id) || new Set()).add(slug.get(l.entity_id)));
  }
  // Ninguém liberado ainda: a regra não vale, senão o serviço sumiria de todas.
  const valem = meios.exclusivos.filter((m) => m.liberadas.size);
  if (!valem.length) return fora;
  const agencias = ids || (await ler(db.from('users').select('id').eq('user_type', 'operator').eq('is_active', true))).map((u) => u.id);
  for (const id of agencias) {
    const desligou = fora.get(id) || new Set();
    // Quem já tinha desligado todos os outros meios trabalha só com o exclusivo: não
    // fica sem nada por falta da liberação. Dali em diante quem desliga já não cai
    // aqui (fecharExclusivos, na tela Serviços).
    if (meios.comuns.length && meios.comuns.every((s) => desligou.has(s))) continue;
    const mais = valem.filter((m) => !m.liberadas.has(id)).map((m) => m.slug);
    if (mais.length) fora.set(id, new Set([...desligou, ...mais]));
  }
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
// As agências em dia de uma cidade e o que cada uma não faz. `paradas`: quais não
// contam (cada lista guarda a própria resposta).
const guardados = new Map();
async function agenciasDaCidade(cidade, paradas, db) {
  const guardado = guardados.get(paradas) || new Map(), antes = guardado.get(cidade);
  if (db === supabase && antes && Date.now() < antes.ate) return antes.agencias;
  const parada = new Set(await paradas());
  const ids = (await ler(db.from('users').select('id').eq('user_type', 'operator').eq('is_active', true).contains('region_ids', [cidade]))).filter((a) => !parada.has(a.id)).map((a) => a.id);
  const [fora, desligou, desligado] = ids.length ? await Promise.all([modaisDesligados(ids, db), modaisDesligados(ids, db, { exclusivos: false }), leitorDeEscolhas(ids, db)]) : [new Map(), new Map()];
  // `combinado`: o pedido junta meios; a falta de liberação do exclusivo não conta.
  const agencias = ids.map((id) => ({ id, semMeio: (combinado) => (combinado ? desligou : fora).get(id) || new Set(), desligado: (servico) => desligado(id, servico.service_type, servico.service_id) }));
  if (db === supabase) guardados.set(paradas, guardado.set(cidade, { ate: Date.now() + VALE_POR, agencias }));
  return agencias;
}
/** Os meios que nenhuma agência em dia faz na cidade. */
export async function modaisSemQuemFaca(cidade, paradas, db = supabase) {
  const [primeira, ...outras] = (await agenciasDaCidade(cidade, paradas, db)).map((a) => a.semMeio());
  return new Set([...(primeira || [])].filter((m) => outras.every((o) => o.has(m))));
}
// As agências da cidade que fazem todos estes meios e não desligaram o serviço (sob
// medida, sem `service_id`: as que podem fazer aquele tipo).
function queFazem(agencias, meios, servico) {
  const lista = [...meios];
  return agencias.filter((a) => { const sem = a.semMeio(lista.length > 1); return !lista.some((m) => sem.has(m)) && !(servico?.service_type && a.desligado(servico)); });
}
// Alguma faz? Cidade sem agência é outra regra (exigirAgencia).
const alguemFaz = (agencias, meios, servico) => !agencias.length || queFazem(agencias, meios, servico).length > 0;
const atendeLocal=(base,p,cidade)=>!base||base.dono||(!p&&!base.ids.length&&!base.explicito)||(p??base.ids).includes(cidade);
/** Os ids das agências em dia da cidade que fazem este serviço. */
export const agenciasQueFazem = async (cidade, meios, servico, paradas, db = supabase) => {
  const candidatas=queFazem(await agenciasDaCidade(cidade,paradas,db),meios,servico);
  if(!servico?.service_id||!candidatas.length)return candidatas.map(a=>a.id);
  const [bases,prefs]=await Promise.all([locaisPadraoDosServicos(db,servico.service_type,[servico.service_id]),mapaPersonalizacoes(db,servico.service_type,[servico.service_id],candidatas.map(a=>a.id))]);
  return candidatas.filter(a=>atendeLocal(bases.get(servico.service_id),prefs.get(a.id+'|'+servico.service_id),cidade)).map(a=>a.id);
};

/**
 * Tira da vitrine oficial o serviço da Turiva que ninguém da cidade faz (pelo meio ou
 * porque todas desligaram) e o que a agência criou num meio que ela mesma desligou ou num
 * tipo que a Turiva não liberou mais para ela.
 * Falha de leitura não esvazia a vitrine.
 */
export async function semModalOrfao(tipo, linhas, cidade, paradas, db = supabase) {
  if (!linhas?.length) return linhas || [];
  try {
    const donos = unicos(linhas.map((l) => l.owner_operator_id));
    const [agencias, dono, bloqueios] = await Promise.all([cidade ? agenciasDaCidade(cidade, paradas, db) : [], donos.length ? modaisDesligados(donos, db) : new Map(), donos.length ? bloqueiosDasAgencias(donos, db) : new Map()]);
    if (!agencias.length && !dono.size && !bloqueios.size) return linhas;
    const meios = await modalDosServicos(linhas.map((l) => ({ service_type: tipo, service_id: l.id })), db);
    const candidatas=linhas.filter((l) => { const servico = { service_type: tipo, service_id: l.id }, meio = meios.get(`${tipo}:${l.id}`);
      return l.owner_operator_id ? !dono.get(l.owner_operator_id)?.has(meio) && !bloqueios.get(l.owner_operator_id)?.has(tipo) : alguemFaz(agencias, meio ? [meio] : [], servico); });
    if(!cidade||!agencias.length)return candidatas;
    const [bases,prefs]=await Promise.all([locaisPadraoDosServicos(db,tipo,candidatas.map(l=>l.id)),mapaPersonalizacoes(db,tipo,candidatas.map(l=>l.id),agencias.map(a=>a.id))]);
    return candidatas.filter(l=>l.owner_operator_id||queFazem(agencias,[meios.get(tipo+':'+l.id)].filter(Boolean),{service_type:tipo,service_id:l.id}).some(a=>atendeLocal(bases.get(l.id),prefs.get(a.id+'|'+l.id),cidade)));
  } catch (e) { console.error('[modalidade] vitrine sem o filtro:', e?.message); return linhas; }
}

export const SEM_QUEM_FACA = 'Nenhuma agência faz este serviço nesta cidade agora. Escolha outro serviço ou outra cidade.';
/** Compra ou cotação que ninguém faz ali. `itens`: [{ cidade, meios, servico }]. */
export async function exigirQuemFaca(itens, paradas, db = supabase) {
  for (const { cidade, meios, servico } of itens) {
    if (!cidade) continue;
    const agencias = await agenciasDaCidade(cidade, paradas, db).catch((e) => { console.error('[modalidade] quem faz na cidade:', e?.message); return []; });
    if (agencias.length && !(await agenciasQueFazem(cidade,meios,servico,paradas,db)).length) throw Object.assign(new Error(SEM_QUEM_FACA), { status: 409, cliente: true });
  }
}
/** O mesmo, a partir dos itens da compra: [{ service_type, service_id, cidade }]. */
export async function exigirQuemFacaCompra(itens, paradas, db = supabase) {
  const meios = await modalDosServicos(itens, db).catch(() => new Map());
  await exigirQuemFaca(itens.map((i) => ({ cidade: i.cidade, servico: i, meios: [meios.get(`${i.service_type}:${i.service_id}`)].filter(Boolean) })), paradas, db);
}

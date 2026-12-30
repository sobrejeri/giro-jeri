// Quanto cada serviço custa NA LOJA de uma agência e no balcão dela. O valor vem,
// nesta ordem:
//   1. do que a agência definiu para aquele veículo ou opcional (agencia_precos);
//   2. do preço da Turiva (vehicle_pricing_rules ou, na rota sem preço por veículo,
//      o valor da rota).
// O que a própria agência criou só tem o preço dela, que já mora nas regras. No site
// oficial, onde mais de uma agência vende o mesmo serviço, vale o menor valor entre
// elas: `agencia: MERCADO` (precoDeMercado.js).
// No que a Turiva deixou SOB COTAÇÃO (`cotada`) conta só o valor da agência: com ele, o
// serviço passa a ter preço fixo na loja e no balcão dela (`fixadoPorEla`).
import { supabase } from '../supabase.js';
import { lerTudo } from './escolhas.js';
import { disputas, menorValor } from './precoDeMercado.js';

export const MERCADO = 'mercado'; // no lugar da agência: o menor valor entre todas
export const PESSOA = 'pessoa';   // a linha "por pessoa" do passeio compartilhado
const PERMITIDO = { tour: 'is_tour_allowed', transfer: 'is_transfer_allowed' };
const num = (v) => (v == null ? null : Number(v));
const unicos = (l) => [...new Set((l || []).filter(Boolean))];

/** Em lotes de 100 ids por consulta, com todas as linhas de cada um. */
async function emLotes(ids, consulta) {
  const linhas = [];
  for (let i = 0; i < ids.length; i += 100) linhas.push(...await lerTudo(() => consulta(ids.slice(i, i + 100))));
  return linhas;
}

// A tabela já existe neste banco? Sem ela, tudo segue com o preço da Turiva.
let pronto = false, conferir = 0;
export async function precosLiberados(db = supabase) {
  if (db === supabase && (pronto || Date.now() < conferir)) return pronto;
  const { error } = await db.from('agencia_precos').select('id').limit(1);
  if (db !== supabase) return !error;
  pronto = !error; conferir = Date.now() + 60_000;
  return pronto;
}

/**
 * O que a agência definiu para os serviços da Turiva:
 * Map(serviço → Map(veículo | 'pessoa' → { preco, ativo })).
 */
export async function precosProprios(agencia, tipo, ids = null, db = supabase, regiao = null) {
  const m = new Map();
  if (!agencia || (ids && !ids.length)) return m;
  if (agencia === MERCADO) {
    for (const [id, item] of await precosDaLoja(tipo, ids, { agencia, regiao, db })) {
      if (!item.mercado) continue;
      const linhas = [...item.veiculos].filter(([, e]) => e.meu != null).map(([v, e]) => [v, { preco: e.meu, ativo: true }]);
      m.set(id, new Map(item.pessoa_minha != null ? [...linhas, [PESSOA, { preco: item.pessoa_minha, ativo: true }]] : linhas));
    }
    return m;
  }
  const da = () => db.from('agencia_precos').select('id, service_id, vehicle_id, preco, ativo').eq('operator_id', agencia).eq('service_type', tipo);
  const linhas = ids ? await emLotes(unicos(ids), (lote) => da().in('service_id', lote)) : await lerTudo(da);
  for (const l of linhas) {
    if (!m.has(l.service_id)) m.set(l.service_id, new Map());
    m.get(l.service_id).set(l.vehicle_id || PESSOA, { preco: num(l.preco), ativo: l.ativo !== false });
  }
  return m;
}

/** Veículos que fazem o serviço, com o que a agência tirou e acrescentou. */
export function veiculosComAEscolha(ids, meus) {
  if (!meus?.size) return ids;
  const lista = new Set(ids);
  for (const [v, p] of meus) {
    if (v === PESSOA) continue;
    if (!p.ativo) lista.delete(v);
    else if (p.preco > 0) lista.add(v);
  }
  return [...lista];
}

// ── A tabela de cada serviço ────────────────────────────────────────────────
async function dadosDosServicos(tipo, ids, db) {
  if (tipo === 'tour') {
    const [tours, cats] = await Promise.all([emLotes(ids, (l) => db.from('tours').select('*').in('id', l)), lerTudo(() => db.from('categories').select('*'))]);
    const modal = new Map(cats.map((c) => [c.id, c.modal || null]));
    const cidades = new Map(cats.map((c) => [c.id, c.region_ids || []]));
    return tours.map((t) => ({ ...t, modal: modal.get(t.category_id) || null, regioes: unicos([t.region_id, ...(t.region_ids || [])]),
      vendido_em: unicos([t.region_id, ...(t.region_ids || []), ...[t.category_id, ...(t.category_ids || [])].flatMap((c) => cidades.get(c) || [])]) }));
  }
  const rotas = await emLotes(ids, (l) => db.from('transfer_routes').select('*').in('id', l));
  const pais = new Map((await emLotes(unicos(rotas.map((r) => r.transfer_id)), (l) => db.from('transfers').select('*').in('id', l))).map((t) => [t.id, t]));
  return rotas.map((r) => { const pai = pais.get(r.transfer_id) || null; return { ...r, modal: pai?.modal || null, regioes: [], vendido_em: unicos([pai?.region_id, ...(pai?.region_ids || [])]), pai }; });
}

/** O veículo pode fazer este serviço para esta agência? */
export function serve(v, tipo, modal, agencia) {
  if (!v || v[PERMITIDO[tipo]] === false) return false;
  if (v.owner_operator_id && v.owner_operator_id !== agencia) return false;
  if (v.is_transport === false) return tipo === 'tour';   // opcional acompanha qualquer passeio
  return !modal || !v.modal || v.modal === modal;
}

// Preço da Turiva (ou da agência, no que ela criou) por veículo: Map(veículo → preço).
function daRegra(s, tipo, { regras, gerais, porId, frota, agencia, regiao }) {
  const lugar = (r) => (regiao && r.region_id === regiao ? 0 : r.region_id == null ? 1 : 2);
  const tabela = new Map();
  const juntar = (lista) => { for (const r of [...lista].sort((a, b) => lugar(a) - lugar(b))) if (!tabela.has(r.vehicle_id) && Number(r.base_price) > 0) tabela.set(r.vehicle_id, Number(r.base_price)); };
  const ligadas = regras.filter((r) => r.is_active !== false && serve(porId.get(r.vehicle_id), tipo, s.modal, agencia));
  // Passeio: só as regras das cidades dele (ou sem cidade), se houver alguma.
  const daqui = s.regioes.length ? ligadas.filter((r) => r.region_id == null || s.regioes.includes(r.region_id)) : ligadas;
  juntar(daqui.length ? daqui : ligadas);
  if (tipo === 'tour' && !s.owner_operator_id) {
    const desligados = new Set(regras.filter((r) => r.is_active === false).map((r) => r.vehicle_id));
    juntar(gerais.filter((r) => !desligados.has(r.vehicle_id) && porId.get(r.vehicle_id)?.is_transport === false && serve(porId.get(r.vehicle_id), tipo, s.modal, agencia)
      && (r.region_id == null || !s.regioes.length || s.regioes.includes(r.region_id))));
  }
  const matriz = tabela.size > 0;
  // Rota da Turiva sem preço por veículo: a frota do meio dela, pelo valor da rota.
  if (tipo === 'transfer' && !matriz && !s.owner_operator_id && !s.quote_only && Number(s.default_price) > 0) {
    for (const v of frota) {
      if (v.owner_operator_id || v.is_transport === false || v.is_transfer_allowed === false || (s.modal && v.modal !== s.modal) || (s.modal !== 'aereo' && v.requires_opt_in)) continue;
      tabela.set(v.id, Number(s.default_price));
    }
  }
  return { tabela, matriz };
}

/** O menor valor entre as agências, linha por linha, no formato do que uma delas definiu. */
function doMercado(d, s, tipo, tabela, porId, tirados) {
  const mercado = new Map(), dela = new Map();
  const linhas = new Set([...tabela.keys(), ...[...d.valores.values()].flatMap((l) => [...l.keys()])]), fazem = [];
  for (const v of linhas) {
    if (v === PESSOA) continue;
    const veiculo = porId.get(v);
    // Só os da Turiva, no ar e que o Admin não tirou deste serviço.
    if (!veiculo || veiculo.is_active === false || tirados.has(v) || !serve(veiculo, tipo, s.modal, MERCADO)) continue;
    const m = menorValor(d, v, tabela.get(v) ?? null, veiculo);
    if (m) mercado.set(v, m);
    if (veiculo.is_transport !== false && (tabela.has(v) || m)) fazem.push(veiculo);
  }
  if (tipo === 'tour' && s.is_shared_enabled) { const m = menorValor(d, PESSOA, s.quote_only ? null : num(s.shared_price_per_person), null, fazem); if (m) mercado.set(PESSOA, m); }
  // O que ficou igual ao da Turiva não muda nada.
  for (const [v, m] of mercado) if ([...m.quem.values()].every((desde) => desde != null) || m.preco !== tabela.get(v)) dela.set(v, { preco: m.preco, ativo: true });
  return { mercado, dela };
}

/**
 * Map(serviço → { servico, matriz, propria, pessoa, pessoa_turiva, veiculos }), em que
 * `veiculos` é Map(veículo → { preco, turiva, meu, ativo, veiculo }). Traz também o
 * que a agência desligou (`ativo: false`): quem vende passa por `aVenda`.
 * Sem valor nenhum: `naoFaz`, o que a agência disse que não faz; `turivaTirou`, o que
 * o Admin desligou naquele serviço. O resto da frota que serve segue sob cotação.
 */
export async function precosDaLoja(tipo, ids, { agencia, regiao = null, cidades = null, db = supabase } = {}) {
  const lista = unicos(ids), saida = new Map();
  if (!lista.length) return saida;
  const campos = 'id, service_id, vehicle_id, base_price, region_id, is_active';
  const [servicos, regras, gerais, frota, meus] = await Promise.all([
    dadosDosServicos(tipo, lista, db),
    emLotes(lista, (l) => db.from('vehicle_pricing_rules').select(campos).eq('service_type', tipo).in('service_id', l)),
    tipo === 'tour' ? lerTudo(() => db.from('vehicle_pricing_rules').select(campos).eq('service_type', 'tour').is('service_id', null).eq('is_active', true)) : [],
    lerTudo(() => db.from('vehicles').select('*')),
    agencia === MERCADO ? new Map() : precosProprios(agencia, tipo, lista, db),
  ]);
  const disputa = agencia === MERCADO ? await disputas(tipo, servicos.map((s) => ({ ...s, regioes: s.vendido_em })), { regiao, cidades, db }) : null;
  const porId = new Map(frota.map((v) => [v.id, v])), noAr = frota.filter((v) => v.is_active !== false), por = new Map();
  for (const r of regras) por.set(r.service_id, [...(por.get(r.service_id) || []), r]);
  for (const s of servicos) {
    const doServico = por.get(s.id) || [], propria = !!s.owner_operator_id;
    const cotada = !propria && s.quote_only === true;
    const { tabela, matriz } = daRegra(s, tipo, { regras: cotada ? doServico.filter((r) => r.is_active === false) : doServico, gerais, porId, frota: noAr, agencia, regiao });
    const tirados = new Set(doServico.filter((r) => r.is_active === false && !tabela.has(r.vehicle_id)).map((r) => r.vehicle_id));
    const mercado = !propria && disputa?.has(s.id) ? doMercado(disputa.get(s.id), s, tipo, tabela, porId, tirados) : null;
    const dela = propria ? null : mercado ? mercado.dela : meus.get(s.id);
    const veiculos = new Map([...tabela].map(([v, preco]) => [v, propria ? { preco, turiva: null, meu: preco, ativo: true } : { preco, turiva: preco, meu: null, ativo: true }]));
    // No que ela criou, o desligado continua com o valor guardado.
    if (propria) for (const r of doServico) if (r.is_active === false && !veiculos.has(r.vehicle_id) && Number(r.base_price) > 0) veiculos.set(r.vehicle_id, { preco: Number(r.base_price), turiva: null, meu: Number(r.base_price), ativo: false });
    for (const [v, p] of dela || []) {
      if (v === PESSOA || !serve(porId.get(v), tipo, s.modal, agencia)) continue;
      const turiva = veiculos.get(v)?.turiva ?? null;
      if (turiva == null && !(p.preco > 0)) continue;
      veiculos.set(v, { preco: p.preco ?? turiva, turiva, meu: p.preco, ativo: p.ativo });
    }
    for (const [v, e] of veiculos) e.veiculo = porId.get(v);
    const pessoaDela = tipo === 'tour' && s.is_shared_enabled ? dela?.get(PESSOA)?.preco ?? null : null;
    // Sem valor dela, nem o opcional tem preço: o cliente pede tudo na cotação.
    if (cotada && !(pessoaDela > 0) && !transportes({ veiculos }).length) for (const [v, e] of veiculos) if (e.meu == null) veiculos.delete(v);
    const linhas = meus.get(s.id) || new Map(), sem = (v) => v !== PESSOA && !veiculos.has(v);
    const naoFaz = new Set([...linhas].filter(([v, p]) => sem(v) && !p.ativo).map(([v]) => v));
    const turivaTirou = new Set(propria ? [] : doServico.filter((r) => r.is_active === false && sem(r.vehicle_id) && !naoFaz.has(r.vehicle_id)).map((r) => r.vehicle_id));
    const pessoaTuriva = tipo === 'tour' && s.is_shared_enabled && !cotada ? num(s.shared_price_per_person) : null;
    saida.set(s.id, { servico: s, cotada, ...(mercado ? { mercado: mercado.mercado } : {}), matriz: matriz || [...veiculos.values()].some((e) => e.meu != null), propria, veiculos, naoFaz, turivaTirou,
      pessoa_turiva: propria ? null : pessoaTuriva, pessoa_minha: propria ? pessoaTuriva : dela?.get(PESSOA)?.preco ?? null, pessoa: pessoaDela ?? pessoaTuriva });
  }
  return saida;
}

/** Só o que dá para vender: ligado, no ar e, com `fora`, da frota da agência. */
export function aVenda(item, fora = []) {
  const desligados = fora instanceof Set ? fora : new Set(fora || []);
  return [...(item?.veiculos || [])].filter(([id, e]) => e.ativo && e.preco > 0 && e.veiculo?.is_active !== false && !desligados.has(id)).map(([id, e]) => ({ id, preco: e.preco, veiculo: e.veiculo }));
}
const transportes = (item, fora) => aVenda(item, fora).filter((x) => x.veiculo?.is_transport !== false);
/** "A partir de": opcional não conta, senão o guia viraria o preço do passeio. */
export const menorNaLoja = (item, fora) => { const p = transportes(item, fora).map((x) => x.preco); return p.length ? Math.min(...p) : null; };
/** Sob cotação no cadastro, mas com valor da agência: sai com preço fixo na loja dela. */
export const fixadoPorEla = (item, fora) => !!item?.cotada && (item.pessoa > 0 || menorNaLoja(item, fora) != null);
export const lugaresNaLoja = (item, fora) => Math.max(0, ...transportes(item, fora).map((x) => Number(x.veiculo.seat_capacity) || 0)) || null;

/** Os veículos do serviço como o cliente os vê na loja, do mesmo formato do site. */
export const cartaoDeVeiculo = (v, preco = null) => ({ id: v.id, name: v.name, vehicle_type: v.vehicle_type, seat_capacity: v.seat_capacity, luggage_capacity: v.luggage_capacity, image_url: v.image_url, description: v.description,
  display_order: v.display_order, modal: v.modal ?? null, is_transport: v.is_transport !== false, base_price: preco });
export const cartoesDeVeiculo = (item) => aVenda(item).map(({ preco, veiculo }) => cartaoDeVeiculo(veiculo, preco))
  .sort((a, b) => (a.display_order || 0) - (b.display_order || 0));

/** Da frota informada, o que faz o serviço e não tem valor: entra sob cotação. */
export const semValor = (item, frota, tipo, agencia) => frota.filter((v) => serve(v, tipo, item.servico.modal, agencia)
  && !item.veiculos.has(v.id) && !item.naoFaz.has(v.id) && !item.turivaTirou.has(v.id));

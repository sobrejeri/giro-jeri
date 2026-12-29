// turivabrasil.com: quando mais de uma agência vende o mesmo serviço da Turiva, o
// cliente vê sempre o MENOR valor. Cada agência entra com o valor que definiu em
// Preços ou, sem ele, com o da Turiva; no que é sob cotação, só com o dela. Só disputa
// quem pode atender: em dia, da cidade, com o serviço ligado e o veículo na frota.
// Quem tem o menor valor recebe o pedido primeiro (`quemVendePorMenos`).
//
// Para ler os preços do site oficial, use `agencia: MERCADO` onde a loja usa o id dela.
import { supabase } from '../supabase.js';
import { agenciasParadas } from './catalogoAgencia.js';
import { lerTudo } from './escolhas.js';
import { leitorDaFrota } from './frotaDaCotacao.js';
import { agenciasQueFazem } from './modalidades.js';
import { MERCADO, PESSOA, precosDaLoja, precosLiberados } from './precosAgencia.js';

export { MERCADO };
const unicos = (l) => [...new Set((l || []).filter(Boolean))];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function linhasDe(tipo, ids, db) {
  const linhas = [];
  for (let i = 0; i < ids.length; i += 100) linhas.push(...await lerTudo(() => db.from('agencia_precos').select('id, operator_id, service_id, vehicle_id, preco, ativo, updated_at').eq('service_type', tipo).in('service_id', ids.slice(i, i + 100))));
  return linhas;
}

/**
 * Os serviços em que alguma agência definiu valor:
 * Map(serviço → { quem: [agência], valores: Map(agência → Map(veículo | 'pessoa' → linha)), trabalha }).
 * `servicos` já vem com `modal` e `regioes` (dadosDosServicos). Cidade
 * em que o passeio não é vendido: vale a do cadastro, como no pedido (cidadeDoPedido).
 * Sem `regiao`, as `cidades` pedidas em que ele é vendido ou, sem elas, todas as dele.
 */
export async function disputas(tipo, servicos, { regiao = null, cidades = null, db = supabase } = {}) {
  const daTuriva = servicos.filter((s) => !s.owner_operator_id), saida = new Map();
  if (!daTuriva.length || !await precosLiberados(db)) return saida;
  const linhas = await linhasDe(tipo, daTuriva.map((s) => s.id), db), por = new Map();
  for (const l of linhas) por.set(l.service_id, [...(por.get(l.service_id) || []), l]);
  const abertos = daTuriva.filter((s) => por.get(s.id)?.some((l) => l.ativo !== false && Number(l.preco) > 0));
  const quem = new Map();
  for (const s of abertos) {
    const todas = s.regioes || [], pedidas = cidades ? todas.filter((c) => cidades.includes(c)) : [];
    const onde = regiao ? [!s.region_id || todas.includes(regiao) ? regiao : s.region_id] : pedidas.length ? pedidas : todas;
    quem.set(s.id, unicos((await Promise.all(onde.map((c) => agenciasQueFazem(c, [s.modal].filter(Boolean), { service_type: tipo, service_id: s.id }, agenciasParadas, db)))).flat()));
  }
  const trabalha = await leitorDaFrota(unicos([...quem.values()].flat()), db);
  for (const s of abertos) {
    const valores = new Map();
    for (const l of por.get(s.id)) {
      if (!valores.has(l.operator_id)) valores.set(l.operator_id, new Map());
      valores.get(l.operator_id).set(l.vehicle_id || PESSOA, l);
    }
    saida.set(s.id, { quem: quem.get(s.id), valores, trabalha });
  }
  return saida;
}

/**
 * O menor valor de uma linha (veículo ou 'pessoa'). `quem`: Map(agência → desde quando
 * ela tem esse valor, ou null se segue o da Turiva). Null = nenhuma agência disputa.
 */
export function menorValor(disputa, linha, turiva, veiculo = null) {
  let preco = null, quem = new Map();
  for (const a of disputa?.quem || []) {
    if (veiculo && !disputa.trabalha(a, veiculo)) continue;
    const l = disputa.valores.get(a)?.get(linha);
    if (l?.ativo === false) continue;
    const v = Number(l?.preco ?? turiva);
    if (!(v > 0) || (preco != null && v > preco)) continue;
    if (preco == null || v < preco) { preco = v; quem = new Map(); }
    quem.set(a, l?.preco != null ? String(l.updated_at || '') : null);
  }
  return preco == null ? null : { preco, quem };
}

/** Os itens do site oficial, só dos serviços em que há disputa (o resto segue a Turiva). */
export async function mercadoDe(tipo, ids, { regiao = null, cidades = null, db = supabase } = {}) {
  const lista = unicos(ids);
  if (!lista.length || !await precosLiberados(db)) return new Map();
  const disputados = unicos((await linhasDe(tipo, lista, db)).filter((l) => l.ativo !== false && Number(l.preco) > 0).map((l) => l.service_id));
  if (!disputados.length) return new Map();
  const itens = await precosDaLoja(tipo, disputados, { agencia: MERCADO, regiao: UUID.test(regiao || '') ? regiao : null, cidades, db });
  return new Map([...itens].filter(([, item]) => item.mercado));
}

/**
 * Quem recebe o pedido primeiro: a agência que tem o menor valor em tudo o que o cliente
 * escolheu. No empate, a que pôs o valor antes. Null = o pedido abre para todas: o menor
 * é o preço da Turiva, seguido por mais de uma, ou cada veículo é mais barato numa agência.
 */
export function quemVendePorMenos(item, linhas) {
  let ficam = null;
  for (const linha of linhas || []) {
    const m = item?.mercado?.get(linha);
    if (!m) continue;
    if (!ficam) { ficam = new Map(m.quem); continue; }
    for (const [a, desde] of [...ficam]) {
      if (!m.quem.has(a)) ficam.delete(a);
      else if (desde == null || (m.quem.get(a) != null && m.quem.get(a) < desde)) ficam.set(a, m.quem.get(a) ?? desde);
    }
  }
  const lista = [...(ficam || [])];
  if (lista.length < 2) return lista[0]?.[0] || null;
  if (lista.some(([, desde]) => desde == null)) return null;
  return lista.sort((a, b) => a[1].localeCompare(b[1]))[0][0];
}

/** O mesmo, a partir de um item da compra. Falha de leitura não segura o pedido. */
export async function primeiraDaFila({ service_type, service_id, booking_mode, vehicles }, cidade, db = supabase) {
  try {
    if (!service_id || !['tour', 'transfer'].includes(service_type)) return null;
    const item = (await mercadoDe(service_type, [service_id], { regiao: cidade, db })).get(service_id);
    if (!item) return null;
    return quemVendePorMenos(item, service_type === 'tour' && booking_mode === 'shared' ? [PESSOA] : (vehicles || []).map((v) => v.vehicle_id || v.vehicleId));
  } catch (e) { console.error('[mercado] quem tem o menor valor:', e?.message); return null; }
}

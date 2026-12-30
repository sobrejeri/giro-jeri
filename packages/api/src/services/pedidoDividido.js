// Nem toda agência tem a frota inteira: uma só faz buggy, outra só quadriciclo. Quando
// alguma tem tudo o que o cliente escolheu, ela atende sozinha. Quando nenhuma tem, o
// pedido precisa ser dividido, senão ninguém o recebe: o servidor diz quais são as partes
// (409, `dividir_pedido`), o cliente confere e confirma, e cada parte vira uma reserva
// (ou cotação) da agência daquele veículo. Falha de leitura nunca segura o pedido.
import { supabase } from '../supabase.js';
import { DIVIDIR, pessoasPorParte, repartir } from '../lib/partes.js';
import { agenciasParadas } from './catalogoAgencia.js';
import { naoRespondem } from './cotacaoNaCidade.js';
import { lerTudo } from './escolhas.js';
import { leitorDeAtendimento } from './fleet.js';
import { nomesPedidos, semOsVeiculos } from './frotaDaCotacao.js';
import { agenciasQueFazem, modaisDasCotacoes, modalDosServicos } from './modalidades.js';

const unicos = (l) => [...new Set((l || []).filter(Boolean))];
const limpo = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const aviso = (onde, e) => { console.error('[dividir] %s:', onde, e?.message); return null; };

const agenciasDoServico = async (item, cidade, db) => agenciasQueFazem(cidade,
  [(await modalDosServicos([item], db)).get(`${item.service_type}:${item.service_id}`)].filter(Boolean), item, agenciasParadas, db);

/**
 * Compra no site oficial: as partes [{ vehicles, people_count, veiculos: [{ nome, qty }] }]
 * quando nenhuma agência da cidade tem todos os veículos, ou null.
 */
export async function dividirCompra(item, cidade, db = supabase) {
  const vs = (item.vehicles || []).filter((v) => v.vehicle_id), ids = vs.map((v) => v.vehicle_id);
  if (item.booking_mode === 'shared' || !cidade || !item.service_id || new Set(ids).size < 2) return null;
  try {
    const agencias = await agenciasDoServico(item, cidade, db);
    if (!agencias.length) return null;
    const atende = await leitorDeAtendimento(db, ids, agencias), quem = ids.map((id) => agencias.filter((a) => atende(a, [id])));
    if (quem.every((l) => !l.length)) return null; // nenhum deles tem quem faça: o Admin é avisado, como sempre
    const partes = repartir(quem, (a, l) => atende(a, l.map((i) => ids[i])));
    if (partes.length < 2) return null;
    const { data, error } = await db.from('vehicles').select('*').in('id', ids);
    if (error) throw error;
    const de = new Map((data || []).map((v) => [v.id, v]));
    const lugares = partes.map((l) => l.reduce((t, i) => t + (de.get(ids[i])?.is_transport === false ? 0 : (Number(de.get(ids[i])?.seat_capacity) || 0) * vs[i].qty), 0));
    const pessoas = pessoasPorParte(Number(item.people_count) || 1, lugares);
    return partes.map((l, n) => ({ people_count: pessoas[n], vehicles: l.map((i) => ({ vehicle_id: ids[i], qty: vs[i].qty })),
      veiculos: l.map((i) => ({ nome: limpo(de.get(ids[i])?.name) || 'Veículo', qty: vs[i].qty, ...(de.get(ids[i])?.is_transport === false ? { servico: true } : {}) })) }));
  } catch (e) { return aviso('compra', e); }
}

/** Itens do carrinho que iriam no mesmo pedido, separados pelo que uma agência faz inteiro: [[índice]]. */
export async function separarCarrinho(itens, cidades, db = supabase) {
  const juntos = [[...itens.keys()]];
  if (itens.length < 2) return juntos;
  try {
    return repartir(await Promise.all(itens.map(async (it) => {
      const agencias = await agenciasDoServico(it, cidades.get(it), db), ids = it.booking_mode === 'shared' ? [] : unicos((it.vehicles || []).map((v) => v.vehicle_id));
      if (!ids.length || !agencias.length) return agencias;
      const atende = await leitorDeAtendimento(db, ids, agencias);
      return agencias.filter((a) => atende(a, ids));
    })));
  } catch (e) { return aviso('carrinho', e) || juntos; }
}

// ── Cotação ─────────────────────────────────────────────────────────────────
// O pedido guarda nomes, e não ids: um pedido de mentira com cada nome pergunta à mesma
// regra da fila (semOsVeiculos) quem o receberia.
const pedidoCom = ({ service_type, service_id }, nomes) => ({ id: 'pedido', service_type, service_id,
  ...(service_type === 'tour' ? { vehicle_type: nomes.join(' + ') } : { special_notes: `Veículos desejados: ${nomes.join(', ')}` }) });
async function quemReceberia(cidade, pedido, db) {
  const meios = (await modaisDasCotacoes([pedido], db)).get(pedido.id);
  const agencias = await agenciasQueFazem(cidade, [...meios], pedido.service_id ? pedido : null, naoRespondem, db);
  const fora = (await semOsVeiculos([pedido], agencias, db)).get(pedido.id);
  return fora ? agencias.filter((a) => !fora.has(a)) : agencias;
}
const lista = (nomes) => nomes.join(', ').replace(/, ([^,]*)$/, ' e $1');

/**
 * Cotação no site oficial: null = alguma agência da cidade responde por tudo. Senão, a
 * recusa: com `divisao` ([{ veiculos: [nome] }]) quando dá para dividir, ou só o motivo.
 */
export async function recusaDaCotacao(cidade, servico, db = supabase) {
  try {
    const pedidos = nomesPedidos(servico);
    if (!pedidos.length || !cidade) return null;
    const nome = new Map((await lerTudo(() => db.from('vehicles').select('*').eq('is_active', true))).map((v) => [limpo(v.name).toLowerCase(), limpo(v.name)]));
    const nomes = pedidos.filter((n) => nome.has(n)).map((n) => nome.get(n));
    if (!nomes.length || (await quemReceberia(cidade, pedidoCom(servico, nomes), db)).length) return null;
    const quem = await Promise.all(nomes.map((n) => quemReceberia(cidade, pedidoCom(servico, [n]), db)));
    const semNinguem = nomes.filter((_, i) => !quem[i].length);
    if (semNinguem.length) return { cliente: true, error: `Nenhuma agência desta cidade trabalha com ${lista(semNinguem)} agora. ${semNinguem.length < nomes.length ? 'Tire do pedido para continuar.' : 'Escolha outra opção.'}` };
    return { cliente: true, codigo: DIVIDIR, error: 'Nenhuma agência desta cidade tem tudo o que você escolheu. Peça um veículo de cada vez.',
      divisao: repartir(quem).map((l) => ({ veiculos: l.map((i) => nomes[i]) })) };
  } catch (e) { return aviso('cotação', e); }
}

/** Dos veículos e opcionais da Turiva, os que alguma agência da cidade tem e cota. */
export async function comQuemCote(veiculos, cidade, db = supabase) {
  try {
    const pedidos = veiculos.map((v) => ({ ...pedidoCom({ service_type: 'tour' }, [limpo(v.name)]), id: v.id })), meios = await modaisDasCotacoes(pedidos, db), fazem = new Map();
    for (const m of unicos([...meios.values()].flatMap((s) => [...s]))) fazem.set(m, await agenciasQueFazem(cidade, [m], null, naoRespondem, db));
    const todas = unicos([...fazem.values()].flat());
    if (!todas.length) return veiculos; // cidade sem quem cote é outro aviso (exigirQuemCote)
    const fora = await semOsVeiculos(pedidos, todas, db);
    return veiculos.filter((v) => [...meios.get(v.id)].some((m) => fazem.get(m).some((a) => !fora.get(v.id)?.has(a))));
  } catch (e) { return aviso('lista de veículos', e) || veiculos; }
}

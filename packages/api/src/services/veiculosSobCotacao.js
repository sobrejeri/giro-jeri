// Veículo que faz o serviço e não tem valor: o cliente não reserva na hora, pede a
// cotação. Só entra o que serve para aquele passeio ou rota (mesma modalidade) e que
// alguém pode atender:
//   • na loja, e no serviço que a agência criou: a frota dela, sem o que ela desligou;
//   • no serviço da Turiva, no site oficial: os da Turiva com que pelo menos uma
//     agência da cidade trabalha.
// Agência no plano Essencial não responde cotação: nada entra.
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { quemCota } from './cotacaoNaCidade.js';
import { lerTudo } from './escolhas.js';
import { leitorDaFrota } from './frotaDaCotacao.js';
import { agenciaDaLoja, foraDaLoja } from './lojaPedidos.js';
import { semCotacao } from './mensalidade.js';
import { MERCADO, aVenda, cartaoDeVeiculo, fixadoPorEla, precosDaLoja, semValor } from './precosAgencia.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const recusa = (message) => Object.assign(new Error(message), { status: 409, cliente: true });
export const veiculosPedidosSchema = z.array(z.object({ vehicle_id: z.string().uuid(), qty: z.coerce.number().int().min(1).max(20) })).max(30).optional().nullable();

const NADA = { comValor: [], veiculos: [], todosJuntos: () => false };
/** O que dá para cotar neste serviço, neste lugar, e se alguém faz os escolhidos juntos. */
async function opcoes(tipo, id, { loja = null, cidade = null }, db) {
  const daLoja = loja ? await agenciaDaLoja(loja, db) : null;
  if (loja && !daLoja) return NADA;
  const { data: dono } = await db.from(tipo === 'tour' ? 'tours' : 'transfer_routes').select('*').eq('id', id).maybeSingle();
  const criou = dono?.owner_operator_id || null, quem = daLoja?.id || criou;
  if (!dono || dono.is_active === false || (criou && (criou !== quem || dono.approval_status !== 'approved'))) return NADA;
  if (tipo === 'tour' && !dono.quote_only && dono.is_private_enabled === false) return NADA;
  const [tabela, frota] = await Promise.all([precosDaLoja(tipo, [id], { agencia: quem || MERCADO, regiao: cidade, db }), lerTudo(() => db.from('vehicles').select('*').eq('is_active', true))]);
  const item = tabela.get(id);
  if (!item) return NADA;
  // No serviço que é sob cotação, o que tem valor também entra no pedido.
  const comPreco = new Set(dono.quote_only ? aVenda(item).map((x) => x.id) : []);
  const lista = (veiculos) => [...semValor(item, veiculos, tipo, quem), ...veiculos.filter((v) => comPreco.has(v.id))].sort((a, b) => (a.display_order || 0) - (b.display_order || 0));
  if (quem) {
    const [soFixos, fora] = await Promise.all([semCotacao(quem, db), foraDaLoja(quem, db)]);
    if (soFixos || !fora || fora.doMeio.includes(id) || (!criou && fora[tipo === 'tour' ? 'passeios' : 'rotas'].includes(id))) return NADA;
    const desligados = new Set(fora.veiculos);
    // Mas, se a agência fixou o preço dela, esse veículo se reserva na hora.
    if (fixadoPorEla(item, desligados)) comPreco.clear();
    return { comValor: aVenda(item, desligados).map((x) => x.veiculo), todosJuntos: () => true,
      veiculos: lista(frota.filter((v) => !desligados.has(v.id) && (!v.owner_operator_id || v.approval_status === 'approved'))) };
  }
  const onde = UUID.test(cidade || '') ? cidade : item.servico.region_id || item.servico.pai?.region_id;
  const agencias = onde ? await quemCota(onde, { service_type: tipo, service_id: id }, item.servico.modal) : [];
  const trabalha = await leitorDaFrota(agencias, db);
  if (fixadoPorEla(item)) comPreco.clear(); // alguma agência já fixou o valor: reserva na hora
  return { comValor: aVenda(item).map((x) => x.veiculo), veiculos: lista(frota.filter((v) => !v.owner_operator_id && agencias.some((a) => trabalha(a, v)))),
    todosJuntos: (escolhidos) => agencias.some((a) => escolhidos.every((v) => trabalha(a, v))) };
}

/** Os veículos sob cotação do serviço, do mesmo formato dos que têm valor (sem o preço). */
export async function veiculosSobCotacao(tipo, id, { loja = null, region_id = null } = {}, db = supabase) {
  if (!UUID.test(id || '')) return [];
  const { veiculos } = await opcoes(tipo, id, { loja, cidade: UUID.test(region_id || '') ? region_id : null }, db);
  return veiculos.map((v) => ({ ...cartaoDeVeiculo(v), sob_cotacao: true }));
}

/** No pedido: os veículos escolhidos ainda fazem este serviço, e alguém faz todos juntos?
 *  O serviço que já é sob cotação no cadastro segue como sempre: aceita qualquer pedido. */
export async function conferirVeiculosPedidos(tipo, id, escolhidos, { loja = null, cidade = null } = {}, db = supabase) {
  if (!escolhidos?.length) return;
  const { data: servico } = await db.from(tipo === 'tour' ? 'tours' : 'transfer_routes').select('quote_only').eq('id', id).maybeSingle();
  if (servico?.quote_only) return;
  const { comValor, veiculos, todosJuntos } = await opcoes(tipo, id, { loja, cidade }, db);
  const podem = new Map([...comValor, ...veiculos].map((v) => [v.id, v]));
  const quais = escolhidos.map((v) => podem.get(v.vehicle_id));
  if (!quais.every(Boolean)) throw recusa('Um dos veículos não está mais disponível neste serviço. Volte e escolha outro.');
  if (!todosJuntos(quais)) throw recusa('Nenhuma agência desta cidade faz este serviço com esses veículos juntos. Peça um veículo de cada vez.');
}

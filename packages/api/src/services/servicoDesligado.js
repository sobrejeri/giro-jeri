import { locaisPadraoDosServicos, personalizacoes } from './locaisServico.js';
// Serviço da Turiva que a agência desligou na tela Serviços: além de sair da loja
// dela (foraDaLoja, em lojaPedidos.js), os pedidos dele feitos no site oficial
// deixam de chegar — na lista, nos avisos e no aceite. O que vale para cada agência
// está em escolhas.js. Não passam por aqui: o que a própria agência criou, os pedidos
// da loja dela e o que ela já aceitou. Falha de leitura nunca esconde pedido.
import { supabase } from '../supabase.js';
import { bloqueiosDasAgencias, donosDosServicos, preferenciasDa, regrasDasAgencias } from './escolhas.js';
import { semOsVeiculos } from './frotaDaCotacao.js';
import { modaisDasCotacoes, modaisDesligados } from './modalidades.js';
import { servicosDoOperador } from './prioridadeAgencia.js';

export const SERVICO_DESLIGADO = 'Este serviço, ou um veículo dele, está desligado na sua agência. Ligue em Serviços (veículos e modalidades ficam na aba Veículos) para atender.';
export const PEDIDO_COM_DESLIGADO = 'Este pedido tem um serviço que você desligou na tela Serviços. Ligue de novo para aceitar o pedido inteiro.';

const chave = (s) => `${s.service_type}:${s.service_id}`;
const unicos = (l) => [...new Set((l || []).filter(Boolean))];
const falhou = (onde, e) => console.error('[servico-desligado] %s falhou — sem filtrar:', onde, e?.message);
async function emLotes(ids, ler) {
  const linhas = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await ler(ids.slice(i, i + 100));
    if (error) throw error;
    linhas.push(...(data || []));
  }
  return linhas;
}

// Passeios e rotas que esta agência não faz: Set('tour:<id>' | 'transfer:<id>').
async function desligadosDe(operatorId, db) {
  return new Set((await preferenciasDa(operatorId, db)).filter((p) => ['tour', 'transfer'].includes(p.entity_type) && p.is_active === false).map((p) => `${p.entity_type}:${p.entity_id}`));
}

// Quais agências não fazem algum destes serviços. Set(operator_id). O pedido sob medida
// (sem serviço do catálogo) só conta para quem está com o tipo inteiro bloqueado.
export async function quemDesligou(servicos, db = supabase) {
  const pedidos = (servicos || []).filter((s) => ['tour', 'transfer'].includes(s?.service_type)), lista = pedidos.filter((s) => s.service_id);
  if (!pedidos.length) return new Set();
  try {
    const quais = new Set(lista.map(chave));
    const [linhas, { escolhem, bloqueios }] = await Promise.all([
      emLotes(unicos(lista.map((s) => s.service_id)), (ids) => db.from('operator_service_preferences').select('*').in('entity_id', ids)),
      regrasDasAgencias(null, db),
    ]);
    const deles = linhas.filter((p) => quais.has(`${p.entity_type}:${p.entity_id}`));
    const fora = new Set(deles.filter((p) => p.is_active === false).map((p) => p.operator_id));
    for(const tipo of ['tour','transfer']){
      const relevantes=lista.filter(s=>s.service_type===tipo&&s.region_id);
      if(!relevantes.length)continue;
      const bases=await locaisPadraoDosServicos(db,tipo,relevantes.map(s=>s.service_id));
      // Only city-qualified agencies would receive; avoid affecting other cities.
      const {data:ops,error}=await db.from('users').select('id,region_ids').eq('user_type','operator').eq('is_active',true);
      if(error)throw error;
      for(const a of ops||[])for(const s of relevantes){
        const base=bases.get(s.service_id); if(!base||base.dono||!a.region_ids?.includes(s.region_id))continue;
        const p=deles.find(p=>p.operator_id===a.id&&p.entity_type===tipo&&p.entity_id===s.service_id)?.display_region_ids;
        if((p||base.ids.length||base.explicito)&&!(p??base.ids).includes(s.region_id))fora.add(a.id);
      }
    }
    const donos = lista.length && (escolhem.size || bloqueios.size) ? await donosDosServicos(lista, db) : new Map();
    for (const [id, tipos] of bloqueios) if (pedidos.some((s) => tipos.has(s.service_type) && donos.get(chave(s)) !== id)) fora.add(id);
    if (escolhem.size) {
      // Agência nova: precisa ter ligado todos, menos os que ela mesma criou.
      const ligou = new Set(deles.filter((p) => p.is_active !== false).map((p) => `${p.operator_id}|${p.entity_type}:${p.entity_id}`));
      for (const id of escolhem) if ([...quais].some((k) => !ligou.has(`${id}|${k}`) && donos.get(k) !== id)) fora.add(id);
    }
    return fora;
  } catch (e) { falhou('leitura de quem desligou', e); return new Set(); }
}

// O carrinho é aceito inteiro ou nada: os outros itens dele que ainda esperam
// alguém. Os que já têm agência não contam.
const COLUNAS = 'id, region_id, service_type, service_id, order_group_id, operator_id, status_commercial, status_operational';
const esperando = (b) => !b.operator_id && !['cancelled', 'expired'].includes(b.status_commercial) && b.status_operational !== 'cancelled';
export async function abertosDoPedido(reservas, db = supabase) {
  const grupos = unicos(reservas.map((b) => b.order_group_id));
  if (!grupos.length) return [];
  return (await emLotes(grupos, (ids) => db.from('bookings').select(COLUNAS).in('order_group_id', ids))).filter(esperando);
}

// Quem não deve ser avisado desta reserva. Set(operator_id).
export async function quemDesligouReserva(bookingId, db = supabase) {
  try {
    const { data, error } = await db.from('bookings').select(COLUNAS).eq('id', bookingId).maybeSingle();
    if (error) throw error;
    if (!data) return new Set();
    return quemDesligou([data, ...await abertosDoPedido([data], db)], db);
  } catch (e) { falhou('leitura da reserva', e); return new Set(); }
}

// Destas reservas do site oficial, as que não são mais para esta agência.
// Set(booking.id). `pedido: false` olha cada uma sozinha (motor de pernas).
export async function reservasDesligadas(reservas, operatorId, db = supabase, { pedido = true } = {}) {
  const fora = new Set();
  if (!reservas?.length) return fora;
  try {
    const off = await desligadosDe(operatorId, db);
    const todasBrutas=[...reservas,...(pedido?await abertosDoPedido(reservas,db):[])];
    const locaisFora=new Set();
    for(const tipo of ['tour','transfer']){
      const bs=todasBrutas.filter(b=>b.region_id&&b.service_id&&b.service_type===tipo);
      if(!bs.length)continue;
      const [bases,prefs]=await Promise.all([locaisPadraoDosServicos(db,tipo,bs.map(b=>b.service_id)),personalizacoes(db,operatorId,tipo)]);
      for(const b of bs){const base=bases.get(b.service_id),p=prefs.get(b.service_id); if(base&&!base.dono&&(p||base.ids.length||base.explicito)&&!(p??base.ids).includes(b.region_id))locaisFora.add(b.id);}
    }
    const todas = todasBrutas.filter(b=>off.has(chave(b))||locaisFora.has(b.id));
    if (!todas.length) return fora;
    const minhas = await servicosDoOperador(operatorId, todas, db);
    const desligadas = todas.filter((b) => !minhas.has(b.service_id));
    const ids = new Set(desligadas.map((b) => b.id)), grupos = new Set(pedido ? unicos(desligadas.map((b) => b.order_group_id)) : []);
    for (const b of reservas) if (ids.has(b.id) || grupos.has(b.order_group_id)) fora.add(b.id);
    return fora;
  } catch (e) { falhou('filtro de reservas', e); return new Set(); }
}

// O mesmo para as cotações. Set(cotacao.id). Sob medida (sem passeio nem rota do
// catálogo) não tem chave em Serviços: valem a modalidade (quem só voa não recebe
// pedido de buggy) e os veículos e opcionais pedidos: quem não trabalha com um deles
// também não recebe. Nem quem está com o tipo bloqueado pela Turiva. O que ela já respondeu fica. Na ida e volta, só a ida
// guarda a rota: a volta acompanha.
export async function cotacoesDesligadas(tipo, ids, operatorId, db = supabase) {
  const [service_type, tabela, coluna, mais] = tipo === 'passeio' ? ['tour', 'tour_quotes', 'tour_id', ', vehicle_type'] : ['transfer', 'transfer_quotes', 'route_id', ''];
  const lista = unicos(ids);
  if (!lista.length) return new Set();
  try {
    const [off, bloqueios, ...semMeios] = await Promise.all([desligadosDe(operatorId, db), bloqueiosDasAgencias([operatorId], db), modaisDesligados([operatorId], db), modaisDesligados([operatorId], db, { exclusivos: false })]);
    const [semMeio, desligou] = semMeios.map((m) => m.get(operatorId)), bloqueado = !!bloqueios.get(operatorId)?.has(service_type);
    const pares = tipo === 'passeio' ? [] : await trechosDoGrupo(lista, db);
    const cotacoes = (await emLotes(unicos([...lista, ...pares.map((p) => p.quote_id)]), (l) => db.from(tabela).select(`id, region_id, quoted_by_user_id, special_notes, ${coluna}${mais}`).in('id', l)))
      .map((q) => ({ id: q.id, region_id:q.region_id, dela: q.quoted_by_user_id === operatorId, service_type, service_id: q[coluna], vehicle_type: q.vehicle_type, special_notes: q.special_notes }));
    const grupo = new Map(pares.map((p) => [p.quote_id, p.group_id])), rotaDoGrupo = new Map(cotacoes.filter((q) => q.service_id && grupo.has(q.id)).map((q) => [grupo.get(q.id), q.service_id]));
    for (const q of cotacoes) q.service_id ||= rotaDoGrupo.get(grupo.get(q.id));
    const semVeiculo = await semOsVeiculos(cotacoes, [operatorId], db);
    const locaisFora=new Set(), comLocal=cotacoes.filter(q=>q.service_id&&q.region_id);
    if(comLocal.length){
      const [bases,prefs]=await Promise.all([locaisPadraoDosServicos(db,service_type,comLocal.map(q=>q.service_id)),personalizacoes(db,operatorId,service_type)]);
      for(const q of comLocal){const base=bases.get(q.service_id),p=prefs.get(q.service_id);if(base&&!base.dono&&(p||base.ids.length||base.explicito)&&!(p??base.ids).includes(q.region_id))locaisFora.add(q.id);}
    }
    if (!locaisFora.size && !bloqueado && !semVeiculo.size && !semMeio && ![...off].some((k) => k.startsWith(service_type))) return new Set();
    const meios = semMeio ? await modaisDasCotacoes(cotacoes, db) : new Map();
    // Pedido combinado (buggy + helicóptero): a falta de liberação do voo não conta.
    const naoFaz = (pedidos) => [...(pedidos || [])].some((m) => (pedidos.size > 1 ? desligou : semMeio)?.has(m));
    const candidatas = cotacoes.filter((q) => locaisFora.has(q.id) || bloqueado || (q.service_id && off.has(chave(q))) || naoFaz(meios.get(q.id)) || semVeiculo.get(q.id)?.has(operatorId));
    if (!candidatas.length) return new Set();
    const minhas = await servicosDoOperador(operatorId, candidatas, db);
    const desligadas = new Set(candidatas.filter((q) => !minhas.has(q.service_id)).map((q) => q.id));
    const grupos = new Set(pares.filter((p) => desligadas.has(p.quote_id)).map((p) => p.group_id));
    for (const p of pares) if (grupos.has(p.group_id)) desligadas.add(p.quote_id);
    const respondidas = new Set(cotacoes.filter((q) => q.dela).map((q) => q.id));
    return new Set(lista.filter((id) => desligadas.has(id) && !respondidas.has(id)));
  } catch (e) { falhou('filtro de cotações', e); return new Set(); }
}
export async function trechosDoGrupo(ids, db) {
  try {
    const ler = (coluna) => (l) => db.from('turiva_transfer_quote_group_legs').select('quote_id, group_id').in(coluna, l);
    const grupos = unicos((await emLotes(ids, ler('quote_id'))).map((p) => p.group_id));
    return grupos.length ? await emLotes(grupos, ler('group_id')) : [];
  } catch { return []; }
}

import { padraoPasseio, padraoRota, mapaPersonalizacoes } from './locaisServico.js';
// Quais regiões têm o que vender E quem atenda AGORA: passeio, translado
// vaga ou veículo de aluguel cadastrados na cidade, com agência ativa trabalhando nela. Sem agência
// não conta: o pedido chegaria sem ninguém para aceitar e executar. A cidade abre
// e fecha sozinha conforme esses cadastros mudam. Veículo da frota não entra: ele é
// da agência, que o leva a qualquer cidade que atende.
import { supabase } from '../supabase.js';
import { leitorDeEscolhas, lerTudo } from './escolhas.js';
import { modaisDesligados } from './modalidades.js';
import { precosLiberados } from './precosAgencia.js';
import { regiaoDaLinha } from './regionScope.js';

const VALE_POR = 60_000;
let guardado = null;   // { em, promessa }

/**
 * Conta pura. `agencias`: só as que podem aceitar pedidos hoje, com as cidades
 * delas; `semCotacao`: as que não respondem cotação; `sobCotacao`: os serviços
 * sem preço fixo, que só valem onde há quem responda; `comPreco`: 'agência|serviço' em
 * que ela mesma definiu o valor (tela Preços) e não precisa responder cotação; `semMeio`: as modalidades
 * que cada agência não faz (passeio de buggy não abre a cidade de quem só voa);
 * `desligado`: (agência, tipo, serviço) → ela não escolheu ou desligou o serviço; sem o
 * serviço, a Turiva não liberou aquele tipo para ela.
 */
export function regioesAtendidas({ passeiosVisiveis, rotasVisiveis, passeios, rotas, categorias, agencias, vagas, semCotacao = [], sobCotacao = new Set(), comPreco = new Set(), semMeio = new Map(), desligado = () => false, locaisTour=new Map(), locaisTransfer=new Map() }) {
  const caladas = new Set(semCotacao), lista = (agencias || []).map((u) => ({ id: u.id, cidades: new Set(u.region_ids || []) }));
  // Agência que não trabalha com meio nenhum (acabou de entrar) não responde cotação.
  const meios = [...new Set([...(categorias || []).map((c) => c.modal), ...(rotas || []).map((r) => r.transfers?.modal)].filter(Boolean))];
  const semTrabalho = (u) => (meios.length > 0 && meios.every((m) => semMeio.get(u.id)?.has(m))) || (desligado(u.id, 'tour') && desligado(u.id, 'transfer'));
  const comCotacao = new Set(lista.filter((u) => !caladas.has(u.id) && !semTrabalho(u)).flatMap((u) => [...u.cidades]));
  const categoria = new Map((categorias || []).map((c) => [c.id, c]));
  // Estacionamento: quem atende é o dono da vaga, então não depende de agência.
  const atendidas = new Set((vagas || []).map((v) => v.region_id).filter(Boolean));
  // Serviço de agência vale onde ele foi cadastrado E a agência ainda atende.
  const somar = (tipo, s, dono, ids, meio) => {
    const quem = lista.filter((u) => (dono ? u.id === dono && !desligado(u.id, tipo) : !desligado(u.id, tipo, s.id)) && !(sobCotacao.has(s.id) && caladas.has(u.id) && !comPreco.has(`${u.id}|${s.id}`)) && !semMeio.get(u.id)?.has(meio));
    for(const u of quem){const personalizados=(tipo==='tour'?locaisTour:locaisTransfer).get(u.id+'|'+s.id);for(const id of (dono?ids:personalizados??ids))if(u.cidades.has(id))atendidas.add(id);}
  };
  for (const p of passeios || []) {
    if (!passeiosVisiveis.has(p.id)) continue;
    const cats = [p.category_id, ...(p.category_ids || [])].filter(Boolean);
    // Passeio da Turiva segue os municípios das categorias (migration 103).
    somar('tour', p, p.owner_operator_id, padraoPasseio(p,cats.flatMap((c) => categoria.get(c)?.region_ids || [])), categoria.get(p.category_id)?.modal);
  }
  for (const r of rotas || []) if (rotasVisiveis.has(r.id)) somar('transfer', r, r.owner_operator_id, padraoRota(r), r.transfers?.modal);
  return { atendidas, comCotacao };
}

async function calcular(db) {
  // Importadas aqui: as rotas usam serviços, e não o contrário.
  const [{ listarPasseios }, { listarRotas }, { agenciasParadas }, { agenciasSemCotacao }] = await Promise.all([import('../routes/tours.js'), import('../routes/transfers.js'), import('./catalogoAgencia.js'), import('./mensalidade.js')]);
  const ler = async (consulta) => { const { data, error } = await consulta; if (error) throw error; return data || []; };
  const { cidadesComAluguel } = await import('./aluguel.js');
  const [alugueis, vp, vr, passeios, rotas, categorias, vagas, ativas, paradas, semCotacao, semMeio, desligado, precos, locaisTour, locaisTransfer] = await Promise.all([
    // Já vem só o que está no ar, de agência em dia; se falhar, a cidade segue pelos outros serviços.
    cidadesComAluguel(db).catch((e) => { console.error('[regioes] aluguel:', e.message); return []; }),
    listarPasseios({}), listarRotas({}, { repetidas: true }),
    ler(db.from('tours').select('id, owner_operator_id, region_id, region_ids, display_region_ids, category_id, category_ids').eq('is_active', true)),
    ler(db.from('transfer_routes').select('id, owner_operator_id, display_region_ids, transfers ( region_id, region_ids, modal )').eq('is_active', true)),
    ler(db.from('categories').select('id, region_ids, modal')),
    ler(db.from('parking_lots').select('region_id').eq('is_active', true)),
    ler(db.from('users').select('id, region_ids').eq('user_type', 'operator').eq('is_active', true)),
    agenciasParadas(), agenciasSemCotacao(), modaisDesligados(null, db), leitorDeEscolhas(null, db),
    precosLiberados(db).then((ok) => (ok ? lerTudo(() => db.from('agencia_precos').select('id, operator_id, service_id').eq('ativo', true).not('preco', 'is', null)) : [])),
    mapaPersonalizacoes(db,'tour'),mapaPersonalizacoes(db,'transfer'),
  ]);
  const fora = new Set(paradas), agencias = ativas.filter((u) => !fora.has(u.id));
  const ids = (l) => new Set((l || []).map((x) => x.id));
  return regioesAtendidas({ passeiosVisiveis: ids(vp), rotasVisiveis: ids(vr), passeios, rotas, categorias, agencias, vagas: [...vagas, ...alugueis],
    semCotacao, semMeio, desligado, locaisTour, locaisTransfer, sobCotacao: ids([...(vp || []), ...(vr || [])].filter((x) => x.quote_only || x.fixo_na_loja)), comPreco: new Set(precos.map((p) => `${p.operator_id}|${p.service_id}`)) });
}

/** { atendidas, comCotacao }, guardado por 1 minuto. */
export function regioesComServico(db = supabase) {
  if (guardado && Date.now() - guardado.em < VALE_POR) return guardado.promessa;
  const promessa = calcular(db);
  guardado = { em: Date.now(), promessa };
  promessa.catch(() => { if (guardado?.promessa === promessa) guardado = null; });
  return promessa;
}
export const esquecerRegioesComServico = () => { guardado = null; };

/**
 * A lista completa para o seletor do cliente. Região atendida vai inteira, com
 * `sem_cotacao` quando ninguém de lá responde cotação; a sem serviço vai só com o
 * nome e `sem_servico`, para aparecer sem ser tocável.
 */
export const marcarSemServico = (regioes, { atendidas, comCotacao }) => regioes.map((r) => (atendidas.has(r.id) ? (comCotacao.has(r.id) ? r : { ...r, sem_cotacao: true })
  : { id: r.id, name: r.name, city: r.city, state: r.state, catalog_only: r.catalog_only === true, sem_servico: true,
    center_latitude: r.center_latitude, center_longitude: r.center_longitude }));

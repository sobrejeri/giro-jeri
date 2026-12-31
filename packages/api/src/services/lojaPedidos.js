import { conferirLocal } from './locaisServico.js';
// Pedidos feitos DENTRO da loja de uma agência (/loja/<@>). São exclusivos dela:
// nenhuma outra agência vê, cota ou é avisada. Sem linha em loja_pedidos, a
// cotação é comum e segue a regra de sempre.
import { createHash, randomUUID } from 'node:crypto';
import { supabase } from '../supabase.js';
import { lerLoja, SINAL_PADRAO } from '../lib/lojaAgencia.js';
import { hojeFortaleza, somarDias } from '../lib/mensalidade.js';
import { agenciaBloqueada, noCompleto, semCotacao, semTabela } from './mensalidade.js';
import { conferirCompra, conferirDia } from './catalogoAgencia.js';
import { catalogoDaTuriva, donosDosServicos, lerTudo, preferenciasDa, servicosBloqueados } from './escolhas.js';
import { modaisDesligados, servicosDosModais } from './modalidades.js';
import { PESSOA, precosProprios, serve, veiculosComAEscolha } from './precosAgencia.js';
import { cotacoesDesligadas, trechosDoGrupo } from './servicoDesligado.js';
import { podeVerCotacao } from '../lib/servicoAgencia.js';
import { nomeDoTipo } from '../lib/tipoServico.js';
import { filtrarCotacoesDaRegiao, regioesDaAgencia, podeAtenderRegiao, filtrarPasseiosDaRegiao, filtrarRotasDaRegiao, REGIAO_FORA } from './regionScope.js';

const erro = (status, message) => Object.assign(new Error(message), { status, cliente: true });
export const SLUG_LOJA = /^@?[a-z0-9][a-z0-9._-]{0,79}$/i;

// A agência da loja, só se ela pode receber pedido agora. O endereço vem do
// cliente; quem decide é o servidor.
export async function agenciaDaLoja(slug, db = supabase) {
  const s = String(slug || '').toLowerCase().trim().replace(/^@/, '');
  if (!SLUG_LOJA.test(s)) return null;
  for (const campo of ['partner_slug', 'username']) {
    const { data, error } = await db.from('users').select('id, full_name, username, partner_slug, store_settings')
      .eq(campo, s).eq('user_type', 'operator').eq('is_active', true).maybeSingle();
    if (error && error.code !== '42703') throw error;
    if (data) return { ...data, loja: lerLoja(data.store_settings) };
  }
  return null;
}

// Reserva o pedido para a agência ANTES de a cotação existir e devolve o id que
// ela vai usar: assim nunca há um instante em que as outras agências a vejam.
export async function reservarPedido(tipo, slug, db = supabase, id = randomUUID(), dia = null, regionId = null) {
  const a = await agenciaDaLoja(slug, db);
  if (!a || !a.loja.active || !a.loja.personalizada || await agenciaBloqueada(a.id, db)) {
    throw erro(409, 'Esta loja não está recebendo pedidos agora.');
  }
  if (regionId && !podeAtenderRegiao(await regioesDaAgencia(db, { id: a.id, user_type: 'operator' }), regionId)) throw erro(409, REGIAO_FORA);
  if (a.loja.servicos_bloqueados.includes(tipo === 'passeio' ? 'tour' : 'transfer')) throw erro(409, `Esta loja não trabalha com ${tipo === 'passeio' ? 'passeios' : 'translados'}. Escolha outro serviço.`);
  if (await semCotacao(a.id, db)) throw erro(409, 'Esta agência trabalha com valores fixos. Escolha um dos serviços da loja ou fale com ela pelo WhatsApp.');
  await conferirDia(a.id, dia, db);
  const cotacao_id = id;
  const { error } = await db.from('loja_pedidos').insert({ tipo, cotacao_id, operator_id: a.id });
  if (semTabela(error)) throw erro(503, 'Os pedidos pela loja ainda não foram liberados. Fale com a agência pelo WhatsApp.');
  if (error) throw error;
  return { id: cotacao_id, agencia: a };
}

// Com que veículos se faz cada serviço: Map('tour:<id>' | 'transfer:<id>' → [veículo]).
// Só os de transporte e no ar; opcional (guia, fotógrafo) não leva ninguém. Fica de
// fora do mapa (não depende da frota) o passeio sem preço por veículo e a rota de um
// meio que ainda não tem veículo. Rota sem preço por veículo aceita qualquer um do
// meio dela que faça translado, os da Turiva e os da própria agência (`dono`).
export async function veiculosDosServicos(dono = null, db = supabase) {
  const [regras, veiculos, rotas, translados] = await Promise.all([
    lerTudo(() => db.from('vehicle_pricing_rules').select('id, service_type, service_id, vehicle_id').eq('is_active', true)),
    lerTudo(() => db.from('vehicles').select('id, modal, is_transport, is_transfer_allowed, owner_operator_id, approval_status').eq('is_active', true)),
    lerTudo(() => db.from('transfer_routes').select('id, transfer_id, owner_operator_id').is('owner_operator_id', null)),
    lerTudo(() => db.from('transfers').select('id, modal')),
  ]);
  const frota = veiculos.filter((v) => v.is_transport !== false), servem = new Set(frota.map((v) => v.id)), por = new Map();
  for (const r of regras) if (r.service_id && servem.has(r.vehicle_id)) { const k = `${r.service_type}:${r.service_id}`; por.set(k, [...(por.get(k) || []), r.vehicle_id]); }
  const meio = new Map(translados.map((t) => [t.id, t.modal])), livres = frota.filter((v) => v.is_transfer_allowed !== false && (!v.owner_operator_id || (v.owner_operator_id === dono && v.approval_status === 'approved')));
  for (const r of rotas) if (!por.has(`transfer:${r.id}`)) { const m = meio.get(r.transfer_id), ids = livres.filter((v) => !m || !v.modal || v.modal === m).map((v) => v.id); if (ids.length) por.set(`transfer:${r.id}`, ids); }
  return por;
}

// O contrário: os veículos que fazem cada serviço da Turiva e não têm valor nem da
// Turiva nem da agência. No plano Completo eles entram sob cotação. Fica de fora o que
// o Admin desligou no serviço e o que a agência já definiu ou disse que não faz (`meus`).
async function veiculosSemValor(dono, [passeios, rotas], db) {
  const [regras, veiculos, tours, categorias, trechos, translados] = await Promise.all([
    lerTudo(() => db.from('vehicle_pricing_rules').select('id, service_type, service_id, vehicle_id')),
    lerTudo(() => db.from('vehicles').select('*').eq('is_active', true)),
    lerTudo(() => db.from('tours').select('*').eq('is_active', true).is('owner_operator_id', null)),
    lerTudo(() => db.from('categories').select('*')),
    lerTudo(() => db.from('transfer_routes').select('*').eq('is_active', true).is('owner_operator_id', null)),
    lerTudo(() => db.from('transfers').select('id, modal')),
  ]);
  const frota = veiculos.filter((v) => v.is_transport !== false && (!v.owner_operator_id || (v.owner_operator_id === dono && v.approval_status === 'approved')));
  const citados = new Map(), por = new Map(), meio = (l) => new Map(l.map((x) => [x.id, x.modal]));
  for (const r of regras) if (r.service_id) { const k = `${r.service_type}:${r.service_id}`; citados.set(k, (citados.get(k) || new Set()).add(r.vehicle_id)); }
  const juntar = (tipo, s, modal, meus) => {
    const k = `${tipo}:${s.id}`, com = citados.get(k) || new Set();
    // Rota sem preço por veículo: a frota toda já sai pelo valor da rota.
    if (tipo === 'transfer' && !com.size && Number(s.default_price) > 0) return;
    const ids = frota.filter((v) => serve(v, tipo, modal, dono) && !com.has(v.id) && !meus?.has(v.id)).map((v) => v.id);
    if (ids.length) por.set(k, { ids, sozinho: tipo === 'transfer' || !s.is_shared_enabled });
  };
  const doPasseio = meio(categorias), daRota = meio(translados);
  for (const s of tours) if (!s.quote_only && s.is_private_enabled !== false) juntar('tour', s, doPasseio.get(s.category_id), passeios.get(s.id));
  for (const s of trechos) if (!s.quote_only) juntar('transfer', s, daRota.get(s.transfer_id), rotas.get(s.id));
  return por;
}

// O que aparece na loja sai de um lugar só: a tela Serviços (a regra de cada agência
// está em escolhas.js). Aqui, o que ficou de fora: passeios, rotas e veículos
// desligados, os veículos restritos que o admin não liberou para ela, o serviço que
// nenhum veículo da frota dela faz e tudo o que é de uma modalidade que ela não opera
// (`doMeio`: vale também para o que a própria agência criou). O que a Turiva não liberou
// para ela (`bloqueados`: tipos inteiros) entra em `doMeio` pelo mesmo motivo.
// Conta também a tela Preços: veículo desligado num serviço não o faz, e o que ela
// acrescentou faz. `comPrecos: false` = só a tela Serviços (é o que a de Preços lista).
// No plano Completo: `comCotacao`, os serviços com veículo da frota dela sem valor; e
// `soCotacao`, os que só têm esses (não dá para reservar na hora, só pedir o valor).
// O contrário é `fixados`: sob cotação no catálogo e com valor que a agência definiu
// (id → o menor deles). Na loja dela saem com preço fixo, em qualquer plano.
export async function foraDaLoja(operatorId, db = supabase, { comPrecos = true } = {}) {
  const [prefs, restritos, frota, meus, bloqueio] = await Promise.all([
    preferenciasDa(operatorId, db).catch((e) => { console.error('[loja] preferências:', e?.message); return null; }),
    db.from('vehicles').select('id').eq('requires_opt_in', true),
    veiculosDosServicos(operatorId, db),
    comPrecos ? Promise.all(['tour', 'transfer'].map((t) => precosProprios(operatorId, t, null, db))) : [new Map(), new Map()],
    servicosBloqueados(operatorId, db),
  ]);
  if (!prefs) return null;
  await aplicarEscolhas(frota, meus, db);
  const comPreco = await cotadosComPreco(meus, db);
  const semValor = await semCotacao(operatorId, db) ? new Map() : await veiculosSemValor(operatorId, meus, db);
  const de = (tipo, ligado) => prefs.filter((p) => p.entity_type === tipo && (p.is_active !== false) === ligado).map((p) => p.entity_id);
  const liberados = new Set(de('vehicle', true));
  const semLiberacao = (restritos.data || []).map((v) => v.id).filter((id) => !liberados.has(id));
  // Meio desligado: some da vitrine e não passa na compra. Aqui a falha de leitura
  // é erro mesmo, senão a loja voltaria a mostrar o que a agência não opera.
  const meios = [...((await modaisDesligados([operatorId], db)).get(operatorId) || [])];
  const doMeio = await servicosDosModais(meios, db);
  doMeio.passeios.push(...bloqueio.passeios); doMeio.rotas.push(...bloqueio.rotas);
  let porModal = [];
  if (meios.length) {
    const { data, error } = await db.from('vehicles').select('id').in('modal', meios).eq('is_transport', true);
    if (error) throw error;
    porModal = (data || []).map((v) => v.id);
  }
  const juntar = (...l) => [...new Set(l.flat())];
  const veiculos = juntar(de('vehicle', false), semLiberacao, porModal), semVeiculo = new Set(veiculos);
  const id = (k) => k.slice(k.indexOf(':') + 1), naFrota = (ids) => (ids || []).some((v) => !semVeiculo.has(v));
  const comCotacao = [...semValor].filter(([, s]) => naFrota(s.ids)).map(([k]) => k), cota = new Set(comCotacao);
  const parados = [...frota].filter(([, ids]) => !naFrota(ids)).map(([k]) => k);
  const semFrota = (tipo) => parados.filter((k) => k.startsWith(tipo + ':') && !cota.has(k)).map(id);
  // Sem veículo com valor; o passeio que nunca teve nenhum só conta se não sai no compartilhado.
  const soCotacao = [...parados.filter((k) => cota.has(k)), ...comCotacao.filter((k) => !frota.has(k) && semValor.get(k).sozinho)].map(id);
  return { passeios: juntar(de('tour', false), doMeio.passeios, semFrota('tour')), rotas: juntar(de('transfer', false), doMeio.rotas, semFrota('transfer')),
    veiculos, bloqueados: bloqueio.tipos, doMeio: juntar(doMeio.passeios, doMeio.rotas), comCotacao: comCotacao.map(id), soCotacao,
    fixados: Object.fromEntries(comPreco.map(([s, l]) => [s, l.filter(([v]) => v === PESSOA || !semVeiculo.has(v)).map(([, preco]) => preco)]).filter(([, l]) => l.length).map(([s, l]) => [s, Math.min(...l)])) };
}
// Serviços sob cotação da Turiva em que a agência pôs preço: [serviço, [[veículo | pessoa, valor]]].
// Opcional (guia) não conta: sozinho não vende o serviço.
async function cotadosComPreco([passeios, rotas], db) {
  if (!passeios.size && !rotas.size) return [];
  const doAr = new Set((await lerTudo(() => db.from('vehicles').select('id, is_transport').eq('is_active', true))).filter((v) => v.is_transport !== false).map((v) => v.id)), saida = [];
  for (const [tabela, meus] of [['tours', passeios], ['transfer_routes', rotas]]) {
    const ids = [...meus].filter(([, m]) => [...m.values()].some((p) => p.ativo && p.preco > 0)).map(([id]) => id);
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await db.from(tabela).select('*').eq('quote_only', true).in('id', ids.slice(i, i + 100));
      if (error?.code === '42703') break; // banco sem a marca de cotação
      if (error) throw error;
      for (const s of data || []) if (!s.owner_operator_id) saida.push([s.id, [...meus.get(s.id)].filter(([v, p]) => p.ativo && p.preco > 0 && (v === PESSOA ? s.is_shared_enabled : doAr.has(v))).map(([v, p]) => [v, p.preco])]);
    }
  }
  return saida;
}
// Passeio que também sai no compartilhado não some por ter os veículos desligados: a
// agência só deixou de oferecer o privativo.
async function aplicarEscolhas(frota, [passeios, rotas], db) {
  const comDesligado = [...passeios].filter(([, m]) => [...m.values()].some((p) => !p.ativo)).map(([id]) => id), compartilhado = new Set();
  for (let i = 0; i < comDesligado.length; i += 100) {
    const { data, error } = await db.from('tours').select('id').eq('is_shared_enabled', true).in('id', comDesligado.slice(i, i + 100));
    if (error) throw error;
    for (const t of data || []) compartilhado.add(t.id);
  }
  // Acrescentado e fora do ar (o próprio, ainda em aprovação) não leva ninguém, nem opcional.
  if (!passeios.size && !rotas.size) return;
  const noAr = new Set((await lerTudo(() => db.from('vehicles').select('id, is_transport').eq('is_active', true))).filter((v) => v.is_transport !== false).map((v) => v.id));
  for (const [tipo, meus] of [['tour', passeios], ['transfer', rotas]]) for (const [id, m] of meus) {
    const k = `${tipo}:${id}`;
    if (frota.has(k)) frota.set(k, veiculosComAEscolha(frota.get(k), compartilhado.has(id) ? new Map([...m].filter(([, p]) => p.ativo)) : m).filter((v) => noAr.has(v)));
  }
}
/** Loja que ainda não passou pela etapa da frota: nada da Turiva aparece nela. */
export async function nadaNaLoja(operatorId, db = supabase) {
  const [turiva, bloqueio, veiculos] = await Promise.all([catalogoDaTuriva(db), servicosBloqueados(operatorId, db), lerTudo(() => db.from('vehicles').select('id, owner_operator_id').is('owner_operator_id', null))]);
  return { ...turiva, veiculos: veiculos.map((v) => v.id), bloqueados: bloqueio.tipos, doMeio: [...bloqueio.passeios, ...bloqueio.rotas], comCotacao: [], soCotacao: [], fixados: {} };
}

/** Serviço de valor fixo que, na loja desta agência, só sai por cotação. */
export const SO_NA_LOJA = { quote_only: true, so_na_loja: true };
/** E o contrário: sob cotação no catálogo, com preço da agência na loja dela. */
export const FIXO_NA_LOJA = { quote_only: false, fixo_na_loja: true };

// Catálogo de passeios da Turiva visto pela agência: `na_loja` = ligado em
// Serviços e com veículo na frota (no plano Essencial, só os de valor fixo); o de modalidade desligada nem
// entra na lista, como na tela Serviços. `ordem` é a arrumação feita
// em "Minha loja"; o que não está nela segue a ordem do catálogo. `preco_na_loja` é o
// valor por pessoa que ela definiu (senão, o da Turiva). `so_na_loja`: tem preço no
// catálogo, mas a frota dela só faz sob cotação. `fixo_na_loja`: o contrário.
export async function passeiosDaLoja(operatorId, { ordem, fora, db = supabase } = {}) {
  const montar = () => db.from('tours').select('*').eq('is_active', true);
  const ler = (q) => q.order('display_order', { ascending: true });
  const [desligado, soFixos, lido, meus] = await Promise.all([fora === undefined ? foraDaLoja(operatorId, db) : fora, semCotacao(operatorId, db), ler(montar().is('owner_operator_id', null)), precosProprios(operatorId, 'tour', null, db)]);
  let { data, error } = lido;
  if (error?.code === '42703') ({ data, error } = await ler(montar()));
  if (error) throw error;
  const off = new Set(desligado?.passeios), cota = new Set(desligado?.soCotacao), semMeio = new Set(desligado?.doMeio), lugar = new Map((ordem || []).map((id, i) => [id, i]));
  const pos = (t) => lugar.get(t.id) ?? Infinity, fixados = desligado?.fixados || {};
  return (await filtrarPasseiosDaRegiao(db, { id: operatorId, user_type: 'operator' }, data)).filter((t) => !semMeio.has(t.id)).map((t) => ({ ...t, ...(cota.has(t.id) ? SO_NA_LOJA : fixados[t.id] ? FIXO_NA_LOJA : {}), na_loja: !off.has(t.id) && !(soFixos && t.quote_only && !fixados[t.id]), preco_na_loja: fixados[t.id] ? meus.get(t.id)?.get(PESSOA)?.preco ?? fixados[t.id] : t.is_shared_enabled === false ? t.shared_price_per_person : meus.get(t.id)?.get(PESSOA)?.preco ?? t.shared_price_per_person }))
    .sort((a, b) => (pos(a) === pos(b) ? 0 : pos(a) - pos(b)));
}

// Somente loja personalizada exibe rotas e pode ser lançada sem passeios.
export function rotasElegiveisLoja(rotas, veiculos, regras, fora, soFixos){
  const off=new Set(fora.rotas||[]), cota=new Set(fora.soCotacao||[]), frotaOff=new Set(fora.veiculos||[]);
  const frota=veiculos.filter(v=>v.is_active!==false&&v.is_transport!==false&&v.is_transfer_allowed!==false&&!frotaOff.has(v.id));
  if(!frota.length)return [];
  return rotas.filter(r=>{
    if(r.is_active===false||off.has(r.id)||(soFixos&&r.quote_only&&!fora.fixados?.[r.id]))return false;
    const permitidos=new Set(frota.filter(v=>!r.modal||v.modal===r.modal).map(v=>v.id));
    if(!permitidos.size)return false;
    if(cota.has(r.id))return true;
    const precos=regras.filter(p=>p.service_id===r.id);
    return precos.length ? precos.some(p=>permitidos.has(p.vehicle_id)) : !!r.quote_only || Number(r.default_price)>0;
  });
}
/** Rotas que a agência atende hoje: as da Turiva nas cidades dela e as que ela criou. */
export async function rotasDaAgencia(operatorId, db=supabase){
  const user={id:operatorId,user_type:'operator'};
  const [fora,soFixos,rotas,veics]=await Promise.all([
    foraDaLoja(operatorId,db),semCotacao(operatorId,db),
    db.from('transfer_routes').select('*,transfers(id,modal,region_id,region_ids)').eq('is_active',true),
    db.from('vehicles').select('*').eq('is_active',true),
  ]);
  if(!fora||rotas.error||veics.error)throw rotas.error||veics.error||new Error('Não foi possível verificar a frota da loja.');
  const disponiveis=await filtrarRotasDaRegiao(db,user,(rotas.data||[]).filter(r=>!r.owner_operator_id||(r.owner_operator_id===operatorId&&r.approval_status==='approved')));
  if(!disponiveis.length)return [];
  const {data:regras,error}=await db.from('vehicle_pricing_rules').select('service_id,vehicle_id').eq('is_active',true).eq('service_type','transfer').in('service_id',disponiveis.map(r=>r.id));
  if(error)throw error;
  // Veículo que a agência acrescentou na tela Preços também faz a rota.
  const com=new Set((regras||[]).map(r=>r.service_id)), meus=[...await precosProprios(operatorId,'transfer',null,db)].filter(([id])=>com.has(id))
    .flatMap(([service_id,m])=>[...m].filter(([,p])=>p.ativo).map(([vehicle_id])=>({service_id,vehicle_id})));
  const cota=new Set(fora.soCotacao||[]);
  return rotasElegiveisLoja(disponiveis.map(r=>({...r,...(cota.has(r.id)?SO_NA_LOJA:{}),modal:r.transfers?.modal||r.modal})),(veics.data||[]).filter(v=>!v.owner_operator_id||(v.owner_operator_id===operatorId&&v.approval_status==='approved')),[...(regras||[]),...meus],fora,soFixos);
}
export const contarRotasLoja=async(operatorId, db=supabase)=>(await rotasDaAgencia(operatorId,db)).length;

// Compra direta feita DENTRO da loja: a reserva nasce com a agência ou não nasce.
// Nunca cai na fila das outras, mesmo com a mensalidade vencida no meio da compra.
export async function agenciaDaCompra(slug, itens, db = supabase) {
  const a = await agenciaDaLoja(slug, db);
  if (!a || !a.loja.active || !a.loja.personalizada || await agenciaBloqueada(a.id, db)) {
    throw erro(409, 'Esta loja não está recebendo pedidos agora.');
  }
  const fora = await foraDaLoja(a.id, db);
  // O que a própria agência criou não passa pela tela Serviços.
  const proprios = await conferirCompra(itens, a.id, db);
  const regioes = await regioesDaAgencia(db, { id: a.id, user_type: 'operator' });
  for (const it of itens || []) {
    if (it.region_id && !podeAtenderRegiao(regioes, it.region_id)) throw erro(409, REGIAO_FORA);
    if (fora?.doMeio.includes(it.service_id) || (it.service_type === 'tour' && !proprios.has(it.service_id) && fora?.passeios.includes(it.service_id))
      || (it.service_type === 'transfer' && fora?.rotas.includes(it.service_id))
      || (it.vehicles || []).some((v) => v.qty > 0 && fora?.veiculos.includes(v.vehicle_id))) {
      throw erro(409, 'Um dos itens não está mais disponível nesta loja. Remova e escolha outro.');
    }
    if(it.service_id && ['tour','transfer'].includes(it.service_type)) await conferirLocal(db,it.service_type,it.service_id,it.region_id,a.id);
    if (!proprios.has(it.service_id) && fora?.soCotacao?.includes(it.service_id)) throw erro(409, 'Um dos itens só sai por cotação nesta loja. Remova e peça o valor à agência.');
  }
  return a;
}
// Marca as reservas como da loja: contam nos resultados dela, e as mensagens ao
// cliente abrem a loja. É também o que zera a comissão no plano Completo (quem
// decide é o banco, na hora): por isso insiste e, se não der, avisa o admin. A
// reserva já existe e já é da agência, então a compra nunca cai por isso.
export async function marcarReservasDaLoja(reservas, operatorId, db = supabase, { avisar, espera = 400 } = {}) {
  const linhas = (reservas || []).map((b) => ({ tipo: nomeDoTipo(b.service_type), cotacao_id: b.id, operator_id: operatorId }));
  if (!linhas.length) return true;
  let erroFinal = null;
  for (let n = 0; n < 3; n++) {
    if (n) await new Promise((ok) => setTimeout(ok, espera * n));
    let error;
    try { ({ error } = await db.from('loja_pedidos').insert(linhas)); } catch (e) { error = e; }
    // Repetida = a tentativa anterior entrou e só a resposta se perdeu.
    if (!error || semTabela(error) || error.code === '23505') return true;
    erroFinal = error;
  }
  console.error('[loja] marca da reserva falhou:', erroFinal?.message, linhas.map((l) => l.cotacao_id).join());
  const enviar = avisar || (await import('./notify.js')).notifyAdmins;
  enviar({ title: 'Loja da agência: confira a comissão', body: `A reserva ${reservas.map((b) => b.booking_code || b.id).join(', ')} foi feita na loja da agência, mas não ficou marcada. Se ela está no plano Completo, não cobre comissão.` });
  return false;
}

// Vendas da loja própria no plano Completo: a Turiva não cobra comissão. Vale a
// marca gravada no dia do pedido, da cotação (service_id) ou da compra (id), e só
// enquanto quem atende é a agência dona da loja. Devolve os ids das reservas.
export const vendasSemComissao = (reservas, db = supabase) => marcadas(reservas, db, true);
// Todas as que vieram da loja da própria agência, com ou sem comissão.
export const vendasDaLoja = (reservas, db = supabase) => marcadas(reservas, db, false);
async function marcadas(reservas, db, soSemComissao) {
  const doPedido = await pedidosDasReservas(reservas, db, 'cotacao_id, operator_id', (q) => (soSemComissao ? q.eq('sem_comissao', true) : q));
  return new Set(doPedido.keys());
}
// Map(id da reserva → linha de loja_pedidos), só enquanto quem atende é a dona da
// loja. Sem a tabela ou a coluna (SQL pendente), vazio.
async function pedidosDasReservas(reservas, db, colunas, filtro) {
  const achados = new Map(), lista = (reservas || []).filter((b) => b?.id && b.operator_id);
  const chaves = [...new Set(lista.flatMap((b) => [b.id, b.service_id]).filter(Boolean))], pedidos = new Map();
  for (let i = 0; i < chaves.length; i += 100) {
    const { data, error } = await filtro(db.from('loja_pedidos').select(colunas)).in('cotacao_id', chaves.slice(i, i + 100));
    if (semTabela(error) || error?.code === '42703') return achados;
    if (error) throw error;
    for (const d of data || []) pedidos.set(d.cotacao_id, d);
  }
  for (const b of lista) {
    const p = [b.id, b.service_id].map((k) => pedidos.get(k)).find((x) => x?.operator_id === b.operator_id);
    if (p) achados.set(b.id, p);
  }
  return achados;
}

// ── Sinal escolhido pela agência (migração 20261229100000) ──────────────────
// Plano Completo, venda na loja própria: a porcentagem do dia do pedido fica
// gravada pelo banco. Em todo o resto o sinal é o de sempre.
let sinalPronto = false, conferirSinal = 0;
export async function sinalLiberado(db = supabase) {
  if (db === supabase && (sinalPronto || Date.now() < conferirSinal)) return sinalPronto;
  const { error } = await db.from('loja_pedidos').select('sinal_bps').limit(1);
  if (db !== supabase) return !error;
  sinalPronto = !error; conferirSinal = Date.now() + 60_000;
  return sinalPronto;
}
/** Quanto a loja pede hoje, em %. Sem o plano Completo em dia, ou sem o SQL: 15. */
export async function sinalDaLoja(operatorId, loja, db = supabase) {
  if (!loja?.sinal_pct || loja.sinal_pct === SINAL_PADRAO || !(await noCompleto(operatorId, db)) || !(await sinalLiberado(db))) return SINAL_PADRAO;
  return loja.sinal_pct;
}
/** Põe `sinal_pct` nas reservas da lista que têm porcentagem própria. */
export async function anexarPctDoSinal(reservas, db = supabase) {
  const doPedido = await pedidosDasReservas(reservas, db, 'cotacao_id, operator_id, sinal_bps', (q) => q.eq('sem_comissao', true).not('sinal_bps', 'is', null));
  for (const b of reservas || []) if (doPedido.has(b?.id)) b.sinal_pct = doPedido.get(b.id).sinal_bps / 100;
  return reservas;
}
/** O mesmo nas cotações: o cliente vê quanto vai pagar antes de aceitar o preço. */
export async function anexarPctNasCotacoes(cotacoes, db = supabase) {
  try {
    const ids = (cotacoes || []).filter((q) => ['quoted', 'accepted'].includes(q.status)).map((q) => q.id);
    for (let i = 0; i < ids.length; i += 100) {
      const { data } = await db.from('loja_pedidos').select('cotacao_id, sinal_bps').in('cotacao_id', ids.slice(i, i + 100)).not('sinal_bps', 'is', null);
      for (const p of data || []) cotacoes.find((q) => q.id === p.cotacao_id).sinal_pct = p.sinal_bps / 100;
    }
  } catch { /* a lista abre igual, só sem o aviso */ }
  return cotacoes;
}

// Ida e volta: a referência do pedido sempre gera os mesmos dois ids, então
// reenviar (internet caiu na resposta) não cria outro par.
export function idDoTrecho(chave, direcao, userId) {
  const h = createHash('sha256').update(`${userId}:${chave}:${direcao}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// Os pedidos pela loja já funcionam neste banco? Enquanto a tabela não existe, a
// loja segue mandando o cliente para o WhatsApp da agência.
let liberado = false, conferir = 0;
export async function pedidosLiberados(db = supabase) {
  if (liberado || Date.now() < conferir) return liberado;
  const { error } = await db.from('loja_pedidos').select('cotacao_id').limit(1);
  liberado = !error; conferir = Date.now() + 60_000;
  return liberado;
}

// A cotação não chegou a existir: a reserva dela não conta como pedido.
export const soltarPedido = (tipo, id, db = supabase) => db.from('loja_pedidos').delete().eq('tipo', tipo).eq('cotacao_id', id);

// Map(cotacao_id → operator_id). Se a leitura falhar, falha: mostrar o pedido
// de uma loja para outra agência seria pior do que tentar de novo.
export async function donosDosPedidos(tipo, ids, db = supabase) {
  const donos = new Map(), lista = [...new Set((ids || []).filter(Boolean))];
  for (let i = 0; i < lista.length; i += 100) {
    const { data, error } = await db.from('loja_pedidos').select('cotacao_id, operator_id').eq('tipo', tipo).in('cotacao_id', lista.slice(i, i + 100));
    if (semTabela(error)) return donos;
    if (error) throw error;
    for (const d of data || []) donos.set(d.cotacao_id, d.operator_id);
  }
  return donos;
}

// Das cotações do site oficial, as que já são assunto da agência: ela respondeu,
// ou o pedido é de um serviço que ela criou.
// Rota que uma agência criou, pedida no site oficial: a cotação é só dela.
// Map(cotacao.id → agência). Na ida e volta só a ida guarda a rota; a volta
// acompanha. Sem as colunas (migração pendente), ninguém é dono.
export async function criadoresDasCotacoes(ids, db = supabase) {
  const criou = new Map(), lista = [...new Set((ids || []).filter(Boolean))];
  if (!lista.length) return criou;
  const pares = await trechosDoGrupo(lista, db), rotas = new Map(), todas = [...new Set([...lista, ...pares.map((p) => p.quote_id)])];
  for (let i = 0; i < todas.length; i += 100) {
    const { data, error } = await db.from('transfer_quotes').select('id, route_id').in('id', todas.slice(i, i + 100)).not('route_id', 'is', null);
    if (error?.code === '42703') return criou;
    if (error) throw error;
    for (const q of data || []) rotas.set(q.id, q.route_id);
  }
  const donos = await donosDosServicos([...new Set(rotas.values())].map((service_id) => ({ service_type: 'transfer', service_id })), db);
  for (const [id, rota] of rotas) { const d = donos.get(`transfer:${rota}`); if (d) criou.set(id, d); }
  const doGrupo = new Map(pares.filter((p) => criou.has(p.quote_id)).map((p) => [p.group_id, criou.get(p.quote_id)]));
  for (const p of pares) if (doGrupo.has(p.group_id)) criou.set(p.quote_id, doGrupo.get(p.group_id));
  return criou;
}
export const criadorDaCotacao = async (id, db = supabase) => (await criadoresDasCotacoes([id], db)).get(id) || null;

async function cotacoesDela(tipo, ids, operatorId, db) {
  const sim = new Set(), passeio = tipo === 'passeio';
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from(passeio ? 'tour_quotes' : 'transfer_quotes').select(`id, quoted_by_user_id${passeio ? ', tour_id' : ''}`).in('id', ids.slice(i, i + 100));
    if (error) throw error;
    const servicos = [...new Set((data || []).map((q) => q.tour_id).filter(Boolean))];
    const { data: meus } = servicos.length ? await db.from('tours').select('id').eq('owner_operator_id', operatorId).in('id', servicos) : { data: [] };
    const criei = new Set((meus || []).map((t) => t.id));
    for (const q of data || []) if (q.quoted_by_user_id === operatorId || criei.has(q.tour_id)) sim.add(q.id);
  }
  return sim;
}

// Lista do painel: tira os pedidos das outras lojas e marca os da própria. No
// plano Essencial a fila geral de cotações não aparece: só o que já é dela. E o
// passeio ou a rota que ela desligou em Serviços também não. A rota que uma agência
// criou, só ela vê (a do passeio é conferida em tourQuotes.js).
export async function pedidosVisiveis(tipo, linhas, user, db = supabase) {
  const donos = await donosDosPedidos(tipo, (linhas || []).map((q) => q.id), db);
  let ficam = (linhas || []).filter((q) => !donos.has(q.id) || user.user_type === 'admin' || donos.get(q.id) === user.id);
  const criou = tipo === 'translado' ? await criadoresDasCotacoes(ficam.filter((q) => !donos.has(q.id)).map((q) => q.id), db) : new Map();
  if (criou.size) ficam = ficam.filter((q) => podeVerCotacao(criou.get(q.id), user));
  if (await semCotacao(user, db)) {
    const dela = await cotacoesDela(tipo, ficam.filter((q) => !donos.has(q.id)).map((q) => q.id), user.id, db);
    ficam = ficam.filter((q) => donos.has(q.id) || dela.has(q.id) || criou.get(q.id) === user.id);
  }
  if (user.user_type === 'operator') {
    const fora = await cotacoesDesligadas(tipo, ficam.filter((q) => !donos.has(q.id) && q.status === 'pending_quote').map((q) => q.id), user.id, db);
    if (fora.size) ficam = ficam.filter((q) => !fora.has(q.id));
  }
  return filtrarCotacoesDaRegiao(db, tipo, user, ficam.map((q) => (donos.has(q.id) ? { ...q, da_loja: true } : q)));
}
export const donoDoPedido = async (tipo, id, db = supabase) => (await donosDosPedidos(tipo, [id], db)).get(id) || null;

// "Minhas reservas" dentro da loja: só as cotações pedidas nela.
export async function soDaLoja(tipo, linhas, slug, db = supabase) {
  if (!slug) return linhas || [];
  const a = await agenciaDaLoja(slug, db);
  if (!a) return [];
  const donos = await donosDosPedidos(tipo, (linhas || []).map((q) => q.id), db);
  return (linhas || []).filter((q) => donos.get(q.id) === a.id);
}

// Para as mensagens: nome e endereço da loja de onde veio a cotação ou a
// reserva que nasceu dela. Melhor esforço: null = pedido comum.
export async function lojaDaCotacao(id, db = supabase) {
  if (!id) return null;
  try {
    const { data } = await db.from('loja_pedidos').select('operator_id').eq('cotacao_id', id).maybeSingle();
    if (!data) return null;
    const { data: u } = await db.from('users').select('id, full_name, username, partner_slug, store_settings').eq('id', data.operator_id).maybeSingle();
    const slug = u?.username || u?.partner_slug;
    return slug ? { id: u.id, nome: lerLoja(u.store_settings).nome || u.full_name, slug, caminho: `/loja/${slug}` } : null;
  } catch { return null; }
}

// Resultados do mês da loja, com o mês anterior para comparar.
export async function resultadosDaLoja(operatorId, { db = supabase, agora = Date.now() } = {}) {
  const hoje = hojeFortaleza(agora), inicio = hoje.slice(0, 7) + '-01';
  const inicioAnterior = somarDias(inicio, -1).slice(0, 7) + '-01';
  // Mesmo trecho do mês anterior: dia 10 se compara com o dia 10.
  const fimAnterior = somarDias(inicioAnterior, Number(hoje.slice(8)) - 1);
  const corte = fimAnterior < inicio ? fimAnterior : somarDias(inicio, -1);
  const instante = (d) => d + 'T03:00:00Z';
  const [mov, ped] = await Promise.all([
    db.from('loja_movimento_dia').select('dia, visitas, contatos').eq('operator_id', operatorId).gte('dia', inicioAnterior),
    db.from('loja_pedidos').select('cotacao_id, created_at').eq('operator_id', operatorId).gte('created_at', instante(inicioAnterior)).limit(5000),
  ]);
  if (semTabela(mov.error) || semTabela(ped.error)) return { available: false };
  if (mov.error || ped.error) throw mov.error || ped.error;
  const soma = (de, ate) => {
    const m = (mov.data || []).filter((d) => d.dia >= de && d.dia <= ate);
    const p = (ped.data || []).filter((d) => d.created_at >= instante(de) && d.created_at < instante(somarDias(ate, 1)));
    return { visitas: m.reduce((t, d) => t + d.visitas, 0), contatos: m.reduce((t, d) => t + d.contatos, 0), pedidos: p.length, ids: p.map((d) => d.cotacao_id) };
  };
  const atual = soma(inicio, hoje), antes = soma(inicioAnterior, corte);
  let reservas = 0, valor = 0;
  for (let i = 0; i < atual.ids.length; i += 100) {
    // Reserva que nasceu de cotação (service_id) ou comprada direto na loja (id).
    for (const campo of ['service_id', 'id']) {
      const { data, error } = await db.from('bookings').select('total_amount').in(campo, atual.ids.slice(i, i + 100)).eq('status_commercial', 'paid');
      if (error) throw error;
      for (const b of data || []) { reservas += 1; valor += Math.round(Number(b.total_amount || 0) * 100); }
    }
  }
  delete atual.ids; delete antes.ids;
  return { available: true, inicio, ate: hoje, atual: { ...atual, reservas, valor: valor / 100 }, anterior: antes };
}


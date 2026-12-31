// Regional scope for agency and seller. Seller authentication sets req.user to
// the agency; the region selection is read from the database, not the client.
// `user.so_cidades`: vendedor com cidades definidas. O alcance é o da agência
// menos o que não é dele (services/vendedores.js).
import { padraoPasseio, padraoRota, locaisEfetivos, personalizacoes, aceitaLocal } from './locaisServico.js';
import { lerRegioes } from './regionPages.js';
import { VENDA_FORA } from '../lib/vendedores.js';
export const REGIAO_FORA = 'Este serviço está fora dos locais de atendimento da agência.';
export const recadoFora = user => (user?.so_cidades ? VENDA_FORA : REGIAO_FORA);
export const regiaoDaLinha = row => [...new Set([row?.region_id, ...(Array.isArray(row?.region_ids) ? row.region_ids : [])].filter(Boolean))];
export const contemRegiao = (set, ids) => ids.some(id => set.has(id));
export async function regioesDaAgencia(db, user) {
  if (user?.user_type === 'admin') return null;
  if (!user?.id) return new Set();
  const { data, error } = await db.from('users').select('region_ids').eq('id', user.id).maybeSingle();
  if (error) throw error;
  const regioes = Array.isArray(data?.region_ids) ? data.region_ids : [];
  return new Set(user.so_cidades ? regioes.filter(id => user.so_cidades.includes(id)) : regioes);
}
// A tela Serviços é um catálogo estadual. A fila, PDV, cotação e venda
// continuam usando regioesDaAgencia: descobrir um serviço no mesmo estado
// não concede autorização para atender um município não selecionado.
const estadoDe=r=>String(r.state||(['cruz','jijoca-de-jericoacoara','jericoacoara','bela-cruz','acarau','camocim','granja'].includes(r.slug)?'Ceará':'')).trim()
const nomesUF={ac:'acre',al:'alagoas',ap:'amapa',am:'amazonas',ba:'bahia',ce:'ceara',df:'distrito federal',es:'espirito santo',go:'goias',ma:'maranhao',mt:'mato grosso',ms:'mato grosso do sul',mg:'minas gerais',pa:'para',pb:'paraiba',pr:'parana',pe:'pernambuco',pi:'piaui',rj:'rio de janeiro',rn:'rio grande do norte',rs:'rio grande do sul',ro:'rondonia',rr:'roraima',sc:'santa catarina',sp:'sao paulo',se:'sergipe',to:'tocantins'};
const chaveEstado=s=>{const chave=s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();return nomesUF[chave]||chave}
export async function regioesDosEstadosAgencia(db,user){
 const selecionadas=await regioesDaAgencia(db,user);
 if(selecionadas===null)return {ids:null,estados:[]};
 if(!selecionadas.size)return {ids:new Set(),estados:[]};
 const todas=await lerRegioes(()=>db.from('regions').select('id,state,slug,is_active').eq('is_active',true));
 const nomes=new Map(todas.filter(r=>selecionadas.has(r.id)&&estadoDe(r)).map(r=>[chaveEstado(estadoDe(r)),estadoDe(r)]));
 return {ids:new Set(todas.filter(r=>selecionadas.has(r.id)||nomes.has(chaveEstado(estadoDe(r)))).map(r=>r.id)),estados:[...nomes.values()].sort((a,b)=>a.localeCompare(b,'pt-BR'))};
}
export function filtrarFrotaDoCatalogo(user,rows){
 return (rows||[]).filter(r=>r.is_active!==false&&(!r.owner_operator_id||r.owner_operator_id===user.id||user.user_type==='admin'));
}
export const ESTADO_FORA='Este serviço está fora dos estados de atendimento da agência.';
export async function servicoNoEstado(db,user,tipo,id){
 if(user?.user_type==='admin')return true;
 const table=tipo==='tour'?'tours':tipo==='vehicle'?'vehicles':'transfer_routes';
 const {data,error}=await db.from(table).select('*').eq('id',id).maybeSingle();
 if(error)throw error;
 if(!data||data.is_active===false)return false;
 if(tipo==='vehicle')return filtrarFrotaDoCatalogo(user,[data]).length>0;
 const {ids}=await regioesDosEstadosAgencia(db,user);
 if(tipo==='tour')return (await filtrarPasseiosDaRegiao(db,user,[data],ids,{catalogo:true})).length>0;
 return (await filtrarRotasDaRegiao(db,user,[data],ids,{catalogo:true})).length>0;
}
/** Vários de uma vez: todos os passeios (ou rotas) são do estado da agência? */
export async function servicosNoEstado(db,user,tipo,lista){
 if(user?.user_type==='admin')return true;
 const {data,error}=await db.from(tipo==='tour'?'tours':'transfer_routes').select('*').in('id',lista).neq('is_active',false);
 if(error)throw error;
 const {ids}=await regioesDosEstadosAgencia(db,user);
 return (await (tipo==='tour'?filtrarPasseiosDaRegiao:filtrarRotasDaRegiao)(db,user,data||[],ids,{catalogo:true})).length===lista.length;
}
export function podeAtenderRegiao(set, regionId) {
  return set === null || (!!regionId && set.has(regionId));
}

export async function filtrarPasseiosDaRegiao(db, user, rows, scope, { catalogo = false } = {}) {
  const set = scope === undefined ? await regioesDaAgencia(db, user) : scope;
  if (set === null) return rows || [];
  if (!set.size) return [];
  const list = rows || [];
  const categoryIds = [...new Set(list.filter(r => !r.owner_operator_id)
    .flatMap(r => [r.category_id, ...(r.category_ids || [])]).filter(Boolean))];
  const byId = new Map();
  if (categoryIds.length) {
    const { data, error } = await db.from('categories').select('id, region_ids').in('id', categoryIds);
    if (error) throw error;
    for (const row of data || []) byId.set(row.id, row.region_ids || []);
  }
  const personalizados = await personalizacoes(db,user.id,'tour');
  const cobertura = catalogo ? await regioesDaAgencia(db,user) : set;
  return list.flatMap(row => {
    // Agency-created service uses its own explicitly registered municipalities.
    if (row.owner_operator_id) return row.owner_operator_id === user.id && contemRegiao(set, regiaoDaLinha(row)) ? [{ ...row, regioes_exibicao: locaisEfetivos(padraoPasseio(row),null,set) }] : [];
    // Official catalog dispatch is driven by category municipalities.
    const ids = [row.category_id, ...(row.category_ids || [])].filter(Boolean);
    const regions = ids.flatMap(id => byId.get(id) || []);
    const padrao=padraoPasseio(row,regions), efetivos=locaisEfetivos(padrao,personalizados.get(row.id),set);
    return efetivos.length || (catalogo && contemRegiao(set,padrao)) ? [{ ...row, regioes_exibicao: locaisEfetivos(padrao,personalizados.get(row.id),cobertura), locais_padrao: padrao, locais_personalizados: personalizados.get(row.id) ?? null }] : [];
  });
}

export async function filtrarRotasDaRegiao(db, user, rows, scope, { catalogo = false } = {}) {
  const set = scope === undefined ? await regioesDaAgencia(db, user) : scope;
  if (set === null) return rows || [];
  if (!set.size) return [];
  const list = rows || [];
  const ids = [...new Set(list.map(r => r.transfer_id).filter(Boolean))];
  if (!ids.length) return [];
  const { data, error } = await db.from('transfers').select('id, region_id, region_ids').in('id', ids);
  if (error) throw error;
  const byId = new Map((data || []).map(r => [r.id, r]));
  const personalizados=await personalizacoes(db,user.id,'transfer');
  const cobertura=catalogo?await regioesDaAgencia(db,user):set;
  return list.flatMap(row => {
    if(row.owner_operator_id && row.owner_operator_id!==user.id)return [];
    const padrao=padraoRota(row,byId.get(row.transfer_id)), efetivos=locaisEfetivos(padrao,row.owner_operator_id?null:personalizados.get(row.id),set);
    return efetivos.length || (catalogo && contemRegiao(set,padrao)) ? [{...row,regioes_exibicao:locaisEfetivos(padrao,row.owner_operator_id?null:personalizados.get(row.id),cobertura),locais_padrao:padrao,locais_personalizados:personalizados.get(row.id)??null}] : [];
  });
}

export async function filtrarCategoriasTransladoDaRegiao(db, user, rows) {
  const set = await regioesDaAgencia(db, user);
  return set === null ? rows || [] : (rows || []).filter(row => contemRegiao(set, regiaoDaLinha(row)));
}

export async function servicoNaRegiao(db, user, tipo, id) {
  if (user?.user_type === 'admin') return true;
  const table = tipo === 'tour' ? 'tours' : 'transfer_routes';
  const { data, error } = await db.from(table).select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data || data.is_active === false) return false;
  const rows = tipo === 'tour' ? await filtrarPasseiosDaRegiao(db, user, [data]) : await filtrarRotasDaRegiao(db, user, [data]);
  return rows.length > 0;
}

export async function servicosVendaNaRegiao(db, user, ids) {
  if (user?.user_type === 'admin') return true;
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return true; // venda livre, sem referência a catálogo
  const set = await regioesDaAgencia(db, user);
  const [tours, routes] = await Promise.all([
    db.from('tours').select('*').in('id', list),
    db.from('transfer_routes').select('*').in('id', list).eq('is_active', true),
  ]);
  if (tours.error) throw tours.error;
  if (routes.error) throw routes.error;
  const permitidos = new Set([
    ...await filtrarPasseiosDaRegiao(db, user, (tours.data || []).filter(t => t.owner_operator_id === user.id ? t.approval_status !== 'archived' : t.is_active === true), set),
    ...await filtrarRotasDaRegiao(db, user, routes.data, set),
  ].map(row => row.id));
  return list.every(id => permitidos.has(id));
}

// Cidade sem agência ativa não recebe pedido: ninguém poderia aceitar e executar.
// `paradas`: agências com a mensalidade vencida ou desligadas.
export const SEM_AGENCIA = 'Ainda não há agência atendendo nesta cidade. Escolha outra cidade para continuar.';
export async function temAgencia(db, cidade, paradas = async () => []) {
  const { data, error } = await db.from('users').select('id').eq('user_type', 'operator').eq('is_active', true).contains('region_ids', [cidade]);
  if (error) throw error;
  const fora = new Set(await paradas());
  return (data || []).some(a => !fora.has(a.id));
}
// Erro de leitura não pode parar as vendas: só recusa quando a resposta é certa.
export async function exigirAgencia(db, cidades, paradas, recado = SEM_AGENCIA) {
  for (const cidade of new Set([cidades].flat().filter(Boolean))) {
    const ok = await temAgencia(db, cidade, paradas).catch(err => { console.error('[regiao] agência na cidade:', err.message); return true; });
    if (!ok) throw Object.assign(new Error(recado), { status: 409, cliente: true });
  }
}

// Para qual cidade o pedido vai. O passeio pertence a uma cidade, mas pode ser
// oferecido em várias: quem escolheu Cruz precisa ser atendido por quem trabalha
// em Cruz. `cidade_id` é a cidade escolhida no site e só vale se o passeio é
// oferecido lá e se há agência para atender; senão fica a cidade do cadastro.
// O preço não passa por aqui. `lojaId`: compra dentro da loja de uma agência.
export async function cidadeDoPedido(db, item, { lojaId = null, paradas = async () => [] } = {}) {
  const base = item?.region_id || null, cidade = item?.cidade_id;
  if (!item.service_id || !['tour','transfer'].includes(item.service_type)) return base;
  if(item.service_type==='transfer'){const alvo=cidade||base;if(alvo&&await aceitaLocal(db,'transfer',item.service_id,alvo,lojaId))return alvo;return base;}
  if (!cidade || cidade === base) return base;
  try {
    const { data: tour, error } = await db.from('tours').select('*').eq('id', item.service_id).maybeSingle();
    if (error || !tour) return base;
    if (!(await aceitaLocal(db,'tour',item.service_id,cidade,lojaId))) return base;
    const quem = lojaId || tour.owner_operator_id;
    if (quem) return podeAtenderRegiao(await regioesDaAgencia(db, { id: quem, user_type: 'operator' }), cidade) ? cidade : base;
    return await temAgencia(db, cidade, paradas) ? cidade : base;
  } catch (err) {
    console.error('[regiao] cidade do pedido:', err.message);
    return base;
  }
}

// As views antigas omitem region_id e quoted_by_user_id. Consultar os
// registros reais em lote, nunca deduzir localização pelo nome/telefone.
export async function filtrarCotacoesDaRegiao(db, tipo, user, rows) {
  if (user?.user_type === 'admin' || !(rows || []).length) return rows || [];
  const set = await regioesDaAgencia(db, user);
  const table = tipo === 'passeio' ? 'tour_quotes' : 'transfer_quotes';
  const ids = [...new Set(rows.map(q => q.id))];
  const reais = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from(table).select('id, region_id, quoted_by_user_id').in('id', ids.slice(i,i+100));
    if (error) throw error;
    for (const q of data || []) reais.set(q.id, q);
  }
  return rows.filter(q => {
    const real = reais.get(q.id);
    // Pedido novo da loja vai a todas as pessoas da agência, menos a quem não atende a cidade.
    if (user.so_cidades && (!q.status || q.status === 'pending_quote')) return podeAtenderRegiao(set, real?.region_id);
    // Atendimento já assumido e pedido exclusivo vinculado continuam acessíveis.
    return q.da_loja || real?.quoted_by_user_id === user.id || podeAtenderRegiao(set, real?.region_id);
  });
}
export async function cotacoesNaRegiao(db, user, rows) {
  const set = await regioesDaAgencia(db, user);
  return (rows || []).length > 0 && rows.every(q => podeAtenderRegiao(set, q.region_id));
}

// A public service may have old region_ids after the agency changes its
// coverage. Intersect the registered service with the owner's current scope
// without changing historical records or exposing owner identifiers publicly.
export async function filtrarDonosVitrine(db, rows, regionId, regioes = regiaoDaLinha) {
  const list = rows || [];
  const ids = [...new Set(list.map(r=>r.owner_operator_id).filter(Boolean))];
  if (!ids.length) return list;
  const { data, error } = await db.from('users').select('id,region_ids').in('id',ids);
  if (error) throw error;
  const porDono = new Map((data || []).map(u=>[u.id,new Set(u.region_ids || [])]));
  return list.filter(r=>{
    if (!r.owner_operator_id) return true;
    const scope = porDono.get(r.owner_operator_id);
    if (!scope) return false;
    return regionId ? scope.has(regionId) && regioes(r).includes(regionId) : contemRegiao(scope,regioes(r));
  });
}


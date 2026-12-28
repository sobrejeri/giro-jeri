// Regional scope for agency and seller. Seller authentication sets req.user to
// the agency; the region selection is read from the database, not the client.
export const REGIAO_FORA = 'Este serviço está fora dos locais de atendimento da agência.';
export const regiaoDaLinha = row => [...new Set([row?.region_id, ...(Array.isArray(row?.region_ids) ? row.region_ids : [])].filter(Boolean))];
export const contemRegiao = (set, ids) => ids.some(id => set.has(id));
export async function regioesDaAgencia(db, user) {
  if (user?.user_type === 'admin') return null;
  if (!user?.id) return new Set();
  const { data, error } = await db.from('users').select('region_ids').eq('id', user.id).maybeSingle();
  if (error) throw error;
  return new Set(Array.isArray(data?.region_ids) ? data.region_ids : []);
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
 const {data,error}=await db.from('regions').select('id,state,slug,is_active').eq('is_active',true);
 if(error)throw error;
 const todas=data||[];
 const nomes=new Map(todas.filter(r=>selecionadas.has(r.id)&&estadoDe(r)).map(r=>[chaveEstado(estadoDe(r)),estadoDe(r)]));
 return {ids:new Set(todas.filter(r=>selecionadas.has(r.id)||nomes.has(chaveEstado(estadoDe(r)))).map(r=>r.id)),estados:[...nomes.values()].sort((a,b)=>a.localeCompare(b,'pt-BR'))};
}
export function filtrarVeiculosDoEstado(user,rows,scope){
 return scope===null?(rows||[]):(rows||[]).filter(r=>(!r.owner_operator_id||r.owner_operator_id===user.id)&&contemRegiao(scope,regiaoDaLinha(r)));
}
export const ESTADO_FORA='Este serviço está fora dos estados de atendimento da agência.';
export async function servicoNoEstado(db,user,tipo,id){
 if(user?.user_type==='admin')return true;
 const {ids}=await regioesDosEstadosAgencia(db,user);
 const table=tipo==='tour'?'tours':tipo==='vehicle'?'vehicles':'transfer_routes';
 const {data,error}=await db.from(table).select('*').eq('id',id).maybeSingle();
 if(error)throw error;
 if(!data||data.is_active===false)return false;
 if(tipo==='vehicle')return filtrarVeiculosDoEstado(user,[data],ids).length>0;
 if(tipo==='tour')return (await filtrarPasseiosDaRegiao(db,user,[data],ids)).length>0;
 return (await filtrarRotasDaRegiao(db,user,[data],ids)).length>0;
}
export function podeAtenderRegiao(set, regionId) {
  return set === null || (!!regionId && set.has(regionId));
}

export async function filtrarPasseiosDaRegiao(db, user, rows, scope) {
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
  return list.filter(row => {
    // Agency-created service uses its own explicitly registered municipalities.
    if (row.owner_operator_id) return row.owner_operator_id === user.id && contemRegiao(set, regiaoDaLinha(row));
    // Official catalog dispatch is driven by category municipalities.
    const ids = [row.category_id, ...(row.category_ids || [])].filter(Boolean);
    const regions = ids.flatMap(id => byId.get(id) || []);
    return contemRegiao(set, regions);
  });
}

export async function filtrarRotasDaRegiao(db, user, rows, scope) {
  const set = scope === undefined ? await regioesDaAgencia(db, user) : scope;
  if (set === null) return rows || [];
  if (!set.size) return [];
  const list = rows || [];
  const ids = [...new Set(list.map(r => r.transfer_id).filter(Boolean))];
  if (!ids.length) return [];
  const { data, error } = await db.from('transfers').select('id, region_id, region_ids').in('id', ids);
  if (error) throw error;
  const byId = new Map((data || []).map(r => [r.id, regiaoDaLinha(r)]));
  return list.filter(row => (!row.owner_operator_id || row.owner_operator_id === user.id) && contemRegiao(set, byId.get(row.transfer_id) || []));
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


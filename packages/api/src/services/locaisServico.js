// Local de exibição não altera a origem/destino ou o embarque do serviço.
// null = padrão da Turiva; apenas a agência pode personalizar as próprias escolhas.
import { z } from 'zod';
const esquema = z.array(z.string().uuid()).min(1).max(500).nullable();
export const lista = (ids) => [...new Set((ids || []).filter(Boolean))];
export const padraoPasseio = (t, categorias = []) => t.display_region_ids ?? (t.owner_operator_id ? lista([t.region_id, ...(t.region_ids || [])]) : lista(categorias));
export const padraoRota = (r, pai = r.transfers) => r.display_region_ids ?? lista([pai?.region_id, ...(pai?.region_ids || [])]);
export const locaisEfetivos = (padrao, personalizado, cobertura) => lista(personalizado ?? padrao).filter(c => !cobertura || cobertura.has(c));
export async function validarLocais(db, valor, cobertura = null) {
  const p = esquema.safeParse(valor);
  const erro = (message) => Object.assign(new Error(message), { status: 400, cliente: true });
  if (!p.success) throw erro('Selecione pelo menos uma cidade válida ou use o padrão.');
  if (p.data === null) return null;
  const ids = lista(p.data);
  if (cobertura && ids.some(id => !cobertura.has(id))) throw erro('Selecione apenas cidades de atendimento da sua agência.');
  const { data, error } = await db.from('regions').select('id').in('id', ids).eq('is_active', true);
  if (error) throw error;
  if (data?.length !== ids.length) throw erro('Alguma cidade não está ativa no catálogo.');
  return ids;
}
const semColuna = e => ['42703', 'PGRST204'].includes(e?.code);
export async function personalizacoes(db, operatorId, tipo, ids = null) {
  if (!operatorId || ids?.length === 0) return new Map();
  let q = db.from('operator_service_preferences').select('entity_id, display_region_ids').eq('operator_id', operatorId).eq('entity_type', tipo);
  if(ids) q = q.in('entity_id', ids);
  const {data,error} = await q;
  if(semColuna(error)) return new Map();
  if(error) throw error;
  return new Map((data || []).filter(p=>Array.isArray(p.display_region_ids)).map(p=>[p.entity_id,p.display_region_ids]));
}
// Agências sem personalização continuam com a regra do catálogo.
// A leitura não permite ampliar o alcance cadastrado do operador.
export async function locaisDaCidade(db, tipo, cidade) {
  if (!cidade) return new Map();
  const {data,error}=await db.from('operator_service_preferences').select('entity_id,operator_id,display_region_ids,is_active').eq('entity_type',tipo).contains('display_region_ids',[cidade]).eq('is_active',true);
  if(semColuna(error)) return new Map();
  if(error) throw error;
  const result=new Map(), ids=lista((data||[]).map(p=>p.operator_id));
  if(!ids.length)return result;
  const {data:ops,error:e}=await db.from('users').select('id').in('id',ids).eq('is_active',true).contains('region_ids',[cidade]);
  if(e)throw e;
  const ativos=new Set((ops||[]).map(a=>a.id));
  for(const p of data||[]) if(ativos.has(p.operator_id)) result.set(p.entity_id,[...(result.get(p.entity_id)||[]),p.operator_id]);
  return result;
}

// Resolve o padrão para pedido/detalhe sem depender da tela ou do nome da rota.
export async function locaisPadraoDosServicos(db,tipo,ids) {
  const unicos=lista(ids), result=new Map();
  if(!unicos.length)return result;
  const {data,error}=await db.from(tipo==='tour'?'tours':'transfer_routes').select('*').in('id',unicos);
  if(error)throw error;
  const linhas=data||[];
  if(tipo==='tour'){
    const cats=lista(linhas.flatMap(t=>[t.category_id,...(t.category_ids||[])]));
    const {data:cs,error:e}=cats.length?await db.from('categories').select('id,region_ids').in('id',cats):{data:[]};
    if(e)throw e;
    const m=new Map((cs||[]).map(c=>[c.id,c.region_ids||[]]));
    for(const t of linhas) result.set(t.id,{dono:t.owner_operator_id,ids:padraoPasseio(t,[t.category_id,...(t.category_ids||[])].flatMap(c=>m.get(c)||[])),explicito:Array.isArray(t.display_region_ids)});
  }else{
    const pais=lista(linhas.map(t=>t.transfer_id));
    const {data:ps,error:e}=pais.length?await db.from('transfers').select('id,region_id,region_ids').in('id',pais):{data:[]};
    if(e)throw e;
    const m=new Map((ps||[]).map(p=>[p.id,p]));
    for(const r of linhas)result.set(r.id,{dono:r.owner_operator_id,ids:padraoRota(r,m.get(r.transfer_id)),explicito:Array.isArray(r.display_region_ids)});
  }
  return result;
}
export async function aceitaLocal(db,tipo,id,cidade,agencia=null) {
  if(!id||!cidade)return true;
  const padrao=(await locaisPadraoDosServicos(db,tipo,[id])).get(id);
  if(!padrao)return false;
  const responsavel=agencia||padrao.dono;
  if(responsavel){
    const {data:op,error}=await db.from('users').select('region_ids').eq('id',responsavel).maybeSingle();
    if(error)throw error;
    if(!op?.region_ids?.includes(cidade))return false;
    if(agencia&&padrao.dono&&padrao.dono!==agencia)return false;
    const personal=padrao.dono?null:(await personalizacoes(db,agencia,tipo,[id])).get(id);
    return (personal??padrao.ids).includes(cidade);
  }
  return padrao.ids.includes(cidade)||(!padrao.dono&&(await locaisDaCidade(db,tipo,cidade)).has(id));
}
export async function conferirLocal(db,tipo,id,cidade,agencia=null){
  if(!await aceitaLocal(db,tipo,id,cidade,agencia))throw Object.assign(new Error('Este serviço não está mais disponível na cidade selecionada.'),{status:409,cliente:true});
}
export async function mapaPersonalizacoes(db,tipo,ids=null,agencias=null){
  if(ids?.length===0||agencias?.length===0)return new Map();
  const m=new Map();
  for(let i=0;;i+=1000){
    let q=db.from('operator_service_preferences').select('id,operator_id,entity_id,display_region_ids').eq('entity_type',tipo);
    if(ids)q=q.in('entity_id',ids);
    if(agencias)q=q.in('operator_id',agencias);
    // Real PostgREST paginates; simple isolated adapters may not implement range.
    if(typeof q.range==='function')q=q.order('id').range(i,i+999);
    const {data,error}=await q;
    if(semColuna(error))return m;
    if(error)throw error;
    for(const p of data||[])if(Array.isArray(p.display_region_ids))m.set(p.operator_id+'|'+p.entity_id,p.display_region_ids);
    if((data||[]).length<1000||typeof q.range!=='function')return m;
  }
}

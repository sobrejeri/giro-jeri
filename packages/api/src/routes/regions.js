// ── regions.js ─────────────────────────────────────────
import { Router as R } from 'express';
import rateLimit from 'express-rate-limit';
import { supabase } from '../supabase.js';
import { buscarMunicipios, buscarLocalAdminOnline, buscarLocalidadesConhecidas, municipioPorCodigo, normalizarLocal, slugLocal, fusoCompativel } from '../services/regionLocations.js';
import { buscarPontosOsm } from '../services/placeCatalog.js';
import { regioesComServico, marcarSemServico } from '../services/regioesComServico.js';
import { authenticate, requireAdmin, requireOperator } from '../middleware/auth.js';
import { lerRegioes, listarLocaisParaBusca, invalidarBuscaRegioes } from '../services/regionPages.js';
import { regioesDaAgencia } from '../services/regionScope.js';
import { esquecerVendedores } from '../services/vendedores.js';

export const regionsRouter = R();

regionsRouter.get('/', async (req, res, next) => {
  try {
    const todas=await lerRegioes(()=>supabase.from('regions').select('*').eq('is_active',true).order('sort_order'));
    // Seletor do cliente: todas as cidades, com as que ainda não têm serviço
    // marcadas. Se a conta falhar, vale a lista de sempre, sem marcar ninguém.
    if (req.query.todas === '1') {
      const onde=await regioesComServico().catch(e=>{console.warn('[regioes] cidades com serviço indisponíveis:',e.message);return null});
      if (onde && todas.some(r=>onde.atendidas.has(r.id))) return res.json(marcarSemServico(todas,onde));
    }
    // Cidades pré-cadastradas ficam na lista da agência, não na vitrine vazia.
    if (!todas.some(r=>r.catalog_only)) return res.json(todas);
    const {data:visiveis,error:e}=await supabase.rpc('turiva_regioes_litoral_vitrine');
    const permitidas=new Set(e?[]:(visiveis||[]).map(x=>x.region_id));
    if(e)console.warn('[regioes] disponibilidade do litoral indisponível:',e.code);
    return res.json(todas.filter(r=>!r.catalog_only||permitidas.has(r.id)));
  } catch (err) { next(err); }
});

regionsRouter.get('/catalog',authenticate,requireOperator,async(req,res,next)=>{
 try{
  const scope=await regioesDaAgencia(supabase,req.user);
  if(scope!==null&&!scope.size)return res.json([]);
  const data=await lerRegioes(()=>{const q=supabase.from('regions').select('*').eq('is_active',true).order('sort_order');return q});
  return res.json(data.filter(r=>scope===null||scope.has(r.id)));
 }catch(e){next(e)}
});

regionsRouter.get('/admin-list',authenticate,requireAdmin,async(_req,res,next)=>{
 try{res.json((await lerRegioes(()=>supabase.from('regions').select('*').order('sort_order'))).map(r=>({...r,ativavel:r.is_active===true&&fusoCompativel(r.timezone||'America/Fortaleza')})))}catch(e){next(e)}
});

const buscaOnlineLimit=rateLimit({windowMs:15*60*1000,max:25,keyGenerator:req=>req.user.id,standardHeaders:true,legacyHeaders:false,message:{error:'Limite de busca no mapa atingido. Use as coordenadas ou aguarde alguns minutos.'}});
const novaRegiaoLimit=rateLimit({windowMs:15*60*1000,max:20,keyGenerator:req=>req.user.id,standardHeaders:true,legacyHeaders:false,message:{error:'Aguarde alguns minutos para cadastrar mais regiões.'}});
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const campos='id,name,slug,city,state,center_latitude,center_longitude,timezone,service_radius_km,ibge_code';
const podeGerirRegioes=(req,res,next)=>req.user.user_type==='operator'&&!req.vendedor?next():res.status(403).json({error:'Somente a agência pode gerenciar suas regiões.'});
// Consulta local de municípios e regiões existentes. Nenhum provider externo
// recebe a digitação do usuário. Por botão explícito, Admin pode buscar endereço.
regionsRouter.get('/locations',authenticate,requireOperator,async(req,res,next)=>{
 try{
  const q=typeof req.query.q==='string'?req.query.q.trim():'';
  if(q.length<2||q.length>150)return res.status(400).json({error:'Informe de 2 a 150 caracteres.'});
  if(req.query.online==='1'){
   if(req.user.user_type!=='admin'||req.vendedor)return res.status(403).json({error:'Busque pelo município.'});
   return buscaOnlineLimit(req,res,async()=>{
    try{return res.json(await buscarLocalAdminOnline(q));}catch(e){next(e)}
   });
  }
  const data=(await listarLocaisParaBusca(()=>supabase.from('regions').select(campos+',is_active,catalog_only'))).filter(r=>r.is_active!==false||r.catalog_only);
  const palavras=normalizarLocal(q).split(' ').filter(Boolean);
  const existentes=(data||[]).filter(r=>palavras.every(p=>normalizarLocal([r.name,r.city,r.state,r.slug].filter(Boolean).join(' ')).includes(p)))
    .map(r=>({source:'regiao',place_id:'regiao:'+r.id,region_id:r.id,name:r.name,display_name:[r.name,[normalizarLocal(r.city)!==normalizarLocal(r.name)&&r.city,r.state].filter(Boolean).join(', ')].filter(Boolean).join(' – '),
      lat:r.center_latitude==null?null:Number(r.center_latitude),lon:r.center_longitude==null?null:Number(r.center_longitude),city:r.city,state:r.state,timezone:r.timezone,raio:r.service_radius_km,ativavel:r.is_active!==false&&fusoCompativel(r.timezone||'America/Fortaleza')}));
  const municipios=buscarMunicipios(q).filter(c=>!(data||[]).some(r=>
    r.ibge_code===c.code || (slugLocal(r.slug)===slugLocal(c.name) && (normalizarLocal(r.state)===normalizarLocal(c.state)||
      (r.center_latitude!=null&&r.center_longitude!=null&&Math.abs(Number(r.center_latitude)-c.lat)<=0.20&&Math.abs(Number(r.center_longitude)-c.lon)<=0.20)))));
  const locais=req.user.user_type==='admin'&&!req.vendedor
   ? [...buscarLocalidadesConhecidas(q),...buscarPontosOsm(q,{lat:-2.7976,lng:-40.5147}).map(p=>({...p,timezone:'America/Fortaleza',ativavel:true}))].filter(p=>!(data||[]).some(r=>normalizarLocal(r.name)===normalizarLocal(p.name))) : [];
  const consulta=normalizarLocal(q);
  const pontos=r=>{const nome=normalizarLocal(r.name);return nome===consulta?0:nome.startsWith(consulta)?1:normalizarLocal(r.display_name).startsWith(consulta)?2:nome.includes(consulta)?3:4};
  return res.json({results:[...existentes,...locais,...municipios].sort((a,b)=>pontos(a)-pontos(b)||Number(b.ativavel===true)-Number(a.ativavel===true)||a.display_name.localeCompare(b.display_name,'pt-BR')).slice(0,15)});
 }catch(e){next(e)}
});
regionsRouter.get('/mine',authenticate,requireOperator,podeGerirRegioes,async(req,res,next)=>{
 try{
  const {data:perfil,error}=await supabase.from('users').select('region_ids').eq('id',req.user.id).single();
  if(error)throw error;
  const regioes=await lerRegioes(()=>supabase.from('regions').select(campos+',is_active,catalog_only').order('name'));
  return res.json({regioes:(regioes||[]).filter(r=>r.is_active||r.catalog_only).map(r=>({...r,ativavel:r.is_active===true&&fusoCompativel(r.timezone||'America/Fortaleza')})),minhas:perfil?.region_ids||[]});
 }catch(e){next(e)}
});
regionsRouter.put('/mine',authenticate,requireOperator,podeGerirRegioes,async(req,res,next)=>{
 try{
  const ids=req.body?.region_ids;
  if(!Array.isArray(ids)||ids.length>500||ids.some(id=>typeof id!=='string'||!uuid.test(id)))return res.status(400).json({error:'Selecione regiões válidas.'});
  const {data,error}=await supabase.rpc('turiva_definir_regioes_agencia',{p_agencia:req.user.id,p_regioes:[...new Set(ids)]});
  if(error)throw error;
  if(data?.estado!=='ok')return res.status(409).json({error:'Uma ou mais regiões não estão disponíveis. Atualize a seleção.'});
  esquecerVendedores();
  res.json(data);
 }catch(e){next(e)}
});
regionsRouter.post('/mine',authenticate,requireOperator,podeGerirRegioes,novaRegiaoLimit,async(req,res,next)=>{
 try{
  const {region_id,municipio_id,raio_km}=req.body||{};
  if((!region_id&&!municipio_id)||(region_id&&municipio_id))return res.status(400).json({error:'Selecione uma região ou um município da lista.'});
  let cidade=null;
  if(region_id&&!uuid.test(region_id))return res.status(400).json({error:'Região inválida.'});
  if(municipio_id){
   if(typeof municipio_id!=='string'||!/^\d{7}$/.test(municipio_id)||(cidade=municipioPorCodigo(municipio_id))===null)
    return res.status(400).json({error:'Selecione um município da lista.'});
   if(!Number.isInteger(raio_km)||raio_km<5||raio_km>250)return res.status(400).json({error:'O raio deve estar entre 5 e 250 km.'});
   if(!fusoCompativel(cidade.timezone))return res.status(409).json({error:'Esta região tem outro fuso horário. A agenda ainda precisa ser adaptada para ativá-la.'});
  }
  const {data,error}=await supabase.rpc('turiva_regiao_agencia',{
   p_agencia:req.user.id,p_regiao:region_id||null,p_ibge:cidade?.code||null,p_nome:cidade?.name||null,p_estado:cidade?.state||null,p_uf:cidade?.uf||null,
   p_slug_base:cidade?slugLocal(cidade.name):null,p_lat:cidade?.lat??null,p_lon:cidade?.lon??null,p_raio:cidade?raio_km:null,p_timezone:cidade?.timezone||null,
  });
  if(error)throw error;
  if(data?.estado!=='ok')return res.status(409).json({error:data?.estado==='inativa'?'Esta região foi desativada pelo Admin.':data?.estado==='fuso'?'O fuso desta região ainda não está disponível na agenda.':'Não foi possível ativar esta região.'});
  return res.json(data);
 }catch(e){next(e)}
});

regionsRouter.post('/', authenticate, requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('regions').insert(req.body).select().single();
    if (error?.code==='23505') return res.status(409).json({error:'Já existe uma região com esse slug ou código IBGE. Edite o cadastro existente ou escolha um nome e slug diferentes.'});
    if (error) throw error;
    invalidarBuscaRegioes();
    res.status(201).json(data);
  } catch (err) { next(err); }
});

regionsRouter.put('/:id', authenticate, requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('regions').update(req.body).eq('id', req.params.id).select().single();
    if (error || !data) return res.status(404).json({ error: 'Região não encontrada' });
    invalidarBuscaRegioes();
    res.json(data);
  } catch (err) { next(err); }
});


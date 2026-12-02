import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { authenticate, requireAdmin } from '../middleware/auth.js';
import { destinationSchema, validSlug, publicDestination, renderDestination, esc } from '../lib/guideDestination.js';

const fields='slug,name,municipality,region,type,summary,sections,source_url,image_url,is_published';
const missing=e=>['42P01','PGRST205'].includes(e?.code);
const fail=(e,res,next)=>{if(e instanceof z.ZodError)return res.status(400).json({error:e.issues[0]?.message||'Dados inválidos'});if(missing(e))return res.status(503).json({error:'Cadastro de destinos ainda não habilitado'});if(e?.code==='23505')return res.status(409).json({error:'Endereço já cadastrado'});next(e)};
export function createDestinationRouter(db){
 const router=Router();
 const limit=rateLimit({windowMs:60000,max:120,standardHeaders:true,legacyHeaders:false});
 const enabled=()=>process.env.PUBLIC_DESTINATION_SEO_ENABLED==='true';
 const publicQuery=()=>db.from('guide_destinations').select(fields).eq('is_published',true);
 async function list(){
  const result=[];
  let cursor=null;
  for(;;){
   let q=publicQuery().order('slug').limit(250);
   if(cursor)q=q.gt('slug',cursor);
   const {data,error}=await q;
   if(error)throw error;
   if(!Array.isArray(data))throw new Error('Destinos inválidos');
   for(const row of data){const p=publicDestination(row);if(p)result.push(p)}
   if(result.length>50000)throw new Error('Limite de sitemap excedido');
   if(data.length<250)break;
   const next=data.at(-1)?.slug;
   if(!next||next===cursor)throw new Error('Cursor inválido');
   cursor=next;
  }
  return result;
 }
 router.get('/api/guide-destinations',limit,async(_req,res,next)=>{
  res.set('Cache-Control','no-store');
  if(!enabled())return res.json({data:[],available:false});
  try{res.json({data:await list(),available:true})}catch(e){if(missing(e))return res.json({data:[],available:false});fail(e,res,next)}
 });
 router.get('/destinos/:slug',limit,async(req,res,next)=>{
  res.set('Cache-Control','no-store');
  if(!enabled()||req.hostname!=='conteudo.turivabrasil.com'||!validSlug(req.params.slug)){res.set('X-Robots-Tag','noindex');return res.status(404).type('text').send('Destino não encontrado')}
  try{
   const {data,error}=await publicQuery().eq('slug',req.params.slug).maybeSingle();
   if(error)throw error;
   const p=publicDestination(data);
   if(!p){res.set('X-Robots-Tag','noindex');return res.status(404).type('text').send('Destino não encontrado')}
   res.set('Content-Security-Policy',"default-src 'none'; img-src https:; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
   const {data:posts,error:postError}=await db.from('feed_posts').select('id,title,body,is_published').eq('destination_slug',p.slug).eq('is_published',true).order('created_at',{ascending:false}).limit(20);
   if(postError)throw postError;
   res.type('html').send(renderDestination(p,posts||[]));
  }catch(e){fail(e,res,next)}
 });
 router.get('/sitemap-destinos.xml',limit,async(req,res,next)=>{
  res.set('Cache-Control','no-store');
  if(!enabled()||req.hostname!=='conteudo.turivabrasil.com'){res.set('X-Robots-Tag','noindex');return res.status(404).type('text').send('Sitemap ainda não disponível')}
  try{res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+(await list()).map(p=>'<url><loc>'+esc(p.url)+'</loc></url>').join('')+'</urlset>')}catch(e){fail(e,res,next)}
 });
 router.get('/api/guide-destinations/admin',authenticate,requireAdmin,async(_req,res,next)=>{
  try{const {data,error}=await db.from('guide_destinations').select(fields).order('name').limit(1000);if(error)throw error;res.json(data||[])}catch(e){fail(e,res,next)}
 });
 router.post('/api/guide-destinations/admin',authenticate,requireAdmin,async(req,res,next)=>{
  try{const body=destinationSchema.parse(req.body);const {data,error}=await db.from('guide_destinations').insert(body).select(fields).single();if(error)throw error;res.status(201).json(data)}catch(e){fail(e,res,next)}
 });
 router.put('/api/guide-destinations/admin/:slug',authenticate,requireAdmin,async(req,res,next)=>{
  try{const body=destinationSchema.parse(req.body);if(body.slug!==req.params.slug)return res.status(400).json({error:'O endereço permanente não pode mudar'});const {data,error}=await db.from('guide_destinations').update({...body,updated_at:new Date().toISOString()}).eq('slug',body.slug).select(fields).maybeSingle();if(error)throw error;if(!data)return res.status(404).json({error:'Destino não encontrado'});res.json(data)}catch(e){fail(e,res,next)}
 });
 return router;
}

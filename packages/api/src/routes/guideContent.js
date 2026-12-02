import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { authenticate, requireAdmin } from '../middleware/auth.js';
import { findPlace } from '../../../turista/src/lib/guidePlaces.mjs';

const router=Router();
const fields='id,destination_slug,category,title,body,source_url,image_url,video_url,is_published,created_at,updated_at';
const httpsUrl=z.string().trim().max(2000).url().refine(v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password}catch{return false}},'Use uma URL HTTPS pública').nullable().optional();
export const guideContentSchema=z.object({
 destination_slug:z.string().max(100).refine(v=>!!findPlace(v),'Destino não cadastrado'),
 category:z.enum(['historia','curiosidade','natureza','cultura','visita','gastronomia','roteiro','faq']),
 title:z.string().trim().min(1).max(180),
 body:z.string().trim().min(1).max(12000),
 source_url:httpsUrl,image_url:httpsUrl,video_url:httpsUrl,
 is_published:z.boolean().default(false)
}).strict().refine(v=>!v.is_published||!!v.source_url,{message:'Informe uma fonte para publicar',path:['source_url']});
const missing=e=>['42P01','PGRST205'].includes(e?.code);
function fail(e,res,next){if(e instanceof z.ZodError)return res.status(400).json({error:e.issues[0]?.message||'Dados inválidos'});if(missing(e))return res.status(503).json({error:'Editor de destinos ainda não habilitado no banco'});next(e)}
router.get('/',async(req,res,next)=>{
 try{
  let q=supabase.from('guide_place_content').select(fields).eq('is_published',true).order('updated_at',{ascending:false}).limit(500);
  if(req.query.destination){if(typeof req.query.destination!=='string'||!findPlace(req.query.destination))return res.status(404).json({error:'Destino não cadastrado'});q=q.eq('destination_slug',req.query.destination)}
  const {data,error}=await q;
  if(missing(error))return res.json({data:[],available:false});
  if(error)throw error;
  res.set('Cache-Control','no-store').json({data:data||[],available:true});
 }catch(e){fail(e,res,next)}
});
router.use(authenticate,requireAdmin);
router.get('/admin',async(_req,res,next)=>{
 try{const {data,error}=await supabase.from('guide_place_content').select(fields).order('updated_at',{ascending:false}).limit(500);if(error)throw error;res.json(data||[])}catch(e){fail(e,res,next)}
});
router.post('/admin',async(req,res,next)=>{
 try{const payload=guideContentSchema.parse(req.body);const {data,error}=await supabase.from('guide_place_content').insert(payload).select(fields).single();if(error)throw error;res.status(201).json(data)}catch(e){fail(e,res,next)}
});
router.put('/admin/:id',async(req,res,next)=>{
 try{const id=z.string().uuid().parse(req.params.id);const payload=guideContentSchema.parse(req.body);const {data,error}=await supabase.from('guide_place_content').update({...payload,updated_at:new Date().toISOString()}).eq('id',id).select(fields).maybeSingle();if(error)throw error;if(!data)return res.status(404).json({error:'Conteúdo não encontrado'});res.json(data)}catch(e){fail(e,res,next)}
});
export default router;

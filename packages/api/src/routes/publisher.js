// Dedicated publishing credential. Never accepted by ordinary admin routes.
import { createHash, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { ORIGIN, SITE, knownSlugFormat, resolvePublishedDestination } from '../lib/guideDestination.js';
import { MEDIA_LIMIT } from '../lib/guideResources.js';
import { createGuideResourcesRouter } from './guideResources.js';
import { publicPostUrl } from './publicSeo.js';
import { authenticate, requireAdmin } from '../middleware/auth.js';

const uuid=z.string().uuid();
const sha256=value=>createHash('sha256').update(value).digest();
const postFields='id,title,body,kind,destination_slug,image_url,video_url,is_published,created_by_user_id';
const schema=z.object({
  request_id:uuid,
  destination_slug:z.string().refine(knownSlugFormat,'Destino inválido'),
  media_id:uuid,
  title:z.string().trim().min(1).max(200),
  body:z.string().trim().max(5000),
  kind:z.enum(['event','promo']).default('event'),
  is_published:z.boolean(),
}).strict();
export function publisherPostId(requestId){
  const bytes=sha256('turiva-publisher-v1:'+requestId.toLowerCase()).subarray(0,16);
  bytes[6]=(bytes[6]&15)|80;
  bytes[8]=(bytes[8]&63)|128;
  const h=bytes.toString('hex');
  return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
}
export function publisherCredential(header,env){
  if(env.TURIVA_PUBLISHER_ENABLED!=='true'||!/^[a-f0-9]{64}$/.test(env.TURIVA_PUBLISHER_TOKEN_SHA256||'')||
      !uuid.safeParse(env.TURIVA_PUBLISHER_ACTOR_ID).success)return 'disabled';
  const token=typeof header==='string'&&/^Bearer [A-Za-z0-9_-]{43,128}$/.test(header)?header.slice(7):null;
  if(!token||!timingSafeEqual(sha256(token),Buffer.from(env.TURIVA_PUBLISHER_TOKEN_SHA256,'hex')))return 'denied';
  return 'ok';
}
function receipt(row,media){
  const href=row.is_published?(publicPostUrl(row.id)||SITE+'/eventos/#publicacao-'+row.id):null;
  return {id:row.id,title:row.title,destination_slug:row.destination_slug,status:row.is_published?'published':'draft',url:href,
    media_url:media?(row.image_url||row.video_url):null,media_type:media?.media_type||null};
}
const same=(a,b)=>Object.keys(b).every(k=>a[k]===b[k]);
export function createPublisherRouter(db,{env=process.env,adminSession=false,adminAuth=authenticate}={}){
  const router=Router();
  router.use((_req,res,next)=>{res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex'});next();});
  router.use(rateLimit({windowMs:60000,max:30,standardHeaders:true,legacyHeaders:false}));
  if(adminSession)router.use(adminAuth,requireAdmin);
  else router.use(async(req,res,next)=>{
    const result=publisherCredential(req.get('authorization'),env);
    if(result==='disabled')return res.status(503).json({error:'Publicador não habilitado'});
    if(result!=='ok')return res.status(401).json({error:'Credencial de publicação inválida'});
    const {data,error}=await db.from('users').select('id,user_type,is_active').eq('id',env.TURIVA_PUBLISHER_ACTOR_ID).maybeSingle();
    if(error)throw error;
    if(data?.user_type!=='admin'||data.is_active!==true)return res.status(403).json({error:'Responsável pela publicação indisponível'});
    req.user=data;
    next();
  });
  router.get('/status',(_req,res)=>res.json({enabled:true,scope:adminSession?['feed_create','feed_status']:['guide_media_upload','guide_media_publish','feed_create','feed_status'],max_bytes:MEDIA_LIMIT}));
  // Only two exact gallery operations. The normal admin router still uses Supabase JWT.
  if(!adminSession)router.use('/gallery',(req,res,next)=>{
    const slug='[a-z0-9]+(?:-[a-z0-9]+)*';
    const id='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
    const upload=req.method==='POST'&&new RegExp('^/admin/'+slug+'/media$').test(req.path);
    const publish=req.method==='PATCH'&&new RegExp('^/admin/'+slug+'/media/'+id+'$').test(req.path);
    if(!upload&&!publish)return res.status(404).json({error:'Operação não permitida'});
    if(publish&&(!req.body||Object.keys(req.body).length!==1||req.body.is_published!==true))return res.status(400).json({error:'Apenas publicar a mídia é permitido'});
    next();
  },createGuideResourcesRouter(db,{scopedPublisher:true}));

  async function publicMedia(slug,id){
    const {data,error}=await db.from('guide_public_destination_media').select('id,media_type')
      .eq('destination_slug',slug).eq('id',id).maybeSingle();
    if(error)throw error;
    return data&&['image','video'].includes(data.media_type)?data:null;
  }
  async function load(id,actor){
    const {data,error}=await db.from('feed_posts').select(postFields).eq('id',id).eq('created_by_user_id',actor).maybeSingle();
    if(error)throw error;
    return data;
  }
  router.post('/posts',async(req,res)=>{
    const p=schema.parse(req.body);
    if(!await resolvePublishedDestination(db,p.destination_slug))return res.status(400).json({error:'Destino indisponível'});
    const media=await publicMedia(p.destination_slug,p.media_id);
    if(!media)return res.status(400).json({error:'Mídia autorizada e publicada do destino é obrigatória'});
    const mediaUrl=ORIGIN+'/api/guide-resources/'+p.destination_slug+'/media/'+p.media_id;
    const id=publisherPostId(p.request_id);
    const payload={id,title:p.title,body:p.body||null,kind:p.kind,destination_slug:p.destination_slug,
      image_url:media.media_type==='image'?mediaUrl:null,video_url:media.media_type==='video'?mediaUrl:null,
      is_published:p.is_published,created_by_user_id:req.user.id};
    // A deterministic PK makes retries and concurrent submissions safe.
    const previous=await load(id,req.user.id);
    if(previous)return same(previous,payload)?res.json(receipt(previous,media)):res.status(409).json({error:'Identificador já utilizado com outros dados'});
    const {data,error}=await db.from('feed_posts').insert(payload).select(postFields).single();
    if(error?.code==='23505'){
      const existing=await load(id,req.user.id);
      return existing&&same(existing,payload)?res.json(receipt(existing,media)):res.status(409).json({error:'Identificador já utilizado'});
    }
    if(error)throw error;
    // No tourist push notification in this publishing-only channel.
    res.status(201).json(receipt(data,media));
  });
  router.get('/posts/:requestId',async(req,res)=>{
    const id=publisherPostId(uuid.parse(req.params.requestId));
    const row=await load(id,req.user.id);
    if(!row)return res.status(404).json({error:'Publicação não encontrada'});
    const url=row.image_url||row.video_url;
    const prefix=ORIGIN+'/api/guide-resources/'+row.destination_slug+'/media/';
    const mediaId=url?.startsWith(prefix)?url.slice(prefix.length):'';
    const media=uuid.safeParse(mediaId).success&&await resolvePublishedDestination(db,row.destination_slug)?await publicMedia(row.destination_slug,mediaId):null;
    res.json(receipt(row,media));
  });
  router.use((_req,res)=>res.status(404).json({error:'Operação não permitida'}));
  router.use((err,_req,res,next)=>{
    if(err instanceof z.ZodError)return res.status(400).json({error:err.issues[0]?.message||'Dados inválidos'});
    if(['23503','23514'].includes(err.code))return res.status(409).json({error:'Confira o destino e a mídia'});
    next(err);
  });
  return router;
}

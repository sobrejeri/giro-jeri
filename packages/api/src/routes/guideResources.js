import { guideMediaSource, seoMediaUrl } from '../lib/publisherMediaSeo.js';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import express, { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { authenticate, requireAdmin } from '../middleware/auth.js';
import { SITE, ORIGIN, validSlug, dynamicGuideEnabled, isRegisteredDestination, resolvePublishedDestination } from '../lib/guideDestination.js';
import { findPlace } from '../../../turista/src/lib/guidePlaces.mjs';
import { GUIDE_MEDIA_BUCKET, MEDIA_LIMIT, listPublicGuideResources, matchesMediaType, mediaExtensions, orderedRows, storedMediaType } from '../lib/guideResources.js';

const slugSchema = z.string().max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const uuid = z.string().uuid();
const metadata = z.object({
  caption: z.string().trim().min(1, 'Descreva a foto ou o vídeo.').max(300),
  credit: z.string().trim().min(1, 'Informe o crédito da mídia.').max(150),
});
const uploadMeta = metadata.extend({ rights_confirmed: z.literal('true'), upload_id: uuid });
const mediaUpdate = metadata.partial().extend({ is_published: z.boolean().optional(), sort_order: z.number().int().min(0).max(9999).optional() })
  .strict().refine(v => Object.keys(v).length > 0, 'Informe uma alteração.');
const adminFields = 'id,media_type,caption,credit,rights_confirmed,is_published,pending_delete,sort_order';
const storedFields = 'id,destination_slug,media_type,object_path';
const notFound = res => res.status(404).json({ error: 'Destino ou recurso não encontrado.' });

async function deliverFile(req, res, db, row, derivative = null) {
  const mime = derivative?.mime || storedMediaType(row);
  if (!mime) return notFound(res);
  const range = req.get('range');
  if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return res.sendStatus(416);
  const { data, error } = await db.storage.from(GUIDE_MEDIA_BUCKET).createSignedUrl(derivative?.path || row.object_path, 60);
  if (error || !data?.signedUrl) return res.status(503).end();
  const controller = new AbortController();
  const abort = () => controller.abort();
  res.once('close', abort);
  try {
    const response = await fetch(data.signedUrl, {
      method: req.method === 'HEAD' ? 'HEAD' : 'GET', signal: controller.signal,
      headers: { 'Accept-Encoding': 'identity', ...(range ? { Range: range } : {}) },
    });
    if (response.status !== 200 && response.status !== 206) {
      await response.body?.cancel();
      if (response.status === 416 && response.headers.get('content-range')) res.set('Content-Range', response.headers.get('content-range'));
      return res.status([404, 416].includes(response.status) ? response.status : 503).end();
    }
    res.status(response.status).set({ 'Content-Type': mime, 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'cross-origin' });
    for (const header of ['accept-ranges', 'content-range', 'content-length']) {
      const value = response.headers.get(header);
      if (value) res.set(header, value);
    }
    if (!response.body || req.method === 'HEAD') return res.end();
    await pipeline(Readable.fromWeb(response.body), res);
  } catch (err) {
    if (!controller.signal.aborted) throw err;
  } finally {
    res.off('close', abort);
  }
}

// Public image-only endpoint for search engines; same publication/rights checks
// and private Storage delivery as the gallery. No signed URL leaves the server.
export function createGuideSeoImageRouter(db) {
  const router = Router();
  const limit = rateLimit({ windowMs: 60_000, max: 120, standardHeaders: true, legacyHeaders: false });
  // Published feed media outside /api/ so Googlebot can fetch it. A poster is
  // a derivative of a currently authorized video, not a new public bucket.
  router.get('/midia-publicacao/:id/:filename', limit, async (req,res) => {
    res.set('Cache-Control','private, no-store');
    const {id,filename}=req.params;
    if(req.hostname!==new URL(ORIGIN).hostname||process.env.PUBLIC_SEO_ENABLED!=='true'||!uuid.safeParse(id).success)return notFound(res);
    const {data:post,error}=await db.from('feed_posts').select('id,image_url,video_url,destination_slug').eq('id',id).eq('is_published',true).maybeSingle();
    if(error)throw error;
    if(!post)return notFound(res);
    const source=guideMediaSource(post.video_url||post.image_url,id);
    if(!source||source.slug!==post.destination_slug||!await resolvePublishedDestination(db,source.slug))return notFound(res);
    const video=!!post.video_url;
    const kind=video?(filename.endsWith('-capa.jpg')?'capa.jpg':'video'):'foto';
    const expected=seoMediaUrl(source.slug,id,kind);
    if(!expected||expected.split('/').at(-1)!==filename||(kind==='capa.jpg'&&post.image_url!==expected))return notFound(res);
    const {data:row,error:rowError}=await db.from('guide_public_destination_media').select(storedFields).eq('destination_slug',source.slug).eq('id',id).eq('media_type',video?'video':'image').maybeSingle();
    if(rowError)throw rowError;
    if(!row||!storedMediaType(row))return notFound(res);
    await deliverFile(req,res,db,row,kind==='capa.jpg'?{path:source.slug+'/'+id+'.poster.jpg',mime:'image/jpeg'}:null);
  });
  router.get('/midia-guia/:slug/:id', limit, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const {slug,id}=req.params;
    if(req.hostname!==new URL(ORIGIN).hostname || !dynamicGuideEnabled() || !validSlug(slug) ||
      !uuid.safeParse(id).success || !await resolvePublishedDestination(db,slug)) return res.set('X-Robots-Tag','noindex').sendStatus(404);
    const {data,error}=await db.from('guide_public_destination_media').select(storedFields)
      .eq('destination_slug',slug).eq('id',id).eq('media_type','image').maybeSingle();
    if(error)throw error;
    if(!data || !storedMediaType(data)?.startsWith('image/'))return res.set('X-Robots-Tag','noindex').sendStatus(404);
    await deliverFile(req,res,db,data);
  });
  return router;
}

export function createGuideResourcesRouter(db, { scopedPublisher = false } = {}) {
  const router = Router();
  const bucket = () => db.storage.from(GUIDE_MEDIA_BUCKET);
  const media = () => db.from('guide_destination_media');
  const tourLinks = () => db.from('guide_destination_tours');
  router.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

  router.get('/itinerary/tours', async (req, res) => {
    const requested = z.array(slugSchema).min(1).max(25).parse(typeof req.query.stops === 'string' ? req.query.stops.split(',') : []);
    const stops = [...new Set(requested)].filter(slug => findPlace(slug) || process.env.PUBLIC_DESTINATION_SEO_ENABLED === 'true');
    if (!stops.length) return res.json({ tours: [] });
    const rows = await orderedRows(() => db.from('guide_public_destination_tours')
      .select('destination_slug,tour_id,tour_name').in('destination_slug', stops).order('tour_id').order('destination_slug'));
    const tours = new Map();
    for (const row of rows) {
      if (!tours.has(row.tour_id)) tours.set(row.tour_id, { id: row.tour_id, name: row.tour_name, url: `${SITE}/passeios/?passeio=${row.tour_id}`, stops: [] });
      tours.get(row.tour_id).stops.push(row.destination_slug);
    }
    res.json({ tours: [...tours.values()].sort((a, b) => b.stops.length - a.stops.length || a.name.localeCompare(b.name, 'pt-BR')) });
  });

  router.get('/:slug', async (req, res) => {
    if (!await resolvePublishedDestination(db, req.params.slug)) return notFound(res);
    res.json(await listPublicGuideResources(db, req.params.slug));
  });
  router.get('/:slug/media/:id', async (req, res) => {
    const { slug, id } = req.params;
    if (!uuid.safeParse(id).success || !await resolvePublishedDestination(db, slug)) return notFound(res);
    const { data, error } = await db.from('guide_public_destination_media').select(storedFields).eq('destination_slug', slug).eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) return notFound(res);
    await deliverFile(req, res, db, data);
  });

  router.use('/admin/:slug', ...(scopedPublisher ? [requireAdmin] : [authenticate, requireAdmin]), async (req, res, next) => {
    if (!await isRegisteredDestination(db, req.params.slug)) return notFound(res);
    next();
  });
  router.get('/admin/:slug', async (req, res) => {
    const { slug } = req.params;
    const [gallery, tours] = await Promise.all([
      orderedRows(() => media().select(adminFields).eq('destination_slug', slug).order('sort_order').order('id')),
      orderedRows(() => tourLinks().select('tour_id,tours(id,name,is_active)').eq('destination_slug', slug).order('sort_order').order('tour_id')),
    ]);
    res.json({ media: gallery, tours: tours.map(link => link.tours).filter(Boolean) });
  });

  const binary = express.raw({ type: Object.keys(mediaExtensions), limit: MEDIA_LIMIT, inflate: false });
  router.post('/admin/:slug/media', binary, async (req, res) => {
    const { caption, credit, upload_id: id } = uploadMeta.strict().parse(req.query);
    const { slug } = req.params;
    const mime = req.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!matchesMediaType(req.body, mime)) return res.status(415).json({ error: 'Escolha um JPEG, PNG, WebP, MP4 ou WebM válido.' });
    const path = `${slug}/${id}.${mediaExtensions[mime]}`;
    const row = { id, destination_slug: slug, object_path: path, media_type: mime.split('/')[0], caption, credit,
      created_by_user_id: req.user.id, rights_confirmed: true, is_published: false };
    // Reserve the private draft before touching Storage. The admin can retry
    // cleanup even if the database or Storage goes offline mid-upload.
    const { error: reserveError } = await media().insert(row);
    if (reserveError?.code === '23505') {
      const { data: existing, error } = await media().select(`${adminFields},object_path`).eq('id', id).eq('destination_slug', slug)
        .eq('created_by_user_id', req.user.id).eq('pending_delete', false).maybeSingle();
      if (error) throw error;
      if (existing?.object_path === path && existing.caption === caption && existing.credit === credit) {
        const object = await bucket().info(path);
        if (!object.error && object.data) return res.status(200).json({ id });
      }
      return res.status(409).json({ error: 'Este envio já foi iniciado. Atualize a galeria.' });
    }
    if (reserveError) throw reserveError;
    const { error: uploadError } = await bucket().upload(path, req.body, { contentType: mime, cacheControl: '0', upsert: false });
    if (uploadError) {
      const { error: removeError } = await bucket().remove([path]);
      if (!removeError) {
        const { error } = await media().delete().eq('id', id).eq('is_published', false);
        if (error) throw error;
      }
      return res.status(503).json({ error: 'Não foi possível concluir o envio ao armazenamento.' });
    }
    const { data: saved, error } = await media().select('id').eq('id', id).eq('pending_delete', false).maybeSingle();
    if (error) throw error;
    if (!saved) {
      await bucket().remove([path]);
      return res.status(409).json({ error: 'Esta mídia foi removida durante o envio.' });
    }
    res.status(201).json({ id });
  });

  router.get('/admin/:slug/media/:id/preview', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const { data: item, error } = await media().select(storedFields).eq('destination_slug', req.params.slug).eq('id', id).eq('pending_delete', false).maybeSingle();
    if (error) throw error;
    if (!item || !storedMediaType(item)) return notFound(res);
    const { data, error: signingError } = await bucket().createSignedUrl(item.object_path, 120);
    if (signingError) return res.status(503).json({ error: 'Prévia indisponível. Tente novamente.' });
    res.json({ url: data.signedUrl });
  });
  router.patch('/admin/:slug/media/:id', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const changes = mediaUpdate.parse(req.body);
    const filter = query => {
      const scoped = query.eq('destination_slug', req.params.slug).eq('id', id).eq('pending_delete', false);
      return scopedPublisher ? scoped.eq('created_by_user_id', req.user.id) : scoped;
    };
    if (changes.is_published) {
      if (!await isRegisteredDestination(db, req.params.slug, { publishedOnly: true })) {
        return res.status(409).json({ error: 'Publique o destino antes de publicar a mídia.' });
      }
      const { data: item, error } = await filter(media().select(storedFields + ',rights_confirmed')).maybeSingle();
      if (error) throw error;
      if (!item) return notFound(res);
      if (!item.rights_confirmed || !storedMediaType(item)) return res.status(409).json({ error: 'Confirme os direitos e o arquivo antes de publicar.' });
      const info = await bucket().info(item.object_path);
      if (info.error || !info.data) return res.status(409).json({ error: 'O arquivo ainda não está disponível no armazenamento.' });
    }
    const { data, error } = await filter(media().update({ ...changes, updated_at: new Date().toISOString() })).select(adminFields).maybeSingle();
    if (error) throw error;
    if (!data) return notFound(res);
    res.json(data);
  });
  router.delete('/admin/:slug/media/:id', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const { data, error } = await media().update({ is_published: false, pending_delete: true })
      .eq('destination_slug', req.params.slug).eq('id', id).select(storedFields).maybeSingle();
    if (error) throw error;
    if (!data) return res.status(204).end();
    if (!storedMediaType(data)) return res.status(409).json({ error: 'O caminho da mídia precisa ser revisado.' });
    const { error: storageError } = await bucket().remove([data.object_path]);
    if (storageError) return res.status(503).json({ error: 'Mídia oculta. Tente remover o arquivo novamente.' });
    const { error: deleteError } = await media().delete().eq('id', id).eq('destination_slug', req.params.slug).eq('pending_delete', true);
    if (deleteError) throw deleteError;
    res.status(204).end();
  });

  router.put('/admin/:slug/tours/:id', async (req, res) => {
    const tourId = uuid.parse(req.params.id);
    const { error } = await tourLinks().upsert({ destination_slug: req.params.slug, tour_id: tourId }, { onConflict: 'destination_slug,tour_id', ignoreDuplicates: true });
    if (error) throw error;
    res.json({ id: tourId });
  });
  router.delete('/admin/:slug/tours/:id', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const { error } = await tourLinks().delete().eq('destination_slug', req.params.slug).eq('tour_id', id);
    if (error) throw error;
    res.status(204).end();
  });
  router.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.issues[0]?.message || 'Dados inválidos.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'O limite por arquivo é de 25 MiB.' });
    if (err.code === '23514') return res.status(409).json({ error: 'A alteração não é compatível com a situação atual do destino.' });
    if (err.code === '23503') return res.status(404).json({ error: 'Destino ou passeio indisponível.' });
    if (['42P01', 'PGRST205'].includes(err.code)) return res.status(503).json({ error: 'Galeria e passeios ainda indisponíveis.' });
    next(err);
  });
  return router;
}

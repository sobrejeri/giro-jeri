import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { authenticate, requireAdmin } from '../middleware/auth.js';
import {
  articleFields, guideContentSchema, isRegisteredDestination, missingGuideTable, publishedDestinationMap,
  readGuidePages, readPublicArticles, resolvePublishedDestination, validateArticleAttachments,
} from '../lib/guideDestination.js';

export { guideContentSchema };
const router = Router();
const notFound = res => res.status(404).json({ error: 'Conteúdo não encontrado' });

router.use((_req, res, next) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
  next();
});

router.get('/', async (req, res) => {
  const slug = req.query.destination;
  let destination;
  if (slug !== undefined) {
    destination = typeof slug === 'string' && await resolvePublishedDestination(supabase, slug);
    if (!destination) return res.status(404).json({ error: 'Destino não encontrado' });
  }

  let articles;
  try {
    articles = await readPublicArticles(supabase, slug);
  } catch (error) {
    if (missingGuideTable(error)) return res.json({ data: [], available: false });
    throw error;
  }
  const destinations = destination ? new Map([[slug, destination]]) :
    await publishedDestinationMap(supabase, articles.map(a => a.destination_slug));
  const data = [];
  for (const article of articles) {
    const place = destinations.get(article.destination_slug);
    if (place) data.push({ ...article, destination_name: place.name, destination_url: place.url });
  }
  res.json({ data, available: true });
});

router.use('/admin', authenticate, requireAdmin);
router.get('/admin', async (_req, res) => {
  const data = await readGuidePages(() => supabase.from('guide_place_content').select(articleFields), 'id');
  res.json(data.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))));
});

async function validArticle(req, res, next) {
  const payload = guideContentSchema.parse(req.body);
  const registered = await isRegisteredDestination(supabase, payload.destination_slug, { publishedOnly: payload.is_published });
  if (!registered) {
    return res.status(400).json({ error: payload.is_published ? 'Publique o destino antes do artigo' : 'Destino não cadastrado' });
  }
  if (!(await validateArticleAttachments(supabase,payload))) {
    return res.status(400).json({ error: 'Selecione somente fotos e vídeos publicados e autorizados da galeria deste destino' });
  }
  req.guideArticle = payload;
  next();
}

router.post('/admin', validArticle, async (req, res) => {
  const { data, error } = await supabase.from('guide_place_content')
    .insert({ ...req.guideArticle, created_by_user_id: req.user.id }).select(articleFields).single();
  if (error) throw error;
  res.status(201).json(data);
});

router.put('/admin/:id', validArticle, async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { data, error } = await supabase.from('guide_place_content')
    .update({ ...req.guideArticle, updated_at: new Date().toISOString() }).eq('id', id).select(articleFields).maybeSingle();
  if (error) throw error;
  if (!data) return notFound(res);
  res.json(data);
});

router.delete('/admin/:id', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { data, error } = await supabase.from('guide_place_content').delete().eq('id', id).select('id').maybeSingle();
  if (error) throw error;
  if (!data) return notFound(res);
  res.status(204).end();
});

router.use((error, _req, res, next) => {
  if (error instanceof z.ZodError) return res.status(400).json({ error: error.issues[0].message });
  if (missingGuideTable(error)) return res.status(503).json({ error: 'Editor de destinos ainda não habilitado no banco' });
  if (error.code === '23503' || error.code === '23514') return res.status(409).json({ error: 'Confira o destino e o estado de publicação' });
  next(error);
});

export default router;

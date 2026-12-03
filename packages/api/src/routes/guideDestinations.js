import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { authenticate, requireAdmin } from '../middleware/auth.js';
import {
  ORIGIN, destinationFields, destinationSchema, dynamicGuideEnabled, esc, missingGuideTable, publicDestination,
  readGuidePages, readPublicArticles, renderDestination, renderDestinationIndex, validSlug,
} from '../lib/guideDestination.js';
import { listPublicGuideResources, renderGuideResources } from '../lib/guideResources.js';

export function createDestinationRouter(db) {
  const router = Router();
  const limit = rateLimit({ windowMs: 60_000, max: 120, standardHeaders: true, legacyHeaders: false });
  const publicQuery = () => db.from('guide_destinations').select(destinationFields).eq('is_published', true);
  const list = async () => (await readGuidePages(publicQuery, 'slug')).map(publicDestination).filter(Boolean);
  const adminPath = '/api/guide-destinations/admin';
  const notFound = res => res.status(404).json({ error: 'Destino não encontrado' });

  router.get('/api/guide-destinations', limit, async (_req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    if (!dynamicGuideEnabled()) return res.json({ data: [], available: false });
    try {
      res.json({ data: await list(), available: true });
    } catch (error) {
      if (missingGuideTable(error)) return res.json({ data: [], available: false });
      throw error;
    }
  });

  function seoHeaders(req, res, next) {
    res.set('Cache-Control', 'no-store');
    if (req.hostname !== new URL(ORIGIN).hostname) return unavailable(res);
    res.set('Content-Security-Policy', "default-src 'none'; img-src https:; media-src https:; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    next();
  }
  function unavailable(res) {
    return res.set('X-Robots-Tag', 'noindex').status(404).type('text').send('Destino não encontrado');
  }

  router.get('/destinos', limit, seoHeaders, async (req, res) => {
    if (!dynamicGuideEnabled()) res.set('X-Robots-Tag', 'noindex');
    if (!req.path.endsWith('/')) return res.redirect(308, ORIGIN + '/destinos/');
    res.type('html').send(renderDestinationIndex(dynamicGuideEnabled() ? await list() : []));
  });

  router.get('/destinos/:slug', limit, seoHeaders, async (req, res) => {
    const slug = req.params.slug;
    if (!dynamicGuideEnabled() || !validSlug(slug)) return unavailable(res);
    const { data, error } = await publicQuery().eq('slug', slug).maybeSingle();
    if (error) throw error;
    const place = publicDestination(data);
    if (!place) return unavailable(res);
    if (!req.path.endsWith('/')) return res.redirect(308, place.url);

    const [posts, articles, resources] = await Promise.all([
      readGuidePages(() => db.from('feed_posts').select('id,title,body,created_at,is_published')
        .eq('destination_slug', slug).eq('is_published', true), 'id'),
      readPublicArticles(db, slug),
      listPublicGuideResources(db, slug),
    ]);
    posts.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    res.type('html').send(renderDestination(place, posts, articles, renderGuideResources(resources, slug), resources));
  });

  router.get('/sitemap-destinos.xml', limit, seoHeaders, async (_req, res) => {
    if (!dynamicGuideEnabled()) return unavailable(res);
    const places = await list();
    if (places.length >= 50_000) return res.status(503).type('text').send('Sitemap requer divisão');
    const urls = [ORIGIN + '/destinos/', ...places.map(p => p.url)];
    res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      urls.map(url => '<url><loc>' + esc(url) + '</loc></url>').join('') + '</urlset>');
  });

  // O mount só alcança as rotas administrativas deste recurso.
  router.use(adminPath, (_req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    next();
  }, authenticate, requireAdmin);

  router.get(adminPath, async (_req, res) => {
    const rows = await readGuidePages(() => db.from('guide_destinations').select(destinationFields), 'slug');
    res.json(rows.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')));
  });

  function validDestination(req, res, next) {
    const body = destinationSchema.parse(req.body);
    if (req.params.slug && body.slug !== req.params.slug) return res.status(400).json({ error: 'O endereço permanente não pode mudar' });
    if (body.image_url) return res.status(400).json({ error: 'Remova a URL de capa e envie arquivos autorizados pela galeria do destino' });
    req.guideDestination = body;
    next();
  }

  router.post(adminPath, validDestination, async (req, res) => {
    const { data, error } = await db.from('guide_destinations')
      .insert({ ...req.guideDestination, created_by_user_id: req.user.id }).select(destinationFields).single();
    if (error) throw error;
    res.status(201).json(data);
  });

  router.put(adminPath + '/:slug', validDestination, async (req, res) => {
    const { data, error } = await db.from('guide_destinations')
      .update({ ...req.guideDestination, updated_at: new Date().toISOString() })
      .eq('slug', req.params.slug).select(destinationFields).maybeSingle();
    if (error) throw error;
    if (!data) return notFound(res);
    res.json(data);
  });

  router.delete(adminPath + '/:slug', async (req, res) => {
    if (!validSlug(req.params.slug)) return notFound(res);
    const { data, error } = await db.from('guide_destinations').delete().eq('slug', req.params.slug).select('slug').maybeSingle();
    if (error) throw error;
    if (!data) return notFound(res);
    res.status(204).end();
  });

  router.use((error, _req, res, next) => {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.issues[0].message });
    if (missingGuideTable(error)) return res.status(503).json({ error: 'Cadastro de destinos ainda não habilitado' });
    if (error.code === '23505') return res.status(409).json({ error: 'Endereço já cadastrado' });
    if (error.code === '23503') return res.status(409).json({ error: 'Existem artigos, mídias ou passeios vinculados. Remova os vínculos ou despublique o destino.' });
    if (error.code === '23514') return res.status(400).json({ error: 'Confira o endereço, a fonte e as seções do destino' });
    next(error);
  });
  return router;
}

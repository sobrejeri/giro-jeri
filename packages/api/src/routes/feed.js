// ── feed.js ────────────────────────────────────────────
// Feed da vila. Operadores e administradores publicam e administram suas publicações.
// Likes e comentários para usuários autenticados.
import { Router } from 'express';
import { findPlace } from '../../../turista/src/lib/guidePlaces.mjs';
import { knownSlugFormat, publishedDestinationMap, resolvePublishedDestination } from '../lib/guideDestination.js';
import { publicPostUrl } from './publicSeo.js';
import { z }      from 'zod';
import rateLimit from 'express-rate-limit';
import { supabase } from '../supabase.js';
import { authenticate, requireAdmin, requireOperator } from '../middleware/auth.js';
import { notifyTourists } from '../services/notify.js';
import { cidadesDasAgencias } from '../services/cidadeDaAgencia.js';
import { MAX_MIDIAS, midiasSchema, comCapa, fotoDoAviso, semCarrossel } from '../lib/midiasPost.js';

const router = Router();
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const postSchema = z.object({
  title:          z.string().min(1).max(200),
  body:           z.string().max(5000).optional().nullable(),
  image_url:      z.string().max(3000).optional().nullable(),
  video_url:      z.string().max(3000).optional().nullable(),
  media:          midiasSchema.nullable().optional(),   // carrossel: a primeira é a capa
  event_date:     z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  event_time:     z.string().max(30).optional().nullable(),
  location:       z.string().max(200).optional().nullable(),
  destination_slug: z.string().refine(knownSlugFormat, 'Destino inválido').nullable().optional(),
  is_published:   z.boolean().optional(),
  kind:           z.enum(['event', 'promo']).optional(),
  discount_label: z.string().max(60).optional().nullable(),
  valid_until:    z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
});

const SEM_CARROSSEL = 'Várias fotos na mesma publicação ainda não estão liberadas. Publique uma por vez.';

function clean(payload) {
  Object.keys(payload).forEach((k) => { if (payload[k] === '') payload[k] = null; });
  return payload;
}

// ── GET /api/feed ──────────────────────────────────────
// Público: posts publicados + like_count + comment_count.
router.get('/', async (_req, res, next) => {
  try {
    const { data: posts, error } = await supabase
      .from('feed_posts')
      .select('*')
      .eq('is_published', true)
      .order('created_at', { ascending: false });
    if (error) throw error;
    if (!posts?.length) return res.json([]);

    const ids = posts.map((p) => p.id);
    const authorIds = [...new Set(posts.map((p) => p.created_by_user_id).filter(Boolean))];
    const [{ data: likes }, { data: comments }, { data: authors }] = await Promise.all([
      supabase.from('post_likes').select('post_id').in('post_id', ids),
      supabase.from('post_comments').select('post_id').in('post_id', ids),
      authorIds.length
        ? supabase.from('users').select('id, full_name, username, profile_photo_url, user_type').in('id', authorIds)
        : Promise.resolve({ data: [] }),
    ]);

    const likeMap = {};
    (likes || []).forEach((l) => { likeMap[l.post_id] = (likeMap[l.post_id] || 0) + 1; });
    const commentMap = {};
    (comments || []).forEach((c) => { commentMap[c.post_id] = (commentMap[c.post_id] || 0) + 1; });
    const authorMap = {};
    (authors || []).forEach((u) => { authorMap[u.id] = u; });
    // Publicação de agência sem local informado mostra a cidade da agência.
    const cidades = await cidadesDasAgencias((authors || []).filter((u) => u.user_type === 'operator').map((u) => u.id), supabase)
      .catch((e) => { console.warn('[feed] cidade das agências:', e.message); return new Map(); });

    const slugs = posts.map(p => p.destination_slug);
    let destinations;
    try {
      destinations = await publishedDestinationMap(supabase, slugs);
    } catch (error) {
      console.warn('[feed] destinos indisponíveis:', error.code || 'erro');
      destinations = await publishedDestinationMap(supabase, slugs.filter(slug => findPlace(slug)));
    }
    res.json(posts.map((p) => ({
      ...p,
      public_url: publicPostUrl(p.id),
      destination_slug: destinations.get(p.destination_slug)?.slug ?? null,
      destination_name: destinations.get(p.destination_slug)?.name ?? null,
      destination_url: destinations.get(p.destination_slug)?.url ?? null,
      like_count:    likeMap[p.id] || 0,
      comment_count: commentMap[p.id] || 0,
      author_avatar: authorMap[p.created_by_user_id]?.profile_photo_url || null,
      author_name:   authorMap[p.created_by_user_id]?.full_name || null,
      author_username: authorMap[p.created_by_user_id]?.username || null,
      author_type:   authorMap[p.created_by_user_id]?.user_type || null,
      author_city:   cidades.get(p.created_by_user_id) || null,
    })));
  } catch (err) { next(err); }
});

async function requirePublishedPost(req, res, next) {
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(404).json({ error: 'Post não encontrado' });
  const { data, error } = await supabase.from('feed_posts').select('id')
    .eq('id', req.params.id).eq('is_published', true).maybeSingle();
  if (error) throw error;
  if (!data) return res.status(404).json({ error: 'Post não encontrado' });
  next();
}

// ── GET /api/feed/:id/comments ────────────────────────
// Público: comentários de um post.
router.get('/:id/comments', requirePublishedPost, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('post_comments')
      .select('id, body, created_at, user_id, users(full_name, username, profile_photo_url, user_type), feed_posts!inner()')
      .eq('feed_posts.is_published', true).eq('post_id', req.params.id)
      .order('created_at', { ascending: true });
    if (error) throw error;
    res.json(data || []);
  } catch (err) { next(err); }
});

// ── POST /api/feed/:id/view ───────────────────────────
// Público: o app avisa a cada vez que um vídeo tocou por 3 segundos. Só soma;
// não guarda quem assistiu.
const limiteVisualizacao = rateLimit({ windowMs: 60_000, max: 120, standardHeaders: true, legacyHeaders: false });
router.post('/:id/view', limiteVisualizacao, async (req, res, next) => {
  try {
    if (!z.string().uuid().safeParse(req.params.id).success) return res.status(404).json({ error: 'Post não encontrado' });
    const { data, error } = await supabase.rpc('turiva_registrar_visualizacao', { p_post: req.params.id });
    if (error && !semCarrossel(error)) throw error;
    res.json({ total: data ?? null });
  } catch (err) { next(err); }
});

// ── Rotas autenticadas ────────────────────────────────
router.use(authenticate);

// GET /api/feed/midias — quantas mídias cabem numa publicação. Sem a
// atualização do banco, uma só: a tela não oferece o que não seria salvo.
router.get('/midias', requireOperator, async (_req, res, next) => {
  try {
    const { error } = await supabase.from('feed_posts').select('id, media').limit(1);
    if (error && !semCarrossel(error)) throw error;
    res.json({ max: error ? 1 : MAX_MIDIAS });
  } catch (err) { next(err); }
});

// GET /api/feed/my-likes — IDs dos posts curtidos pelo usuário
router.get('/my-likes', async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('post_likes')
      .select('post_id, feed_posts!inner(is_published)')
      .eq('user_id', req.user.id)
      .eq('feed_posts.is_published', true);
    if (error) throw error;
    res.json((data || []).map((l) => l.post_id));
  } catch (err) { next(err); }
});

// GET /api/feed/admin — todos os posts (inclui rascunhos)
router.get('/admin', requireAdmin, async (_req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('feed_posts')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    res.json(data || []);
  } catch (err) { next(err); }
});

// Só o autor do post ou um admin pode editar/excluir.
async function podeMexer(req, res, next) {
  try {
    if (req.user.user_type === 'admin') return next();
    const { data: post, error } = await supabase
      .from('feed_posts').select('created_by_user_id').eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!post) return res.status(404).json({ error: 'Post não encontrado' });
    if (post.created_by_user_id !== req.user.id) return res.status(403).json({ error: 'Sem permissão' });
    next();
  } catch (err) { next(err); }
}

// POST /api/feed — cria post (admin ou operador; operador publica livre)
router.post('/', requireOperator, async (req, res, next) => {
  try {
    const body = postSchema.parse(req.body);
    if (body.destination_slug && !(await resolvePublishedDestination(supabase, body.destination_slug))) {
      return res.status(400).json({ error: 'Destino não publicado ou indisponível' });
    }
    const payload = clean({ ...comCapa(body), created_by_user_id: req.user.id });
    if (!payload.media) delete payload.media;
    // Garante o @ do operador antes de publicar (posts saem com o @).
    try { const { garantirUsername } = await import('../services/usernameService.js'); await garantirUsername(req.user.id); } catch { /* best-effort */ }
    const { data, error } = await supabase
      .from('feed_posts').insert(payload).select().single();
    if (payload.media && semCarrossel(error)) return res.status(409).json({ error: SEM_CARROSSEL });
    if (error) throw error;

    if (!data.is_published) return res.status(201).json(data);

    // Avisa os turistas da nova publicação (best-effort, não bloqueia a resposta).
    (async () => {
      try {
        const { data: autor } = await supabase.from('users')
          .select('full_name, user_type').eq('id', req.user.id).maybeSingle();
        const nome = autor?.user_type === 'admin' ? 'Turiva' : (autor?.full_name || 'Operador');
        const { podeNotificarPublicacao } = await import('../services/notify.js');
        if (!(await podeNotificarPublicacao(req.user.id, autor?.user_type === 'admin'))) return;
        await notifyTourists({
          title:       data.title || `Novidade de ${nome} 🌴`,
          body:        data.body || `${nome} publicou na Descubra. Confira!`,
          image:       fotoDoAviso(data),
          url:         'eventos',
          templateKey: 'nova_publicacao',
        });
      } catch (e) { console.error('[feed] notificação de publicação falhou:', e.message); }
    })();

    res.status(201).json(data);
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: 'Dados inválidos', details: err.errors });
    if (err.code === '23503' || err.code === '23514') return res.status(409).json({ error: 'Confira o destino e os dados da publicação' });
    next(err);
  }
});

// POST /api/feed/:id/like — curtir / descurtir
router.post('/:id/like', requirePublishedPost, async (req, res, next) => {
  try {
    const { data: existing } = await supabase
      .from('post_likes')
      .select('id')
      .eq('post_id', req.params.id)
      .eq('user_id', req.user.id)
      .maybeSingle();

    if (existing) {
      await supabase.from('post_likes').delete().eq('id', existing.id);
      return res.json({ liked: false });
    }
    await supabase.from('post_likes').insert({ post_id: req.params.id, user_id: req.user.id });
    res.json({ liked: true });
  } catch (err) { next(err); }
});

// POST /api/feed/:id/comments — adicionar comentário
router.post('/:id/comments', requirePublishedPost, async (req, res, next) => {
  try {
    const body = req.body.body?.trim();
    if (!body || body.length > 500) {
      return res.status(400).json({ error: 'Comentário deve ter entre 1 e 500 caracteres' });
    }
    // Garante o @ de quem comenta (turista inclusive) — o comentário sai com o @.
    try { const { garantirUsername } = await import('../services/usernameService.js'); await garantirUsername(req.user.id); } catch { /* best-effort */ }
    const { data, error } = await supabase
      .from('post_comments')
      .insert({ post_id: req.params.id, user_id: req.user.id, body })
      .select('id, body, created_at, user_id, users(full_name, username, profile_photo_url, user_type)')
      .single();
    if (error) throw error;
    res.status(201).json(data);
  } catch (err) { next(err); }
});

// PUT /api/feed/:id — atualiza post
router.put('/:id', podeMexer, async (req, res, next) => {
  try {
    const body = postSchema.partial().parse(req.body);
    if (body.destination_slug && !(await resolvePublishedDestination(supabase, body.destination_slug))) {
      return res.status(400).json({ error: 'Destino não publicado ou indisponível' });
    }
    const payload = clean({ ...comCapa(body), updated_at: new Date().toISOString() });
    // Edição que não fala do carrossel (só texto, ou app ainda não atualizado)
    // não mexe nas mídias dele: trocar só a capa deixaria a lista desencontrada.
    if (body.media === undefined && ('image_url' in payload || 'video_url' in payload)) {
      const { data: atual } = await supabase.from('feed_posts').select('media').eq('id', req.params.id).maybeSingle();
      if (Array.isArray(atual?.media)) { delete payload.image_url; delete payload.video_url; }
    }
    const salvar = (dados) => {
      let query = supabase.from('feed_posts').update(dados).eq('id', req.params.id);
      if (req.user.user_type !== 'admin') query = query.eq('created_by_user_id', req.user.id);
      return query.select().maybeSingle();
    };
    let { data, error } = await salvar(payload);
    if ('media' in payload && semCarrossel(error)) {
      if (payload.media) return res.status(409).json({ error: SEM_CARROSSEL });
      const { media, ...semMedia } = payload; // eslint-disable-line no-unused-vars
      ({ data, error } = await salvar(semMedia));
    }
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Post não encontrado' });
    res.json(data);
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: 'Dados inválidos', details: err.errors });
    if (err.code === '23503' || err.code === '23514') return res.status(409).json({ error: 'Confira o destino e os dados da publicação' });
    next(err);
  }
});

// DELETE /api/feed/comments/:commentId — remover comentário (dono ou admin)
router.delete('/comments/:commentId', async (req, res, next) => {
  try {
    const { data: comment } = await supabase
      .from('post_comments')
      .select('user_id')
      .eq('id', req.params.commentId)
      .maybeSingle();
    if (!comment) return res.status(404).json({ error: 'Comentário não encontrado' });
    if (comment.user_id !== req.user.id && req.user.user_type !== 'admin') {
      return res.status(403).json({ error: 'Sem permissão' });
    }
    await supabase.from('post_comments').delete().eq('id', req.params.commentId);
    res.status(204).end();
  } catch (err) { next(err); }
});

// DELETE /api/feed/:id — remove post (autor ou admin; admin remove qualquer um)
router.delete('/:id', podeMexer, async (req, res, next) => {
  try {
    let query = supabase.from('feed_posts').delete().eq('id', req.params.id);
    if (req.user.user_type !== 'admin') query = query.eq('created_by_user_id', req.user.id);
    const { error } = await query;
    if (error) throw error;
    res.status(204).end();
  } catch (err) { next(err); }
});

export default router;

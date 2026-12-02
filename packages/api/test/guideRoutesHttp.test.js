import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { findPlace } from '../../turista/src/lib/guidePlaces.mjs';

process.env.SUPABASE_URL = 'http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'teste-guia-somente-local';
process.env.PUBLIC_DESTINATION_SEO_ENABLED = 'true';
delete process.env.PUBLIC_SEO_ENABLED;
const { supabase } = await import('../src/supabase.js');
const { createDestinationRouter } = await import('../src/routes/guideDestinations.js');
const { default: contentRouter } = await import('../src/routes/guideContent.js');
const { default: feedRouter } = await import('../src/routes/feed.js');

const source = 'https://example.org/referencia';
const slug = 'mirante-regional';
const draft = {
  slug, name: 'Mirante regional', municipality: 'Município de teste', region: 'regiao', type: 'Mirante',
  summary: 'Apresentação registrada em teste.', sections: [], source_url: null, image_url: null, is_published: false,
};
const published = { ...draft, source_url: source, is_published: true, sections: [
  { title: 'História', text: 'Descrição de teste sobre história.' },
  { title: 'Visita', text: 'Descrição de teste sobre visita.' },
] };
const article = {
  destination_slug: slug, category: 'transporte', title: 'Acesso cadastrado', body: 'Texto com referência.', source_url: source,
};

async function environment(t) {
  const tables = {
    users: ['admin', 'operator', 'tourist'].map(role => ({
      id: randomUUID(), auth_id: role, full_name: role, username: role, user_type: role, is_active: true,
    })),
    guide_destinations: [], guide_place_content: [], guide_public_destination_media: [],
    guide_public_destination_tours: [], feed_posts: [], post_comments: [], post_likes: [],
  };
  t.mock.method(supabase.auth, 'getUser', async token => ({
    data: { user: tables.users.some(row => row.auth_id === token) ? { id: token } : null }, error: null,
  }));
  t.mock.method(supabase, 'from', table => {
    const base = table === 'guide_public_place_content' ? tables.guide_place_content.filter(article =>
      article.is_published && (findPlace(article.destination_slug) ||
        tables.guide_destinations.some(p => p.slug === article.destination_slug && p.is_published))) : tables[table];
    assert.ok(base, 'Tabela inesperada: ' + table);
    const filters = [];
    let limit = Infinity, first = false, operation, payload, fields;
    function run() {
      let rows = base.filter(row => filters.every(f => f(row)));
      if (operation === 'insert') {
        if (table === 'guide_destinations' && base.some(p => p.slug === payload.slug)) return { error: { code: '23505' } };
        rows = [{ id: randomUUID(), created_at: new Date().toISOString(), ...payload }];
        base.push(...rows);
      } else if (operation === 'update') {
        for (const row of rows) Object.assign(row, payload);
      } else if (operation === 'delete') {
        if (table === 'guide_destinations' && rows.some(row => tables.guide_place_content.some(c => c.destination_slug === row.slug))) {
          return { error: { code: '23503' } };
        }
        for (const row of rows) base.splice(base.indexOf(row), 1);
      }
      rows = rows.slice(0, limit).map(row => fields && fields !== '*'
        ? Object.fromEntries(fields.split(',').map(k => k.trim()).filter(k => k in row).map(k => [k, row[k]])) : { ...row });
      return { data: first ? (rows[0] || null) : rows, error: null };
    }
    const query = {
      select(value) { fields = value; return this; },
      eq(k, v) {
        filters.push(row => (k === 'feed_posts.is_published'
          ? tables.feed_posts.find(post => post.id === row.post_id)?.is_published : row[k]) === v);
        return this;
      },
      in(k, values) { filters.push(row => values.includes(row[k])); return this; },
      gt(k, v) { filters.push(row => row[k] > v); return this; },
      order() { return this; },
      limit(n) { limit = n; return this; },
      range(from, to) { assert.equal(from, 0); limit = to + 1; return this; },
      maybeSingle() { first = true; return this; },
      single() { first = true; return this; },
      insert(value) { operation = 'insert'; payload = value; return this; },
      update(value) { operation = 'update'; payload = value; return this; },
      delete() { operation = 'delete'; return this; },
      then(resolve, reject) { return Promise.resolve().then(run).then(resolve, reject); },
    };
    return query;
  });

  const app = express();
  app.set('trust proxy', 'loopback');
  app.use(express.json());
  app.use('/api/feed', feedRouter);
  app.use('/api/guide-content', contentRouter);
  app.use(createDestinationRouter(supabase));
  app.use((error, _req, res, _next) => res.status(500).json({ error: error.message }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  async function request(path, { role, method = 'GET', body, host = 'conteudo.turivabrasil.com' } = {}) {
    const headers = { 'Content-Type': 'application/json', 'X-Forwarded-Host': host };
    if (role) headers.Authorization = 'Bearer ' + role;
    const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
      method, headers, body: body && JSON.stringify(body), redirect: 'manual',
    });
    const text = await response.text();
    const json = response.headers.get('content-type')?.includes('application/json') ? JSON.parse(text) : null;
    return { status: response.status, headers: response.headers, text, json };
  }
  return { tables, request };
}

const destAdmin = '/api/guide-destinations/admin';
const articleAdmin = '/api/guide-content/admin';
const admin = { role: 'admin' };
const postAs = (role, body) => ({ role, method: 'POST', body });
const putAs = (role, body) => ({ role, method: 'PUT', body });

test('CRUD via HTTP com perfis ativos, publicação editorial e páginas canônicas', async t => {
  const { tables, request } = await environment(t);
  for (const route of [destAdmin, articleAdmin]) {
    assert.equal((await request(route)).status, 401);
    assert.equal((await request(route, { role: 'operator' })).status, 403);
  }
  assert.equal((await request(destAdmin, postAs('admin', { ...draft, slug: 'pedra-furada' }))).status, 400);
  assert.equal((await request(destAdmin, postAs('admin', { ...draft, image_url: source }))).status, 400);
  assert.equal((await request(destAdmin, postAs('admin', draft))).status, 201);
  assert.equal((await request(destAdmin, postAs('admin', draft))).status, 409);
  assert.equal(tables.guide_destinations[0].created_by_user_id, tables.users[0].id);
  assert.equal((await request(destAdmin, admin)).json[0].slug, slug);
  assert.equal((await request(destAdmin + '/' + slug, putAs('admin', { ...draft, slug: 'mudanca' }))).status, 400);

  const unknown = await request(articleAdmin, postAs('admin', { ...article, destination_slug: 'desconhecido' }));
  assert.equal(unknown.status, 400);
  const created = await request(articleAdmin, postAs('admin', article));
  assert.equal(created.status, 201);
  assert.equal(tables.guide_place_content[0].created_by_user_id, tables.users[0].id);
  const articlePath = articleAdmin + '/' + created.json.id;
  const publicArticle = { ...article, is_published: true };
  const profile = '/destinos/' + slug + '/';
  assert.equal((await request(articlePath, putAs('admin', publicArticle))).status, 400);
  assert.deepEqual((await request('/api/guide-content')).json.data, []);
  assert.equal((await request('/api/guide-content?destination=' + slug)).status, 404);
  const hidden = await request(profile);
  assert.equal(hidden.status, 404);
  assert.equal(hidden.headers.get('x-robots-tag'), 'noindex');
  assert.ok(!(await request('/sitemap-destinos.xml')).text.includes(profile));
  assert.equal((await request(destAdmin + '/' + slug, putAs('admin', published))).status, 200);
  assert.equal((await request(articlePath, putAs('admin', { ...publicArticle, source_url: null }))).status, 400);
  assert.equal((await request(articlePath, putAs('admin', publicArticle))).status, 200);

  let page = await request(profile);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.ok(page.text.includes('<link rel="canonical" href="https://conteudo.turivabrasil.com' + profile + '">'));
  assert.ok(page.text.includes('id="conteudo-' + created.json.id + '"'));
  assert.ok(page.text.includes(source) && page.text.includes(article.title) && page.text.includes('#meu-roteiro'));
  assert.ok(page.text.includes('"@type":"Place"'));
  assert.equal((await request(profile.slice(0, -1))).status, 308);
  assert.equal((await request(profile, { host: 'host-alternativo.invalid' })).status, 404);
  const index = await request('/destinos/');
  assert.ok(index.text.includes('https://conteudo.turivabrasil.com' + profile));
  assert.ok(index.text.includes('https://turivabrasil.com/destinos/pedra-furada/'));
  assert.ok((await request('/sitemap-destinos.xml')).text.includes(profile));
  const visible = (await request('/api/guide-content?destination=' + slug)).json.data[0];
  assert.equal(visible.destination_url, 'https://conteudo.turivabrasil.com' + profile);
  assert.equal(visible.destination_name, published.name);
  assert.ok(!('created_by_user_id' in visible));

  assert.equal((await request(destAdmin + '/' + slug, { ...admin, method: 'DELETE' })).status, 409);
  assert.equal((await request(destAdmin + '/' + slug, putAs('admin', draft))).status, 200);
  assert.deepEqual((await request('/api/guide-content')).json.data, []);
  assert.ok(!(await request('/destinos/')).text.includes(profile));
  page = await request(profile);
  assert.equal(page.status, 404);
  assert.ok(!page.text.includes(article.title));
  assert.equal((await request(articlePath, { ...admin, method: 'DELETE' })).status, 204);
  assert.equal((await request(destAdmin + '/' + slug, { ...admin, method: 'DELETE' })).status, 204);

  const fixed = await request(articleAdmin, postAs('admin', { ...publicArticle, destination_slug: 'pedra-furada', category: 'eventos' }));
  assert.equal(fixed.status, 201);
  assert.equal((await request('/api/guide-content?destination=pedra-furada')).json.data[0].destination_url,
    'https://turivabrasil.com/destinos/pedra-furada/');
});

test('feed do operador conserva autor, rascunhos privados e vínculos visíveis', async t => {
  const { tables, request } = await environment(t);
  assert.equal((await request(destAdmin, postAs('admin', published))).status, 201);
  const post = { title: 'Post de teste', destination_slug: slug, is_published: false };
  assert.equal((await request('/api/feed', postAs('tourist', post))).status, 403);
  const created = await request('/api/feed', postAs('operator', post));
  assert.equal(created.status, 201);
  assert.equal(created.json.created_by_user_id, tables.users[1].id);
  const path = '/api/feed/' + created.json.id;
  tables.post_comments.push({ id: randomUUID(), post_id: created.json.id, body: 'Comentário da publicação' });
  assert.deepEqual((await request('/api/feed')).json, []);
  const hiddenComments = await request(path + '/comments');
  assert.equal(hiddenComments.status, 404);
  assert.equal(hiddenComments.headers.get('cache-control'), 'no-store');
  assert.equal((await request('/api/feed/ausente/comments')).status, 404);
  assert.equal((await request(path + '/like', postAs('tourist', {}))).status, 404);
  assert.equal((await request(path, putAs('tourist', { title: 'Outro autor' }))).status, 403);
  assert.equal((await request(path, putAs('operator', { is_published: true }))).status, 200);
  const feed = await request('/api/feed');
  assert.equal(feed.json[0].destination_url, 'https://conteudo.turivabrasil.com/destinos/' + slug + '/');
  assert.ok((await request('/destinos/' + slug + '/')).text.includes('/eventos/#publicacao-' + created.json.id));
  const comments = await request(path + '/comments');
  assert.equal(comments.status, 200);
  assert.equal(comments.json[0].body, 'Comentário da publicação');
  await request(destAdmin + '/' + slug, putAs('admin', draft));
  const detached = (await request('/api/feed')).json[0];
  assert.equal(detached.title, post.title);
  assert.equal(detached.destination_slug, null);
  assert.equal(detached.destination_url, null);
  assert.equal((await request(path, putAs('operator', { destination_slug: slug }))).status, 400);
  assert.equal((await request(path, putAs('operator', { destination_slug: 'pedra-furada' }))).status, 200);
  assert.equal((await request('/api/feed')).json[0].destination_url, 'https://turivabrasil.com/destinos/pedra-furada/');
  assert.equal((await request(path, { role: 'operator', method: 'DELETE' })).status, 204);
});

test('desligar a publicação dinâmica preserva a navegação dos perfis fixos', async t => {
  const { request } = await environment(t);
  assert.equal((await request(destAdmin, postAs('admin', published))).status, 201);
  process.env.PUBLIC_DESTINATION_SEO_ENABLED = 'false';
  t.after(() => { process.env.PUBLIC_DESTINATION_SEO_ENABLED = 'true'; });
  const index = await request('/destinos/');
  assert.equal(index.status, 200);
  assert.equal(index.headers.get('x-robots-tag'), 'noindex');
  assert.ok(index.text.includes('pedra-furada') && !index.text.includes(slug));
  assert.deepEqual((await request('/api/guide-destinations')).json, { data: [], available: false });
  assert.equal((await request('/sitemap-destinos.xml')).status, 404);
  assert.equal((await request('/destinos/' + slug + '/')).status, 404);
});

test('artigos aceitam apenas mídia autorizada publicada do mesmo destino e ocultam anexos removidos',async t=>{
 const {tables,request}=await environment(t);
 await request(destAdmin,postAs('admin',published));
 const id=randomUUID(), video=randomUUID(), other=randomUUID();
 const origin='https://conteudo.turivabrasil.com/api/guide-resources/';
 const imageUrl=origin+slug+'/media/'+id, videoUrl=origin+slug+'/media/'+video;
 const payload={...article,is_published:true,image_url:imageUrl,video_url:videoUrl};
 const image={id,destination_slug:slug,media_type:'image',caption:'Foto autorizada',credit:'Autor'};
 const film={id:video,destination_slug:slug,media_type:'video',caption:'Vídeo autorizado',credit:'Autor'};
 tables.guide_public_destination_media.push(image,film,{...image,id:other,destination_slug:'pedra-furada'});
 assert.equal((await request(articleAdmin,postAs('operator',payload))).status,403);
 for(const invalid of [
  {...payload,image_url:'https://example.org/photo.jpg'},
  {...payload,image_url:imageUrl+'?token=private'},
  {...payload,image_url:origin+slug+'/media/'+other},
  {...payload,image_url:videoUrl},
  {...payload,image_url:origin+'pedra-furada/media/'+other},
  {...payload,image_url:origin+slug+'/media/'+randomUUID()},
 ])assert.equal((await request(articleAdmin,postAs('admin',invalid))).status,400);
 const created=await request(articleAdmin,postAs('admin',payload));
 assert.equal(created.status,201);
 let visible=(await request('/api/guide-content?destination='+slug)).json.data[0];
 assert.equal(visible.image_url,imageUrl);assert.equal(visible.video_url,videoUrl);assert.equal(visible.image_credit,'Autor');
 let page=await request('/destinos/'+slug+'/');
 assert.ok(page.text.includes('<article id="conteudo-'+created.json.id+'"><h3>'));
 assert.ok(page.text.includes('src="'+imageUrl+'"'));assert.ok(page.text.includes('src="'+videoUrl+'"'));
 tables.guide_public_destination_media.splice(0,2);
 visible=(await request('/api/guide-content?destination='+slug)).json.data[0];
 assert.equal(visible.image_url,null);assert.equal(visible.video_url,null);
 page=await request('/destinos/'+slug+'/');
 assert.ok(!page.text.includes(imageUrl)&&!page.text.includes(videoUrl));
 assert.equal((await request(articleAdmin+'/'+created.json.id,putAs('admin',{...payload,image_url:null,video_url:null}))).status,200);
});

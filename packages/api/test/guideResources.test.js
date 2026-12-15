import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import express from 'express';
import http from 'node:http';
import { matchesMediaType, renderGuideResources } from '../src/lib/guideResources.js';
import { restoreItinerary, reorderStop, destinationLink } from '../../turista/src/lib/guideItinerary.mjs';

process.env.SUPABASE_URL = 'http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'guia-local-de-teste';
const { supabase } = await import('../src/supabase.js');
const { createGuideResourcesRouter, createGuideSeoImageRouter } = await import('../src/routes/guideResources.js');
const { createPublisherRouter } = await import('../src/routes/publisher.js');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aE9sAAAAASUVORK5CYII=', 'base64');

async function setup(t) {
  const tables = { users: ['admin', 'operator'].map(role => ({ auth_id: role, id: randomUUID(), is_active: true, user_type: role })),
    guide_destination_media: [], guide_destination_tours: [], guide_destinations: [], feed_posts: [] };
  const tour = { id: randomUUID(), name: 'Passeio cadastrado', is_active: true };
  const files = new Map();
  const origin = { failDelete: false };
  t.mock.method(supabase.auth, 'getUser', async token => ({ data: { user: tables.users.some(u => u.auth_id === token) ? { id: token } : null } }));
  t.mock.method(supabase, 'from', table => {
    const filters = [];
    let fields, operation, payload, single = false, offset = 0, end = Infinity;
    const run = () => {
      const fixed = ['pedra-furada', 'lagoa-azul'];
      const visible = slug => fixed.includes(slug) || tables.guide_destinations.some(p => p.slug === slug && p.is_published);
      const base = table === 'guide_public_destination_media' ? tables.guide_destination_media.filter(row =>
        visible(row.destination_slug) && row.is_published && row.rights_confirmed && !row.pending_delete)
        : table === 'guide_public_destination_tours' ? tables.guide_destination_tours.filter(row =>
          visible(row.destination_slug) && row.tour_id === tour.id && tour.is_active).map(row => ({ ...row, tour_name: tour.name })) : tables[table];
      assert.ok(base, 'Tabela de teste inesperada: ' + table);
      let rows = base.filter(row => filters.every(filter => filter(row)));
      if (operation === 'insert') {
        if (base.some(row => row.id === payload.id)) return { error: { code: '23505' } };
        rows = [{ pending_delete: false, sort_order: 0, ...payload }]; base.push(...rows);
      } else if (operation === 'upsert') {
        if (payload.tour_id !== tour.id) return { error: { code: '23503' } };
        if (!base.some(row => row.tour_id === payload.tour_id && row.destination_slug === payload.destination_slug)) base.push({ ...payload, tours: tour });
      } else if (operation === 'update') {
        for (const row of rows) Object.assign(row, payload);
      } else if (operation === 'delete') {
        for (const row of rows) base.splice(base.indexOf(row), 1);
      }
      rows = rows.slice(offset, end).map(row => fields ? Object.fromEntries(fields.split(',').map(f => f.trim()).filter(field => field in row).map(field => [field, row[field]])) : row);
      return { data: single ? rows[0] || null : rows, error: null };
    };
    const q = {
      eq(field, v) { filters.push(row => row[field] === v); return this; },
      in(field, vs) { filters.push(row => vs.includes(row[field])); return this; },
      select(v) { fields = v; return this; }, order() { return this; },
      range(from, to) { offset = from; end = to + 1; return this; },
      upsert(v) { operation = 'upsert'; payload = v; return this; },
      insert(v) { operation = 'insert'; payload = v; return this; },
      update(v) { operation = 'update'; payload = v; return this; }, delete() { operation = 'delete'; return this; },
      single() { single = true; return this; }, maybeSingle() { single = true; return this; },
      then(resolve, reject) { return Promise.resolve().then(run).then(resolve, reject); },
    };
    return q;
  });
  const publisherToken='local_publisher_test_'+ 'x'.repeat(48);
  const publisherEnv={TURIVA_PUBLISHER_ENABLED:'true',TURIVA_PUBLISHER_ACTOR_ID:tables.users[0].id,TURIVA_PUBLISHER_TOKEN_SHA256:createHash('sha256').update(publisherToken).digest('hex')};
  const app = express();
  app.use(express.json());
  app.use('/api/publisher',createPublisherRouter(supabase,{env:publisherEnv}));
  app.use('/api/guide-resources', createGuideResourcesRouter(supabase));
  app.use(createGuideSeoImageRouter(supabase));
  app.get('/storage-simulado', (req, res) => {
    if (!files.has(req.query.path)) return res.sendStatus(404);
    const file = files.get(req.query.path);
    if (req.get('Range') === 'bytes=0-7') return res.status(206).set('Content-Range', `bytes 0-7/${file.length}`).end(file.subarray(0, 8));
    res.end(file);
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = 'http://127.0.0.1:' + server.address().port;
  t.mock.method(supabase.storage, 'from', bucket => {
    assert.equal(bucket, 'guide-media');
    return {
      async upload(path, body, options) { assert.equal(options.upsert, false); files.set(path, body); return { data: { path } }; },
      async remove(paths) { if (origin.failDelete) return { error: { message: 'storage offline' } }; paths.forEach(path => files.delete(path)); return { data: [] }; },
      async info(path) { return files.has(path) ? { data: { name: path } } : { error: { message: 'missing' } }; },
      async createSignedUrl(path) { return { data: { signedUrl: base + '/storage-simulado?' + new URLSearchParams({ path }) } }; },
    };
  });
  const call = (path, method = 'GET', token = '', body, headers = {}) => fetch(base + '/api/guide-resources' + path, {
    method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
  });
  const publishCall=(path,method='GET',body,headers={},token=publisherToken)=>fetch(base+'/api/publisher'+path,{method,headers:{Authorization:'Bearer '+token,...(body&&!Buffer.isBuffer(body)?{'Content-Type':'application/json'}:{}),...headers},body:Buffer.isBuffer(body)?body:JSON.stringify(body)});
  return { tables, tour, call, files, origin, base, publishCall, publisherEnv };
}

test('galeria via HTTP permite curadoria autenticada, guarda direitos e retira acesso aos bytes após ocultação ou remoção', async t => {
  const { tables, call, files, origin } = await setup(t);
  const admin = '/admin/pedra-furada', place = '/pedra-furada', id = randomUUID();
  const params = new URLSearchParams({ caption: 'Rocha de teste', credit: 'Autora do arquivo', upload_id: id, rights_confirmed: 'true' });
  const post = (token, file = png, meta = params) => call(admin + '/media?' + meta, 'POST', token, file, { 'Content-Type': 'image/png' });
  assert.equal((await post('')).status, 401);
  assert.equal((await post('operator')).status, 403);
  assert.equal((await post('admin', png, new URLSearchParams({ ...Object.fromEntries(params), rights_confirmed: 'false' }))).status, 400);
  assert.equal((await post('admin', Buffer.from('not a png image'))).status, 415);
  assert.equal((await post('admin')).status, 201);
  assert.equal((await post('admin')).status, 200);
  assert.equal(files.size, 1);
  assert.equal(tables.guide_destination_media[0].created_by_user_id, tables.users[0].id);
  assert.equal((await (await call(place)).json()).media.length, 0);
  assert.equal((await call(place + '/media/' + id)).status, 404);
  assert.equal((await call(admin + '/media/' + id + '/preview', 'GET', 'operator')).status, 403);
  assert.ok((await (await call(admin + '/media/' + id + '/preview', 'GET', 'admin')).json()).url);
  assert.equal((await call(admin + '/media/' + id, 'PATCH', 'admin', { is_published: true })).status, 200);
  const listing = (await (await call(place)).json()).media[0];
  assert.deepEqual(Object.keys(listing).sort(), ['id', 'media_type', 'caption', 'credit', 'url'].sort());
  assert.ok(!listing.url.includes('token='));
  const partial = await call(place + '/media/' + id, 'GET', '', undefined, { Range: 'bytes=0-7' });
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get('content-range'), `bytes 0-7/${png.length}`);
  assert.equal(partial.headers.get('cross-origin-resource-policy'), 'cross-origin');
  assert.match(partial.headers.get('cache-control'), /no-store/);
  assert.deepEqual(Buffer.from(await partial.arrayBuffer()), png.subarray(0, 8));
  assert.equal((await call('/lagoa-azul/media/' + id)).status, 404);
  await call(admin + '/media/' + id, 'PATCH', 'admin', { is_published: false });
  assert.equal((await call(place + '/media/' + id)).status, 404);
  origin.failDelete = true;
  assert.equal((await call(admin + '/media/' + id, 'DELETE', 'admin')).status, 503);
  assert.equal((await call(admin + '/media/' + id, 'PATCH', 'admin', { is_published: true })).status, 404);
  origin.failDelete = false;
  assert.equal((await call(admin + '/media/' + id, 'DELETE', 'admin')).status, 204);
  assert.equal((await call(admin + '/media/' + id, 'DELETE', 'admin')).status, 204);
  assert.equal(files.size, 0); assert.equal(tables.guide_destination_media.length, 0);
});

test('vínculos reais e montador agrupam os passeios por parada e ocultam passeios inativos', async t => {
  const { tour, call } = await setup(t);
  for (const slug of ['pedra-furada', 'lagoa-azul']) {
    const path = `/admin/${slug}/tours/${tour.id}`;
    assert.equal((await call(path, 'PUT', 'operator')).status, 403);
    assert.equal((await call(path, 'PUT', 'admin')).status, 200);
    assert.equal((await call(path, 'PUT', 'admin')).status, 200);
    const list = (await (await call('/' + slug)).json()).tours;
    assert.deepEqual(list, [{ id: tour.id, name: tour.name, url: `https://turivabrasil.com/passeios/?passeio=${tour.id}` }]);
  }
  const path = '/itinerary/tours?stops=lagoa-azul,pedra-furada';
  const match = (await (await call(path)).json()).tours;
  assert.equal(match.length, 1); assert.deepEqual(match[0].stops.sort(), ['lagoa-azul', 'pedra-furada']);
  tour.is_active = false;
  assert.deepEqual((await (await call(path)).json()).tours, []);
  assert.equal((await call('/admin/pedra-furada/tours/' + randomUUID(), 'PUT', 'admin')).status, 404);
  assert.equal((await call('/admin/pedra-furada/tours/' + tour.id, 'DELETE', 'admin')).status, 204);
});

test('roteiro persiste apenas slugs válidos, respeita a ordem e galerias escapam texto de crédito', () => {
  assert.deepEqual(restoreItinerary('["pedra-furada","lagoa-azul","pedra-furada","//outro"]'), ['pedra-furada', 'lagoa-azul']);
  assert.deepEqual(reorderStop(['lagoa-azul', 'pedra-furada'], 'pedra-furada', -1), ['pedra-furada', 'lagoa-azul']);
  assert.equal(destinationLink('javascript:alert(1)'), null);
  assert.equal(destinationLink('pedra-furada'), '/destinos/pedra-furada/');
  assert.equal(matchesMediaType(png, 'video/mp4'), false);
  assert.equal(matchesMediaType(Buffer.from('000000186674797069736f6d', 'hex'), 'video/mp4'), true);
  const html = renderGuideResources({ media: [{ media_type: 'video', caption: '<script>', credit: 'Autora', url: 'https://example.org/video' }] });
  // Vídeo sem nenhuma foto no destino vira cartão "Assistir vídeo" (sem quadro preto no iPhone).
  assert.ok(html.includes('class="video-slot video-open"')); assert.ok(html.includes('&lt;script&gt;')); assert.ok(!html.includes('<script>'));
  const comFoto = renderGuideResources({ media: [{ media_type: 'video', caption: '<script>', credit: 'Autora', url: 'https://example.org/video' }, { media_type: 'image', caption: 'Foto', credit: 'Autora', url: 'https://example.org/foto' }] });
  assert.ok(comFoto.includes('<video controls')); assert.ok(comFoto.includes('poster="https://example.org/foto"')); assert.ok(!comFoto.includes('<script>'));
});

test('SEO image endpoint exposes only authorized published images and respects flag and canonical host', async t => {
  const {tables,files,base}=await setup(t);
  const old=process.env.PUBLIC_DESTINATION_SEO_ENABLED;
  t.after(()=>{if(old===undefined)delete process.env.PUBLIC_DESTINATION_SEO_ENABLED;else process.env.PUBLIC_DESTINATION_SEO_ENABLED=old;});
  const slug='mirante-teste-seo', id=randomUUID(), object_path=slug+'/'+id+'.png';
  const destination={slug,name:'Mirante de teste',municipality:'Cruz',region:'regiao',type:'Mirante',summary:'Descrição de teste válida para o mirante.',sections:[{title:'História',text:'Descrição de teste.'},{title:'Visita',text:'Informações de teste.'}],source_url:'https://example.org/fonte',image_url:null,is_published:true};
  tables.guide_destinations.push(destination);
  const item={id,destination_slug:slug,object_path,media_type:'image',caption:'Foto autorizada',credit:'Autor',is_published:false,rights_confirmed:true,pending_delete:false};
  tables.guide_destination_media.push(item);files.set(object_path,png);
  const get=(host='conteudo.turivabrasil.com')=>new Promise((resolve,reject)=>{
    http.get(base+'/midia-guia/'+slug+'/'+id,{headers:{Host:host}},res=>{
      const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));res.on('error',reject);
    }).on('error',reject);
  });
  process.env.PUBLIC_DESTINATION_SEO_ENABLED='true';
  assert.equal((await get()).status,404);
  item.is_published=true;
  const result=await get();
  assert.equal(result.status,200);assert.equal(result.headers['content-type'],'image/png');assert.deepEqual(result.body,png);
  assert.match(result.headers['cache-control'],/no-store/);
  assert.equal((await get('outro.example')).status,404);
  item.rights_confirmed=false;assert.equal((await get()).status,404);
  item.rights_confirmed=true;item.pending_delete=true;assert.equal((await get()).status,404);
  item.pending_delete=false;destination.is_published=false;assert.equal((await get()).status,404);
  destination.is_published=true;process.env.PUBLIC_DESTINATION_SEO_ENABLED='false';assert.equal((await get()).status,404);
});

test('publicador envia foto e vídeo binários, mantém rascunhos privados, publica e confirma o feed sem duplicar', async t=>{
 const {tables,call,files,publishCall,publisherEnv}=await setup(t);
 const slug='pedra-furada';
 const image=png;
 // Minimal MP4 signature fixture, not a playable video; tests transport only.
 const video=Buffer.from('000000186674797069736f6d0000000069736f6d6d703432','hex');
 const upload=(id,bytes,mime,rights='true',token)=>publishCall('/gallery/admin/'+slug+'/media?'+new URLSearchParams({upload_id:id,caption:'Mídia de teste',credit:'Autor',rights_confirmed:rights}),'POST',bytes,{'Content-Type':mime},token);
 const publish=id=>publishCall('/gallery/admin/'+slug+'/media/'+id,'PATCH',{is_published:true});
 assert.equal((await upload(randomUUID(),image,'image/png','true','wrong')).status,401);
 assert.equal((await upload(randomUUID(),image,'image/png','false')).status,400);
 assert.equal((await upload(randomUUID(),image,'video/mp4')).status,415);
 assert.equal(files.size,0);
 for(const [bytes,mime,type,field] of [[image,'image/png','image','image_url'],[video,'video/mp4','video','video_url']]){
   const id=randomUUID(),requestId=randomUUID();
   assert.equal((await upload(id,bytes,mime)).status,201);
   assert.equal((await upload(id,bytes,mime)).status,200);
   assert.equal((await call('/'+slug+'/media/'+id)).status,404);
   const row=tables.guide_destination_media.find(m=>m.id===id);
   assert.equal(row.created_by_user_id,tables.users[0].id);
   const payload={request_id:requestId,destination_slug:slug,media_id:id,title:'Teste '+type,body:'Legenda',is_published:true};
   assert.equal((await publishCall('/posts','POST',payload)).status,400);
   row.created_by_user_id=tables.users[1].id;
   assert.equal((await publish(id)).status,404);
   row.created_by_user_id=tables.users[0].id;
   assert.equal((await publish(id)).status,200);
   const publicFile=await call('/'+slug+'/media/'+id);
   assert.equal(publicFile.status,200);
   assert.equal(publicFile.headers.get('content-type'),mime);
   assert.deepEqual(Buffer.from(await publicFile.arrayBuffer()),bytes);
   const results=await Promise.all([publishCall('/posts','POST',payload),publishCall('/posts','POST',payload)]);
   assert.deepEqual(results.map(r=>r.status).sort(),[200,201]);
   const saved=await results[0].json();
   assert.equal(saved.media_type,type);
   assert.ok(saved.media_url.endsWith('/'+id));
   assert.equal(tables.feed_posts.find(p=>p.id===saved.id)[field],saved.media_url);
   assert.equal((await (await publishCall('/posts/'+requestId)).json()).id,saved.id);
   await call('/admin/'+slug+'/media/'+id,'PATCH','admin',{is_published:false});
   assert.equal((await call('/'+slug+'/media/'+id)).status,404);
   assert.equal((await (await publishCall('/posts/'+requestId)).json()).media_url,null);
 }
 assert.equal(tables.feed_posts.length,2);
 assert.equal(files.size,2);
 publisherEnv.TURIVA_PUBLISHER_ENABLED='false';
 assert.equal((await publishCall('/status')).status,503);
});

test('crawlable publication aliases serve original and cover only while both post and gallery are public',async t=>{
 const {tables,files,base}=await setup(t);
 const old=process.env.PUBLIC_SEO_ENABLED;process.env.PUBLIC_SEO_ENABLED='true';
 t.after(()=>{if(old===undefined)delete process.env.PUBLIC_SEO_ENABLED;else process.env.PUBLIC_SEO_ENABLED=old;});
 const slug='pedra-furada',id=randomUUID();
 const url='https://conteudo.turivabrasil.com/api/guide-resources/'+slug+'/media/'+id;
 const prefix='/midia-publicacao/'+id+'/turiva-brasil-'+slug+'-';
 const poster='https://conteudo.turivabrasil.com'+prefix+'capa.jpg';
 const mp4=Buffer.from('000000186674797069736f6d0000000069736f6d6d703432','hex');
 const jpg=Buffer.from([255,216,255,224,0,16,74,70,73,70,0,1,2,3,4]);
 const row={id,destination_slug:slug,media_type:'video',object_path:slug+'/'+id+'.mp4',is_published:true,rights_confirmed:true,pending_delete:false};
 const post={id,destination_slug:slug,video_url:url,image_url:poster,is_published:true};
 tables.guide_destination_media.push(row);tables.feed_posts.push(post);files.set(row.object_path,mp4);files.set(slug+'/'+id+'.poster.jpg',jpg);
 const get=(path,host='conteudo.turivabrasil.com')=>new Promise((resolve,reject)=>{
  http.get(base+path,{headers:{Host:host}},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,type:res.headers['content-type'],body:Buffer.concat(chunks)}));}).on('error',reject);
 });
 let res=await get(prefix+'capa.jpg');assert.equal(res.status,200);assert.equal(res.type,'image/jpeg');assert.deepEqual(res.body,jpg);
 res=await get(prefix+'video');assert.equal(res.status,200);assert.equal(res.type,'video/mp4');assert.deepEqual(res.body,mp4);
 assert.equal((await get(prefix+'foto')).status,404);
 assert.equal((await get(prefix+'video','example.com')).status,404);
 post.is_published=false;assert.equal((await get(prefix+'capa.jpg')).status,404);post.is_published=true;
 row.is_published=false;assert.equal((await get(prefix+'video')).status,404);row.is_published=true;
 post.image_url=null;assert.equal((await get(prefix+'capa.jpg')).status,404);
 post.video_url=null;post.image_url=url;row.media_type='image';row.object_path=slug+'/'+id+'.png';files.set(row.object_path,png);
 res=await get(prefix+'foto');assert.equal(res.status,200);assert.deepEqual(res.body,png);
});

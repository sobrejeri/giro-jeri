import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
process.env.SUPABASE_URL='http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY='local-test-key';
const { createPublisherRouter,publisherCredential,publisherPostId }=await import('../src/routes/publisher.js');
const token='local_test_only_'+ 'a'.repeat(48);
const actor=randomUUID();
const env={TURIVA_PUBLISHER_ENABLED:'true',TURIVA_PUBLISHER_ACTOR_ID:actor,TURIVA_PUBLISHER_TOKEN_SHA256:createHash('sha256').update(token).digest('hex')};
test('publisher is disabled by default, denies malformed credentials and scopes deterministic IDs',()=>{
 assert.equal(publisherCredential('Bearer '+token,{}),'disabled');
 assert.equal(publisherCredential('Bearer '+token,{...env,TURIVA_PUBLISHER_ACTOR_ID:'bad'}),'disabled');
 assert.equal(publisherCredential('Bearer '+token,env),'ok');
 assert.equal(publisherCredential('Bearer '+token+'x',env),'denied');
 assert.equal(publisherCredential('Bearer other',env),'denied');
 const key=randomUUID();
 assert.equal(publisherPostId(key),publisherPostId(key.toUpperCase()));
 assert.notEqual(publisherPostId(key),publisherPostId(randomUUID()));
});
test('scoped HTTP publisher denies other mutations, validates media and prevents duplicates',async t=>{
 const mediaId=randomUUID(),other=randomUUID(),requestId=randomUUID();
 const tables={users:[{id:actor,user_type:'admin',is_active:true}],guide_public_destination_media:[{id:mediaId,destination_slug:'pedra-furada',media_type:'image'},{id:other,destination_slug:'lagoa-azul',media_type:'video'}],feed_posts:[]};
 const db={from(table){
   assert.ok(tables[table],table);
   const rows=tables[table],filters=[];let payload,first=false;
   const q={select(){return this},eq(k,v){filters.push(r=>r[k]===v);return this},maybeSingle(){first=true;return this},single(){first=true;return this},insert(v){payload=v;return this},
     then(resolve,reject){return Promise.resolve().then(()=>{
       if(payload){if(rows.some(r=>r.id===payload.id))return{error:{code:'23505'}};rows.push(payload);return{data:payload}}
       const data=rows.filter(r=>filters.every(f=>f(r)));return{data:first?data[0]||null:data};
     }).then(resolve,reject)}};
   return q;
 }};
 const app=express();app.use(express.json());app.use('/api/publisher',createPublisherRouter(db,{env}));
 app.use('/api/admin-publisher',createPublisherRouter(db,{adminSession:true,adminAuth:(req,res,next)=>{const role=req.get('authorization')?.slice(7);if(!['admin','operator'].includes(role))return res.status(401).json({error:'Login obrigatório'});req.user={id:actor,user_type:role};next()}}));
 app.use((err,_req,res,_next)=>res.status(500).json({error:err.message}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}));
 async function call(path,method='GET',body,auth=token,base='/api/publisher'){
   const response=await fetch('http://127.0.0.1:'+server.address().port+base+path,{method,headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
   return{status:response.status,json:await response.json()};
 }
 assert.equal((await call('/status','GET',undefined,'bad')).status,401);
 assert.equal((await call('/status')).status,200);
 tables.users[0].is_active=false;assert.equal((await call('/status')).status,403);tables.users[0].is_active=true;
 assert.equal((await call('/gallery/admin/pedra-furada/media/'+mediaId,'DELETE')).status,404);
 assert.equal((await call('/gallery/admin/pedra-furada','GET')).status,404);
 assert.equal((await call('/gallery/admin/pedra-furada/media/'+mediaId,'PATCH',{is_published:false})).status,400);
 const payload={request_id:requestId,destination_slug:'pedra-furada',media_id:mediaId,title:'Destino de teste',body:'Legenda',is_published:true};
 assert.equal((await call('/posts','POST',{...payload,media_id:other})).status,400);
 assert.equal((await call('/posts','POST',{...payload,image_url:'https://example.org/file'})).status,400);
 const result=await call('/posts','POST',payload);assert.equal(result.status,201);assert.equal(result.json.status,'published');
 assert.equal(result.json.media_type,'image');assert.ok(result.json.url);
 assert.equal((await call('/posts','POST',payload)).status,200);
 assert.equal(tables.feed_posts.length,1);
 assert.equal((await call('/posts','POST',{...payload,title:'Alterado'})).status,409);
 assert.equal((await call('/posts/'+requestId)).json.id,result.json.id);
 const panel='/api/admin-publisher';
 assert.equal((await call('/status','GET',undefined,token,panel)).status,401);
 assert.equal((await call('/status','GET',undefined,'operator',panel)).status,403);
 assert.deepEqual((await call('/status','GET',undefined,'admin',panel)).json.scope,['feed_create','feed_status']);
 assert.equal((await call('/gallery/admin/pedra-furada/media/'+mediaId,'PATCH',{is_published:true},'admin',panel)).status,404);
 const adminPayload={...payload,request_id:randomUUID()};
 assert.equal((await call('/posts','POST',adminPayload,'admin',panel)).status,201);
 assert.equal((await call('/posts','POST',adminPayload,'admin',panel)).status,200);
 assert.equal(tables.feed_posts.length,2);
 tables.guide_public_destination_media.splice(0,1);
 assert.equal((await call('/posts/'+requestId)).json.media_url,null);
});

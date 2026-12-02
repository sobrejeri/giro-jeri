import test from 'node:test';
import assert from 'node:assert/strict';
import {metricoolSource,downloadMetricoolMedia,processMetricoolImport} from '../src/services/metricoolImport.js';
const source='https://static.metricool.com/planner/202612/8523219-file-1234.jpeg';
const image=Buffer.from([255,216,255,224,0,16,74,70,73,70,0,1,2,3,4]);
const job={id:'11111111-1111-4111-8111-111111111111',claim_id:'22222222-2222-4222-8222-222222222222',actor_id:'33333333-3333-4333-8333-333333333333',brand_id:8523219,source_url:source,destination_slug:'pedra-furada',rights_confirmed:true};
test('only exact Metricool planner paths belonging to the selected Turiva brand',()=>{
  assert.equal(metricoolSource(source,8523219).mime,'image/jpeg');
  for(const url of [source+'?x=1',source+'#a',source.replace('https:','http:'),source.replace('static.metricool.com','static.metricool.com.evil.example'),source.replace('static.metricool.com','static.metricool.com@evil.example'),source.replace('/planner/','/other/'),source.replace('8523219','7996435'),source.replace('jpeg','html'),source.replace('8523219','8247019')])assert.equal(metricoolSource(url,8523219),null,url);
  assert.equal(metricoolSource(source,7996435),null);
});
test('binary import validates MIME, maximum bytes and refuses redirects',async()=>{
  const ok=await downloadMetricoolMedia(job,async(url,options)=>{assert.equal(url,source);assert.equal(options.redirect,'error');return new Response(image,{headers:{'content-type':'image/jpeg'}})});
  assert.deepEqual(ok.bytes,image);
  await assert.rejects(downloadMetricoolMedia(job,async()=>new Response(image,{headers:{'content-type':'text/html'}})),/source_type_or_size/);
  await assert.rejects(downloadMetricoolMedia(job,async()=>new Response(image,{headers:{'content-type':'image/jpeg','content-length':'10000'}}),100),/source_type_or_size/);
  await assert.rejects(downloadMetricoolMedia(job,async()=>new Response(image,{headers:{'content-type':'image/jpeg'}}),12),/source_too_large/);
  await assert.rejects(downloadMetricoolMedia(job,async()=>new Response(Buffer.alloc(24),{headers:{'content-type':'image/jpeg'}})),/source_invalid_bytes/);
  let fetched=false;await assert.rejects(downloadMetricoolMedia({...job,brand_id:7996435},async()=>{fetched=true}),/source_not_allowed/);assert.equal(fetched,false);
  const mp4=Buffer.from('000000186674797069736f6d0000000069736f6d6d703432','hex');
  assert.equal((await downloadMetricoolMedia({...job,source_url:source.replace('jpeg','mp4')},async()=>new Response(mp4,{headers:{'content-type':'video/mp4'}}))).mime,'video/mp4');
});
test('worker uses Storage API before atomic SQL finalize; denied jobs never fetch',async()=>{
  const events=[];let active=true, uploadError=false;
  const db={rpc:async(name,args)=>{events.push(name);if(name.startsWith('claim'))return{data:[job]};assert.equal(args.p_id,job.id);assert.equal(args.p_claim,job.claim_id);assert.equal(args.p_type,'image/jpeg');assert.equal(args.p_path,'pedra-furada/'+job.id+'.jpg');return{data:job.id}},
  from(table){const q={select(){return this},eq(){return this},maybeSingle:async()=>({data:{id:job.actor_id,user_type:'admin',is_active:active}}),update(v){events.push('failed:'+v.error_code);return this},then(resolve,reject){return Promise.resolve({error:null}).then(resolve,reject)}};return q},
  storage:{from(bucket){assert.equal(bucket,'guide-media');return{upload:async(path,bytes,opts)=>{events.push('upload');assert.equal(opts.upsert,false);assert.deepEqual(bytes,image);return uploadError?{error:{}}:{data:{path}}}}}}};
  const fetcher=async()=>{events.push('fetch');return new Response(image,{headers:{'content-type':'image/jpeg'}})};
  assert.equal((await processMetricoolImport(db,fetcher)).status,'completed');assert.deepEqual(events,['claim_turiva_metricool_import','fetch','upload','finish_turiva_metricool_import']);
  events.length=0;active=false;assert.equal((await processMetricoolImport(db,fetcher)).code,'actor_or_rights_invalid');assert.deepEqual(events,['claim_turiva_metricool_import','failed:actor_or_rights_invalid']);
  events.length=0;active=true;uploadError=true;assert.equal((await processMetricoolImport(db,fetcher)).code,'storage_upload_failed');assert.deepEqual(events,['claim_turiva_metricool_import','fetch','upload','failed:storage_upload_failed']);
});

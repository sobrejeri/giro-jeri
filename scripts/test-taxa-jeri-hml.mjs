import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
const dir=process.env.PGLITE_FIXTURE_DIR
if(!dir)throw Error('PGLITE_FIXTURE_DIR obrigatório; nunca usar DB remoto')
const {PGlite}=createRequire(join(dir,'package.json'))('@electric-sql/pglite')
const db=new PGlite()
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
const u='10000000-0000-4000-8000-000000000001',o='10000000-0000-4000-8000-000000000002',a='10000000-0000-4000-8000-000000000003',id='10000000-0000-4000-8000-000000000004',id2='10000000-0000-4000-8000-000000000005'
const day=new Date(Date.now()+2*86400000).toISOString().slice(0,10)
const visitor={name:'VIAJANTE TESTE',docType:'PASSAPORTE',docNumber:'FICTICIO1234',birth:'1990-01-01',condition:'2',street:'RUA FICTICIA',email:'fixture@example.test',phone:'5500000000000'}
const result=async(sql,params=[]) => (await db.query(sql,params)).rows[0]?.r
const submit=(actor,order)=>result('select public.turiva_taxa_hml_submit($1,$2,$3,$3,$4::jsonb,1,0,true) r',[actor,order,day,JSON.stringify([visitor])])
try{
 await db.exec(read('supabase/tests/taxa-hml/schema.sql'))
 const migration=read('supabase/migrations/20261226114500_taxa_jeri_turiva_homologacao.sql')
 await db.exec(migration);await db.exec(migration)
 await db.exec(read('supabase/migrations/20261226130600_taxa_jeri_confirmacao_admin.sql'))
 for(const [actor,role,phone] of [[u,'admin','5588999990001'],[o,'tourist','5588999990002'],[a,'admin','5588999990003']])await db.query('insert into users values($1,true,$2,true,$3,null)',[actor,role,phone])
 await db.exec("insert into taxa_jeri.emission_orders values('taxa-jeri-piloto','LEGADO','{}')")
 assert.equal((await submit(u,id)).order.payable,1)
 assert.equal((await submit(u,id)).id,id)
 await assert.rejects(submit(o,id2),/TAXA_FORBIDDEN/)
 const orders=await result('select public.turiva_taxa_hml_list($1,false) r',[u]),job=orders[0].jobs[0].id
 await assert.rejects(result('select public.turiva_taxa_hml_list($1,false) r',[o]),/TAXA_FORBIDDEN/)
 const stored=await result("select visitor::jsonb r from taxa_jeri.emission_jobs where owner='turiva-taxajeri-hml'")
 assert.deepEqual(Object.keys(stored).sort(),['docFingerprint','name'])
 assert.match(stored.docFingerprint,/^[a-f0-9]{64}$/)
 assert.equal(await result("select count(*)::int r from taxa_jeri.customer_orders where owner='turiva-taxajeri-hml'"),0)
 const pdf=Buffer.from('%PDF-1.4\n'+('TESTE SEM VALIDADE\n'.repeat(30))).toString('base64')
 const docs=JSON.stringify([{id:job,content:pdf}])
 const doc=(actor,kind)=>result('select public.turiva_taxa_hml_document($1,$2,$3) r',[actor,job,kind])
 const advance=(actor,kind)=>result('select public.turiva_taxa_hml_advance($1,$2,$3,$4::jsonb) r',[actor,id,kind,docs])
 await assert.rejects(advance(o,'boleto'),/TAXA_FORBIDDEN/)
 assert.equal(await doc(u,'voucher'),null)
 await advance(a,'boleto')
 assert.ok((await doc(u,'boleto')).content)
 assert.equal(await doc(o,'boleto'),null)
 assert.equal(await doc(u,'voucher'),null)
 await assert.rejects(advance(a,'boleto'),/TAXA_STAGE/)
 await advance(a,'voucher');assert.ok((await doc(u,'voucher')).content)
 assert.equal(await result("select has_function_privilege('anon','public.turiva_taxa_hml_purge()','execute') r"),false)
 assert.equal(await result("select has_table_privilege('service_role','taxa_jeri.turiva_hml_secret','select') r"),false)
 assert.equal(await result('select public.turiva_taxa_hml_purge() r'),0)
 await db.exec("update taxa_jeri.turiva_hml_owners set created_at=0 where owner='turiva-taxajeri-hml'")
 assert.equal(await result('select public.turiva_taxa_hml_purge() r'),1)
 assert.equal(await doc(u,'voucher'),null)
 for(const table of ['emission_orders','emission_jobs','emission_files','turiva_hml_owners','turiva_hml_notices','customer_orders']){
  assert.equal(await result("select count(*)::int r from taxa_jeri."+table+" where owner='turiva-taxajeri-hml'"),0,table)
 }
 assert.equal(await result("select count(*)::int r from taxa_jeri.emission_orders where owner='taxa-jeri-piloto'"),1)
 assert.equal((await submit(u,id2)).id,id2)
 await db.query("update users set phone_verified=false,phone_e164=null,phone='+55 88999990001' where id=$1",[u])
 assert.equal((await result('select public.turiva_taxa_hml_contact($1) r',[u])).verified,false)
 await db.query("insert into otp_codes values ($1,'whatsapp','+5588999990001',now(),null)",[u])
 assert.equal((await result('select public.turiva_taxa_hml_contact($1) r',[u])).verified,true)
 await db.query("update users set phone='+55 88999990009' where id=$1",[u])
 assert.equal((await result('select public.turiva_taxa_hml_contact($1) r',[u])).verified,false)
 console.log('PASS: banco descartável; minimização, deduplicação, documentos, permissões, expiração, limpeza integral e owner legado preservado.')
}finally{await db.close()}

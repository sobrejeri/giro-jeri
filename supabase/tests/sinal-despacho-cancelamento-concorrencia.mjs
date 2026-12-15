// Banco local descartável do workflow; não lê .env ou DATABASE_URL.
import {readFileSync} from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
const base=['-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','55431','-U','ensaio','-d','ensaio_sinal_descartavel'];
if(process.env.TURIVA_ENSAIO_POSTGRES_DESCARTAVEL!=='1')throw new Error('Use o workflow de ensaio descartável.');
const env=(app)=>({PATH:process.env.PATH,PGPASSWORD:'ensaio-sem-valor',PGCONNECT_TIMEOUT:'3',PGAPPNAME:app,PGOPTIONS:'-c statement_timeout=10000'});
function sql(q){return execFileSync('psql',[...base,'-c',q],{env:env('ensaio_verificador'),encoding:'utf8',timeout:12000}).trim()}
assert.equal(sql('select current_database()'), 'ensaio_sinal_descartavel');
sql(readFileSync(new URL('./sinal-despacho-cancelamento-concorrencia.sql',import.meta.url),'utf8'));
sql("insert into ensaio_sinal.reserva(id,sinal,total,pago,agenda_ate,embarque_em) values ('c',100,667,100,390,1000), ('d',100,667,100,390,1000),('p',100,667,null,390,1000),('x',100,667,100,390,1000)");
const t=(id,versao,acao,{agora=200,agenda=true,antecedencia=null,tentativa=null,gateway=null,valor=null}={})=>{
  const xs=[id,versao,acao,agora,agenda,antecedencia,tentativa,gateway,valor];
  const frase=xs.map(x=>typeof x==='string'?"'"+x.replaceAll("'","''")+"'":String(x)).join(',');
  return 'select ensaio_sinal.transicao('+frase+');';
};
const c={antecedencia:800,tentativa:'unica-1'};
async function espera(fn){for(let i=0;i<75;i++){if(fn())return;await pause(80)}throw new Error('Bloqueio concorrente não observado')}
function cliente(nome){const p=spawn('psql',base,{env:env(nome)});let out='',err='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>err+=x);const done=new Promise((resolve,reject)=>{p.on('error',reject);p.on('close',code=>code===0?resolve(out):reject(Error(err)))});done.catch(()=>{});return {p,done,out:()=>out}}
async function duelo(id,ganha,perde,estado){
 const um=cliente('ensaio_um'),dois=cliente('ensaio_dois');
 try{
  um.p.stdin.write('begin;\n'+t(id,0,ganha,c)+"\nselect 'vencedor_gravou';\n");
  await espera(()=>um.out().includes('vencedor_gravou'));
  dois.p.stdin.end(t(id,0,perde,c));
  await espera(()=>sql("select count(*) from pg_stat_activity where application_name='ensaio_dois' and wait_event_type='Lock'")==='1');
  um.p.stdin.end('commit;\n');
  assert.match(await um.done,new RegExp(estado));
  assert.equal((await dois.done).trim(),'bloqueada_ou_reler');
  assert.equal(sql("select estado||':'||versao from ensaio_sinal.reserva where id='"+id+"'"),estado+':1');
  assert.equal(sql("select count(*) from ensaio_sinal.evento where id='"+id+"'"),'1');
 }finally{for(const x of [um,dois])if(x.p.exitCode===null)x.p.kill()}
}
await duelo('c','cancelar','despachar','aguarda_comprovacao');
console.log('PASS: cancelar primeiro impede despacho concorrente');
await duelo('d','despachar','cancelar','despachada');
console.log('PASS: despachar primeiro não abre estorno automático');
assert.equal(sql(t('p',0,'cancelar',{gateway:'pendente'})),'bloqueada_ou_reler');
assert.equal(sql(t('p',0,'cancelar',{gateway:'encerrado_sem_pagamento'})),'cancelada_sem_pagamento');
assert.equal(sql(t('x',0,'despachar',{agora:390})),'bloqueada_ou_reler');
assert.equal(sql(t('x',0,'cancelar')),'bloqueada_ou_reler');
assert.equal(sql(t('x',0,'cancelar',{...c,agora:201})),'bloqueada_ou_reler');
console.log('PASS: Pix inconclusivo, agenda vencida e prazo inválido não avançam');
const p={tentativa:'unica-1',gateway:'confirmado',valor:100};
for(const q of [{...p,valor:667},{...p,tentativa:'errada'},{...p,gateway:'inconclusivo'}])assert.equal(sql(t('c',1,'conciliar',q)),'bloqueada_ou_reler');
assert.equal(sql(t('c',1,'conciliar',p)),'cancelada_estornada');
assert.equal(sql(t('c',2,'conciliar',p)),'bloqueada_ou_reler');
assert.equal(sql("select estornado||':'||(total-sinal) from ensaio_sinal.reserva where id='c'"),'100:567');
assert.equal(sql("select count(*) from ensaio_sinal.evento where id='c'"),'2');
console.log('PASS: confirmação única do estorno do sinal, saldo presencial intocado');

// Ensaio pela interface em um servidor local que só conhece os registros fictícios.
if(process.env.TURIVA_ENSAIO_BROWSER==='1'){
 const {createServer}=await import('node:http');
 const {build}=await import('esbuild');
 const {chromium}=await import('@playwright/test');
 const {once}=await import('node:events');
 sql("insert into ensaio_sinal.reserva(id,sinal,total,pago,agenda_ate,embarque_em) values ('ui_cancelar',100,667,100,390,1000),('ui_despachar',100,667,100,390,1000)");
 const ler=id=>JSON.parse(sql("select row_to_json(x)::text from (select versao,estado,sinal,total-sinal as saldo,estornado from ensaio_sinal.reserva where id='"+id+"') x"));
 const {outputFiles}=await build({stdin:{loader:'jsx',resolveDir:process.cwd(),contents:`
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import Operacoes from './e2e/fixtures/OperacoesSinalEnsaio.jsx';
  const id=new URLSearchParams(location.search).get('id');
  const dados=await fetch('/estado?id='+encodeURIComponent(id)).then(r=>r.json());
  createRoot(document.getElementById('root')).render(<Operacoes inicial={dados} executar={async(acao,versao)=>{
    const r=await fetch('/acao?id='+encodeURIComponent(id),{method:'POST',body:JSON.stringify({acao,versao})});
    if(!r.ok)throw Error('Falha de teste');
    return r.json();
  }}/>);
 `},bundle:true,write:false,jsx:'automatic',format:'esm',target:'es2022'});
 const srv=createServer(async(req,res)=>{
  try{
   const u=new URL(req.url,'http://localhost');
   if(u.pathname==='/'&&req.method==='GET'){
    res.setHeader('content-type','text/html; charset=utf-8');
    return res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/ensaio.js"></script>');
   }
   if(u.pathname==='/ensaio.js'&&req.method==='GET'){
    res.setHeader('content-type','text/javascript');return res.end(outputFiles[0].text);
   }
   const id=u.searchParams.get('id');
   if(!['ui_cancelar','ui_despachar'].includes(id)){res.statusCode=404;return res.end()}
   res.setHeader('content-type','application/json');
   if(u.pathname==='/estado'&&req.method==='GET')return res.end(JSON.stringify(ler(id)));
   if(u.pathname!=='/acao'||req.method!=='POST'){res.statusCode=404;return res.end()}
   let raw=''; for await(const b of req){raw+=b;if(raw.length>350){res.statusCode=413;return res.end()}}
   const v=JSON.parse(raw);
   if(!Number.isSafeInteger(v.versao)||v.versao<0||!['despachar','cancelar','conciliar'].includes(v.acao)){res.statusCode=400;return res.end()}
   const status=sql(t(id,v.versao,v.acao,{antecedencia:800,tentativa:'ui-ficticia',gateway:'confirmado',valor:100}));
   return res.end(JSON.stringify({simulacao:true,bloqueada:status==='bloqueada_ou_reler',reserva:ler(id)}));
  }catch{res.statusCode=503;res.end()}
 }).listen(0,'127.0.0.1');
 await once(srv,'listening');
 let browser;
 try{
  browser=await chromium.launch({headless:true});
  const base='http://127.0.0.1:'+srv.address().port;
  const abrir=async id=>{
   const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
   await page.goto(base+'/?id='+id);
   await page.getByRole('heading',{name:'Operações: reserva de teste'}).waitFor();
   return page;
  };
  const cancelar=await abrir('ui_cancelar'),concorrente=await abrir('ui_cancelar');
  await cancelar.getByRole('button',{name:'Simular cancelamento'}).click();
  await cancelar.getByText('Cancelamento de teste registrado.',{exact:false}).waitFor();
  assert.equal(ler('ui_cancelar').estado,'aguarda_comprovacao');
  await concorrente.getByRole('button',{name:'Simular despacho'}).click();
  await concorrente.getByText('A reserva mudou ou não está elegível.',{exact:false}).waitFor();
  assert.equal(await concorrente.getByRole('button',{name:'Simular despacho'}).isEnabled(),false);
  await cancelar.getByRole('button',{name:'Conferir estorno simulado'}).click();
  await cancelar.getByText('Estorno confirmado na simulação.',{exact:false}).waitFor();
  assert.equal(ler('ui_cancelar').estornado,100);
  assert.equal(ler('ui_cancelar').saldo,567);
  const despacho=await abrir('ui_despachar');
  await despacho.getByRole('button',{name:'Simular despacho'}).click();
  await despacho.getByText('Despacho simulado. Nenhum motorista foi chamado.').waitFor();
  assert.equal(ler('ui_despachar').estado,'despachada');
  assert.equal(await despacho.getByRole('button',{name:'Simular cancelamento'}).isEnabled(),false);
  console.log('PASS: duas abas Chromium e tela móvel ligadas ao banco descartável, sem efeitos externos');
 } finally {
  await browser?.close();
  srv.close();
 }
}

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

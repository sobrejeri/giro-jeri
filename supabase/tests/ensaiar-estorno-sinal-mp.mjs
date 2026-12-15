// Exclusivo para o PostgreSQL e o provedor fictícios do CI. Não é rota da API.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import { avaliarCancelamentoSinal } from '../../packages/api/src/services/politicaCancelamentoSinal.js';

if(process.env.TURIVA_ESTORNO_ENSAIO!=='1')throw Error('Use apenas o workflow de homologação.');
const exec=promisify(execFile);
const sql=async(s)=>{
 const x=await exec('psql',['-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','55431','-U','ensaio','-d','ensaio_cancelamento_descartavel','-c',s],
   {env:{PATH:process.env.PATH,PGPASSWORD:'ensaio-sem-valor',PGCONNECT_TIMEOUT:'3',PGOPTIONS:'-c statement_timeout=5000'},timeout:8000});
 return x.stdout.trim();
};
assert.equal(await sql('select current_database()'),'ensaio_cancelamento_descartavel');
await sql(`create schema ensaio_estorno;
create table ensaio_estorno.tentativa(
 pagamento bigint primary key, chave uuid not null unique, sinal integer not null check(sinal>0), 
 estado text not null check (estado in ('solicitando','aguarda_conferencia','revisao_manual','confirmado')),
 reembolso bigint unique, valor_estornado integer not null default 0,
 solicitado_em timestamptz not null default clock_timestamp(),
 origem text check(origem in ('resposta_gateway','conferencia_gateway')),
 check ((estado='confirmado')=(origem is not null)),
 check ((estado='confirmado' and valor_estornado=sinal and reembolso is not null)
     or (estado<>'confirmado' and valor_estornado=0))
);`);
const centavos=x=>{
 if(typeof x!=='number'||!Number.isFinite(x)||x<0||!/^\d+(\.\d{1,2})?$/.test(String(x)))return null;
 const [real,cents='']=String(x).split('.');
 const value=Number(real+cents.padEnd(2,'0'));
 return Number.isSafeInteger(value)?value:null;
};
const positivo=n=>Number.isSafeInteger(n)&&n>0;
const sinal=100,saldoPresencial=567,recebedor=901;
const reference=id=>'HML-SINAL-'+id;
const mock=new Map();
const server=createServer(async(req,res)=>{
 const m=req.url.match(/^\/v1\/payments\/(\d+)(\/refunds(?:\/(\d+))?)?$/);
 const registro=m&&mock.get(Number(m[1]));
 function resposta(valor,status=200){res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(valor));}
 if(!registro)return resposta({},404);
 const {payment,refund}=registro;
 if(req.method==='GET'&&!m[2])return resposta(payment);
 if(req.method==='GET'&&m[2]&&!m[3])return resposta(registro.lista ?? (refund?[refund]:[]));
 if(req.method==='GET'&&m[3]&&refund?.id===Number(m[3]))return resposta(refund);
 if(req.method!=='POST'||m[2]!=='/refunds')return resposta({},404);
 const parts=[];for await(const c of req)parts.push(c);
 registro.posts.push({key:req.headers['x-idempotency-key'],body:Buffer.concat(parts).toString()});
 registro.refund={id:payment.id+1000,payment_id:payment.id,amount:registro.amount,status:registro.status,date_created:new Date().toISOString()};
 if(registro.status==='approved'){
  payment.status='refunded';payment.transaction_amount_refunded=registro.amount;
 }
 if(registro.perderResposta)return res.destroy();
 return resposta(registro.refund,201);
}).listen(0,'127.0.0.1');
await once(server,'listening');
const host='http://127.0.0.1:'+server.address().port;
async function chamar(path,options){
 const r=await fetch(host+path,{...options,redirect:'error',signal:AbortSignal.timeout(2500)});
 if(!r.ok)throw Error('Resposta inconclusiva do simulador');
 return r.json();
}
const dados=(id,{amount=1,status='approved',perderResposta=false,...extra}={})=>{
 mock.set(id,{amount,status,perderResposta,posts:[],payment:{id,collector_id:recebedor,external_reference:reference(id),live_mode:false,currency_id:'BRL',
   status:'approved',transaction_amount:1,transaction_amount_refunded:0,...extra}});
};
function pagamentoConfere(p,id){
 return p?.id===id&&p.collector_id===recebedor&&p.external_reference===reference(id)&&p.live_mode===false&&
 p.currency_id==='BRL'&&centavos(p.transaction_amount)===sinal;
}
async function ler(id){
 if(!positivo(id))throw Error('Fixture do pagamento inválida');
 const row=await sql('select row_to_json(t)::text from ensaio_estorno.tentativa t where pagamento='+id);
 return row?JSON.parse(row):null;
}
async function conferir(id){
 const t=await ler(id);
 if(!t||t.estado!=='aguarda_conferencia'||!positivo(t.reembolso))return t?.estado??'sem_tentativa';
 try{
  const [p,r]=await Promise.all([chamar('/v1/payments/'+id),chamar('/v1/payments/'+id+'/refunds/'+t.reembolso)]);
  if(!pagamentoConfere(p,id)||r.id!==t.reembolso||r.payment_id!==id||centavos(r.amount)!==sinal)
    return 'revisao_manual';
  if(p.status!=='refunded'||centavos(p.transaction_amount_refunded)!==sinal||r.status!=='approved')
    return 'aguarda_conferencia';
  return await sql("update ensaio_estorno.tentativa set estado='confirmado',valor_estornado=sinal,origem='resposta_gateway' where pagamento="+id+
    " and reembolso="+t.reembolso+" and estado='aguarda_conferencia' returning estado")||'confirmado';
 }catch{return 'aguarda_conferencia'}
}
// A recuperação nunca chama POST. Confirma somente o fato financeiro observado;
 // não atribui a autoria do estorno ao Turiva quando a resposta original se perdeu.
async function recuperarSemResposta(id){
 const t=await ler(id);
 if(!t||t.estado!=='revisao_manual'||t.reembolso!==null)return t?.estado??'sem_tentativa';
 try{
   const [p,lista]=await Promise.all([chamar('/v1/payments/'+id),chamar('/v1/payments/'+id+'/refunds')]);
   if(!pagamentoConfere(p,id)||p.status!=='refunded'||centavos(p.transaction_amount_refunded)!==t.sinal
      ||!Array.isArray(lista)||lista.length!==1)return 'revisao_manual';
   const r=lista[0];
   const criado=Date.parse(r?.date_created), inicio=Date.parse(t.solicitado_em);
   if(!positivo(r?.id)||r.payment_id!==id||r.status!=='approved'||centavos(r.amount)!==t.sinal
      ||![criado,inicio].every(Number.isFinite)||criado<inicio||criado>Date.now())return 'revisao_manual';
   const detalhe=await chamar('/v1/payments/'+id+'/refunds/'+r.id);
   if(detalhe?.id!==r.id||detalhe.payment_id!==id||detalhe.status!=='approved'||
     centavos(detalhe.amount)!==t.sinal||Date.parse(detalhe.date_created)!==criado)return 'revisao_manual';
   const mudou=await sql("update ensaio_estorno.tentativa set estado='confirmado',reembolso="+r.id+
     ",valor_estornado=sinal,origem='conferencia_gateway' where pagamento="+id+
     " and estado='revisao_manual' and reembolso is null returning estado");
   if(mudou)return mudou;
   return (await ler(id))?.estado??'revisao_manual';
 }catch{return 'revisao_manual';}
}
async function iniciar(id,autorizacaoDeTeste){
 if(!positivo(id)||autorizacaoDeTeste?.admin!==true||autorizacaoDeTeste?.politicaDefinida!==true||autorizacaoDeTeste?.antesDoServico!==true)
   return 'revisao_manual';
 if(await ler(id))return 'tentativa_existente';
 const p=await chamar('/v1/payments/'+id);
 if(!pagamentoConfere(p,id)||p.status!=='approved'||centavos(p.transaction_amount_refunded)!==0)return await ler(id)?'tentativa_existente':'revisao_manual';
 const key=randomUUID();
 if(!await sql("insert into ensaio_estorno.tentativa(pagamento,chave,sinal,estado,reembolso,valor_estornado) values("+id+",'"+key+"',"+sinal+",'solicitando',null,0) on conflict (pagamento) do nothing returning chave"))
   return 'tentativa_existente';
 try{
  // Como a cobrança original contém apenas o sinal, o reembolso integral dela não inclui o saldo presencial.
  const r=await chamar('/v1/payments/'+id+'/refunds',{method:'POST',headers:{'content-type':'application/json','x-idempotency-key':key},body:'{}'});
  if(!positivo(r?.id)||r.payment_id!==id||centavos(r.amount)!==sinal||!['approved','pending'].includes(r.status))
    throw Error('Reembolso não conciliável');
  await sql("update ensaio_estorno.tentativa set reembolso="+r.id+",estado='aguarda_conferencia' where pagamento="+id+" and estado='solicitando'");
 }catch{
  await sql("update ensaio_estorno.tentativa set estado='revisao_manual' where pagamento="+id+" and estado='solicitando'");
  return 'revisao_manual';
 }
 return conferir(id);
}

try {
 const dadosPolitica={
  reserva:{id:'sim-reserva',sinalCentavos:100,saldoCentavos:567,politicaAceita:'ensaio',statusExecucao:'aguardando_inicio',
   saldoPresencialRegistrado:false,contratadoEm:'2026-12-14T10:00:00-03:00',inicioEm:'2026-12-16T10:00:00-03:00'},
  pedido:{reservaId:'sim-reserva',solicitadoEm:'2026-12-15T13:00:00Z'},
  prova:{reservaId:'sim-reserva',estado:'confirmado',moeda:'BRL',valorCentavos:100,estornadoCentavos:0},
  politica:{versao:'ensaio',antecedenciaMinutos:1440,publicadaEm:'2026-12-13T10:00:00-03:00'}
 };
 const resultadoPolitica=avaliarCancelamentoSinal(dadosPolitica,{ambiente:'ensaio_descartavel'});
 assert.equal(resultadoPolitica.estado,'elegivel_sinal_integral');
 assert.equal(resultadoPolitica.estornoAutorizado,false);
 const ok={admin:true,politicaDefinida:resultadoPolitica.estado==='elegivel_sinal_integral',antesDoServico:true};
 dados(101);
 const politicaInicial=avaliarCancelamentoSinal(dadosPolitica);
 assert.equal(politicaInicial.motivo,'revisao_manual_inicial');
 assert.equal(await iniciar(101,{...ok,politicaDefinida:politicaInicial.estado==='elegivel_sinal_integral'}),'revisao_manual');
 assert.equal(mock.get(101).posts.length,0);
 const atraso=avaliarCancelamentoSinal({...dadosPolitica,pedido:{...dadosPolitica.pedido,solicitadoEm:'2026-12-15T13:00:01Z'}},{ambiente:'ensaio_descartavel'});
 assert.equal(await iniciar(101,{...ok,politicaDefinida:atraso.estado==='elegivel_sinal_integral'}),'revisao_manual');
 assert.equal(mock.get(101).posts.length,0);
 assert.equal(await iniciar(101,{...ok,politicaDefinida:false}),'revisao_manual');
 assert.equal(await iniciar(101,{...ok,antesDoServico:false}),'revisao_manual');
 assert.equal(await iniciar(101,{...ok,admin:false}),'revisao_manual');
 assert.equal(mock.get(101).posts.length,0);
 assert.deepEqual((await Promise.all([iniciar(101,ok),iniciar(101,ok)])).sort(),['confirmado','tentativa_existente']);
 const registro=await ler(101);
 assert.equal(registro.valor_estornado,100);
 assert.equal(saldoPresencial,567);
 assert.deepEqual(mock.get(101).posts,[{key:registro.chave,body:'{}'}]);
 assert.equal(await conferir(101),'confirmado');
 console.log('PASS: concorrência no PostgreSQL; somente o sinal de R$ 1,00 reembolsado na simulação.');
 dados(102,{perderResposta:true});
 assert.equal(await iniciar(102,ok),'revisao_manual');
 assert.equal(await iniciar(102,ok),'tentativa_existente');
 assert.equal(await conferir(102),'revisao_manual');
 assert.equal((await ler(102)).valor_estornado,0);
 assert.equal(mock.get(102).posts.length,1);
 const incerto=mock.get(102);
 incerto.lista=[];
 assert.equal(await recuperarSemResposta(102),'revisao_manual');
 incerto.lista=[{...incerto.refund,payment_id:999}];
 assert.equal(await recuperarSemResposta(102),'revisao_manual');
 incerto.lista=[{...incerto.refund,date_created:'2000-01-01T00:00:00Z'}];
 assert.equal(await recuperarSemResposta(102),'revisao_manual');
 incerto.lista=[incerto.refund,{...incerto.refund,id:99999}];
 assert.equal(await recuperarSemResposta(102),'revisao_manual');
 incerto.lista=[{...incerto.refund,id:99999}];
 assert.equal(await recuperarSemResposta(102),'revisao_manual');
 delete incerto.lista;
 assert.deepEqual(await Promise.all([recuperarSemResposta(102),recuperarSemResposta(102)]),['confirmado','confirmado']);
 const recuperado=await ler(102);
 assert.equal(recuperado.valor_estornado,100);
 assert.equal(recuperado.origem,'conferencia_gateway');
 assert.equal(incerto.posts.length,1);
 assert.equal(await iniciar(102,ok),'tentativa_existente');
 assert.equal(incerto.posts.length,1);
 console.log('PASS: recuperação consulta o reembolso confirmado, sem duplicar POST; evidência ambígua segue manual.');
 dados(103,{status:'pending'});
 assert.equal(await iniciar(103,ok),'aguarda_conferencia');
 const r=mock.get(103);
 r.refund.status='approved';r.payment.status='refunded';r.payment.transaction_amount_refunded=1;
 r.refund.payment_id=1000300;
 assert.equal(await conferir(103),'revisao_manual');
 assert.equal((await ler(103)).valor_estornado,0);
 r.refund.payment_id=103;
 assert.equal(await conferir(103),'confirmado');
 assert.equal(r.posts.length,1);
 for(const [id,extra] of [[104,{transaction_amount:6.67}],[105,{collector_id:123}],[106,{external_reference:'outra'}],
   [107,{live_mode:true}],[108,{transaction_amount_refunded:0.01}],[109,{transaction_amount:1.001}]]){
  dados(id,extra);assert.equal(await iniciar(id,ok),'revisao_manual');
  assert.equal(mock.get(id).posts.length,0);
 }
 dados(110,{amount:6.67});
 assert.equal(await iniciar(110,ok),'revisao_manual');
 assert.equal((await ler(110)).valor_estornado,0);
 console.log('PASS: confirmação depende de valor, pagamento, referência e recebedor exatos.');
}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}

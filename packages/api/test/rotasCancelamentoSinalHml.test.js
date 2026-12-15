import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {montarRotasCancelamentoSinalHml} from '../src/services/rotasCancelamentoSinalHml.js';
const id='10000000-0000-4000-8000-000000000001',actor='10000000-0000-4000-8000-000000000002';
const env={NODE_ENV:'test',TURIVA_CANCELAMENTO_SINAL_HML:'1',SUPABASE_URL:'http://127.0.0.1:54321',TURIVA_CANCELAMENTO_SINAL_FIXTURE_ID:id};
test('produção, flag desligada e banco remoto não montam rotas',()=>{
 for(const e of [{...env,NODE_ENV:'production'},{...env,TURIVA_CANCELAMENTO_SINAL_HML:'0'},{...env,SUPABASE_URL:'https://x.supabase.co'}]){
  assert.equal(montarRotasCancelamentoSinalHml({}, {env:e}),false);
 }
});
test('rotas reais do ensaio não registram sem sessão; POST e GET retornam estados distintos',async()=>{
 const app=express(), router=express.Router(), chamadas=[];
 const authenticate=(req,res,next)=>{
  if(!['admin','tourist'].includes(req.get('authorization')))return res.sendStatus(401);
  req.user={id:actor,is_active:true,user_type:req.get('authorization')};next();
 };
 const db={async rpc(n,keys){chamadas.push([n,keys]);return {data:{estado:'em_revisao',solicitadoEm:'2026-12-15T10:00:00Z'}}}};
 assert.equal(montarRotasCancelamentoSinalHml(router,{authenticate,db,env}),true);app.use('/api/bookings',router);
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
 try{
  const url='http://127.0.0.1:'+server.address().port+'/api/bookings/'+id+'/sinal-hml/pedido-cancelamento';
  assert.equal((await fetch(url,{method:'POST'})).status,401);
  assert.equal((await fetch(url,{headers:{Authorization:'tourist'}})).status,404);
  const pedido=await fetch(url,{method:'POST',headers:{Authorization:'tourist'}});
  assert.equal(pedido.status,202);assert.equal((await pedido.json()).estornoConfirmado,false);
  const leitura=await fetch(url,{headers:{Authorization:'admin'}});
  assert.equal(leitura.status,200);assert.equal((await leitura.json()).estado,'em_revisao');
  assert.deepEqual(chamadas,[['solicitar_cancelamento_sinal_hml',{p_reserva:id,p_ator:actor}],['ler_pedido_cancelamento_sinal_hml',{p_reserva:id,p_admin:actor}]]);
 }finally{server.closeAllConnections();server.close()}
});

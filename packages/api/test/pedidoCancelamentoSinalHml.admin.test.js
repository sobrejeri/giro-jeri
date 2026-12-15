import test from 'node:test';
import assert from 'node:assert/strict';
import {criarLeituraAdminCancelamentoSinalHml} from '../src/services/pedidoCancelamentoSinalHml.js';
const id='10000000-0000-4000-8000-000000000001',admin='10000000-0000-4000-8000-000000000002';
const req={params:{id},user:{id:admin,user_type:'admin',is_active:true}};
const configurar=()=>({ambiente:'homologacao_isolada',reservaId:id});
async function roda(h,q){
 const r={set(k,v){this[k]=v;return this},status(x){this.http=x;return this},json(x){this.body=x;return this}};
 await h(q,r);return r;
}
test('só Administração ativa lê a reserva exata na homologação',async()=>{
 const ler=()=>assert.fail('leitura indevida');
 const h=criarLeituraAdminCancelamentoSinalHml({configurar,ler});
 for(const q of [{...req,user:{...req.user,user_type:'tourist'}},{...req,user:{...req.user,is_active:false}},{...req,params:{id:admin}}])assert.equal((await roda(h,q)).http,404);
 assert.equal((await roda(criarLeituraAdminCancelamentoSinalHml({ler}),req)).http,404);
});
test('devolve estado mínimo e mantém erros distintos de nenhum pedido',async()=>{
 const solicitadoEm='2026-12-15T10:00:00Z';
 for(const [db,http,esperado] of [
  [{estado:'em_revisao',solicitadoEm,cpf:'não deve sair'},200,{estado:'em_revisao',solicitadoEm}],
  [{estado:'sem_pedido'},200,{estado:'sem_pedido'}],[null,503,null]
 ]){
  const h=criarLeituraAdminCancelamentoSinalHml({configurar,ler:args=>{assert.deepEqual(args,{p_reserva:id,p_admin:admin});return db}});
  const r=await roda(h,req);assert.equal(r.http,http);if(esperado)assert.deepEqual(r.body,esperado);
 }
});

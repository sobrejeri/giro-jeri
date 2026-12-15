import test from 'node:test';
import assert from 'node:assert/strict';
import {criarPedidoCancelamentoSinalHml} from '../src/services/pedidoCancelamentoSinalHml.js';
const id='10000000-0000-4000-8000-000000000001',ator='10000000-0000-4000-8000-000000000002';
const req={params:{id},user:{id:ator,user_type:'tourist',is_active:true},body:{estornar:true,retencao:100,p_ator:id}};
const cfg={ambiente:'homologacao_isolada',reservaId:id};
function roda(handler,q=req){
 const r={set(k,v){this[k]=v;return this},status(v){this.http=v;return this},json(v){this.body=v;return this}};
 return handler(q,r).then(()=>r);
}
test('desligado por padrão e produção não chama o banco',async()=>{
 const registrar=()=>assert.fail('sem gravação');
 assert.equal((await roda(criarPedidoCancelamentoSinalHml({registrar}))).http,404);
 assert.equal((await roda(criarPedidoCancelamentoSinalHml({configurar:()=>({...cfg,ambiente:'producao'}),registrar}))).http,404);
});
test('não aceita reserva fora do ensaio, perfil inativo ou papel indevido',async()=>{
 const r=criarPedidoCancelamentoSinalHml({configurar:()=>cfg,registrar:()=>assert.fail('sem gravação')});
 for(const q of [{...req,params:{id:ator}},{...req,user:{...req.user,is_active:false}},{...req,user:{...req.user,user_type:'operator'}}]){
  assert.equal((await roda(r,q)).http,404);
 }
});
test('registra somente um pedido, sem confirmar cancelamento ou estorno, e não aceita instruções do corpo',async()=>{
 const solicitadoEm='2026-12-15T10:00:00Z';
 const result=await roda(criarPedidoCancelamentoSinalHml({configurar:()=>cfg,registrar:args=>{
  assert.deepEqual(args,{p_reserva:id,p_ator:ator});
  return {estado:'em_revisao',solicitadoEm,preco:100};
 }}));
 assert.equal(result.http,202);assert.equal(result['Cache-Control'],'private, no-store');
 assert.deepEqual(result.body,{estado:'em_revisao',solicitadoEm,cancelamentoConfirmado:false,estornoConfirmado:false});
});
test('rejeição no banco e falha de registro não são exibidas como pedido aceito',async()=>{
 for(const [ret,http] of [[{estado:'indisponivel'},404],[{estado:'em_revisao'},503],[null,503]]){
  const r=await roda(criarPedidoCancelamentoSinalHml({configurar:()=>cfg,registrar:()=>ret}));
  assert.equal(r.http,http);
 }
});

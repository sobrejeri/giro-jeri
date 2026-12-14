import test from 'node:test';
import assert from 'node:assert/strict';
import {criarVerificadorEncerramentoPixPrivado} from '../src/services/encerrarPixPrivadoReal.js';
const uuid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const now=1_790_200_000_000, empty={results:[],paging:{total:0}};
const entrada={reservaId:uuid(1),tentativaId:uuid(2),venceMs:now-6*60_000};
function gravar({respostas=[],controle={id:11,live_mode:true,collector_id:12,currency_id:'BRL'}}={}){
 let buscas=0,fechou=0;
 const verificar=criarVerificadorEncerramentoPixPrivado({agora:()=>now,now:()=>now,controleId:'11',recebedorId:'12',
  buscarControleReal:async()=>controle,aguardar:async()=>{},
  buscarReferencia:async ref=>{assert.equal(ref,'sinal-piloto-real:'+uuid(2));const busca=respostas[buscas++];if(busca instanceof Error)throw busca;return busca;},
  encerrar:async x=>{fechou++;assert.equal(Date.parse(x.verificadoEm),now);return true;},
 });
 return {verificar,estado:()=>({buscas,fechou})};
}
test('antes de vencer e sem conta real compatível nunca fecha',async()=>{
 let r=gravar();
 assert.equal((await r.verificar({...entrada,venceMs:now-10})).estado,'aguardar_vencimento_e_folga');
 assert.deepEqual(r.estado(),{buscas:0,fechou:0});
 r=gravar({controle:{id:11,live_mode:false,collector_id:12,currency_id:'BRL'}});
 assert.equal((await r.verificar(entrada)).estado,'conta_real_nao_verificada');
 assert.deepEqual(r.estado(),{buscas:0,fechou:0});
});
test('só duas buscas vazias depois do prazo permitem encerrar',async()=>{
 const r=gravar({respostas:[empty,empty]});
 assert.equal((await r.verificar(entrada)).estado,'encerrada_sem_cobranca');
 assert.deepEqual(r.estado(),{buscas:2,fechou:1});
});
test('achado, divergência de paginação ou timeout não encerram',async()=>{
 for(const segunda of [{results:[{id:33}],paging:{total:1}},{results:[],paging:{total:1}},new Error('timeout')]){
  const r=gravar({respostas:[empty,segunda]});
  assert.notEqual((await r.verificar(entrada)).estado,'encerrada_sem_cobranca');
  assert.deepEqual(r.estado(),{buscas:2,fechou:0});
 }
});

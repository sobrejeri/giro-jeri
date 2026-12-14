import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {configuracaoControleRender,criarServidorControle} from '../servir-controle-mp-sinal.mjs';
const hora=Date.now();
const armado={TURIVA_SINAL_CONTROLE_ARMADO:'somente_cartao_ficticio_6750',
 TURIVA_SINAL_CONTROLE_ATE:new Date(hora+60000).toISOString(),
 TURIVA_SINAL_CONTROLE_TENTATIVA:'10000000-0000-4000-8000-000000000001',
 TURIVA_SINAL_MP_RECEBEDOR_HML:'20',TURIVA_SINAL_CONTROLE_EMAIL:'fixture@example.invalid',
 TURIVA_SINAL_MP_ACCESS_TOKEN_HML:'credencial-ficticia'};
test('bloqueado por padrão, com dados de produção ou janela inválida',()=>{
 assert.equal(configuracaoControleRender({},hora),null);
 assert.equal(configuracaoControleRender({...armado,MP_ACCESS_TOKEN:'ficticio-prod'},hora),null);
 assert.equal(configuracaoControleRender({...armado,DATABASE_URL:'banco'},hora),null);
 assert.equal(configuracaoControleRender(armado,hora+100000),null);
 assert.equal(configuracaoControleRender(armado,hora-3600000),null);
 assert.equal(configuracaoControleRender(armado,hora).recebedorId,'20');
});
test('sem exposição de segredo ou rota de cobrança; teste só começa se armado',async()=>{
 for(const envi of [{},armado]){
  let chamadas=0;
  const logs=[];
  const s=criarServidorControle({env:envi,log:x=>logs.push(JSON.parse(x)),executar:async()=>{
    chamadas++;return {ok:true,pagamentoId:'1234',valorCentavos:6750};
  }});
  s.listen(0,'127.0.0.1');await once(s,'listening');
  try{
    const url='http://127.0.0.1:'+s.address().port;
    const health=await (await fetch(url+'/healthz')).json();
    assert.equal(health.checkout,false);assert.equal(health.operacaoReal,false);
    assert.equal((await fetch(url+'/pagamento',{method:'POST'})).status,404);
    assert.equal(chamadas,envi===armado?1:0);
    assert.doesNotMatch(JSON.stringify(health),/1234|credencial/);
    assert.equal(logs[0].controle,envi===armado?'confirmado':'desligado');
  }finally{await new Promise(ok=>s.close(ok));}
 }
});

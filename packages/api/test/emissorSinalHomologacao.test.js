import test from 'node:test';
import assert from 'node:assert/strict';
import { criarEmissorSinalHomologacao } from '../src/services/emissorSinalHomologacao.js';
const id='10000000-0000-4000-8000-000000000001',tentativaId='10000000-0000-4000-8000-000000000002';
const base={reserva:{id,user_id:'titular',status_commercial:'awaiting_payment'},titularId:'titular',tentativaId,metodo:'pix',ambiente:'homologacao',
  plano:{bookingId:id,modelo:'sinal_online_saldo_presencial',totalCentavos:45000,sinalOnlineCentavos:6750,saldoPresencialCentavos:38250}};
const agora=Date.parse('2026-12-20T12:00:00Z'), ate='2026-12-20T12:36:00Z';
function montar({semResposta=false,claim}={}){
  let gravou=false;const chamadas=[];
  const emitir=criarEmissorSinalHomologacao({registrarJanela:async()=>{},vincularReferencia:async()=>{},
    lerAgenda:async () => ({estado:'protegida',booking_id:id,protegida_ate:ate}),now:()=>agora,
    reservarTentativa:async () => {if(claim) return claim; if(gravou) return 'existente'; gravou=true; return 'nova'},
    enviarParaSandbox:async (x) => {chamadas.push(x); if(semResposta) throw Error('timeout');return {id:123,status:'approved'}},
  });return {emitir,chamadas};
}
test('Pix e crédito pedem somente 67,50 com referência própria de sinal',async()=>{
  for(const metodo of ['pix','credit_card']) {
    const {emitir,chamadas}=montar();
    assert.deepEqual(await emitir({...base,metodo}),{estado:'aguardar_conciliacao',idExterno:'123'});
    assert.deepEqual(chamadas,[{agoraMs:agora,agendaAteMs:Date.parse(ate),metodo,valorCentavos:6750,referencia:'sinal:'+tentativaId,chaveIdempotencia:tentativaId}]);
  }
});
test('timeout e troca de meio não geram segunda cobrança',async()=>{
  const {emitir,chamadas}=montar({semResposta:true});
  assert.deepEqual(await emitir(base),{estado:'em_revisao'});
  assert.deepEqual(await emitir({...base,metodo:'credit_card'}),{estado:'consultar_tentativa'});
  assert.equal(chamadas.length,1);
});
test('conta diferente, ambiente real, reserva não liberada e claim inválido não chegam ao gateway',async()=>{
  const {emitir,chamadas}=montar({claim:'falhou'});
  for(const x of [{titularId:'outro'},{ambiente:'producao'},{reserva:{...base.reserva,status_commercial:'cancelled'}},{}]) {
    await assert.rejects(emitir({...base,...x}));
  }
  assert.equal(chamadas.length,0);
});

test('se o bloqueio da agenda some depois de registrar a tentativa nada é enviado',async()=>{
  let leituras=0,envios=0;
  const emitir=criarEmissorSinalHomologacao({registrarJanela:async()=>{},vincularReferencia:async()=>{},now:()=>agora,
    lerAgenda:async()=>++leituras===1 ? {estado:'protegida',booking_id:id,protegida_ate:ate} : {estado:'indisponivel'},
    reservarTentativa:async()=> 'nova',enviarParaSandbox:async()=>{envios++}});
  assert.deepEqual(await emitir(base),{estado:'em_revisao'});assert.equal(envios,0);
});

test('falha em salvar janela não chama gateway; referência indisponível não permite nova emissão',async()=>{
  for (const falha of ['janela','referencia']) {
    let claims=0,envios=0;
    const emitir=criarEmissorSinalHomologacao({now:()=>agora,
      lerAgenda:async()=>({estado:'protegida',booking_id:id,protegida_ate:ate}),
      reservarTentativa:async()=>++claims===1?'nova':'existente',
      registrarJanela:async x=>{assert.equal(x.aprovadoAteMs,agora+31*60_000);if(falha==='janela')throw Error('db');},
      vincularReferencia:async()=>{throw Error('db');},
      enviarParaSandbox:async()=>{envios++;return {id:'123'};}});
    assert.equal((await emitir(base)).estado,'em_revisao');
    assert.equal((await emitir(base)).estado,'consultar_tentativa');
    assert.equal(envios,falha==='janela'?0:1);
  }
});

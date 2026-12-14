import test from 'node:test';import assert from 'node:assert/strict';
import {verificarPilotoSinal as verificar} from '../src/services/preflightPilotoSinal.js';
const ref='abcdefghijklmnopqrst', ok={TURIVA_SINAL_MP_LEITURA_HML:'true',TURIVA_SINAL_CONFIRMACAO_HML:'true',TURIVA_SINAL_SUPABASE_REF_HML:ref,
  SUPABASE_URL:'https://'+ref+'.supabase.co',TURIVA_SINAL_ORIGEM_HML:'https://turiva-sinal-fixture.onrender.com',
  TURIVA_SINAL_RESERVA_FIXTURE:'10000000-0000-4000-8000-000000000001',TURIVA_SINAL_PRESTADOR_FIXTURE:'prestador-demo',
  TURIVA_SINAL_MP_RECEBEDOR_HML:'12',TURIVA_SINAL_MP_CONTROLE_HML:'33',TURIVA_SINAL_MP_ACCESS_TOKEN_HML:'credencial-ficticia'};
test('origem real, banco real ou segredos legados não chegam à consulta',async()=>{
  let calls=0; const buscarPagamentoControle=async()=>{calls++};
  for(const x of [{TURIVA_SINAL_ORIGEM_HML:'https://turivabrasil.com'},{SUPABASE_URL:'https://poqiioyadddbuxcohwjy.supabase.co'},{MP_ACCESS_TOKEN:'ficticia'}]){
    assert.equal((await verificar({env:{...ok,...x},buscarPagamentoControle})).pronto,false);
  }assert.equal(calls,0);
});
test('recusa controle vivo, recebedor equivocado e consulta falha',async()=>{
  const r={id:33,live_mode:false,collector_id:12,currency_id:'BRL'};
  for(const d of [{live_mode:true},{collector_id:13},{id:34},{currency_id:'USD'}])assert.equal((await verificar({env:ok,buscarPagamentoControle:async()=>({...r,...d})})).pronto,false);
  assert.equal((await verificar({env:ok,buscarPagamentoControle:async()=>{throw Error('rede')}})).pronto,false);
});
test('prova de teste não libera emissão e não devolve credencial',async()=>{
  const r=await verificar({env:ok,buscarPagamentoControle:async id=>{assert.equal(id,'33');return {id:33,live_mode:false,collector_id:12,currency_id:'BRL'}}});
  assert.deepEqual(r,{pronto:true,modo:'teste_confirmado_somente_leitura',emissaoHabilitada:false});
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {criarLeitorPagamentoMpHml} from '../src/services/leitorPagamentoMpHml.js';
import {verificarPilotoSinal} from '../src/services/preflightPilotoSinal.js';
const cfg={TURIVA_SINAL_MP_LEITURA_HML:'true',TURIVA_SINAL_CONFIRMACAO_HML:'true',
 SUPABASE_URL:'https://aabbccddeeffgghhiijj.supabase.co',TURIVA_SINAL_SUPABASE_REF_HML:'aabbccddeeffgghhiijj',
 TURIVA_SINAL_ORIGEM_HML:'https://turiva-demo.example.invalid',
 TURIVA_SINAL_RESERVA_FIXTURE:'10000000-0000-4000-8000-000000000001',TURIVA_SINAL_PRESTADOR_FIXTURE:'fixture-test',
 TURIVA_SINAL_MP_RECEBEDOR_HML:'15',TURIVA_SINAL_MP_CONTROLE_HML:'23',TURIVA_SINAL_MP_ACCESS_TOKEN_HML:'token-ficticio'};
const pag={id:23,collector_id:15,live_mode:false,currency_id:'BRL',payer:{email:'nao-exibir@example.invalid'}};
test('GET em host fixo com prazo e descarta dados do pagador',async()=>{
 const get=criarLeitorPagamentoMpHml({token:'token-ficticio',fetchImpl:async(url,opts)=>{
   assert.equal(url,'https://api.mercadopago.com/v1/payments/23');
   assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');
   assert(opts.signal instanceof AbortSignal);assert.equal(opts.headers.Authorization,'Bearer token-ficticio');
   return Response.json(pag);
 }});
 assert.deepEqual(await get('23'),{id:23,live_mode:false,collector_id:15,currency_id:'BRL'});
});
test('só consulta em HML e só aprova controle da conta sem liberar emissão',async()=>{
 let chamadas=0;
 const buscarPagamentoControle=criarLeitorPagamentoMpHml({token:'token-ficticio',fetchImpl:async()=>{chamadas++;return Response.json(pag);}});
 assert.equal((await verificarPilotoSinal({env:{...cfg,MP_ACCESS_TOKEN:'fixture'},buscarPagamentoControle})).pronto,false);
 assert.equal(chamadas,0);
 assert.deepEqual(await verificarPilotoSinal({env:cfg,buscarPagamentoControle}),
   {pronto:true,modo:'teste_confirmado_somente_leitura',emissaoHabilitada:false});
 assert.equal(chamadas,1);
});
test('falha e divergências passam a inconclusivo ou revisão sem expor detalhes',async()=>{
 for(const resp of [Response.json({...pag,live_mode:true}),Response.json({...pag,collector_id:99}),
                    Response.json({detalhe:'dado-interno'},{status:500}),Response.json([])]){
   const buscarPagamentoControle=criarLeitorPagamentoMpHml({token:'token-ficticio',fetchImpl:async()=>resp});
   const r=await verificarPilotoSinal({env:cfg,buscarPagamentoControle});
   assert.equal(r.pronto,false);assert.doesNotMatch(JSON.stringify(r),/dado-interno|token-ficticio/);
 }
});

import test from 'node:test';
import {montarResumoFinanceiroPilotoSinal} from '../src/services/resumoFinanceiroPilotoSinal.js';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {blocksHomologationCheckout,canRunTransferFixture} from '../src/services/homologationBookings.js';
import {estadoConfiguracaoAvisoPix,conferirPixPrivadoNoArranque,criarRotasPixPrivadoReal,configPilotoPixPrivadoReal,criarTransportePixPrivadoReal} from '../src/services/rotasPixPrivadoReal.js';

const uuid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [reserva,admin,comprador,estranho]=[1,2,3,4].map(uuid);
const agora=Date.parse('2026-12-14T21:30:00.000Z');
const vence=new Date(agora+31*60_000).toISOString();
const env={SUPABASE_URL:'https://poqiioyadddbuxcohwjy.supabase.co',TURIVA_SINAL_REAL_MODO:'um_pix_privado_100',
  TURIVA_HOMOLOGATION_BOOKING_IDS:reserva,TURIVA_SINAL_REAL_RESERVA:reserva,TURIVA_SINAL_REAL_ADMIN:admin,TURIVA_SINAL_REAL_COMPRADOR:comprador,
  TURIVA_SINAL_REAL_CONTROLE_MP:'21',TURIVA_SINAL_REAL_RECEBEDOR_MP:'22',TURIVA_SINAL_REAL_ATE:new Date(agora+60*60_000).toISOString(),
  MP_ACCESS_TOKEN:'ficticio',MERCADO_PAGO_WEBHOOK_SECRET:'segredo-ficticio-local-de-mais-de-32'};
const user={id:comprador,email:'ficticio@example.invalid',full_name:'Pessoa Fictícia',user_type:'tourist'};
const agente=(id=reserva,u=user)=>({params:{id},user:u,body:{cpf:'00000000191',amount:888}});
async function roda(handler,req){
  const r={codigo:200};
  await handler(req,{set(){},status(code){r.codigo=code;return this;},json(x){r.body=x;},end(){}});
  return r;
}

test('fechado sem configuração no banco correto e com prazo finito',()=>{
  assert.equal(configPilotoPixPrivadoReal({},agora),null);
  assert.equal(configPilotoPixPrivadoReal({...env,TURIVA_HOMOLOGATION_BOOKING_IDS:estranho},agora),null);
  assert.equal(configPilotoPixPrivadoReal({...env,SUPABASE_URL:'https://outra.supabase.co'},agora),null);
  assert.equal(configPilotoPixPrivadoReal(env,agora+60*60_000),null);
});
test('reserva privada: titular emite só R$1, aviso consulta pagamento e o estado mostra o saldo separado',async()=>{
 let tentativa,acao,aprovado=false,provas=0,emissoes=0;
 const db={async rpc(nome,a){
   if(nome==='reivindicar_sinal_real_privado'){
     assert.equal(a.p_admin,admin);assert.equal(a.p_reserva,reserva);
     if(tentativa)return {data:{estado:'ja_reservada'}};
     tentativa=a.p_tentativa;
     return {data:{reserva_id:reserva,comprador_id:comprador,tentativa_id:tentativa,valor_centavos:100,vence_em:vence,estado:'reivindicada'}};
   }
   if(nome==='vincular_sinal_real_privado'){
     assert.equal(a.p_pagamento,'23');assert.equal(a.p_tentativa,tentativa);return {data:true};
   }
   if(nome==='ler_vinculo_pix_piloto_real'){
     if(a.p_pagamento!=='23')return {data:null};
     return {data:{reserva_id:reserva,tentativa_id:tentativa,pagamento_id:'23',valor_centavos:100,vence_em:vence}};
   }
   if(nome==='registrar_prova_sinal_real_privado'){
     provas=1;return {data:true};
   }
   if(nome==='ler_referencia_pix_piloto_titular')return {data:{reserva_id:reserva,tentativa_id:tentativa,pagamento_id:'23',vence_em:vence}};
   if(nome==='ler_estado_pix_piloto_real')return {data:{estado:provas?'sinal_real_confirmado':'pix_privado_gerado',sinalCentavos:100,saldoPresencialCentavos:567}};
   throw Error('RPC inesperada');
 }};
 const rota=criarRotasPixPrivadoReal({db,env,now:()=>agora,fetchImpl:async (url,init)=>{
   if(url.endsWith('/21'))return {ok:true,json:async()=>({id:21,live_mode:true,collector_id:22,currency_id:'BRL'})};
   const p={id:23,live_mode:true,currency_id:'BRL',collector_id:22,payment_method_id:'pix',payment_type_id:'bank_transfer',
    status:aprovado?'approved':'pending',date_approved:new Date(agora).toISOString(),date_of_expiration:vence,
    transaction_amount:1,external_reference:'sinal-piloto-real:'+tentativa,
    point_of_interaction:{transaction_data:{qr_code:'pix-ficticio'}}};
   if(init.method==='POST'){
    emissoes++;acao=JSON.parse(init.body);
    assert.equal(init.headers['X-Idempotency-Key'],tentativa);
   }
   return {ok:true,json:async()=>p};
 }});
 assert.equal((await roda(rota.emitir,agente(estranho))).codigo,404);
 assert.equal((await roda(rota.emitir,agente(reserva,{...user,id:estranho}))).codigo,404);
 assert.equal((await roda(rota.emitir,agente())).body.valorCentavos,100);
 assert.equal(acao.transaction_amount,1);
 assert.equal(acao.date_of_expiration,'2026-12-14T22:01:00.000+00:00');
 assert.deepEqual([acao.payer.first_name,acao.payer.last_name],['Pessoa','Fictícia']);
 assert.equal((await roda(rota.recuperar,agente(reserva,{...user,id:estranho}))).codigo,404);
 assert.equal((await roda(rota.recuperar,agente())).body.pixCopiaCola,'pix-ficticio');
 assert.match(acao.notification_url,/sinal-piloto-real\/notificacao$/);
 assert.equal((await roda(rota.emitir,agente())).body.estado,'ja_reservada');
 const ts=String(agora/1000), mac=createHmac('sha256',env.MERCADO_PAGO_WEBHOOK_SECRET).update(`id:23;ts:${ts};`).digest('hex');
 const aviso={url:'/sinal-piloto-real/notificacao?data.id=23',headers:{'x-signature':`ts=${ts},v1=${mac}`},
    body:{type:'payment',live_mode:true,status:'approved'}};
 assert.equal((await roda(rota.notificacao,{...aviso,headers:{}})).codigo,401);
 assert.equal((await roda(rota.notificacao,aviso)).codigo,200);
 assert.equal(provas,0);
 aprovado=true;
 assert.equal((await roda(rota.notificacao,aviso)).codigo,200);
 assert.equal(provas,1);assert.equal(emissoes,1);
 const estado=await roda(rota.estado,agente());
 assert.equal(estado.body.estado,'sinal_real_confirmado');
 assert.equal(estado.body.saldoPresencialCentavos,567);
 assert.deepEqual(estado.body.resumo,{tipo:'comprovante_piloto',ambiente:'piloto_privado',moeda:'BRL',totalCentavos:667,
   sinal:{centavos:100,recebedor:'Turiva',estado:'confirmado'},
   saldo:{centavos:567,recebedor:'Executador',momento:'no embarque',estado:'demonstrativo_nao_cobrar'}});
 const ordem=await roda(rota.estado,agente(reserva,{...user,id:admin,user_type:'admin'}));
 assert.equal(ordem.body.resumo.tipo,'previa_ordem_servico');
 assert.deepEqual(ordem.body.resumo.saldo,estado.body.resumo.saldo);
 assert.equal((await roda(rota.estado,agente(reserva,{...user,id:admin,user_type:'operator'}))).codigo,404);
 assert.equal((await roda(rota.estado,agente(estranho))).codigo,404);
});

test('o novo ID não muda a lista legada nem abre a operação antiga',()=>{
const fix={...env,TURIVA_HOMOLOGATION_BOOKING_IDS:estranho,TURIVA_SINAL_REAL_HOMOLOGATION_BOOKING_ID:reserva};
assert.equal(configPilotoPixPrivadoReal(fix,agora)?.reservaId,reserva);
assert.equal(blocksHomologationCheckout([{id:reserva}],fix),true);
assert.equal(blocksHomologationCheckout([{id:estranho}],fix),true);
assert.equal(blocksHomologationCheckout([{id:uuid(77)}],fix),false);
assert.equal(canRunTransferFixture(reserva,{id:admin,user_type:'operator',is_active:true},fix),false);
});

test('CPF sem dígitos verificadores válidos para antes de abrir tentativa',async()=>{
 const rota=criarRotasPixPrivadoReal({db:{rpc:()=>assert.fail('não deve gravar')},env,now:()=>agora,
   fetchImpl:async()=>assert.fail('não deve consultar gateway')});
 const req={...agente(),body:{cpf:'00000000000'}};
 assert.equal((await roda(rota.emitir,req)).codigo,400);
});

test('recusa do provedor registra só categoria e HTTP, sem resposta original',async()=>{
 const log=[];
 const mp=criarTransportePixPrivadoReal({token:'ficticio',pagador:{email:'ficticio@example.invalid',nome:'Pessoa Fictícia',cpf:agente().body.cpf},
   diagnostico:x=>log.push(x),fetchImpl:async()=>({ok:false,status:400,json:async()=>({cause:[{description:'Invalid date_of_expiration + dado-reservado'}]})})});
 await assert.rejects(mp.emitir({amount:1,referencia:'sinal-piloto-real:'+reserva,venceEm:vence,chaveIdempotencia:reserva,compradorId:comprador}));
 assert.deepEqual(log,[{etapa:'solicitacao_pix',http:400,motivo:'validade'}]);
});

test('conferência recupera aprovação sem aviso, sem criar outro Pix e sem duplicar a prova',async()=>{
 const tentativa=uuid(19);
 let prova=false,consultas=0,gravacoes=0;
 const db={async rpc(n,a){
   assert.equal(a.p_reserva,reserva);
   if(n==='ler_estado_pix_piloto_real')return {data:{estado:prova?'sinal_real_confirmado':'pix_privado_gerado'}};
   if(n==='ler_referencia_pix_piloto_titular'){
     assert.equal(a.p_titular,comprador);
     return {data:{reserva_id:reserva,pagamento_id:'23',tentativa_id:tentativa}};
   }
   if(n==='ler_vinculo_pix_piloto_real'){
     assert.equal(a.p_pagamento,'23');
     return {data:{reserva_id:reserva,tentativa_id:tentativa,pagamento_id:'23',valor_centavos:100,vence_em:vence}};
   }
   if(n==='registrar_prova_sinal_real_privado'){
     assert.equal(a.p_pagamento,'23');assert.equal(a.p_tentativa,tentativa);
     prova=true;gravacoes++;return {data:true};
   }
   throw Error('RPC imprevista');
 }};
 let pagamento={id:23,live_mode:true,currency_id:'BRL',collector_id:22,payment_method_id:'pix',payment_type_id:'bank_transfer',
   status:'approved',date_approved:new Date(agora).toISOString(),transaction_amount:1,external_reference:'sinal-piloto-real:'+tentativa};
 const fetchImpl=async(url,init)=>{
   consultas++;assert.equal(init.method,'GET');assert.equal(url,'https://api.mercadopago.com/v1/payments/23');
   return {ok:true,json:async()=>pagamento};
 };
 const opts={db,env,now:()=>agora,fetchImpl};
 const rota=criarRotasPixPrivadoReal(opts);
 assert.equal((await roda(rota.conferir,agente(estranho))).codigo,404);
 assert.equal((await roda(rota.conferir,agente(reserva,{...user,id:estranho}))).codigo,404);
 assert.equal((await roda(rota.conferir,agente(reserva,{...user,id:admin,user_type:'admin'}))).codigo,404);
 assert.equal((await conferirPixPrivadoNoArranque(opts)).estado,'desligado');
 assert.equal(consultas,0);
 for(const wrong of [{collector_id:23},{transaction_amount:2},{external_reference:'divergente'},{live_mode:false},{transaction_amount_refunded:1},{date_approved:new Date(agora+32*60_000).toISOString()}]){
   const anterior=pagamento;pagamento={...anterior,...wrong};
   assert.equal((await roda(rota.conferir,agente())).codigo,503);
   assert.equal(gravacoes,0);
   pagamento=anterior;
 }
 assert.equal((await conferirPixPrivadoNoArranque({...opts,env:{...env,TURIVA_SINAL_REAL_CONFERIR_RESERVA:reserva}})).estado,'sinal_real_confirmado');
 const total=consultas;
 assert.equal((await roda(rota.conferir,agente())).body.estado,'sinal_real_confirmado');
 assert.equal(consultas,total);
 assert.equal(gravacoes,1);
});

test('reenvio do aviso em janela de diagnóstico exige assinatura e confirma somente a prova existente',async()=>{
 const tokenEnv={...env,TURIVA_SINAL_REAL_MODO:'desligado',TURIVA_SINAL_REAL_HOMOLOGATION_BOOKING_ID:reserva,
   TURIVA_SINAL_REAL_DIAG_AVISO_ID:'23',TURIVA_SINAL_REAL_DIAG_AVISO_ATE:new Date(agora+30*60_000).toISOString(),
   TURIVA_SINAL_REAL_WEBHOOK_SECRET_PILOTO:'credencial-ficticia-piloto-distinta-de-32'};
 const auditoria=[];
 let leitura=0;
 const db={async rpc(n,a){
   leitura++;assert.equal(a.p_reserva,reserva);
   assert.equal(n,'pix_privado_ja_conciliado_para_diagnostico');
   assert.equal(a.p_pagamento,'23');
   return {data:true};
 }};
 const rota=criarRotasPixPrivadoReal({db,env:tokenEnv,now:()=>agora,diagnostico:x=>auditoria.push(x),fetchImpl:()=>assert.fail('não deve chamar o gateway')});
 const ts=String(Math.floor(agora/1000)),requestId='req-teste';
 const assinatura=secret=>createHmac('sha256',secret).update('id:23;request-id:'+requestId+';ts:'+ts+';').digest('hex');
 const v1=assinatura(tokenEnv.TURIVA_SINAL_REAL_WEBHOOK_SECRET_PILOTO);
 const req={headers:{'x-request-id':requestId,'x-signature':'ts='+ts+',v1='+v1},
   originalUrl:'/api/payments/sinal-piloto-real/notificacao?data.id=23',body:{type:'payment',live_mode:true,data:{id:'23'}}};
 assert.equal((await roda(rota.notificacao,{...req,headers:{}})).codigo,401);
 assert.equal(auditoria.at(-1).estado,'assinatura_ausente');
 assert.equal((await roda(rota.notificacao,{...req,body:{...req.body,live_mode:false}})).codigo,404);
 assert.equal((await roda(rota.notificacao,{...req,originalUrl:req.originalUrl.replace('23','24')})).codigo,404);
 assert.equal((await roda(rota.notificacao,{...req,headers:{...req.headers,'x-signature':'ts='+ts+',v1='+assinatura(env.MERCADO_PAGO_WEBHOOK_SECRET)}})).codigo,401);
 assert.equal(auditoria.at(-1).estado,'assinatura_divergente');
 assert.equal(leitura,0);
 assert.equal((await roda(rota.notificacao,req)).codigo,200);
 assert.equal(auditoria.at(-1).estado,'assinatura_valida_pix_ja_confirmado');
 assert.equal(leitura,1);
 assert.ok(!JSON.stringify(auditoria).includes(v1));
});

test('status da configuração só indica categorias e nunca expõe a chave',()=>{
 const e={...env,TURIVA_SINAL_REAL_HOMOLOGATION_BOOKING_ID:reserva,TURIVA_SINAL_REAL_DIAG_AVISO_ID:'23',
   TURIVA_SINAL_REAL_DIAG_AVISO_ATE:new Date(agora+30*60_000).toISOString()};
 assert.equal(estadoConfiguracaoAvisoPix({},agora),'nao_solicitado');
 assert.equal(estadoConfiguracaoAvisoPix(e,agora+31*60_000),'janela_inativa');
 assert.equal(estadoConfiguracaoAvisoPix({...e,TURIVA_SINAL_REAL_HOMOLOGATION_BOOKING_ID:estranho},agora),'escopo_incompativel');
 assert.equal(estadoConfiguracaoAvisoPix({...e,TURIVA_SINAL_REAL_WEBHOOK_SECRET_PILOTO:'PENDENTE'},agora),'assinatura_nao_carregada');
 assert.equal(estadoConfiguracaoAvisoPix(e,agora),'pronto_chave_geral');
 assert.equal(estadoConfiguracaoAvisoPix({...e,TURIVA_SINAL_REAL_WEBHOOK_SECRET_PILOTO:'chave-ficticia-de-suficiente-comprimento'},agora),'pronto_chave_isolada');
});

test('reserva arquivada continua bloqueada para checkout e operação legados',()=>{
 const anterior=uuid(39);
 const e={...env,TURIVA_SINAL_REAL_HOMOLOGATION_BOOKING_ID:reserva,TURIVA_SINAL_REAL_ARCHIVED_HOMOLOGATION_BOOKING_ID:anterior};
 assert.equal(blocksHomologationCheckout([{id:anterior}],e),true);
 assert.equal(blocksHomologationCheckout([{id:reserva}],e),true);
 assert.equal(blocksHomologationCheckout([{id:estranho}],e),false);
 assert.equal(canRunTransferFixture(anterior,{id:admin,user_type:'admin',is_active:true},e),false);
});

test('sinal e saldo vêm do servidor, e sinal pendente nunca aparece como pago',()=>{
 const e={estado:'pix_privado_gerado',sinalCentavos:6750,saldoPresencialCentavos:38250};
 const r=montarResumoFinanceiroPilotoSinal(e,'tourist');
 assert.equal(r.totalCentavos,45000);assert.equal(r.sinal.estado,'nao_confirmado');
 assert.equal(r.saldo.estado,'demonstrativo_nao_cobrar');
 assert.equal(montarResumoFinanceiroPilotoSinal({...e,sinalCentavos:0},'admin'),null);
 assert.equal(montarResumoFinanceiroPilotoSinal(e,'operator'),null);
 assert.equal(montarResumoFinanceiroPilotoSinal({...e,estado:'indisponivel'},'admin'),null);
});

test('prévia do despacho é leitura exclusiva do Admin autorizado e ignora corpo do pedido',async()=>{
 let estado='sinal_nao_confirmado', chamadas=0;
 const db={async rpc(nome,args){
   assert.equal(nome,'ler_previa_despacho_sinal_privado');
   assert.deepEqual(args,{p_reserva:reserva,p_admin:admin});chamadas++;
   return {data:{estado,...(estado==='apto_para_simular'?{simulacao:true,despachoAutorizado:false,saldoPresencialCobrado:false,saldoCentavos:567}:{})}};
 }};
 const rota=criarRotasPixPrivadoReal({db,env,now:()=>agora,fetchImpl:()=>assert.fail('sem chamada ao gateway')});
 const pedido=agente(reserva,{id:admin,user_type:'admin'});pedido.body={forcar:true,pagamento:'confirmado'};
 assert.equal((await roda(rota.previaDespacho,agente())).codigo,404);
 assert.equal((await roda(rota.previaDespacho,agente(reserva,{id:estranho,user_type:'admin'}))).codigo,404);
 assert.equal((await roda(rota.previaDespacho,agente(estranho,{id:admin,user_type:'admin'}))).codigo,404);
 assert.equal(chamadas,0);
 assert.equal((await roda(rota.previaDespacho,pedido)).body.estado,'sinal_nao_confirmado');
 estado='agenda_sem_garantia';assert.equal((await roda(rota.previaDespacho,pedido)).body.estado,estado);
 estado='apto_para_simular';const r=await roda(rota.previaDespacho,pedido);
 assert.equal(r.body.despachoAutorizado,false);assert.equal(r.body.saldoPresencialCobrado,false);
 assert.equal(r.body.saldoCentavos,567);assert.equal(chamadas,3);
});


test('Admin delegado lê só o piloto autorizado e não emite, recupera nem concilia Pix',async()=>{
 const id='52f31b45-8774-421c-8e75-ac3afca1624d', u={id:'99dc2942-ddbe-407c-8e38-5398617eafa9',user_type:'admin',is_active:true};
 const e={...env,TURIVA_HOMOLOGATION_BOOKING_IDS:id,TURIVA_SINAL_REAL_RESERVA:id,TURIVA_SINAL_REAL_ATE:'2026-12-15T10:50:00Z'};
 let n=0;const db={async rpc(nome,a){
   n++;assert.equal(a.p_reserva,id);
   if(nome==='ler_previa_despacho_sinal_privado'){assert.equal(a.p_admin,admin);return {data:{estado:'agenda_sem_garantia'}};}
   assert.equal(nome,'ler_estado_pix_piloto_real');assert.equal(a.p_ator,admin);
   return {data:{estado:'sinal_real_confirmado',sinalCentavos:100,saldoPresencialCentavos:567,interno:true}};
 }};
 const rot=at=>criarRotasPixPrivadoReal({db,env:e,now:()=>Date.parse(at),fetchImpl:()=>assert.fail('sem gateway')});
 const r=rot('2026-12-15T10:10:00Z'),q=agente(id,u);
 for(const x of [agente(id,{...u,user_type:'tourist'}),agente(id,{...u,is_active:false}),agente(id,{...u,id:estranho}),agente(reserva,u)]){
   assert.equal((await roda(r.estado,x)).codigo,404);assert.equal((await roda(r.previaDespacho,x)).codigo,404);
 }
 for(const h of [r.emitir,r.recuperar,r.conferir,rot('2026-12-15T10:37:00Z').estado,rot('2026-12-15T10:37:00Z').previaDespacho])assert.equal((await roda(h,q)).codigo,404);
 assert.equal(n,0);
 const s=await roda(r.estado,q);assert.equal(s.body.resumo.tipo,'previa_ordem_servico');assert.equal(s.body.interno,undefined);
 assert.equal((await roda(r.previaDespacho,q)).body.despachoAutorizado,false);assert.equal(n,2);
});

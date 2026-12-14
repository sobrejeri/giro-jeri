// Piloto de emissão Pix. Não mostra QR, não paga, não altera reserva e não habilita checkout.
import {criarGatewaySinalHomologacao} from './src/services/gatewaySinalHomologacao.js';
import {criarLeitorPagamentoMpHml} from './src/services/leitorPagamentoMpHml.js';
const digits=x=>typeof x==='string'&&/^\d{1,32}$/.test(x);
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const erro=motivo=>({ok:false,motivo});
export async function criarControlePix({credencial,recebedorId,emailTeste,tentativaId,controleCartaoId,fetchImpl=globalThis.fetch,agora=Date.now}){
 if(!digits(recebedorId)||!digits(controleCartaoId)||!uuid.test(tentativaId??'')||
   !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailTeste??'')||/@testuser\.com$/i.test(emailTeste)||
   !/^[-A-Za-z0-9_]{15,256}$/.test(credencial??''))return erro('configuracao_pix_teste_invalida');
 const ler=criarLeitorPagamentoMpHml({token:credencial,fetchImpl});
 let controle;
 try{controle=await ler(controleCartaoId);}catch{return erro('controle_de_teste_nao_consultado');}
 if(controle?.live_mode!==false||String(controle.id)!==controleCartaoId||
   String(controle.collector_id)!==recebedorId||controle.currency_id!=='BRL'||
   controle.payment_type_id!=='credit_card'||controle.status!=='approved'||controle.transaction_amount!==67.5)
   return erro('credencial_de_teste_nao_confirmada');
 const agoraMs=agora();
 let criada, dadosPix;
 try{
   const gateway=criarGatewaySinalHomologacao({isolado:true,recebedorId,client:{create:async({body,requestOptions})=>{
     const r=await fetchImpl('https://api.mercadopago.com/v1/payments',{method:'POST',redirect:'error',
       signal:AbortSignal.timeout(7000),headers:{Accept:'application/json','Content-Type':'application/json',
         Authorization:'Bearer '+credencial,'X-Idempotency-Key':requestOptions.idempotencyKey},body:JSON.stringify(body)});
     if(!r.ok)throw Error('inconclusivo');
     const p=await r.json(), tx=p?.point_of_interaction?.transaction_data;
     // Apenas sinais booleanos; não expor nem o PNG nem o Pix copia e cola.
     dadosPix={qr:typeof tx?.qr_code_base64==='string'&&tx.qr_code_base64.length>0,
       copiaCola:typeof tx?.qr_code==='string'&&tx.qr_code.length>0};
     return p;
   }}});
   criada=await gateway({pedido:{metodo:'pix',valorCentavos:6750,chaveIdempotencia:tentativaId,
     referencia:'sinal:'+tentativaId},agoraMs,agendaAteMs:agoraMs+36*60000,
     pagador:{email:emailTeste,documento:{type:'CPF',number:'12345678909'}}});
 }catch{return erro('emissao_pix_inconclusiva_nao_repetir');}
 if(!digits(criada?.id))return erro('referencia_pix_inconclusiva_nao_repetir');
 // A resposta de criação foi verificada pelo gateway. É seguro guardar o ID de TESTE
 // nos logs restritos, mesmo se a consulta posterior falhar. Nunca exibir QR.
 const base={modo:'teste',pagamentoId:criada.id,valorCentavos:6750,alteraReserva:false,...dadosPix};
 let p;
 try{p=await ler(criada.id);}catch{return {...base,...erro('consulta_pix_inconclusiva_nao_repetir')};}
 if(p?.live_mode!==false||String(p.id)!==criada.id||String(p.collector_id)!==recebedorId||
   p.external_reference!=='sinal:'+tentativaId||p.currency_id!=='BRL'||p.transaction_amount!==67.5||
   p.payment_method_id!=='pix'||p.payment_type_id!=='bank_transfer'||p.status!=='pending')
   return {...base,...erro('pix_nao_confirmado_como_pendente_nao_repetir')};
 return {ok:true,...base,estado:'pendente'};
}

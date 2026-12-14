// Comando local de homologação. Aceita somente o cartão fictício documentado.
import {pathToFileURL} from 'node:url';
import {criarGatewaySinalHomologacao} from './src/services/gatewaySinalHomologacao.js';
import {criarLeitorPagamentoMpHml} from './src/services/leitorPagamentoMpHml.js';
const base='https://api.mercadopago.com/v1/';
const fixture={card_number:'5480832801033311',expiration_month:'11',expiration_year:'2030',security_code:'123',
  cardholder:{name:'APRO',identification:{type:'CPF',number:'12345678909'}}};
const uid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const digits=x=>typeof x==='string'&&/^\d{1,32}$/.test(x);
const erro=motivo=>({ok:false,motivo});
export async function criarControleCartao({credencial,recebedorId,emailTeste,tentativaId,fetchImpl=globalThis.fetch}){
  if(!digits(recebedorId)||!uid.test(tentativaId??'')||
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailTeste??'')||
    /@testuser\.com$/i.test(emailTeste)||
    !/^[-A-Za-z0-9_]{15,256}$/.test(credencial??''))return erro('configuracao_de_teste_invalida');
  const chamar=async(recurso,body,chave)=>{
    const headers={Accept:'application/json',Authorization:'Bearer '+credencial,'Content-Type':'application/json'};
    if(chave)headers['X-Idempotency-Key']=chave;
    const r=await fetchImpl(base+recurso,{method:'POST',headers,body:JSON.stringify(body),
      signal:AbortSignal.timeout(7000),redirect:'error'});
    if(!r.ok)throw Error('inconclusivo');
    return r.json();
  };
  let cartao;
  try{cartao=await chamar('card_tokens',fixture);}catch{return erro('tokenizacao_de_teste_inconclusiva');}
  if(cartao?.live_mode!==false||cartao.status!=='active'||typeof cartao.id!=='string'||!cartao.id)
    return erro('token_nao_confirmado_em_teste');
  const agoraMs=Date.now();
  let criada;
  try{
    const gateway=criarGatewaySinalHomologacao({isolado:true,recebedorId,client:{
      create:({body,requestOptions})=>chamar('payments',body,requestOptions.idempotencyKey),
    }});
    criada=await gateway({pedido:{metodo:'credit_card',valorCentavos:6750,
      referencia:'sinal:'+tentativaId,chaveIdempotencia:tentativaId},
      pagador:{email:emailTeste,documento:fixture.cardholder.identification},
      cartao:{token:cartao.id,metodoId:'master',parcelas:1},agoraMs,agendaAteMs:agoraMs+45*60000});
  }catch{return erro('criacao_inconclusiva_nao_repetir_automaticamente');}
  if(!digits(criada?.id))return erro('referencia_nao_confirmada_nao_repetir_automaticamente');
  try{
    const ler=criarLeitorPagamentoMpHml({token:credencial,fetchImpl});
    const p=await ler(criada.id);
    if(p?.live_mode!==false||String(p.id)!==criada.id||String(p.collector_id)!==recebedorId||
      p.external_reference!=='sinal:'+tentativaId||p.currency_id!=='BRL'||p.payment_method_id!=='master'||
      p.payment_type_id!=='credit_card'||p.transaction_amount!==67.5||p.installments!==1||
      p.status!=='approved'||Number(p.transaction_amount_refunded??0)!==0)
      return erro('controle_nao_confirmado_nao_repetir_automaticamente');
    return {ok:true,modo:'teste',pagamentoId:criada.id,valorCentavos:6750,alteraReserva:false};
  }catch{return erro('consulta_inconclusiva_nao_repetir_automaticamente');}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [modo,recebedorId,emailTeste,tentativaId,...extras]=process.argv.slice(2);
  let r=erro('uso_invalido_consulte_o_guia_de_homologacao');
  if(modo==='--somente-cartao-ficticio'&&!extras.length&&digits(recebedorId)&&uid.test(tentativaId??'')&&!process.stdin.isTTY){
    let segredo='';
    process.stdin.setEncoding('utf8');
    for await(const trecho of process.stdin){segredo+=trecho;if(segredo.length>260){segredo='';break;}}
    r=await criarControleCartao({credencial:segredo.trim(),recebedorId,emailTeste,tentativaId});
  }
  console.log(JSON.stringify(r));
  if(!r.ok)process.exitCode=1;
}

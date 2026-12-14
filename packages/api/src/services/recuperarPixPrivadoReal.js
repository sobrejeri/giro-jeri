// Reencontra um Pix já solicitado. Somente GET no Mercado Pago, nunca emite.
import {configPilotoPixPrivadoReal} from './rotasPixPrivadoReal.js';
const MP='https://api.mercadopago.com/v1/payments';
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NUM=/^[0-9]{1,32}$/;
export async function recuperarPixPrivadoReal({db,env,fetchImpl=globalThis.fetch,now=Date.now}){
  const cfg=configPilotoPixPrivadoReal(env,now());
  const reserva=env.TURIVA_SINAL_REAL_RESERVA, tentativa=env.TURIVA_SINAL_REAL_BUSCAR_TENTATIVA;
  const vence=Date.parse(env.TURIVA_SINAL_REAL_BUSCAR_VENCE??'');
  const ate=Date.parse(env.TURIVA_SINAL_REAL_BUSCAR_ATE??'');
  const resultado=estado=>({estado});
  if(!cfg||!UUID.test(tentativa??'')||!UUID.test(reserva??'')||!Number.isFinite(ate)||
    ate<=now()||ate-now()>10*60_000||!Number.isFinite(vence)||vence<=now())
    return resultado('desligado');
  const referencia='sinal-piloto-real:'+tentativa;
  const url=new URL(MP+'/search');
  url.searchParams.set('external_reference',referencia);
  url.searchParams.set('sort','date_created');
  url.searchParams.set('criteria','desc');
  url.searchParams.set('limit','2');
  async function consultar(url){
    const r=await fetchImpl(url.toString(),{method:'GET',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{Authorization:'Bearer '+cfg.token,Accept:'application/json'}});
    if(!r.ok)throw Error('GET inconclusivo');
    return r.json();
  }
  try{
    const lista=await consultar(url);
    if(!Array.isArray(lista?.results))return resultado('consulta_inconclusiva');
    if(lista.results.length===0)return resultado('nao_encontrado');
    if(lista.results.length!==1||Number(lista.paging?.total)!==1)return resultado('referencia_nao_unica');
    const anterior=lista.results[0];
    if(anterior?.external_reference!==referencia||!NUM.test(String(anterior?.id??'')))return resultado('referencia_divergente');
    const p=await consultar(MP+'/'+anterior.id);
    if(String(p?.id)!==String(anterior.id)||p.external_reference!==referencia||p.live_mode!==true||
      String(p.collector_id)!==cfg.recebedorId||p.transaction_amount!==1||p.currency_id!=='BRL'||
      p.payment_method_id!=='pix'||p.payment_type_id!=='bank_transfer'||Number(p.transaction_amount_refunded??0)!==0)
      return resultado('cobranca_divergente');
    const fim=Date.parse(p.date_of_expiration??'');
    if(!Number.isFinite(fim)||fim!==vence||fim<=now())return resultado('validade_divergente');
    if(p.status!=='pending'||!p.point_of_interaction?.transaction_data?.qr_code)return resultado('sem_pix_pendente');
    // RPC só vincula a tentativa anterior, com o mesmo prazo. Nada registra pagamento aprovado.
    const {data,error}=await db.rpc('vincular_sinal_real_privado',{
      p_reserva:reserva,p_tentativa:tentativa,p_pagamento:String(p.id),p_vence:new Date(vence).toISOString()
    });
    return resultado(!error&&data===true?'codigo_recuperavel':'vinculo_inconclusivo');
  }catch{return resultado('consulta_inconclusiva');}
}

import {configuracaoAceiteSinal} from './confirmacaoSinalHml.js';

// Somente para as prévias de homologação. Nunca expõe o identificador do provedor.
export function criarLeitorProvaSinalHml({db,env=process.env,now=Date.now}){
 return async (bookingId,plano)=>{
  if(env.TURIVA_SINAL_PROVA_PREVIEW_HML!=='true'||configuracaoAceiteSinal(env)?.bookingId!==bookingId||
     plano?.bookingId!==bookingId) return null;
  const {data:a,error:ae}=await db.from('booking_sinal_attempts')
    .select('id,booking_id,valor_centavos,moeda,gateway,ambiente').eq('booking_id',bookingId).maybeSingle();
  if(ae)throw ae;
  if(!a||a.booking_id!==bookingId||a.ambiente!=='homologacao'||a.gateway!=='mercado_pago'||
     a.moeda!=='BRL'||Number(a.valor_centavos)!==plano.sinalOnlineCentavos) return null;
  const {data:p,error:pe}=await db.from('booking_sinal_provas_hml')
    .select('tentativa_id,aprovado_em,modo_real').eq('tentativa_id',a.id).maybeSingle();
  if(pe)throw pe;
  const aprovado=Date.parse(p?.aprovado_em??'');
  if(!p||p.tentativa_id!==a.id||p.modo_real!==false||!Number.isFinite(aprovado)||aprovado>now())return null;
  return {estado:'sinal_pago_em_teste',tentativaId:a.id,valorCentavos:plano.sinalOnlineCentavos,moeda:'BRL'};
 };
}

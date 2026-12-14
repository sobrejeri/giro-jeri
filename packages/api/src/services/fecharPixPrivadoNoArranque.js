// Ação única do piloto antigo. Consulta a mesma conta, não cria Pix e
// grava apenas a baixa da tentativa identificada se o provedor não a localizar.
import {criarVerificadorEncerramentoPixPrivado} from './encerrarPixPrivadoReal.js';
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NUM=/^[0-9]{1,32}$/;
const base='https://api.mercadopago.com/v1/payments';
export async function fecharPixPrivadoNoArranque({db,env,fetchImpl=globalThis.fetch,now=Date.now,aguardar}){
 const reservaId=env.TURIVA_SINAL_REAL_ENCERRAR_RESERVA,tentativaId=env.TURIVA_SINAL_REAL_BUSCAR_TENTATIVA;
 const venceMs=Date.parse(env.TURIVA_SINAL_REAL_BUSCAR_VENCE??''), ate=Date.parse(env.TURIVA_SINAL_REAL_ENCERRAR_ATE??'');
 const controleId=env.TURIVA_SINAL_REAL_CONTROLE_MP,recebedorId=env.TURIVA_SINAL_REAL_RECEBEDOR_MP;
 if(env.TURIVA_SINAL_REAL_MODO!=='desligado'||env.SUPABASE_URL?.replace(/\/$/,'')!=='https://poqiioyadddbuxcohwjy.supabase.co'||
    !UUID.test(reservaId??'')||reservaId!==env.TURIVA_SINAL_REAL_RESERVA||reservaId!==env.TURIVA_SINAL_REAL_HOMOLOGATION_BOOKING_ID||
    !UUID.test(tentativaId??'')||!NUM.test(controleId??'')||!NUM.test(recebedorId??'')||!env.MP_ACCESS_TOKEN||
    !Number.isSafeInteger(venceMs)||!Number.isSafeInteger(ate)||ate<=now()||ate-now()>8*60_000)
   return {estado:'desligado'};
 async function ver(url){
  const r=await fetchImpl(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{Accept:'application/json',Authorization:'Bearer '+env.MP_ACCESS_TOKEN}});
  if(!r.ok)throw Error('consulta indisponível');
  return r.json();
 }
 const executar=criarVerificadorEncerramentoPixPrivado({now,aguardar,recebedorId,controleId,
  buscarControleReal:id=>ver(base+'/'+id),
  buscarReferencia:ref=>{
   const u=new URL(base+'/search');
   u.searchParams.set('external_reference',ref);
   u.searchParams.set('sort','date_created');u.searchParams.set('criteria','desc');u.searchParams.set('limit','2');
   return ver(u.toString());
  },
  encerrar:async ({reservaId,tentativaId,verificadoEm})=>{
   if(now()>=ate)return false;
   const r=await db.rpc('encerrar_sinal_real_privado_sem_cobranca',
    {p_reserva:reservaId,p_tentativa:tentativaId,p_verificado_em:verificadoEm});
   if(r.error)throw r.error;
   return r.data===true;
  }
 });
 return executar({reservaId,tentativaId,venceMs});
}

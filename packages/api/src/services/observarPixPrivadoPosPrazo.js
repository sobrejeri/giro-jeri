import {configPilotoPixPrivadoReal} from './rotasPixPrivadoReal.js';
const PREFIXO='sinal-piloto-real:';
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const BASE='https://api.mercadopago.com/v1/payments';
const MAX_ESPERA=30*60_000, TOLERANCIA=10*60_000;

export function horarioObservacaoPix(env,agora=Date.now()){
  if(env.TURIVA_SINAL_REAL_OBSERVAR_POS_PRAZO!=='true'||!configPilotoPixPrivadoReal(env,agora)||
    !UUID.test(env.TURIVA_SINAL_REAL_BUSCAR_TENTATIVA??''))return null;
  const vence=Date.parse(env.TURIVA_SINAL_REAL_BUSCAR_VENCE??'');
  const inicio=vence+5*60_000;
  if(!Number.isFinite(vence)||inicio-agora>MAX_ESPERA||agora-inicio>TOLERANCIA)return null;
  return {inicio,atraso:Math.max(0,inicio-agora)};
}

// Observação somente leitura. Nunca confirma pagamento, baixa ou reserva.
export async function observarPixPosPrazo({env,fetchImpl=globalThis.fetch,now=Date.now,delay=(ms)=>new Promise(r=>setTimeout(r,ms))}){
  const janela=horarioObservacaoPix(env,now());
  if(!janela||janela.atraso>0)return {estado:'fora_da_janela'};
  const cfg=configPilotoPixPrivadoReal(env,now());
  const ref=PREFIXO+env.TURIVA_SINAL_REAL_BUSCAR_TENTATIVA;
  async function consultar(url){
    const r=await fetchImpl(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{Accept:'application/json',Authorization:'Bearer '+cfg.token}});
    if(!r.ok)throw Error('consulta falhou');
    return r.json();
  }
  try{
    const c=await consultar(BASE+'/'+cfg.controleRealId);
    if(c?.live_mode!==true||String(c.id)!==cfg.controleRealId||String(c.collector_id)!==cfg.recebedorId||c.currency_id!=='BRL')
      return {estado:'conta_nao_verificada'};
    const u=new URL(BASE+'/search');
    u.searchParams.set('external_reference',ref);
    u.searchParams.set('sort','date_created');u.searchParams.set('criteria','desc');u.searchParams.set('limit','2');
    for(let i=0;i<2;i++){
      if(i)await delay(5000);
      const r=await consultar(u.toString());
      if(!Array.isArray(r?.results))return {estado:'consulta_inconclusiva'};
      if(r.results.length>0)return {estado:'referencia_encontrada_revisar'};
      if(r.paging?.total!==0)return {estado:'consulta_inconclusiva'};
    }
    return {estado:'nao_localizado_apos_vencimento'};
  }catch{return {estado:'consulta_inconclusiva'};}
}

export function agendarObservacaoPix(env,log=console.info){
  const j=horarioObservacaoPix(env);
  if(!j){log('[pix-privado-pos-prazo]',JSON.stringify({estado:'janela_invalida'}));return;}
  log('[pix-privado-pos-prazo]',JSON.stringify({estado:'checagem_agendada',utc:new Date(j.inicio).toISOString()}));
  const timer=setTimeout(()=>void observarPixPosPrazo({env})
    .then(r=>log('[pix-privado-pos-prazo]',JSON.stringify(r)))
    .catch(()=>log('[pix-privado-pos-prazo]',JSON.stringify({estado:'consulta_inconclusiva'}))),j.atraso+1000);
  timer.unref();
}

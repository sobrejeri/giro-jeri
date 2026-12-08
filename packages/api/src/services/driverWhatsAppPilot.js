// Isolated pilot adapter: nothing runs on import and there is no public route.
// The allowlisted recipient and approval reference must be supplied by a trusted operator, not by request JSON.
import {normalizeBrazilDriverWhatsApp as normalize} from './driverPendingCompletionPreview.js';
const origin='https://api.z-api.io';
const segment=(x)=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(x);
const receipt=(x)=>typeof x==='string'&&x.trim().length>0&&x.length<=240;
const denied=(status)=>({status});

export function makeDriverWhatsAppPilot({config, approvedRecipient, approvalRef, pilotEnabled=false, transport=fetch}={}) {
  const allowed=normalize(approvedRecipient);
  let attempted=false;
  function headers() {return {'Content-Type':'application/json','Client-Token':config.clientToken};}
  function ready() {return segment(config?.instanceId)&&segment(config?.instanceToken)&&segment(config?.clientToken);}
  function url(path){return origin+'/instances/'+config.instanceId+'/token/'+config.instanceToken+path;}
  async function checkConnection() {
    if(!ready()) return denied('not_configured');
    try {
      const response=await transport(url('/status'),{method:'GET',headers:headers(),redirect:'error',signal:AbortSignal.timeout(8000)});
      if(!response.ok)return denied('status_unavailable');
      const data=await response.json();
      return denied(data?.connected===true?'connected':data?.connected===false?'disconnected':'status_unavailable');
    } catch {return denied('status_unavailable');}
  }
  async function sendCode({phone,code}={}) {
    if(pilotEnabled!==true||!allowed||!segment(approvalRef)||normalize(phone)!==allowed
      ||typeof code!=='string'||!/^\d{6}$/.test(code))return denied('not_authorized');
    if(attempted)return denied('already_attempted');
    if(!ready())return denied('not_configured');
    attempted=true; // process-local guard; production would need persisted approval and single-use claim.
    const message='Turiva: código de teste de acesso do motorista: '+code+'. Válido por 3 minutos. Não compartilhe.';
    try {
      const sent=await transport(url('/send-text'),{method:'POST',headers:headers(),redirect:'error',signal:AbortSignal.timeout(8000),
        body:JSON.stringify({phone:allowed.slice(1),message})});
      if(!sent.ok)return denied('provider_rejected');
      const body=await sent.json();
      return denied(receipt(body?.messageId)&&!body?.error?'provider_accepted_delivery_unverified':'delivery_unverified');
    } catch {
      return denied('delivery_unverified');
    }
  }
  async function deliverForChallenge(params) {
    const result=await sendCode(params);
    if(result.status!=='provider_accepted_delivery_unverified')throw Error('Pilot send was not accepted');
  }
  return {checkConnection,sendCode,deliverForChallenge};
}

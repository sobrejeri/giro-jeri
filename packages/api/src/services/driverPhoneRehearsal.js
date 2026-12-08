// Local-only proof of driver phone possession. No production sender or HTTP endpoint.
// A real adapter must persist counters, challenges and revocation across workers.
import { randomBytes, randomInt, createHmac, timingSafeEqual } from 'node:crypto';
import { normalizeBrazilDriverWhatsApp } from './driverPendingCompletionPreview.js';
const minute=60_000;
const otpLifetime=3*minute, sessionLifetime=10*minute, resendWait=minute, rateWindow=15*minute;
const maxIssue=3,maxAttempts=5;
const opaque=()=>randomBytes(24).toString('base64url');
const id=(x)=>typeof x==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(x);
const time=(x)=>Number.isSafeInteger(x) && x>0;
const key=(b)=>b && [b.driverId,b.operatorId,b.version].join(':');

export function makeDriverPhoneRehearsal({findBindings, sendFixtureMessage, secret=randomBytes(32)}) {
  if(typeof findBindings!=='function'||typeof sendFixtureMessage!=='function')throw Error('Isolated fixture required');
  const challenges=new Map(),sessions=new Map(),history=new Map();
  const hash=(nonce,code)=>createHmac('sha256',secret).update(JSON.stringify([nonce,code])).digest();
  const fingerprint=(v)=>hash('session',v).toString('hex');
  const binding=(phone)=>{
    const candidates=findBindings(phone).filter(b=>b?.active===true&&normalizeBrazilDriverWhatsApp(b.phone)===phone);
    if(candidates.length!==1||!['driverId','operatorId','version'].every(f=>id(candidates[0][f]))) return null;
    return candidates[0];
  };
  const deny=()=>({status:'not_verified'});
  function sweep(now) {
    for(const [k,v] of challenges) if(v.expiry<=now)challenges.delete(k);
    for(const [k,v] of sessions) if(v.expiresAtMs<=now)sessions.delete(k);
    for(const [k,v] of history) if(v.last+rateWindow<=now)history.delete(k);
  }
  async function request(phoneInput,nowMs) {
    const challenge=opaque();
    const result={status:'received',challenge};
    if(!time(nowMs))return result;
    sweep(nowMs);
    const phone=normalizeBrazilDriverWhatsApp(phoneInput);
    if(!phone)return result;
    const existing=history.get(phone);
    const count=existing?.at.filter(t=>t>nowMs-rateWindow)||[];
    if(existing&&(nowMs-existing.last<resendWait||count.length>=maxIssue))return result;
    const b=binding(phone);
    // Reissue replaces any prior challenge; unknown phones get the same response shape.
    if(existing) challenges.delete(existing.challenge);
    history.set(phone,{at:[...count,nowMs],last:nowMs,challenge});
    if(!b)return result;
    const code=String(randomInt(1_000_000)).padStart(6,'0');
    challenges.set(challenge,{phone,key:key(b),digest:hash(challenge,code),expiry:nowMs+otpLifetime,attempts:0});
    try{await sendFixtureMessage({phone,code});}catch{challenges.delete(challenge);}
    return result;
  }
  function verify(challenge,code,nowMs) {
    if(!time(nowMs)||!id(challenge))return deny();
    sweep(nowMs);
    const item=challenges.get(challenge);
    if(!item)return deny();
    const b=binding(item.phone);
    if(!b||key(b)!==item.key){challenges.delete(challenge);return deny();}
    if(typeof code!=='string'||!/^\d{6}$/.test(code)||!timingSafeEqual(hash(challenge,code),item.digest)){
      if(++item.attempts>=maxAttempts)challenges.delete(challenge);
      return deny();
    }
    challenges.delete(challenge);
    const sessionToken=opaque();
    sessions.set(fingerprint(sessionToken),{kind:'verified_driver_whatsapp',phone:item.phone,
      driverId:b.driverId,operatorId:b.operatorId,bindingVersion:b.version,verifiedAtMs:nowMs,expiresAtMs:nowMs+sessionLifetime});
    return {status:'verified',sessionToken};
  }
  function getSession(token,nowMs) {
    if(!time(nowMs)||!id(token))return null;
    sweep(nowMs);
    const mark=fingerprint(token);
    const s=sessions.get(mark);
    if(!s||s.verifiedAtMs>nowMs)return null;
    const b=binding(s.phone);
    if(!b||b.driverId!==s.driverId||b.operatorId!==s.operatorId||b.version!==s.bindingVersion){
      sessions.delete(mark);return null;
    }
    return {...s};
  }
  return {request,verify,getSession};
}

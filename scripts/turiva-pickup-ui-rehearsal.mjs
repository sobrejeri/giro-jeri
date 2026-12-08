// Local-only screen rehearsal. Fixed fictional roles; no production data or credentials.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createHmac,randomBytes } from 'node:crypto';
import { makeDriverPhoneRehearsal } from '../packages/api/src/services/driverPhoneRehearsal.js';
import { listDriverPendingPickup } from '../packages/api/src/services/driverPendingCompletionPreview.js';
import { makePickupQrRehearsal } from '../packages/api/src/services/pickupQrRehearsal.js';

if (!process.env.TURIVA_REHEARSAL_DEPS) throw Error('Set TURIVA_REHEARSAL_DEPS to the isolated npm fixture directory');
const require=createRequire(process.env.TURIVA_REHEARSAL_DEPS+'/package.json');
const QR=require('qrcode');
const decoder=await readFile(require.resolve('jsqr'));
const css='body{font:18px system-ui;max-width:420px;margin:22px auto;padding:0 14px;color:#241d15}button,input{font:inherit;margin:8px 0;padding:10px}img,video{max-width:100%}output{display:block;margin:14px 0}small{color:#5c503f}';
const html=(title,body,js)=>`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><style>${css}</style><main><small>Turiva · ensaio com dados fictícios</small><h1>${title}</h1>${body}</main>${js}</html>`;
let booking={id:'DEMO-JERI',customerId:'fixtureCustomer',driverId:'fixtureDriver',assignmentVersion:'v1',
  serviceType:'private_transfer',status:'dispatched',paymentConfirmed:true};
const qr=makePickupQrRehearsal();
const enforceDriver=process.env.TURIVA_REHEARSAL_DRIVER_AUTH==='1';
const directory=[{phone:'+5585999999999',driverId:'fixtureDriver',operatorId:'fixtureOperator',version:'fixture-phone-1',active:true}];
const driverAuth=makeDriverPhoneRehearsal({
  findBindings:()=>directory,
  sendFixtureMessage({code}) {
    if(!process.send)throw Error('Local test inbox not attached');
    process.send({kind:'fixture-driver-otp',code});
  },
});
function signedDriver(req){
  const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('driver_demo='));
  return token && driverAuth.getSession(token.slice('driver_demo='.length),Date.now());
}
async function readForm(req) {
  let raw='';for await(const chunk of req){raw+=chunk.toString();if(raw.length>512)throw Error('fixture input too large');}
  return JSON.parse(raw);
}
async function currentStatus(){
  if(!db)return booking.status;
  const {rows:[b]}=await db.query('SELECT status FROM pickup_qr_rehearsal.bookings WHERE id=$1',[booking.id]);
  return b?.status;
}
const key=randomBytes(32);
const digest = (code)=>createHmac('sha256',key).update(JSON.stringify([booking.id,code])).digest('hex');
let db=null;
if (process.env.TURIVA_REHEARSAL_DB==='1') {
  const {PGlite}=require('@electric-sql/pglite');
  db=new PGlite();
  await db.exec(await readFile(new URL('./turiva-pickup-db-rehearsal.sql',import.meta.url),'utf8'));
  await db.query('INSERT INTO pickup_qr_rehearsal.bookings VALUES ($1,$2,$3,true,$4,null)',
    [booking.id,booking.driverId,booking.assignmentVersion,booking.status]);
}
async function issuePickup() {
  if (!db) return qr.issue({booking,authenticatedCustomerId:'fixtureCustomer',nowMs:Date.now()});
  return db.transaction(async tx=>{
    const {rows:[b]}=await tx.query('SELECT status FROM pickup_qr_rehearsal.bookings WHERE id=$1 FOR UPDATE',[booking.id]);
    if (b?.status!=='dispatched') return {status:'unavailable'};
    const {rows:[c]}=await tx.query('SELECT failures FROM pickup_qr_rehearsal.credentials WHERE booking_id=$1 FOR UPDATE',[booking.id]);
    if (c?.failures>=5) return {status:'manual_review'};
    const q=qr.issue({booking,authenticatedCustomerId:'fixtureCustomer',nowMs:Date.now()});
    if(q.status!=='issued') return q;
    await tx.query(`INSERT INTO pickup_qr_rehearsal.credentials(booking_id,driver_id,assignment_version,digest,expires_at)
      VALUES ($1,$2,$3,decode($4,'hex'),to_timestamp($5::double precision/1000))
      ON CONFLICT(booking_id) DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at`,
      [booking.id,booking.driverId,booking.assignmentVersion,digest(q.code),q.expiresAtMs]);
    return q;
  });
}
async function verifyPickup(input) {
  if(!db)return qr.confirm({booking,verifiedDriverId:'fixtureDriver',input,nowMs:Date.now()});
  const raw=typeof input==='string' && input.length<=64 ? input.trim().toUpperCase() : '';
  const {rows:[{status}]}=await db.query(`SELECT pickup_qr_rehearsal.confirm_pickup($1,$2,$3,decode($4,'hex')) AS status`,
    [booking.id,booking.driverId,booking.assignmentVersion,digest(raw.replace(/^TURIVA-EMBARQUE:/,''))]);
  return status==='pickup_confirmed'?{status,nextOperationalStatus:'in_progress',tripCompleted:false}:{status};
}
const client=html('Seu embarque',`<p>Jeri → Jijoca. Mostre o QR ao motorista só no embarque.</p>
<button id="issue">Gerar QR de embarque</button><p><img id="qr" hidden alt="QR de embarque"></p>
<p>Código alternativo: <strong id="code"></strong></p><output id="state" aria-live="polite"></output>`,
`<script>const el=id=>document.getElementById(id);
el('issue').onclick=async()=>{const r=await fetch('/demo/issue',{method:'POST'});const data=await r.json();
if(data.status==='issued'){el('qr').src=data.image;el('qr').hidden=false;el('code').textContent=data.code;el('state').textContent='Válido por 2 minutos.';}
else {el('qr').hidden=true;el('code').textContent='';el('state').textContent='Embarque indisponível para esta corrida.';}};
</script>`);
const driver=html('Embarque do motorista',`${enforceDriver?'<section id="access"><label>Seu WhatsApp <input id="phone" type="tel"></label><button id="request">Pedir código</button><label>Código de acesso <input id="accesscode" inputmode="numeric" maxlength="6"></label><button id="verify">Confirmar telefone</button><output id="authState" aria-live="polite"></output></section>':''}
<section id="rides" aria-label="Corridas atribuídas" hidden></section>
<section id="actions" ${enforceDriver?'hidden':''}><p id="selectedRide">${enforceDriver?'':'Corrida Jeri → Jijoca · DEMO-JERI'}</p>
<button id="camera">Abrir câmera</button><video id="video" muted playsinline hidden></video>
<p><label>Imagem do QR para o ensaio <input type="file" id="source" accept="image/*"></label></p>
<form id="manual"><label>Código alternativo <input id="entry" maxlength="10" autocomplete="off" autocapitalize="characters"></label>
<button id="confirm">Confirmar embarque</button></form>
<output id="state" aria-live="polite">Aguardando embarque.</output><button id="finish" hidden>Registrar chegada</button></section>`,
`<script src="/demo/decoder.js"></script><script>
const el=id=>document.getElementById(id);const canvas=document.createElement('canvas');const ctx=canvas.getContext('2d',{willReadFrequently:true});
let challenge=null;let selectedReference=null;
async function post(path,payload){return fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});}
async function showAuthorizedRide(){
 const r=await fetch('/demo/driver/rides');
 if(!r.ok)return;
 const data=await r.json();
 if(!data.rides.length){el('authState').textContent='Nenhuma corrida pronta para embarque.';return;}
 const list=el('rides');list.replaceChildren();
 for(const ride of data.rides){
  const button=document.createElement('button');button.textContent='Selecionar '+ride.service+' · '+ride.reference;
  button.onclick=()=>{selectedReference=ride.reference;el('selectedRide').textContent=ride.service+' · '+ride.reference;list.hidden=true;el('actions').hidden=false;};
  list.append(button);
 }
 el('access').hidden=true;list.hidden=false;
}
if(el('access')){
 el('request').onclick=async()=>{
  try{const r=await post('/demo/driver/request',{phone:el('phone').value});challenge=(await r.json()).challenge;
    el('authState').textContent='Se o número estiver vinculado, confira o código.';}
  catch{el('authState').textContent='Não foi possível pedir o código.';}
 };
 el('verify').onclick=async()=>{
  try{const r=await post('/demo/driver/verify',{challenge,code:el('accesscode').value});
   if(r.ok){el('accesscode').value='';await showAuthorizedRide();}
   else el('authState').textContent='Código inválido ou vencido.';}
  catch{el('authState').textContent='Não foi possível confirmar o telefone.';}
 };
}
const video=el('video');let stream=null;let busy=false;let boarded=false;
function stop(){if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;video.hidden=true;}
function decode(source,w,h){if(!w||!h)return null;canvas.width=w;canvas.height=h;ctx.drawImage(source,0,0,w,h);
return jsQR(ctx.getImageData(0,0,w,h).data,w,h,{inversionAttempts:'dontInvert'})?.data;}
async function submit(code){if(busy||boarded)return;busy=true;
try{const r=await fetch('/demo/pickup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code,reference:selectedReference})});const data=await r.json();
if(data.status==='pickup_confirmed'){boarded=true;stop();el('state').textContent='Em andamento. Embarque confirmado.';el('finish').hidden=false;el('manual').hidden=true;}
else el('state').textContent=data.status==='invalid_code'?'Código incorreto. Corrida não iniciada.':'Não foi possível confirmar. Procure o operador.';}
catch{el('state').textContent='Sem conexão. Embarque não confirmado.';}finally{busy=false;}}
el('manual').onsubmit=e=>{e.preventDefault();submit(el('entry').value);};
el('source').onchange=async()=>{const file=el('source').files[0];if(!file)return;
try{const bitmap=await createImageBitmap(file);const code=decode(bitmap,bitmap.width,bitmap.height);bitmap.close();
if(code)await submit(code);else el('state').textContent='QR não encontrado na imagem.';}catch{el('state').textContent='Imagem inválida.';}};
el('camera').onclick=async()=>{if(stream||boarded)return;try{
stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}});video.srcObject=stream;video.hidden=false;await video.play();
const tick=()=>{if(!stream)return; const code=decode(video,video.videoWidth,video.videoHeight);if(code){stop();submit(code);}else setTimeout(tick,280);};tick();
}catch{stop();el('state').textContent='Câmera indisponível. Use o código alternativo.';}};
el('finish').onclick=async()=>{try{const r=await post('/demo/finish',{reference:selectedReference});const d=await r.json();
if(d.status==='completed'){el('state').textContent='Concluída. Chegada registrada.';el('finish').hidden=true;}}catch{el('state').textContent='Não foi possível registrar a chegada.';}};
window.addEventListener('pagehide',stop);
</script>`);
const app=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  const json=(payload,status=200)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(payload));};
  const send=(data,type)=>{res.writeHead(200,{'content-type':type});res.end(data);};
  try{
    if(enforceDriver && req.method==='POST' && req.url.startsWith('/demo/') && req.headers.origin
      && req.headers.origin!=='http://127.0.0.1:'+app.address().port){json({status:'not_authorized'},403);return;}
    if(enforceDriver && req.method==='POST' && req.url==='/demo/driver/request'){
      const data=await readForm(req);json(await driverAuth.request(data?.phone,Date.now()),202);return;
    }
    if(enforceDriver && req.method==='POST' && req.url==='/demo/driver/verify'){
      const data=await readForm(req);const outcome=driverAuth.verify(data?.challenge,data?.code,Date.now());
      if(outcome.status!=='verified'){json({status:'not_verified'},401);return;}
      res.setHeader('Set-Cookie','driver_demo='+outcome.sessionToken+'; Path=/demo; HttpOnly; SameSite=Strict; Max-Age=600');
      json({status:'verified'});return;
    }
    if(enforceDriver && req.method==='GET' && req.url==='/demo/driver/rides'){
      const driver=signedDriver(req);
      if(!driver){json({status:'not_verified'},401);return;}
      const result=listDriverPendingPickup({verifiedSession:driver,currentBindings:directory,nowMs:Date.now(),
        assignments:[{driverId:booking.driverId,operatorId:'fixtureOperator',bindingVersion:'fixture-phone-1',
          publicRef:booking.id,pickupMs:Date.now(),current:true,paymentConfirmed:booking.paymentConfirmed,
          status:await currentStatus(),serviceType:booking.serviceType,pickupConfirmed:false}]});
      json({rides:result.rides});return;
    }
    if(enforceDriver && req.method==='POST' && ['/demo/pickup','/demo/finish'].includes(req.url)
      && signedDriver(req)?.driverId!==booking.driverId){json({status:'not_verified'},401);return;}
    if(req.method==='GET'&&req.url==='/cliente'){send(client,'text/html; charset=utf-8');return;}
    if(req.method==='GET'&&req.url==='/motorista'){send(driver,'text/html; charset=utf-8');return;}
    if(req.method==='GET'&&req.url==='/demo/decoder.js'){send(decoder,'text/javascript');return;}
    if(req.method==='POST'&&req.url==='/demo/issue'){
      const q=await issuePickup();
      if(q.status==='issued')q.image=await QR.toDataURL(q.qrPayload,{width:256,margin:4,errorCorrectionLevel:'M'});
      json(q);return;
    }
    if(req.method==='POST'&&req.url==='/demo/pickup'){
      let raw=''; for await(const chunk of req){raw+=chunk.toString();if(raw.length>256){json({status:'invalid_input'},400);return;}}
      const parsed=JSON.parse(raw);
      if(enforceDriver && parsed.reference!==booking.id){json({status:'unavailable'},404);return;}
      const r=await verifyPickup(parsed.code);
      if(r.status==='pickup_confirmed')booking={...booking,status:r.nextOperationalStatus};
      json(r);return;
    }
    if(req.method==='POST'&&req.url==='/demo/finish'){
      if(enforceDriver && (await readForm(req))?.reference!==booking.id){json({status:'unavailable'},404);return;}
      if(db){
        const {rows}=await db.query("UPDATE pickup_qr_rehearsal.bookings SET status='completed' WHERE id=$1 AND status='in_progress' RETURNING id",[booking.id]);
        if(rows.length!==1){json({status:'unavailable'},409);return;}
      } else if(booking.status!=='in_progress'){json({status:'unavailable'},409);return;}
      booking={...booking,status:'completed'};json({status:'completed'});return;
    }
    json({status:'not_found'},404);
  }catch{if(!res.headersSent)json({status:'invalid_input'},400);else res.end();}
});
app.listen(Number(process.env.PORT||0),'127.0.0.1',()=>console.log('READY '+app.address().port));

// Local-only screen rehearsal. Fixed fictional roles; no production data or credentials.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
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
const client=html('Seu embarque',`<p>Jeri → Jijoca. Mostre o QR ao motorista só no embarque.</p>
<button id="issue">Gerar QR de embarque</button><p><img id="qr" hidden alt="QR de embarque"></p>
<p>Código alternativo: <strong id="code"></strong></p><output id="state" aria-live="polite"></output>`,
`<script>const el=id=>document.getElementById(id);
el('issue').onclick=async()=>{const r=await fetch('/demo/issue',{method:'POST'});const data=await r.json();
if(data.status==='issued'){el('qr').src=data.image;el('qr').hidden=false;el('code').textContent=data.code;el('state').textContent='Válido por 2 minutos.';}
else {el('qr').hidden=true;el('code').textContent='';el('state').textContent='Embarque indisponível para esta corrida.';}};
</script>`);
const driver=html('Embarque do motorista',`<p>Corrida Jeri → Jijoca · DEMO-JERI</p>
<button id="camera">Abrir câmera</button><video id="video" muted playsinline hidden></video>
<p><label>Imagem do QR para o ensaio <input type="file" id="source" accept="image/*"></label></p>
<form id="manual"><label>Código alternativo <input id="entry" maxlength="10" autocomplete="off" autocapitalize="characters"></label>
<button id="confirm">Confirmar embarque</button></form>
<output id="state" aria-live="polite">Aguardando embarque.</output><button id="finish" hidden>Registrar chegada</button>`,
`<script src="/demo/decoder.js"></script><script>
const el=id=>document.getElementById(id);const canvas=document.createElement('canvas');const ctx=canvas.getContext('2d',{willReadFrequently:true});
const video=el('video');let stream=null;let busy=false;let boarded=false;
function stop(){if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;video.hidden=true;}
function decode(source,w,h){if(!w||!h)return null;canvas.width=w;canvas.height=h;ctx.drawImage(source,0,0,w,h);
return jsQR(ctx.getImageData(0,0,w,h).data,w,h,{inversionAttempts:'dontInvert'})?.data;}
async function submit(code){if(busy||boarded)return;busy=true;
try{const r=await fetch('/demo/pickup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code})});const data=await r.json();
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
el('finish').onclick=async()=>{try{const r=await fetch('/demo/finish',{method:'POST'});const d=await r.json();
if(d.status==='completed'){el('state').textContent='Concluída. Chegada registrada.';el('finish').hidden=true;}}catch{el('state').textContent='Não foi possível registrar a chegada.';}};
window.addEventListener('pagehide',stop);
</script>`);
const app=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  const json=(payload,status=200)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(payload));};
  const send=(data,type)=>{res.writeHead(200,{'content-type':type});res.end(data);};
  try{
    if(req.method==='GET'&&req.url==='/cliente'){send(client,'text/html; charset=utf-8');return;}
    if(req.method==='GET'&&req.url==='/motorista'){send(driver,'text/html; charset=utf-8');return;}
    if(req.method==='GET'&&req.url==='/demo/decoder.js'){send(decoder,'text/javascript');return;}
    if(req.method==='POST'&&req.url==='/demo/issue'){
      const q=qr.issue({booking,authenticatedCustomerId:'fixtureCustomer',nowMs:Date.now()});
      if(q.status==='issued')q.image=await QR.toDataURL(q.qrPayload,{width:256,margin:4,errorCorrectionLevel:'M'});
      json(q);return;
    }
    if(req.method==='POST'&&req.url==='/demo/pickup'){
      let raw=''; for await(const chunk of req){raw+=chunk.toString();if(raw.length>256){json({status:'invalid_input'},400);return;}}
      const r=qr.confirm({booking,verifiedDriverId:'fixtureDriver',input:JSON.parse(raw).code,nowMs:Date.now()});
      if(r.status==='pickup_confirmed')booking={...booking,status:r.nextOperationalStatus};
      json(r);return;
    }
    if(req.method==='POST'&&req.url==='/demo/finish'){
      if(booking.status!=='in_progress'){json({status:'unavailable'},409);return;}
      booking={...booking,status:'completed'};json({status:'completed'});return;
    }
    json({status:'not_found'},404);
  }catch{if(!res.headersSent)json({status:'invalid_input'},400);else res.end();}
});
app.listen(Number(process.env.PORT||0),'127.0.0.1',()=>console.log('READY '+app.address().port));

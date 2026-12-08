// Temporary isolated mobile pilot. Never attach this server to production.
import http from 'node:http';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { normalizeBrazilDriverWhatsApp as normalize } from '../packages/api/src/services/driverPendingCompletionPreview.js';

const gate=process.env.TURIVA_PILOT_GATE, control=process.env.TURIVA_PILOT_CONTROL;
const deadline=Number(process.env.TURIVA_PILOT_DEADLINE_MS);
const ownerPhone=normalize(process.env.TURIVA_PILOT_PHONE);
const remote=process.env.TURIVA_PRIVATE_PILOT_REMOTE==='1';
const secret=(v)=>typeof v==='string'&&/^[A-Za-z0-9_-]{32,128}$/.test(v);
if(!secret(gate)||!secret(control)||gate===control||!ownerPhone||!Number.isSafeInteger(deadline)
  ||deadline<=Date.now()||deadline>Date.now()+2*60*60*1000)throw Error('Private pilot settings missing or expired');
const hostOrigin=process.env.TURIVA_PILOT_ORIGIN||process.env.RENDER_EXTERNAL_URL;
if(remote&&(!hostOrigin||!URL.canParse(hostOrigin)||new URL(hostOrigin).protocol!=='https:'))throw Error('Expected HTTPS pilot origin');
const same=(a,b)=>typeof a==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const deps=process.env.TURIVA_REHEARSAL_DEPS;
const child=fork(fileURLToPath(new URL('./turiva-pickup-ui-rehearsal.mjs',import.meta.url)),[],
 {silent:true,env:{PATH:process.env.PATH,NODE_ENV:'production',PORT:'0',TURIVA_REHEARSAL_DB:remote||process.env.TURIVA_PRIVATE_PILOT_USE_DB==='0'?'0':'1',TURIVA_REHEARSAL_DRIVER_AUTH:'1',TURIVA_REHEARSAL_DEPS:deps}});
let pending=null,requested=false,consumed=false;
child.on('message',m=>{
 if(requested&&!consumed&&!pending&&m?.kind==='fixture-driver-otp'&&/^\d{6}$/.test(m.code))pending={code:m.code,at:Date.now()};
});
const ready=await Promise.race([once(child.stdout,'data').then(([s])=>String(s)),once(child,'close').then(()=>{throw Error('fixture stopped');})]);
const childPort=Number(ready.match(/READY (\d+)/)?.[1]);if(!childPort)throw Error('fixture unavailable');
const childBase='http://127.0.0.1:'+childPort;
const route=new Map([['/cliente','GET'],['/motorista','GET'],['/demo/decoder.js','GET'],['/demo/issue','POST'],['/demo/pickup','POST'],['/demo/finish','POST'],['/demo/driver/request','POST'],['/demo/driver/verify','POST'],['/demo/driver/rides','GET']]);
const entry='<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Ensaio privado Turiva</title><h1>Ensaio privado do Turiva</h1><p id="r">Use o link de convite.</p><nav id="n" hidden><p>Reserva fictícia. Não há pagamento real.</p><p><a href="/cliente">Tela do cliente · QR</a></p><p><a href="/motorista">Tela do motorista · embarque</a></p></nav><script>const t=location.hash.slice(1);if(t){history.replaceState(null,"","/entrar");fetch("/entrar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({invite:t})}).then(r=>{if(r.ok){document.querySelector("#r").textContent="Acesso autorizado.";document.querySelector("#n").hidden=false}else document.querySelector("#r").textContent="Convite inválido ou vencido.";}).catch(()=>{document.querySelector("#r").textContent="Não foi possível abrir o teste.";});}</script></html>';
async function read(req){let raw='';for await(const c of req){raw+=c.toString();if(raw.length>900)throw Error('request too large');}return raw;}
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'; form-action 'self'"};
function cookie(req,name){return (req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1);}
const remaining=()=>Math.max(1,Math.floor((deadline-Date.now())/1000));
const server=http.createServer(async(req,res)=>{
 const send=(status,payload,kind='application/json')=>{res.writeHead(status,{...headers,'Content-Type':kind});res.end(kind==='application/json'?JSON.stringify(payload):payload);};
 try{
  const path=req.url,method=req.method;
  if(path==='/health'&&method==='GET'){send(200,{status:'ok'});return;}
  if(Date.now()>=deadline){send(410,{status:'expired'});return;}
  if(path==='/controle/codigo'&&method==='POST'){
   if(!same(req.headers.authorization,'Bearer '+control)){send(404,{status:'not_found'});return;}
   if(consumed||!pending||Date.now()-pending.at>=150000){send(409,{status:'not_waiting'});return;}
   const value=pending.code;consumed=true;pending=null;
   send(200,{code:value});return;
  }
  const allowedOrigin=remote?new URL(hostOrigin).origin:'http://127.0.0.1:'+server.address().port;
  if(method==='POST'&&req.headers.origin!==allowedOrigin){send(403,{status:'not_authorized'});return;}
  if(path==='/entrar'&&method==='GET'){send(200,entry,'text/html; charset=utf-8');return;}
  if(path==='/entrar'&&method==='POST'){
   if(!same(JSON.parse(await read(req))?.invite,gate)){send(404,{status:'not_found'});return;}
   res.setHeader('Set-Cookie','turiva_pilot='+gate+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+remaining()+(remote?'; Secure':''));
   send(200,{status:'authorized'});return;
  }
  if(!same(cookie(req,'turiva_pilot'),gate)||route.get(path)!==method){send(404,{status:'not_found'});return;}
  let body=method==='POST'?await read(req):undefined;
  if(path==='/demo/driver/request'){
   if(requested||normalize(JSON.parse(body)?.phone)!==ownerPhone){send(409,{status:'unavailable'});return;}
   requested=true;body=JSON.stringify({phone:'+5585999999999'});
  }
  const response=await fetch(childBase+path,{method,body,headers:{'Content-Type':'application/json',Cookie:cookie(req,'driver_demo')?'driver_demo='+cookie(req,'driver_demo'):''},signal:AbortSignal.timeout(8000)});
  const driver=response.headers.get('set-cookie');
  if(driver)res.setHeader('Set-Cookie',driver+(remote?'; Secure':''));
  send(response.status,(response.headers.get('content-type')||'').startsWith('application/json')?await response.json():await response.text(),response.headers.get('content-type')||'text/plain');
 }catch{if(!res.headersSent)send(503,{status:'unavailable'});else res.end();}
});
child.once('exit',()=>server.close(()=>process.exit(1)));
const cleanup=()=>{child.kill();server.close(()=>process.exit(0));};process.once('SIGTERM',cleanup);process.once('SIGINT',cleanup);
server.listen(Number(process.env.PORT||0),remote?'0.0.0.0':'127.0.0.1',()=>console.log('READY '+server.address().port));

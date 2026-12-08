import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const require=createRequire(process.env.TURIVA_REHEARSAL_DEPS+'/package.json');
const {chromium,devices}=require('playwright');
async function screens(run){
  const server=spawn(process.execPath,[fileURLToPath(new URL('./turiva-pickup-ui-rehearsal.mjs',import.meta.url))],{env:{...process.env,PORT:'0'}});
  const closed=once(server,'close');
  let browser;
  try{
    const stdout=await Promise.race([once(server.stdout,'data').then(([c])=>String(c)),closed.then(()=>{throw Error('demo stopped');})]);
    const port=Number(stdout.match(/READY (\d+)/)?.[1]);
    assert(port);
    browser=await chromium.launch({headless:true,executablePath:process.env.TURIVA_CHROMIUM_PATH||undefined});
    const context=await browser.newContext(devices['iPhone 13']);
    const client=await context.newPage(),driver=await context.newPage(),base='http://127.0.0.1:'+port;
    await Promise.all([client.goto(base+'/cliente'),driver.goto(base+'/motorista')]);
    await client.getByRole('button',{name:'Gerar QR de embarque'}).click();
    await client.locator('#qr').waitFor({state:'visible'});
    await run({client,driver,base});
  }finally{
    try{await browser?.close();}finally{server.kill();await closed;}
  }
}
test('the client QR is rendered and decoded by the driver screen; arrival is separate', {timeout:30000},()=>screens(async({client,driver,base})=>{
  assert.equal((await driver.request.post(base+'/demo/finish')).status(),409);
  const image=await client.locator('#qr').screenshot();
  await driver.locator('#source').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:image});
  await driver.getByText('Em andamento. Embarque confirmado.').waitFor();
  await driver.getByRole('button',{name:'Registrar chegada'}).click();
  await driver.getByText('Concluída. Chegada registrada.').waitFor();
}));
test('manual entry rejects a wrong code and accepts the client’s ten characters', {timeout:30000},()=>screens(async({client,driver})=>{
  await driver.getByLabel('Código alternativo').fill('0000000000');
  await driver.getByRole('button',{name:'Confirmar embarque'}).click();
  await driver.getByText('Código incorreto. Corrida não iniciada.').waitFor();
  await driver.getByLabel('Código alternativo').fill(await client.locator('#code').textContent());
  await driver.getByRole('button',{name:'Confirmar embarque'}).click();
  await driver.getByText('Em andamento. Embarque confirmado.').waitFor();
}));

test('the camera button decodes a QR from a simulated video feed', {timeout:30000},()=>screens(async({client,driver})=>{
  const dataUrl=await client.locator('#qr').getAttribute('src');
  await driver.evaluate((src)=>{
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{
      const im=new Image(); im.src=src; await im.decode();
      const frame=document.createElement('canvas'); frame.width=320;frame.height=320;
      const ctx=frame.getContext('2d');
      const draw=()=>{ctx.fillStyle='#fff';ctx.fillRect(0,0,320,320);ctx.drawImage(im,32,32,256,256);};
      draw();const stream=frame.captureStream(12);const timer=setInterval(draw,100);
      for(const t of stream.getTracks()){const stop=t.stop.bind(t);t.stop=()=>{clearInterval(timer);stop();};}
      return stream;
    }});
  },dataUrl);
  await driver.getByRole('button',{name:'Abrir câmera'}).click();
  await driver.getByText('Em andamento. Embarque confirmado.').waitFor();
  assert.equal(await driver.locator('video').isVisible(),false);
}));

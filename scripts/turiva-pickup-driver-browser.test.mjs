import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const req=createRequire(process.env.TURIVA_REHEARSAL_DEPS+'/package.json');
const {chromium,devices}=req('playwright');
test('driver confirms phone, selects only the assigned ride, scans the QR and registers arrival', {timeout:40000},async()=>{
 const server=fork(fileURLToPath(new URL('./turiva-pickup-ui-rehearsal.mjs',import.meta.url)),[],
  {env:{...process.env,PORT:'0',TURIVA_REHEARSAL_DRIVER_AUTH:'1',TURIVA_REHEARSAL_DB:'1'},silent:true});
 const closed=once(server,'close');
 let browser;
 try{
  const line=await Promise.race([once(server.stdout,'data').then(([s])=>String(s)),closed.then(()=>{throw Error('server stopped');})]);
  const port=Number(line.match(/READY (\d+)/)?.[1]);assert(port);
  browser=await chromium.launch({headless:true});
  const driverContext=await browser.newContext(devices['iPhone 13']);
  const clientContext=await browser.newContext(devices['iPhone 13']);
  const driver=await driverContext.newPage(),client=await clientContext.newPage();
  const base='http://127.0.0.1:'+port;
  await Promise.all([driver.goto(base+'/motorista'),client.goto(base+'/cliente')]);
  assert.equal(await driver.getByRole('button',{name:'Abrir câmera'}).isVisible(),false);
  assert.equal(await driver.getByRole('button',{name:/DEMO-JERI/}).count(),0);
  const inbox=once(server,'message');
  await driver.getByLabel('Seu WhatsApp').fill('(85) 99999-9999');
  await driver.getByRole('button',{name:'Pedir código'}).click();
  const [{kind,code}]=await inbox;assert.equal(kind,'fixture-driver-otp');
  await driver.getByLabel('Código de acesso').fill(code==='000000'?'000001':'000000');
  await driver.getByRole('button',{name:'Confirmar telefone'}).click();
  await driver.getByText('Código inválido ou vencido.').waitFor();
  assert.equal(await driver.getByRole('button',{name:'Abrir câmera'}).isVisible(),false);
  await driver.getByLabel('Código de acesso').fill(code);
  await driver.getByRole('button',{name:'Confirmar telefone'}).click();
  await driver.getByRole('button',{name:'Selecionar Transfer privativo · DEMO-JERI'}).click();
  await driver.getByRole('button',{name:'Abrir câmera'}).waitFor();
  await client.getByRole('button',{name:'Gerar QR de embarque'}).click();
  await client.locator('#qr').waitFor({state:'visible'});
  const capture=await client.locator('#qr').screenshot();
  await driver.locator('#source').setInputFiles({name:'fictional-qr.png',mimeType:'image/png',buffer:capture});
  await driver.getByText('Em andamento. Embarque confirmado.').waitFor();
  await driver.getByRole('button',{name:'Registrar chegada'}).click();
  await driver.getByText('Concluída. Chegada registrada.').waitFor();
 }finally{try{await browser?.close();}finally{server.kill();await closed;}}
});


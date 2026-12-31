// Teste das três instalações em Chromium; usa somente contas fictícias e API local.
// Rode depois do build dos três perfis com CUSTOM_DOMAIN definido.
import assert from 'node:assert/strict'
import http from 'node:http'
import {readFileSync, existsSync, statSync} from 'node:fs'
import {resolve,extname} from 'node:path'
import {runInNewContext} from 'node:vm'
import {chromium, devices} from '@playwright/test'
import { PERFIS_PWA } from '../packages/operador/src/lib/pwaPerfil.js'
const perfis = {agencia:{id:'ag',user_type:'operator',full_name:'Agência Fictícia'},vendas:{id:'ve',user_type:'seller',vendedor:{},full_name:'Vendedor Fictício'},motorista:{id:'mo',user_type:'seller',vendedor:{motorista:'Motorista'},full_name:'Motorista Fictício'}}
let motoristaDisponivel = true
const pedidoMotorista = 'pedido-ficticio'
const docs = {'11111111111':'agencia','22222222222':'vendas','33333333333':'motorista'}
const tipos = {'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.webp':'image/webp','.jpeg':'image/jpeg'}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost'), parts=url.pathname.split('/').filter(Boolean), perfil=parts.shift()
  function json(data,status=200){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data))}
  if(perfil==='api'){
    if(url.pathname==='/api/os/demo-os')return json({
      booking:{booking_code:'DEMO-OS',service_type:'transfer',service_name:'Transfer Fictício',service_date:'2027-02-10',service_time:'09:00',people_count:2,total_amount:800,saldo:{sinal_centavos:12000,saldo_centavos:68000,saldo_recebido:false}},
      operador:{name:'Cooperativa Horizonte',user_type:'operator',cnpj:'12.345.678/0001-95',address:'Rua Exemplo, 15'},assignment:{driver_name:'Motorista Fictício'},vehicles:[],pdf_no_servidor:true})
    if(url.pathname==='/api/os/demo-os/pdf'){
      res.writeHead(200,{'Content-Type':'application/pdf'});return res.end('%PDF-1.4\n% demonstração')
    }
    if(url.pathname==='/api/auth/login'){
      let body='';for await(const c of req)body+=c
      const p=docs[String(JSON.parse(body).cnpj).replace(/\D/g,'')]; if(!p)return json({error:'Credenciais incorretas'},401)
      const user={...perfis[p]};delete user.vendedor // senha retorna seller ainda sem o subtipo
      return json({user,token:`token-${p}`,refresh_token:`refresh-${p}`})
    }
    if(url.pathname==='/api/auth/me'){const p=(req.headers.authorization||'').replace('Bearer token-','');return perfis[p]?json({user:perfis[p]}):json({error:'Não autorizado'},401)}
    if(url.pathname==='/api/operator/fila/disponivel' && req.method==='POST'){
      let body='';for await(const c of req)body+=c
      motoristaDisponivel=JSON.parse(body).disponivel
      return json({ok:true,disponivel:motoristaDisponivel})
    }
    if(url.pathname==='/api/operator/fila'){
      const situacao=motoristaDisponivel?'livre':'indisponivel'
      return json({papel:'driver',regras:{minutos_aceite:3,minutos_pagamento:120,recusas_max:3,faltas_max:3},
        eu:{id:'mo',disponivel:motoristaDisponivel,situacao},
        filas:[{id:'buggy',nome:'Buggy',opcional:false,motoristas:[{id:'mo',nome:'Motorista Fictício',eu:true,posicao:1,situacao,categoria:'Motorista'}]}],
        chamando:motoristaDisponivel?[{id:'v1',tipo:'reserva',ref_id:pedidoMotorista,servico:'Passeio fictício',data:'2027-02-10',hora:'09:00',pessoas:2,veiculo:'Buggy',posso_aceitar:true,chamando:{eu:true,vence_em:new Date(Date.now()+180000).toISOString()},chamados:[]}]:[],
        marcados:[]})
    }
    if(url.pathname.includes('vapid'))return json({key:null})
    if(url.pathname==='/api/operator/bookings')return json({bookings:[]})
    if(url.pathname==='/api/admin/operational')return json({columns:{},summary:{}})
    if(url.pathname.endsWith('/pending')||url.pathname.endsWith('/executores'))return json([])
    return json({aberto:false,login_codigo:false})
  }
  if(!PERFIS_PWA[perfil]){res.writeHead(404);return res.end()}
  const dir=resolve(`packages/operador/dist-${perfil}`), arquivo=resolve(dir,parts.join('/')||'index.html')
  if(arquivo.startsWith(dir+'/') && existsSync(arquivo)&&statSync(arquivo).isFile()){
    res.writeHead(200,{'Content-Type':tipos[extname(arquivo)]||'application/octet-stream','Cache-Control':'no-store'});return res.end(readFileSync(arquivo))
  }
  res.writeHead(404,{'Content-Type':'text/html; charset=utf-8'});res.end(readFileSync(resolve(dir,'404.html')))
})
await new Promise(r=>server.listen(0,'127.0.0.1',r)); const base=`http://127.0.0.1:${server.address().port}`
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE,args:['--no-sandbox']}: {})})
try{

 // Exercita o próprio service worker com payloads fictícios, sem push real.
 // Reserva e cotação devem abrir o pedido dentro do escopo instalado.
 const swSource=readFileSync(resolve('packages/operador/dist-motorista/sw.js'),'utf8')
 const scope='https://example.test/motorista/'
 for(const [payload,esperado] of [
   [{templateKey:'fila_chamada',bookingId:'reserva-123',url:'reservas?pedido=reserva-123'},'reserva-123'],
   [{templateKey:'fila_chamada',bookingId:null,url:'reservas?pedido=cotacao-456'},'cotacao-456'],
   [{templateKey:'fila_chamada',bookingId:'reserva-antiga'},'reserva-antiga'],
   [{templateKey:'new_booking',bookingId:'reserva-normal'},'reserva-normal'],
   [{templateKey:'fila_chamada',url:'https://example.invalid/fora?pedido=123'},null],
   [{templateKey:'fila_chamada',url:'reservas?pedido=%2F%2Fevil.test'},'//evil.test'],
 ]) {
   const handlers={}; let shown, opened, focused, navigated, pendente
   const self={registration:{scope,showNotification:async(_title,opts)=>{shown=opts}},addEventListener:(name,fn)=>handlers[name]=fn,
     clients:{matchAll:async()=>[],openWindow:async(url)=>{opened=url}}}
   runInNewContext(swSource,{self,URL,URLSearchParams})
   const waitUntil=p=>{pendente=p}
   handlers.push({data:{json:()=>payload},waitUntil});await pendente
   const alvo=scope+'reservas'+(esperado?'?pedido='+encodeURIComponent(esperado):'')
   assert.equal(shown.data.url,alvo)
   handlers.notificationclick({notification:{data:shown.data,close(){}},waitUntil});await pendente
   assert.equal(opened,alvo)
   self.clients.matchAll=async()=>[{url:scope+'fila',navigate:async(url)=>{navigated=url},focus:async()=>{focused=navigated}}]
   handlers.notificationclick({notification:{data:shown.data,close(){}},waitUntil});await pendente
   assert.equal(focused,alvo)
 }
 console.log('Push Motorista: reserva, cotação e clique com app aberto/fechado OK')
  const context=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'allow'})
  await context.route('https://fonts.googleapis.com/**', route=>route.abort())
  await context.route('https://fonts.gstatic.com/**', route=>route.abort())
  const page=await context.newPage();page.setDefaultTimeout(15000)
  const abrir=async(perfil)=>{
    await page.goto(`${base}/${perfil}/`);await page.waitForURL(`**/${perfil}/login`)
    await page.getByRole('heading',{name:`Entrar no ${PERFIS_PWA[perfil].nome}`}).waitFor()
    const dados=await page.evaluate(async()=>{const link=document.querySelector('link[rel="manifest"]');const m=await (await fetch(link.href)).json();const reg=await Promise.race([navigator.serviceWorker.ready,new Promise((_, reject)=>setTimeout(()=>reject(new Error('Service worker não ficou pronto')),12000))]);return {m,url:link.href,scope:reg.scope}})
    assert.equal(dados.m.id,`/${perfil}/`);assert.equal(dados.scope,`${base}/${perfil}/`);assert.equal(dados.m.name,PERFIS_PWA[perfil].nome)
  }
  const login=async(n)=>{await page.getByLabel('CNPJ ou CPF').fill(n);await page.getByLabel('Senha',{exact:true}).fill('SenhaFicticia123!');await page.getByRole('button',{name:'Entrar',exact:true}).click()}
  for(const p of Object.keys(PERFIS_PWA)){await abrir(p);console.log(`${p}: entrada, manifesto e service worker independentes`)}
  await login('22222222222') // vendedor tentando entrar no aplicativo Motorista
  await page.getByText('Esta conta pertence ao Turiva Vendas.',{exact:false}).waitFor(); assert.equal(await page.evaluate(()=>localStorage.getItem('giro_coop_motorista_token')),null)
  await page.getByRole('link',{name:'Abrir Turiva Vendas'}).click();await page.waitForURL('**/vendas/login');await login('22222222222');await page.waitForURL('**/vendas/dashboard');assert.equal(await page.evaluate(()=>localStorage.getItem('giro_coop_vendas_token')),'token-vendas')
  await abrir('motorista');await login('33333333333');await page.waitForURL('**/motorista/dashboard');assert.equal(await page.evaluate(()=>localStorage.getItem('giro_coop_motorista_token')),'token-motorista');assert.equal(await page.evaluate(()=>localStorage.getItem('giro_coop_vendas_token')),'token-vendas')
  // O PWA Motorista abre sua própria fila e atualiza a disponibilidade.
  await page.goto(`${base}/motorista/fila`)
  const disponibilidade=page.getByRole('switch',{name:'Disponível para receber pedidos'})
  await disponibilidade.waitFor()
  assert.equal(await disponibilidade.getAttribute('aria-checked'),'true')
  await page.getByText('É a sua vez',{exact:true}).waitFor()
  await disponibilidade.click()
  await page.getByText('Seu lugar está guardado.',{exact:false}).waitFor()
  assert.equal(await disponibilidade.getAttribute('aria-checked'),'false')
  await disponibilidade.click()
  await page.getByText('É a sua vez',{exact:true}).waitFor()
  await page.getByRole('link',{name:/Ver e aceitar/}).click()
  await page.waitForURL('**/motorista/dashboard?tab=novas&pedido='+pedidoMotorista)
  console.log('Motorista: fila, disponibilidade e link da sua chamada no próprio PWA OK')
  await page.goto(`${base}/motorista/reservas?pedido=teste`); await page.waitForURL('**/motorista/dashboard*'); assert.equal(await page.locator('link[rel=manifest]').getAttribute('href'),'/motorista/manifest.webmanifest')
  await abrir('agencia');await login('11111111111');await page.waitForURL('**/agencia/dashboard');assert.equal(await page.evaluate(()=>localStorage.getItem('giro_coop_agencia_token')),'token-agencia')
  // Trocar entre URLs mantém as três sessões e os caminhos internos.
  const keys=await page.evaluate(()=>['agencia','vendas','motorista'].map(p=>localStorage.getItem(`giro_coop_${p}_token`)));assert.deepEqual(keys,['token-agencia','token-vendas','token-motorista'])
  const lembrete = page.getByRole('dialog',{name:/Abrir o caixa de hoje/})
  await lembrete.waitFor({timeout:5000}).catch(()=>{})
  if (await lembrete.isVisible()) await lembrete.getByRole('button',{name:'Agora não'}).click()
  await page.getByRole('button',{name:'Abrir menu'}).first().click();await page.getByRole('button',{name:'Sair',exact:true}).click();await page.waitForURL('**/agencia/login')
  assert.deepEqual(await page.evaluate(()=>['agencia','vendas','motorista'].map(p=>localStorage.getItem(`giro_coop_${p}_token`))),[null,'token-vendas','token-motorista'])
  console.log('Conta incorreta recusada, login e saída de três perfis isolados OK')
  await page.goto(`${base}/agencia/os/demo-os`)
  await page.getByText('Cooperativa Horizonte',{exact:true}).waitFor()
  await page.getByText('CNPJ: 12.345.678/0001-95',{exact:true}).waitFor()
  assert.doesNotMatch(await page.locator('body').innerText(),/Turiva|TURIVA/)
  const pdfResposta=page.waitForResponse(r=>r.url().endsWith('/api/os/demo-os/pdf')&&r.ok())
  await page.getByRole('button',{name:'Baixar PDF'}).click()
  await pdfResposta
  console.log('OS pública no iPhone: identidade do prestador, CNPJ, link PDF e sem marca da plataforma OK')

}finally{await browser.close();await new Promise(r=>server.close(r))}

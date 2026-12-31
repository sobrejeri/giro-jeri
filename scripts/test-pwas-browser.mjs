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
let logoEnviado = null
let esperarPerfilPublico = null
let soltarPerfilPublico = null
const CNPJ_DEMO='12.345.678/0001-95'
let marcaSalva = {tag_marca:null,cor_fundo:null}
let montarSomenteTranslados = false
let cidadesSalvas = ['prea']
let servicosConferidos = false
let locaisPersonalizados = null
let testarFiltroCatalogo = false
let testarDuracao = false
let duracaoSalva = 0.05
const vooDuracao = {id:"voo-duracao",name:"Voo de teste",duration_hours:0.05,max_people:3,category_id:"pan",short_description:"Voo de teste em helicóptero",full_description:"Tempo de voo: 5 minutos.",status:"approved",is_active:true,sob_cotacao:true,region_ids:["jeri"],veiculos:[]}
let modoVitrine = null
const rotaDemo = {id:'rota-demo',origin_name:'Fortaleza',destination_name:'Jericoacoara',is_active:true,quote_only:true,veiculo_ids:['hilux'],transfers:{name:'Transfer Jericoacoara',modal:'terrestre'}}
const pedidoMotorista = 'pedido-ficticio'
const docs = {'11111111111':'agencia','22222222222':'vendas','33333333333':'motorista'}
const tipos = {'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.webp':'image/webp','.jpeg':'image/jpeg'}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost'), parts=url.pathname.split('/').filter(Boolean), perfil=parts.shift()
  function json(data,status=200){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data))}
  if(url.pathname==='/teste-imagem-logo.js'){
    res.writeHead(200,{'Content-Type':'application/javascript'});return res.end(readFileSync(resolve('packages/operador/src/components/loja/imagem.js')))
  }
  if(perfil==='api'){
    if(url.pathname==='/api/partner/logo-demo')return json({id:'ag',name:'Loja Logo Demo',photo:logoEnviado,cnpj:CNPJ_DEMO})
    if(url.pathname==='/api/partner/cpf-demo')return json({id:'ag',name:'Loja pessoa física',photo:logoEnviado,cnpj:null})
    if(url.pathname==='/api/operator/ag/public'){if(esperarPerfilPublico)await esperarPerfilPublico;return json({id:'ag',full_name:'Loja Logo Demo',profile_photo_url:logoEnviado,store:{active:true,personalizada:true,color:'#15803d',whatsapp:'88900000000',city:'Jericoacoara',regioes:['regiao-demo'],telas:{passeios:true,transfers:true,aluguel:true},...marcaSalva},store_services:[]})}
    if(url.pathname==='/api/settings/public')return json({turiva_public_cnpj:'11.222.333/0001-81'})
    if(url.pathname==='/api/transfers/routes'){
      const terra={...rotaDemo,quote_only:false,default_price:250,from_price:250}
      const voo={...rotaDemo,id:'rota-voo',quote_only:false,default_price:12500,from_price:12500,transfers:{name:'Translado de helicóptero',modal:'aereo',is_exclusive:false}}
      if(modoVitrine==='terra')return json(Array.from({length:12},(_,i)=>({...terra,id:'rota-'+i,destination_name:'Destino '+(i+1)})))
      if(modoVitrine==='aereo')return json(Array.from({length:3},(_,i)=>({...voo,id:'voo-'+i,destination_name:'Destino '+(i+1)})))
      return json([terra,voo])
    }
    if(url.pathname==='/api/tours' && modoVitrine){
      const cat={id:'panoramico',name:'Panorâmicos',is_exclusive:true}
      const tour=(i,especial)=>({id:'tour-'+i,name:'Passeio '+i,duration_hours:2,quote_only:true,is_active:true,is_private_enabled:true,categories:especial?cat:{id:'tradicional',name:'Tradicional',is_exclusive:false}})
      return json([tour(1,modoVitrine==='aereo'),tour(2,modoVitrine==='aereo'||modoVitrine==='multi'),tour(3,modoVitrine==='aereo')])
    }
    if(url.pathname==='/api/aluguel'){
      const rental=(i,tipo)=>({id:'aluguel-'+i,nome:'Veículo '+i,tipo,preco_dia:100,livres:2,total:100,abre:'08:00',fecha:'18:00',lugares:4})
      return json({veiculos:modoVitrine?[rental(1,'carro'),rental(2,modoVitrine==='multi'?'buggy':'carro'),rental(3,'carro')]:[]})
    }
    if(url.pathname==='/api/regions')return json([{id:'regiao-demo',name:'Jericoacoara',city:'Jericoacoara',state:'CE',latitude:-2.8,longitude:-40.5}])
    if(url.pathname==='/api/tours'||url.pathname.includes('season'))return json([])
    if(montarSomenteTranslados && url.pathname==='/api/operator/store'){
      const store={active:false,personalizada:true,ocultar:[],whatsapp:'5588999990000',color:'#15803d',bio:'Agência fictícia',frota_conferida:true,servicos_conferidos:servicosConferidos,servicos_bloqueados:['rental']}
      if(req.method==='PUT'){let body='';for await(const c of req)body+=c;const dados=JSON.parse(body);if(dados.servicos_conferidos)servicosConferidos=true;return json({store:{...store,...dados}})}
      return json({available:true,conta_agencia:true,slug:'logo-demo',cover_url:'/capa-demo.png',store,catalog:[],rotas_na_loja:cidadesSalvas.includes('jeri')?1:0,por_servicos:true,em_ordem:true})
    }
    if(montarSomenteTranslados && url.pathname==='/api/regions/mine'){
      if(req.method==='PUT'){let body='';for await(const c of req)body+=c;cidadesSalvas=JSON.parse(body).region_ids;return json({ok:true})}
      return json({minhas:cidadesSalvas,regioes:[{id:'prea',name:'Praia do Preá',state:'Ceará',is_active:true,ativavel:true},{id:'jeri',name:'Jericoacoara',state:'Ceará',is_active:true,ativavel:true}]})
    }
    if(montarSomenteTranslados && url.pathname==='/api/operator/preferences/transfer/rota-demo/locations' && req.method==='PUT'){let body='';for await(const c of req)body+=c;locaisPersonalizados=JSON.parse(body).display_region_ids;return json({display_region_ids:locaisPersonalizados})}
    if(montarSomenteTranslados && url.pathname==='/api/catalog/state-services')return json({estados:['Ceará'],passeios:[],rotas:[{...rotaDemo,locais_padrao:['jeri'],locais_personalizados:locaisPersonalizados,regioes_exibicao:(locaisPersonalizados??['jeri']).filter(c=>cidadesSalvas.includes(c))}],veiculos:[{id:'hilux',name:'Hilux',modal:'terrestre',is_active:true,is_transport:true,is_transfer_allowed:true}]})
    if(montarSomenteTranslados && url.pathname==='/api/operator/preferences')return json([{entity_type:'transfer',entity_id:'rota-demo',is_active:true}])
    if(montarSomenteTranslados && url.pathname==='/api/operator/fleet-config')return json({modais:[{id:'terra',slug:'terrestre',liberado:true}]})
    if(url.pathname==='/api/operator/store'){
      const store={active:true,personalizada:true,ocultar:[],tour_ids:[],destaque_ids:[],whatsapp:'5588999990000',color:'#15803d',bio:'Agência fictícia',...marcaSalva}
      if(req.method==='PUT'){let body='';for await(const c of req)body+=c;const dados=JSON.parse(body);marcaSalva={tag_marca:dados.tag_marca,cor_fundo:dados.cor_fundo};return json({store:{...store,...dados}})}
      return json({available:true,conta_agencia:true,slug:null,store,catalog:[],por_servicos:true})
    }
    if(url.pathname==='/api/operator/profile')return json({...perfis.agencia,profile_photo_url:logoEnviado,phone:'88900000000'})
    if(url.pathname==='/api/auth/me/photo' && req.method==='POST'){
      let body='';for await(const c of req)body+=c
      logoEnviado=JSON.parse(body).photo_data
      return json({url:logoEnviado})
    }
    if(testarDuracao && url.pathname==='/api/operator/catalogo/passeios/voo-duracao' && req.method==='PUT'){
      let body='';for await(const c of req)body+=c;duracaoSalva=JSON.parse(body).duration_hours;return json({...vooDuracao,duration_hours:duracaoSalva})
    }
    if(testarDuracao && url.pathname==='/api/operator/catalogo')return json({available:true,conta_agencia:true,personalizada:true,passeios:[{...vooDuracao,duration_hours:duracaoSalva}],rotas:[],veiculos:[],temporadas:[],cupons:[],dias_fechados:[],opcoes:{categorias:[{id:'pan',nome:'Panorâmicos',modal:'aereo'}],veiculos:[]}})
    if(url.pathname==='/api/operator/catalogo')return json(testarFiltroCatalogo?{available:true,conta_agencia:true,personalizada:true,passeios:[],rotas:[],veiculos:[],temporadas:[],cupons:[],dias_fechados:[]}: {available:false})
    if(url.pathname==='/api/operator/services')return json({services:[]})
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
  if(!PERFIS_PWA[perfil]){
    // O build do turista já foi feito no mesmo workflow; serve a loja real.
    const dir=resolve('packages/turista/dist'), arq=resolve(dir,url.pathname.slice(1))
    if(arq.startsWith(dir+'/') && existsSync(arq)&&statSync(arq).isFile()){
      res.writeHead(200,{'Content-Type':tipos[extname(arq)]||'application/octet-stream','Cache-Control':'no-store'});return res.end(readFileSync(arq))
    }
    if(['loja','transfers','passeios','aluguel'].includes(perfil) && existsSync(resolve(dir,'index.html'))){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(readFileSync(resolve(dir,'index.html')))
    }
    res.writeHead(404);return res.end()
  }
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
  // Upload real da tela Minha loja, com backend fictício: arquivo PNG retangular
  // e transparente não pode sair como JPEG nem ter fundo/enchimento branco.
  const caixaAntes = page.getByRole('dialog',{name:/Abrir o caixa de hoje/})
  await caixaAntes.waitFor({timeout:3000}).catch(()=>{})
  if(await caixaAntes.isVisible()) await caixaAntes.getByRole('button',{name:'Agora não'}).click()
  await page.goto(`${base}/agencia/loja`)
  await page.getByText('Sua marca',{exact:true}).waitFor()
  const dataPng=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=120;c.height=70
    const ctx=c.getContext('2d');ctx.fillStyle='#d22';ctx.fillRect(35,20,50,30)
    return c.toDataURL('image/png')
  })
  await page.locator('input[type=file]').first().setInputFiles({name:'logo-transparente.png',mimeType:'image/png',buffer:Buffer.from(dataPng.split(',')[1],'base64')})
  const escolherLogo=page.getByRole('dialog',{name:'Como mostrar o logo?'})
  await escolherLogo.waitFor()
  const pixels=await page.evaluate(async()=>{
    const mod=await import('/teste-imagem-logo.js')
    const c=document.createElement('canvas');c.width=120;c.height=70;const g=c.getContext('2d');g.fillStyle='#d22';g.fillRect(35,20,50,30)
    const read=async data=>{const i=new Image();i.src=data;await i.decode();const test=document.createElement('canvas');test.width=i.width;test.height=i.height;const cg=test.getContext('2d');cg.drawImage(i,0,0);return {corner:cg.getImageData(0,0,1,1).data[3],center:cg.getImageData(i.width/2,i.height/2,1,1).data[3],formato:data.split(';')[0]}}
    const file=async tipo=>new File([await new Promise(r=>c.toBlob(r,tipo))],'logo',{type:''})
    const png=await mod.quadrar(await file('image/png'),800), jpeg=await mod.quadrar(await file('image/jpeg'),800)
    const webp=await mod.quadrar(await file('image/webp'),800)
    // PNG com muitos detalhes: redução mantém o PNG e cabe em 2 MB.
    c.width=c.height=800;const noisy=c.getContext('2d');const im=noisy.createImageData(800,800)
    let n=123;for(let i=0;i<im.data.length;i++){n^=n<<13;n^=n>>>17;n^=n<<5;im.data[i]=n&255}noisy.putImageData(im,0,0)
    const grande=await mod.quadrar(await file('image/png'),800)
    return {cheio:await read(png.cheio),inteiro:await read(png.inteiro),jpeg:await read(jpeg.inteiro),webp:await read(webp.inteiro),grande:{tipo:grande.cheio.split(';')[0],bytes:Math.floor(grande.cheio.split(',')[1].length*3/4)}}
  })
  for(const k of ['cheio','inteiro','webp']){assert.equal(pixels[k].corner,0);assert.equal(pixels[k].center,255)}
  assert.equal(pixels.cheio.formato,'data:image/png');assert.equal(pixels.inteiro.formato,'data:image/png')
  assert.equal(pixels.jpeg.formato,'data:image/jpeg');assert.equal(pixels.jpeg.corner,255)
  assert.equal(pixels.grande.tipo,'data:image/png');assert.ok(pixels.grande.bytes<=2*1024*1024+2)
  await escolherLogo.getByRole('button',{name:'Imagem inteira'}).click()
  await page.getByAltText('Logo atual').waitFor()
  assert.ok(logoEnviado.startsWith('data:image/png;base64,'))
  const alpha=await page.getByAltText('Logo atual').evaluate(async i=>{await i.decode();const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const g=c.getContext('2d');g.drawImage(i,0,0);return g.getImageData(0,0,1,1).data[3]})
  assert.equal(alpha,0)
  assert.equal(await page.getByAltText('Logo atual').evaluate(i=>getComputedStyle(i.parentElement).backgroundColor),'rgb(21, 128, 61)')
  console.log('Logo da agência: PNG/WebP alfa, JPEG opaco, limite de 2 MB e upload Minha loja OK')
  await page.getByLabel('Tag da marca').fill('Transfer Jericoacoara')
  await page.getByRole('button',{name:'Fundo: Azul claro',exact:true}).click()
  await page.getByRole('button',{name:'Salvar alterações',exact:true}).click()
  await page.getByText('Loja salva.',{exact:true}).waitFor()
  assert.deepEqual(marcaSalva,{tag_marca:'Transfer Jericoacoara',cor_fundo:'#e6f3ff'})
  await page.goto(`${base}/agencia/loja`)
  await page.getByLabel('Tag da marca').waitFor()
  assert.equal(await page.getByLabel('Tag da marca').inputValue(),'Transfer Jericoacoara')
  assert.equal(await page.getByRole('button',{name:'Fundo: Azul claro',exact:true}).getAttribute('aria-pressed'),'true')

  // Catálogo estadual tem transfer ligado, mas só o município da categoria torna
  // a rota elegível. A agência corrige o cadastro sem precisar ligar passeios.
  montarSomenteTranslados=true
  await page.goto(`${base}/agencia/loja`)
  await page.getByText('1 serviço ligado no catálogo, mas nenhum disponível na loja.',{exact:true}).waitFor()
  await page.getByText('Categorias selecionadas: Transfer Jericoacoara.',{exact:true}).waitFor()
  assert.equal(await page.getByRole('button',{name:'Salvar e continuar',exact:true}).isDisabled(),true)
  await page.getByRole('button',{name:'Revisar cidades de atendimento'}).click()
  await page.getByRole('textbox',{name:'Buscar cidade ou praia'}).fill('Jericoacoara')
  await page.getByRole('checkbox',{name:'Jericoacoara'}).click()
  await page.getByRole('button',{name:'Salvar regiões'}).click()
  await page.getByRole('button',{name:'Salvar e continuar',exact:true}).click()
  await page.getByText('1 serviço disponível na loja.',{exact:true}).waitFor()
  await page.getByRole('button',{name:'Salvar e continuar',exact:true}).click()
  await page.getByRole('button',{name:'Ligar loja',exact:true}).waitFor()
  assert.equal(servicosConferidos,true)
  // Personalizar a rota da Turiva sem trocar sua origem/destino e sem trocar a área geral da agência.
  await page.goto(`${base}/agencia/loja`)
  // A montagem volta ao passo de serviços se a agência abrir a etapa.
  await page.goto(`${base}/agencia/servicos#rotas`)
  await page.getByRole('button',{name:'Definir locais',exact:true}).first().click()
  const dialog=page.getByRole('dialog',{name:'Locais de exibição'})
  await dialog.getByRole('checkbox',{name:'Usar locais padrão da Turiva'}).uncheck()
  await dialog.getByRole('checkbox',{name:'Jericoacoara',exact:true}).uncheck()
  await dialog.getByRole('checkbox',{name:'Praia do Preá',exact:true}).check()
  await dialog.getByRole('button',{name:'Salvar locais'}).click()
  await dialog.waitFor({state:'hidden'})
  assert.deepEqual(locaisPersonalizados,['prea'])
  assert.deepEqual(cidadesSalvas.sort(),['jeri','prea'])
  await page.reload()
  await page.getByRole('button',{name:'Meus locais',exact:true}).first().click()
  assert.equal(await dialog.getByRole('checkbox',{name:'Praia do Preá',exact:true}).isChecked(),true)
  await dialog.getByRole('checkbox',{name:'Usar locais padrão da Turiva'}).check()
  await dialog.getByRole('button',{name:'Salvar locais'}).click()
  await dialog.waitFor({state:'hidden'})
  assert.equal(locaisPersonalizados,null)
  console.log('Locais por rota: edição, restauração do padrão e persistência após recarregar')
  testarFiltroCatalogo=true
  await page.setViewportSize({width:1280,height:900})
  await page.reload()
  const filtro=page.getByLabel('Filtrar por cidade')
  await filtro.waitFor()
  assert.deepEqual(await filtro.locator('option').evaluateAll(os=>os.map(o=>o.value)),['','jeri','prea'])
  await filtro.selectOption('prea')
  await page.getByText('Nenhum translado corresponde aos filtros.',{exact:false}).waitFor()
  await filtro.selectOption('jeri')
  await page.getByText('Fortaleza',{exact:true}).waitFor()
  await page.getByLabel('Buscar serviço').fill('Camocim')
  await page.getByText('Nenhum translado corresponde aos filtros.',{exact:false}).waitFor()
  await page.getByRole('button',{name:'Limpar filtros'}).click()
  await page.getByText('Fortaleza',{exact:true}).waitFor()
  assert.equal(await filtro.inputValue(),'')
  // A frota continua global e o filtro não altera nenhum local da agência.
  await page.getByRole('button',{name:/^Veículos/}).click()
  assert.equal(await filtro.count(),0)
  assert.deepEqual(cidadesSalvas.sort(),['jeri','prea'])
  assert.equal(locaisPersonalizados,null)
  await page.setViewportSize({width:390,height:844})
  await page.goto(`${base}/agencia/servicos#rotas`)
  await filtro.selectOption('prea')
  await page.getByText('Nenhum translado corresponde aos filtros.',{exact:false}).waitFor()
  await filtro.selectOption('jeri')
  await page.getByText('Fortaleza',{exact:true}).waitFor()
  await page.setViewportSize(devices['iPhone 13'].viewport)
  testarFiltroCatalogo=false
  testarDuracao=true
  await page.goto(`${base}/agencia/servicos#passeios`)
  await page.reload()
  await page.getByRole('button',{name:'Editar Voo de teste'}).click()
  await page.getByRole('button',{name:'Editar Detalhes e horários'}).click()
  const horas=page.getByLabel('Horas de duração'), minutos=page.getByLabel('Minutos de duração')
  await horas.waitFor()
  assert.equal(await minutos.inputValue(),'3') // antigo 0,05 h equivale mesmo a 3 minutos
  await minutos.selectOption('5')
  await page.getByRole('button',{name:'Salvar',exact:true}).click()
  await page.getByText('Salvo. Já está valendo.',{exact:true}).waitFor()
  assert.equal(duracaoSalva,.08)
  await page.getByRole('button',{name:'Editar Voo de teste'}).click()
  await page.getByRole('button',{name:'Editar Detalhes e horários'}).click()
  assert.equal(await minutos.inputValue(),'5')
  await horas.fill('1');await minutos.selectOption('40')
  await page.getByRole('button',{name:'Salvar',exact:true}).click()
  await page.getByText('Salvo. Já está valendo.',{exact:true}).waitFor()
  assert.equal(duracaoSalva,1.67)
  testarDuracao=false
  console.log('Duração no cadastro da agência: 00:05 salva 0.08h e 01:40 salva 1.67h, reabre corretamente')
  console.log('Catálogo da agência: filtro por cidade efetiva, busca, limpeza e frota sem filtro no computador e celular')
  montarSomenteTranslados=false
  console.log('Montagem da loja: translado ligado fora das cidades informa o motivo; seleção correta libera a loja sem passeio')

  await page.goto(`${base}/agencia/dashboard`)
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
  const visita=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'block'})
  await visita.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort())
  const loja=await visita.newPage()
  esperarPerfilPublico=new Promise(r=>{soltarPerfilPublico=r})
  await loja.goto(`${base}/loja/logo-demo/passeios`)
  const carregando=loja.locator('main[role="status"]').getByTestId('cnpj-da-loja')
  await carregando.waitFor({timeout:15000})
  assert.equal(await carregando.innerText(),'CNPJ: '+CNPJ_DEMO)
  soltarPerfilPublico();esperarPerfilPublico=null
  const logoPublico=loja.locator('.t2026-header img').first()
  await logoPublico.waitFor({timeout:15000})
  const visualLogo=await logoPublico.evaluate(async i=>{await i.decode();const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const g=c.getContext('2d');g.drawImage(i,0,0);const css=getComputedStyle(i);return {a:g.getImageData(0,0,1,1).data[3],fundo:css.backgroundColor,sombra:css.boxShadow,ajuste:css.objectFit}})
  assert.deepEqual(visualLogo,{a:0,fundo:'rgba(0, 0, 0, 0)',sombra:'none',ajuste:'contain'})
  await loja.locator('.t2026-header').getByText('Transfer Jericoacoara',{exact:true}).waitFor()
  assert.equal(await loja.locator('.turiva-tours-visual2026:visible').first().evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(230, 243, 255)')
  assert.ok(await loja.locator('.t2026-header').evaluate(e=>getComputedStyle(e).backgroundImage!=='none'))
  const footerTour=loja.getByTestId('cnpj-da-loja').filter({visible:true})
  await footerTour.waitFor()
  assert.equal(await footerTour.innerText(),'CNPJ: '+CNPJ_DEMO)
  await loja.goto(`${base}/loja/logo-demo/transfers`)
  const footerTransfer=loja.getByTestId('cnpj-da-loja').filter({visible:true})
  await footerTransfer.waitFor({timeout:15000})
  assert.equal(await footerTransfer.innerText(),'CNPJ: '+CNPJ_DEMO)
  const terrestre=loja.locator('section[data-modal="terrestre"]:visible'),aereo=loja.locator('section[data-modal="aereo"]:visible')
  await terrestre.waitFor();await aereo.waitFor()
  assert.match(await terrestre.innerText(),/R\$ 250/);assert.doesNotMatch(await terrestre.innerText(),/12\.500/)
  assert.match(await aereo.innerText(),/12\.500/);assert.doesNotMatch(await aereo.innerText(),/R\$ 250/)
  assert.match(await aereo.innerText(),/Aéreo|Air/i)
  assert.ok(await loja.evaluate(()=>JSON.parse(localStorage.getItem('loja_marca_logo-demo')).cnpj==='12.345.678/0001-95'))
  await loja.goto(`${base}/loja/cpf-demo/passeios`)
  await loja.locator('.t2026-header img').first().waitFor({timeout:15000})
  assert.equal(await loja.getByTestId('cnpj-da-loja').count(),0)
  await loja.goto(`${base}/transfers`)
  await terrestre.waitFor();await aereo.waitFor()
  const oficial=loja.getByTestId('cnpj-da-loja').filter({visible:true})
  await oficial.waitFor({timeout:15000})
  assert.equal(await oficial.innerText(),'CNPJ: 11.222.333/0001-81')
  await loja.reload()
  await loja.locator('#splash-cnpj').waitFor()
  assert.equal(await loja.locator('#splash-cnpj').innerText(),'CNPJ: 11.222.333/0001-81')
  const desktop=await browser.newContext({viewport:{width:1440,height:900},locale:'pt-BR',serviceWorkers:'block'})
  await desktop.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort())
  const telaGrande=await desktop.newPage()
  await telaGrande.goto(`${base}/transfers`)
  const td=telaGrande.locator('section[data-modal="terrestre"]:visible'),ad=telaGrande.locator('section[data-modal="aereo"]:visible')
  await td.waitFor();await ad.waitFor()
  const cnpjPc=telaGrande.getByTestId('cnpj-da-loja').filter({visible:true});await cnpjPc.waitFor();assert.equal(await cnpjPc.innerText(),'CNPJ: 11.222.333/0001-81')
  assert.match(await td.innerText(),/R\$ 250/);assert.doesNotMatch(await td.innerText(),/12\.500/)
  assert.match(await ad.innerText(),/12\.500/)
  await telaGrande.getByRole('textbox',{name:/Buscar origem ou destino|Search origin or destination/i}).fill('aéreo')
  await td.waitFor({state:'hidden'});await ad.waitFor()
  // A vitrine inteira deve reagir à quantidade real de seções com resultados:
  // a mesma regra nas lojas e no site, sem precisar de "Ver todas".
  async function conferirVitrine(pagina, url, modo, layout, grupos, mobile, cards){
    modoVitrine=modo
    await pagina.goto(base+url)
    const vis=pagina.locator('[data-layout]:visible')
    await vis.first().waitFor({timeout:15000})
    assert.equal(await vis.count(),grupos,url+' / '+modo)
    assert.deepEqual(await vis.evaluateAll(els=>els.map(el=>el.dataset.layout)),Array(grupos).fill(layout))
    if(cards)assert.ok(await vis.first().locator(':scope > *').count()>=cards)
    if(mobile && layout==='grade'){
      const pos=await vis.first().locator(':scope > *').evaluateAll(els=>els.slice(0,3).map(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width}}))
      assert.equal(pos.length,3)
      assert.ok(Math.abs(pos[0].y-pos[1].y)<2 && pos[1].x>pos[0].x && pos[2].y>pos[0].y,JSON.stringify(pos))
      assert.ok(Math.abs(pos[0].w-pos[1].w)<2)
      assert.equal(await vis.first().evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)
    }
  }
  for(const [pagina,mobile,prefixo] of [[loja,true,'/loja/logo-demo'],[telaGrande,false,'']]){
    // O seletor de destino é um modal real: simular a escolha já feita antes
    // de interagir com os filtros das vitrines evita clicar por trás dele.
    await pagina.addInitScript(()=>{
      localStorage.setItem('giro_region',JSON.stringify({id:'regiao-demo',name:'Jericoacoara',city:'Jericoacoara',state:'CE',latitude:-2.8,longitude:-40.5}))
      localStorage.setItem('giro_region_manual','1')
    })
    await conferirVitrine(pagina,prefixo+'/transfers','terra','grade',1,mobile,12)
    assert.equal(await pagina.getByRole('button',{name:/Ver todas|Ver menos|See all|See less/i}).filter({visible:true}).count(),0)
    await conferirVitrine(pagina,prefixo+'/transfers','aereo','grade',1,mobile,3)
    await conferirVitrine(pagina,prefixo+'/transfers','multi','carrossel',2,mobile)
    await conferirVitrine(pagina,prefixo+'/passeios','terra','grade',1,mobile,3)
    await conferirVitrine(pagina,prefixo+'/passeios','aereo','grade',1,mobile,3)
    await conferirVitrine(pagina,prefixo+'/passeios','multi','carrossel',2,mobile)
    await conferirVitrine(pagina,prefixo+'/aluguel','terra','grade',1,mobile,3)
    await conferirVitrine(pagina,prefixo+'/aluguel','multi','carrossel',2,mobile)
    // Filtrar aluguel por tipo volta para grade e clicar Todos restaura dois trilhos.
    await pagina.locator('[data-tipo-aluguel="carro"]:visible').click()
    await pagina.locator('[data-layout="grade"]:visible').waitFor()
    await pagina.locator('[data-tipo-aluguel="todos"]:visible').click()
    assert.equal(await pagina.locator('[data-layout="carrossel"]:visible').count(),2)
  }
  modoVitrine=null
  console.log('Vitrines adaptativas: categoria terrestre/aérea única, passeios comuns/exclusivos, aluguel; grade responsiva e carrosséis por categoria no site e loja')
  await desktop.close()
  await loja.goto(`${base}/loja/cpf-demo/passeios`)
  await loja.locator('.t2026-header img').first().waitFor({timeout:15000})
  assert.equal(await loja.getByTestId('cnpj-da-loja').count(),0)
  assert.equal(await loja.locator('#splash-cnpj:visible').count(),0)
  await visita.close()
  console.log('Translados: aéreo não exclusivo e terrestre com trecho igual em seções distintas, busca e mobile/desktop')
  console.log('CNPJ empresarial visível no carregamento e no final das vitrines de passeio/translado')
  console.log('Marca personalizada: tag e fundo salvos, recarregados e exibidos na loja pública')
  console.log('Loja pública: PNG enviado mantém alfa sobre o cabeçalho verde, sem fundo nem moldura')


}finally{await browser.close();await new Promise(r=>server.close(r))}

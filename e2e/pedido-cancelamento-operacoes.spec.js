import {test,expect} from '@playwright/test';
const id='10000000-0000-4000-8000-000000000001',userId='10000000-0000-4000-8000-000000000002';
for(const role of ['admin','operator'])test('tela Operações lê revisão exclusivamente para '+role,async({page})=>{
 const u={id:userId,user_type:role,full_name:'Pessoa de teste'};
 let leituras=0, gravacoes=0, encaminhamento;
 page.on('pageerror',e=>console.error('Erro de renderização:',e.stack));
 page.on('console',m=>{if(m.type()==='error')console.error(m.text());});
 await page.route(url=>url.hostname!=='127.0.0.1',r=>r.abort());
 await page.addInitScript(user=>{
   localStorage.setItem('giro_coop_token','sessao-ficticia');
   localStorage.setItem('giro_coop_user',JSON.stringify(user));
 },u);
 await page.route('**/api/**',async r=>{
  const path=new URL(r.request().url()).pathname;
  if(path.endsWith('/sinal-hml/pedido-cancelamento/encaminhar')){
    gravacoes++;expect(r.request().method()).toBe('POST');
    expect(r.request().postDataJSON()).toEqual({motivo:'conferir_pagamento'});
    encaminhamento={motivo:'conferir_pagamento',decididoEm:'2026-12-15T10:01:00Z'};
    return r.fulfill({json:{estado:'encaminhado',...encaminhamento,cancelamentoConfirmado:false,estornoConfirmado:false}});
  }
  if(path.endsWith('/sinal-hml/pedido-cancelamento')){
    leituras++;expect(r.request().method()).toBe('GET');expect(r.request().headers().authorization).toBe('Bearer sessao-ficticia');
    return r.fulfill({json:{estado:'em_revisao',solicitadoEm:'2026-12-15T10:00:00Z',encaminhamento}});
  }
  if(path.endsWith('/auth/me'))return r.fulfill({json:u});
  if(path.endsWith('/admin/operational'))return r.fulfill({json:{columns:{},cancelled:[]}});
  return r.fulfill({json:[]});
 });
 await page.goto('/dashboard?verCancelamentoHml='+id);
 try { await expect(page.getByRole('button',{name:'Hoje',exact:true})).toBeVisible(); }
 catch(e){ console.error('URL e texto renderizado:',page.url(),(await page.locator('body').innerText()).slice(0,600)); throw e; }
 const cartao=page.getByRole('region',{name:'Pedido de cancelamento'});
 if(role==='admin'){
  await expect(cartao.getByText('Em revisão',{exact:true})).toBeVisible();
  await expect(cartao.getByText(/ainda não foi confirmado/)).toBeVisible();
  const registrar=cartao.getByRole('button',{name:'Registrar encaminhamento'});
  await expect(registrar).toBeDisabled();
  await cartao.getByRole('combobox',{name:'Motivo da análise'}).selectOption('conferir_pagamento');
  await registrar.click();
  await expect(cartao.getByText('Encaminhado para análise')).toBeVisible();
  await expect(registrar).toHaveCount(0);
  expect(gravacoes).toBe(1);
  await page.reload();
  await expect(cartao.getByText('Encaminhado para análise')).toBeVisible();
  await expect(cartao.getByText('Conferir o pagamento',{exact:true})).toBeVisible();
  expect(leituras).toBe(2);expect(gravacoes).toBe(1);
 }else{
  await expect(cartao).toHaveCount(0);expect(leituras).toBe(0);
 }
});

test('Operações móvel emite ordem persistida e bloqueia outro transfer na mesma agenda',async({page,browser})=>{
 if(process.env.TURIVA_ORDEM_UI_DESCARTAVEL!=='1')throw Error('Use o workflow de homologação.');
 const {execFile}=await import('node:child_process');
 const exec=(await import('node:util')).promisify(execFile);
 const sql=async(q)=>(await exec('psql',['-X','-qAt','-h','127.0.0.1','-p','55431','-U','ensaio',
  '-d','ensaio_cancelamento_descartavel','-v','ON_ERROR_STOP=1','-c',q],
  {env:{PATH:process.env.PATH,PGPASSWORD:'ensaio-sem-valor',PGCONNECT_TIMEOUT:'3',PGOPTIONS:'-c statement_timeout=4000'},timeout:7000})).stdout.trim();
 expect(await sql('select current_database()')).toBe('ensaio_cancelamento_descartavel');
 const ids=['30000000-0000-4000-8000-000000000008','30000000-0000-4000-8000-000000000009'];
 let posts=0, etapas=0, saldos=0;
 const {default:express}=await import('express');
 const {once}=await import('node:events');
 const {montarRotasCancelamentoSinalHml}=await import('../packages/api/src/services/rotasCancelamentoSinalHml.js');
 const app=express();
 const adminId='10000000-0000-4000-8000-000000000003';
 app.use(express.json());
 const authenticate=(req,res,next)=>{
   const token=req.get('authorization');
   if(!['Bearer sessao-ordem-ficticia','Bearer operador-ficticio'].includes(token))return res.sendStatus(401);
   req.user=token.endsWith('operador-ficticio')?{id:userId,is_active:true,user_type:'operator'}:{id:adminId,is_active:true,user_type:'admin'};
   next();
 };
 const db={async rpc(nome,p){
   if(!ids.includes(p.p_reserva)||p.p_ator!==adminId)throw Error('RPC fora da fixture');
   const args="'"+p.p_reserva+"','"+p.p_ator+"'";
   let call;
   if(nome==='registrar_saldo_presencial_sinal_hml'&&p.p_reserva===ids[0]&&[567,667].includes(p.p_valor)&&p.p_conferido===true){
    saldos++;call=nome+'('+args+','+p.p_valor+',true)';
   }else if(nome==='ler_ordem_sinal_hml')call=nome+'('+args+')';
   else if(nome==='gerar_ordem_sinal_hml'&&[1,2].includes(p.p_motorista)&&[1,2].includes(p.p_veiculo)){
    posts++;call=nome+'('+args+','+p.p_motorista+','+p.p_veiculo+')';
   }else if(nome==='registrar_execucao_sinal_hml'&&['embarque','conclusao'].includes(p.p_etapa)&&p.p_observado===true){
    etapas++;call=nome+'('+args+",'"+p.p_etapa+"',true)";
   }else throw Error('RPC fora da fixture');
   const saida=await sql('set role service_role; select public.'+call);
   return {data:JSON.parse(saida)};
 }};
 const routers=new Map();
 for(const id of ids){
   const router=express.Router();
   expect(montarRotasCancelamentoSinalHml(router,{authenticate,db,env:{NODE_ENV:'test',TURIVA_CANCELAMENTO_SINAL_HML:'1',TURIVA_CANCELAMENTO_SINAL_FIXTURE_ID:id,SUPABASE_URL:'http://127.0.0.1:54321'}})).toBe(true);
   routers.set(id,router);
 }
 app.use('/api/bookings',(req,res,next)=>{
  const router=routers.get(req.path.split('/')[1]);
  return router?router(req,res,next):res.sendStatus(404);
 });
 const server=app.listen(0,'127.0.0.1');
 await once(server,'listening');
 const root='http://127.0.0.1:'+server.address().port;
 const alvo='/api/bookings/'+ids[0]+'/sinal-hml/saldo-presencial';
 try {
  const corpo={valorCentavos:567,conferido:true};
  const enviar=(token,body=corpo)=>fetch(root+alvo,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:token}:{})},body:JSON.stringify(body)});
  expect((await enviar()).status).toBe(401);
  expect((await enviar('Bearer operador-ficticio')).status).toBe(404);
  expect((await enviar('Bearer sessao-ordem-ficticia',{...corpo,p_ator:adminId})).status).toBe(400);
  expect(saldos).toBe(0);
  const ordemUrl=alvo.replace('/saldo-presencial','/ordem');
  const ordemReq=(path,token,body)=>fetch(root+path,{method:body?'POST':'GET',
    headers:{'Content-Type':'application/json',Authorization:token},...(body?{body:JSON.stringify(body)}:{})});
  expect((await ordemReq(ordemUrl,'Bearer operador-ficticio',{motorista:1,veiculo:1})).status).toBe(404);
  expect((await ordemReq(ordemUrl,'Bearer sessao-ordem-ficticia',{motorista:1,veiculo:1,p_ator:adminId})).status).toBe(400);
  expect((await ordemReq(ordemUrl+'/execucao','Bearer sessao-ordem-ficticia',{etapa:'embarque',observado:false})).status).toBe(400);
  expect(posts).toBe(0);expect(etapas).toBe(0);
 const abrir=async(p,role,idx)=>{
  const user={id:role==='admin'?'10000000-0000-4000-8000-000000000003':userId,user_type:role,full_name:'Pessoa fictícia'};
  await p.addInitScript(u=>{
   localStorage.setItem('giro_coop_token','sessao-ordem-ficticia');
   localStorage.setItem('giro_coop_user',JSON.stringify(u));
  },user);
  await p.route(url=>url.hostname!=='127.0.0.1',r=>r.abort());
  await p.route('**/api/**',async r=>{
   const path=new URL(r.request().url()).pathname;
   if(path.endsWith('/auth/me'))return r.fulfill({json:user});
   if(path.endsWith('/admin/operational'))return r.fulfill({json:{columns:{},cancelled:[]}});
   if(path===alvo||ids.some(id=>path==='/api/bookings/'+id+'/sinal-hml/ordem'||path==='/api/bookings/'+id+'/sinal-hml/ordem/execucao')){
    const method=r.request().method();
    const resp=await fetch(root+path,{method,headers:{'Content-Type':'application/json',Authorization:r.request().headers().authorization??''},
      ...(method==='POST'?{body:r.request().postData()}: {})});
    return r.fulfill({status:resp.status,json:await resp.json()});
   }
   return r.fulfill({json:[]});
  });
  await p.goto('http://127.0.0.1:5174/dashboard?verOrdemHml='+ids[idx]);
  await expect(p.getByRole('button',{name:'Hoje',exact:true})).toBeVisible();
 };
 await abrir(page,'admin',0);
 const cartao=page.getByRole('region',{name:'Ordem de serviço de teste'});
 await cartao.getByRole('button',{name:'Emitir ordem de teste'}).click();
 await expect(cartao.getByText('Ordem de teste emitida')).toBeVisible();
 await expect(cartao.getByText(/Sinal pago à Turiva: R\$\s*1,00/)).toBeVisible();
 await expect(cartao.getByText(/Saldo a pagar ao motorista: R\$\s*5,67/)).toBeVisible();
 await page.reload();
 await expect(cartao.getByText('Ordem de teste emitida')).toBeVisible();
 expect(posts).toBe(1);
 const embarque=cartao.getByRole('button',{name:'Registrar embarque de teste'});
 await expect(embarque).toBeDisabled();
 await cartao.getByRole('checkbox',{name:'Conferi que o cliente embarcou'}).check();
 await embarque.click();
 await expect(cartao.getByText('Em andamento (teste)')).toBeVisible();
 await page.reload();
 await expect(cartao.getByText('Em andamento (teste)')).toBeVisible();
 const concluir=cartao.getByRole('button',{name:'Registrar conclusão de teste'});
 await expect(concluir).toBeDisabled();
 await cartao.getByRole('checkbox',{name:'Conferi que o serviço terminou'}).check();
 await concluir.click();
 await expect(cartao.getByText('Transfer concluído (teste)')).toBeVisible();
 await expect(cartao.getByText(/não confirma o pagamento presencial/)).toBeVisible();
 await page.reload();
 await expect(cartao.getByText('Transfer concluído (teste)')).toBeVisible();
 expect(etapas).toBe(2);
 await expect(cartao.getByText('Saldo presencial ainda não confirmado')).toBeVisible();
 const registrarSaldo=cartao.getByRole('button',{name:'Registrar saldo presencial de teste'});
 await expect(registrarSaldo).toBeDisabled();
 await cartao.getByRole('checkbox',{name:'Conferi o recebimento do saldo pelo motorista'}).check();
 await registrarSaldo.click();
 await expect(cartao.getByText('Saldo presencial registrado (teste)')).toBeVisible();
 await expect(cartao.getByText(/Saldo recebido pelo motorista: R\$\s*5,67/)).toBeVisible();
 await expect(cartao.getByText(/Saldo a pagar ao motorista/)).toHaveCount(0);
 await page.reload();
 await expect(cartao.getByText('Saldo presencial registrado (teste)')).toBeVisible();
 await expect(cartao.getByText(/Saldo recebido pelo motorista: R\$\s*5,67/)).toBeVisible();
 await expect(cartao.getByText(/Saldo a pagar ao motorista/)).toHaveCount(0);
 expect(saldos).toBe(1);
 const conflito=await enviar('Bearer sessao-ordem-ficticia',{valorCentavos:667,conferido:true});
 expect(conflito.status).toBe(409);
 expect(await conflito.json()).toEqual({estado:'valor_ou_ordem_invalido'});
 const repetir=await enviar('Bearer sessao-ordem-ficticia');
 expect(repetir.status).toBe(200);
 expect((await repetir.json()).valorCentavos).toBe(567);
 expect(await sql("select count(*) from ensaio_despacho.recebimentos_presenciais s join ensaio_despacho.ordens o on o.id=s.ordem where o.reserva='"+ids[0]+"'")).toBe('1');
 const outro=await browser.newPage(), operador=await browser.newPage();
 try {
  await abrir(outro,'admin',1);
  const segundo=outro.getByRole('region',{name:'Ordem de serviço de teste'});
  await segundo.getByRole('button',{name:'Emitir ordem de teste'}).click();
  await expect(segundo.getByRole('alert')).toContainText('indisponível nesse horário');
  await abrir(operador,'operator',1);
  await expect(operador.getByRole('region',{name:'Ordem de serviço de teste'})).toHaveCount(0);
 }finally{await outro.close();await operador.close()}
 expect(await sql("select count(*) from ensaio_despacho.ordens where reserva::text in ('"+ids.join("','")+"')")).toBe('1');
 expect(posts).toBe(2);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r))}
});

test('botão Admin revalida o sinal e emite ordem com agenda real de teste',async({page})=>{
 if(process.env.TURIVA_ORDEM_UI_DESCARTAVEL!=='1')throw Error('Use homologação descartável.');
 const [{default:express},{once},{execFile},{promisify},{montarRotasCancelamentoSinalHml},{criarConciliadorSinalComercial}]=await Promise.all([
  import('express'),import('node:events'),import('node:child_process'),import('node:util'),
  import('../packages/api/src/services/rotasCancelamentoSinalHml.js'),import('../packages/api/src/services/conciliacaoSinalComercial.js')
 ]);
 const sql=async query=>(await promisify(execFile)('psql',['-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','55431','-U','ensaio',
   '-d','ensaio_previa_comercial_descartavel','-c',query],{env:{PATH:process.env.PATH,PGPASSWORD:'ensaio-sem-valor'},timeout:7000})).stdout.trim();
 expect(await sql('select current_database()')).toBe('ensaio_previa_comercial_descartavel');
 await sql("delete from turiva_sinal_comercial.ordem_ensaio; update public.transfer_fleet_allocations set hold_expires_at=now()+interval '10 minutes'");
 const reserva='00000000-0000-4000-8000-000000000001',admin='00000000-0000-4000-8000-000000000002',pagamento='123457';
 const user={id:admin,user_type:'admin',is_active:true,full_name:'Admin fictício'};
 const rotas={
  ler_tentativa_sinal_comercial:['p_pagamento'],
  registrar_prova_sinal_comercial:['p_pagamento','p_recebedor','p_referencia','p_live_mode','p_metodo','p_valor','p_aprovado'],
  ler_ordem_sinal_agenda_hml:['p_reserva','p_admin'],
  emitir_ordem_sinal_agenda_hml:['p_reserva','p_admin','p_pagamento']
 };
 let emissoes=0, consultas=0, status='pending';
 const db={rpc:async(nome,p)=>{
  if(!Object.hasOwn(rotas,nome))throw Error('RPC fora do ensaio');
  if(nome==='emitir_ordem_sinal_agenda_hml')emissoes++;
  const args=rotas[nome].map(k=>"'"+String(p[k]).replaceAll("'","''")+"'");
  return {data:JSON.parse(await sql('set role service_role; select public.'+nome+'('+args.join(',')+')'))};
 }};
 const tentativa=(await db.rpc('ler_tentativa_sinal_comercial',{p_pagamento:pagamento})).data;
 const conciliacao=criarConciliadorSinalComercial({supabase:db,accessToken:'local-ficticio',liveMode:true,
  fetchImpl:async(url,opts)=>{
   expect(url).toBe('https://api.mercadopago.com/v1/payments/'+pagamento);
   expect(opts.method).toBe('GET');consultas++;
   return {ok:true,json:async()=>({id:123457,live_mode:true,collector_id:712,external_reference:tentativa.referencia,currency_id:'BRL',
      transaction_amount:1,transaction_amount_refunded:0,refunds:[],payment_type_id:'bank_transfer',payment_method_id:'pix',status,
      date_approved:new Date(Date.parse(tentativa.criado_em)+60000).toISOString()})};
 }});
 const app=express();
 app.use(express.json());
 const autenticar=(req,res,next)=>{
   const t=req.get('authorization');
   if(!['Bearer sessao-agenda','Bearer sessao-operador'].includes(t))return res.sendStatus(401);
   req.user=t==='Bearer sessao-agenda'?user:{...user,user_type:'operator'};
   next();
 };
 const router=express.Router();
 expect(montarRotasCancelamentoSinalHml(router,{db,authenticate:autenticar,conciliarOrdemAgenda:conciliacao,
  env:{NODE_ENV:'test',TURIVA_CANCELAMENTO_SINAL_HML:'1',TURIVA_CANCELAMENTO_SINAL_FIXTURE_ID:reserva,
     TURIVA_ORDEM_SINAL_AGENDA_HML:'1',TURIVA_ORDEM_AGENDA_PAGAMENTO_HML:pagamento,SUPABASE_URL:'http://127.0.0.1:54321'}})).toBe(true);
 app.use('/api/bookings',router);
 const server=app.listen(0,'127.0.0.1');
 await once(server,'listening');
 const root='http://127.0.0.1:'+server.address().port;
 const path='/api/bookings/'+reserva+'/sinal-hml/ordem-agenda';
 try {
  const post=(token,body)=>fetch(root+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  expect((await post('sessao-operador',{})).status).toBe(404);
  expect((await post('sessao-agenda',{pagamento:'555'})).status).toBe(400);
  expect(consultas).toBe(0);
  await page.addInitScript(u=>{
    localStorage.setItem('giro_coop_token','sessao-agenda');
    localStorage.setItem('giro_coop_user',JSON.stringify(u));
  },user);
  await page.route(url=>url.hostname!=='127.0.0.1',r=>r.abort());
  await page.route('**/api/**',async r=>{
    const p=new URL(r.request().url()).pathname;
    if(p.endsWith('/auth/me'))return r.fulfill({json:user});
    if(p.endsWith('/admin/operational'))return r.fulfill({json:{columns:{},cancelled:[]}});
    if(p===path){
      const method=r.request().method();
      const response=await fetch(root+p,{method,headers:{Authorization:r.request().headers().authorization,'Content-Type':'application/json'},
       ...(method==='POST'?{body:r.request().postData()}: {})});
      return r.fulfill({status:response.status,json:await response.json()});
    }
    return r.fulfill({json:[]});
  });
  await page.goto('/dashboard?verOrdemHml='+reserva+'&fluxoOrdem=agenda');
  const painel=page.getByRole('region',{name:'Ordem de serviço de teste'});
  const emitir=painel.getByRole('button',{name:'Emitir ordem de teste'});
  await emitir.click();
  await expect(painel.getByRole('alert')).toContainText('Sinal não confirmado');
  expect(emissoes).toBe(0);
  status='approved';
  await emitir.click();
  await expect(painel.getByText('Ordem de teste emitida')).toBeVisible();
  await expect(painel.getByText(/Sinal pago à Turiva: R\$\s*1,00/)).toBeVisible();
  await expect(painel.getByText(/Saldo a pagar ao motorista: R\$\s*5,67/)).toBeVisible();
  const numero=await painel.getByText(/^Nº /).innerText();
  await page.reload();
  await expect(painel.getByText(numero,{exact:true})).toBeVisible();
  await expect(emitir).toHaveCount(0);
  expect(emissoes).toBe(1);
  expect(await sql('select count(*) from turiva_sinal_comercial.ordem_ensaio')).toBe('1');
  expect(await sql('select count(*) from public.operational_assignments')).toBe('0');
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test('Operador inicia, registra saldo e conclui pelo painel com banco isolado',async({page})=>{
 if(process.env.TURIVA_ORDEM_UI_DESCARTAVEL!=='1')throw Error('Use o workflow de homologação.');
 const {execFile}=await import('node:child_process');
 const exec=(await import('node:util')).promisify(execFile);
 const sql=async(q)=>(await exec('psql',['-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','55431','-U','ensaio',
  '-d','ensaio_operador_saldo_descartavel','-c',q],{env:{...process.env,PGPASSWORD:'ensaio-sem-valor'}})).stdout.trim();
 const outro='10000000-0000-4000-8000-000000000003';
 const listar=async(ator)=>JSON.parse(await sql("select public.turiva_controle_sinal('"+ator+"','listar');"));
 // IDs fixos e valor validado: nenhuma entrada externa é interpolada no SQL do ensaio.
 const receber=async(ator)=>JSON.parse(await sql("select public.turiva_controle_sinal('"+ator+"','receber','"+id+"',567);"));
 const etapa=(estado)=>sql("update public.bookings set status_operational='"+estado+"' where id='"+id+"';");
 expect(await listar(outro)).toEqual([]);
 expect(await receber(outro)).toBe('negado');
 expect(await receber(userId)).toBe('bloqueado');
 await expect(etapa('in_progress')).rejects.toThrow(/sinal_sem_despacho/);
 await sql("insert into public.operational_assignments (booking_id,driver_name,driver_phone,real_vehicle_text) values ('"+id+"','Motorista fictício','contato fictício','Veículo fictício');");
 const u={id:userId,user_type:'operator',full_name:'Operador de teste'};
 let pedidos=0, inicios=0, conclusoes=0;
 const booking=async()=>JSON.parse(await sql("select row_to_json(b) from public.bookings b where id='"+id+"';"));
 await page.addInitScript(user=>{
  localStorage.setItem('giro_coop_token','sessao-ficticia');
  localStorage.setItem('giro_coop_user',JSON.stringify(user));
 },u);
 // As chamadas do navegador são atendidas pelo ensaio, sem provedores externos.
 await page.route(url=>url.hostname!=='127.0.0.1',r=>r.abort());
 await page.route('**/api/**',async r=>{
  const path=new URL(r.request().url()).pathname;
  if(path.endsWith('/auth/me'))return r.fulfill({json:u});
  if(path.endsWith('/admin/operational')){
   const b={...await booking(),service_type:'transfer',users:{full_name:'Cliente fictício'},
    operational_assignments:[{driver_name:'Motorista fictício',real_vehicle_text:'Veículo fictício'}]};
   return r.fulfill({json:{columns:{[b.status_operational]:[b]},cancelled:[]}});
  }
  if(path.endsWith('/'+id+'/start')){
   expect(r.request().method()).toBe('POST');
   expect(r.request().postDataJSON()).toEqual({});
   inicios++;
   await etapa('in_progress');
   return r.fulfill({json:{ok:true}});
  }
  if(path.endsWith('/'+id+'/complete')){
   expect(r.request().method()).toBe('POST');
   expect(r.request().postDataJSON()).toMatchObject({pin:'4826'});
   conclusoes++;
   try { await etapa('completed'); }
   catch(err) {
    if(!String(err.message).includes('sinal_sem_saldo'))throw err;
    return r.fulfill({status:409,json:{error:'Registre o saldo antes de concluir o ensaio.'}});
   }
   return r.fulfill({json:{ok:true}});
  }
  if(path.endsWith('/controle/sinais'))return r.fulfill({json:{lista:await listar(userId)}});
  if(path.endsWith('/'+id+'/controle-sinal')){
   expect(r.request().method()).toBe('POST');
   expect(r.request().postDataJSON()).toEqual({acao:'receber',centavos:567,conferido:true});
   pedidos++;
   const estado=await receber(userId);
   return r.fulfill({status:estado==='registrado'?200:409,json:{estado}});
  }
  return r.fulfill({json:[]});
 });
 await page.goto('/dashboard');
 const action=name=>page.getByRole('button',{name,exact:true}).filter({visible:true});
 await action('Iniciar').click();
 await action('Iniciar corrida').click();
 await expect(action('Concluir')).toBeVisible();
 expect((await booking()).status_operational).toBe('in_progress');
 expect(inicios).toBe(1);
 const confirmarConclusao=async()=>{
  await action('Concluir').click();
  await page.getByPlaceholder('0000',{exact:true}).fill('4826');
  await action('Confirmar e concluir').click();
 };
 await confirmarConclusao();
 await expect(page.getByText('Registre o saldo antes de concluir o ensaio.')).toBeVisible();
 expect((await booking()).status_operational).toBe('in_progress');
 await page.keyboard.press('Escape');
 // Navegar de novo também fecha o modal sem alterar os dados.
 await page.reload();
 await page.getByText(/Saldos presenciais · 1 pendentes/).click();
 await expect(page.getByRole('button',{name:/Aprovar cancelamento|Recusar cancelamento|Abrir revisão/})).toHaveCount(0);
 page.once('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'Confirmar saldo recebido'}).click();
 await expect(page.getByText(/Saldo .*Recebido em/)).toBeVisible();
 expect(pedidos).toBe(1);
 expect(await sql("select recebido_por::text||':'||valor from public.turiva_revisao_sinal where booking_id='"+id+"';")).toBe(userId+':567');
 expect(await receber(userId)).toBe('bloqueado');
 await confirmarConclusao();
 await expect(page.getByText(/Corrida concluída!/)).toBeVisible();
 expect(conclusoes).toBe(2);
 await page.reload();
 await page.getByText(/Saldos presenciais · 0 pendentes/).click();
 await expect(page.getByText(/Saldo .*Recebido em/)).toBeVisible();
 await expect(page.getByRole('button',{name:'Confirmar saldo recebido'})).toHaveCount(0);
 expect((await listar(userId))[0].concluido).toBe(true);
 expect(await sql('select count(*) from public.payments;')).toBe('0');
});

for(const direto of [true,false]) test('despacho '+(direto?'presencial sem repasse':'legado mantém repasse'),async({page})=>{
 const u={id:userId,user_type:'operator',full_name:'Operador fictício'};
 const booking={id,booking_code:'DESP-TESTE',service_type:'transfer',status_commercial:'paid',
  status_operational:'awaiting_dispatch',payment_status:'approved',total_amount:6.67,
  service_date:'2026-12-15',saldo_direto_executor:direto,users:{full_name:'Cliente fictício'}};
 let payload;
 await page.addInitScript(user=>{
  localStorage.setItem('giro_coop_token','sessao-ficticia');
  localStorage.setItem('giro_coop_user',JSON.stringify(user));
 },u);
 await page.route(url=>url.hostname!=='127.0.0.1',r=>r.abort());
 await page.route('**/api/**',async r=>{
  const path=new URL(r.request().url()).pathname;
  if(path.endsWith('/auth/me'))return r.fulfill({json:u});
  if(path.endsWith('/admin/operational'))return r.fulfill({json:{columns:{awaiting_dispatch:[booking]},cancelled:[]}});
  if(path.endsWith('/operational/'+id+'/assign')){
   payload=r.request().postDataJSON();
   return r.fulfill({json:{id,assignment_status:'assigned'}});
  }
  return r.fulfill({json:[]});
 });
 await page.goto('/dashboard');
 await page.getByRole('button',{name:'Despachar',exact:true}).filter({visible:true}).click();
 const confirmar=page.getByRole('button',{name:'Confirmar Despacho'});
 await expect(confirmar).toBeDisabled();
 await page.getByPlaceholder('Ex: GKR-1234',{exact:true}).fill('ABC-1234');
 await page.getByPlaceholder('Ex: João da Silva',{exact:true}).fill('Motorista fictício');
 await page.getByPlaceholder('(88) 99999-9999',{exact:true}).fill('00000000000');
 if(direto){
  await expect(page.getByText(/O cliente paga o saldo diretamente ao executador/)).toBeVisible();
  await expect(page.getByPlaceholder('chave para receber',{exact:true})).toHaveCount(0);
  await confirmar.click();
  await expect.poll(()=>payload).toMatchObject({driver_name:'Motorista fictício',driver_phone:'00000000000',real_vehicle_text:'ABC-1234'});
  expect(Object.keys(payload).some(k=>/^driver_(pix|document|payout)/.test(k))).toBe(false);
 }else{
  await expect(page.getByPlaceholder('chave para receber',{exact:true})).toBeVisible();
  await expect(confirmar).toBeDisabled();
  expect(payload).toBeUndefined();
 }
});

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
 const app=express(), router=express.Router();
 const adminId='10000000-0000-4000-8000-000000000003';
 app.use(express.json());
 const authenticate=(req,res,next)=>{
   const token=req.get('authorization');
   if(!['Bearer sessao-ordem-ficticia','Bearer operador-ficticio'].includes(token))return res.sendStatus(401);
   req.user=token.endsWith('operador-ficticio')?{id:userId,is_active:true,user_type:'operator'}:{id:adminId,is_active:true,user_type:'admin'};
   next();
 };
 const db={async rpc(nome,p){
   saldos++;
   if(nome!=='registrar_saldo_presencial_sinal_hml'||p.p_reserva!==ids[0]||p.p_ator!==adminId||
      ![567,667].includes(p.p_valor)||p.p_conferido!==true)throw Error('RPC fora da fixture');
   const saida=await sql("set role service_role; select public.registrar_saldo_presencial_sinal_hml('"+p.p_reserva+"','"+p.p_ator+"',"+p.p_valor+",true)");
   return {data:JSON.parse(saida)};
 }};
 expect(montarRotasCancelamentoSinalHml(router,{authenticate,db,env:{NODE_ENV:'test',TURIVA_CANCELAMENTO_SINAL_HML:'1',TURIVA_CANCELAMENTO_SINAL_FIXTURE_ID:ids[0],SUPABASE_URL:'http://127.0.0.1:54321'}})).toBe(true);
 app.use('/api/bookings',router);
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
   if(path===alvo){
    const resp=await fetch(root+path,{method:r.request().method(),headers:{'Content-Type':'application/json',Authorization:r.request().headers().authorization??''},body:r.request().postData()});
    return r.fulfill({status:resp.status,json:await resp.json()});
   }
   if(!path.startsWith('/api/ensaio-ordem-sinal/'))return r.fulfill({json:[]});
   const execucao=path.endsWith('/execucao');
   const id=path.split('/').at(execucao?-2:-1);
   if(!ids.includes(id)||role!=='admin'||r.request().headers().authorization!=='Bearer sessao-ordem-ficticia')return r.fulfill({status:404,json:{}});
   if(execucao){
    if(r.request().method()!=='POST')return r.fulfill({status:405,json:{}});
    const {etapa,observado}=r.request().postDataJSON();
    if(!['embarque','conclusao'].includes(etapa)||observado!==true)return r.fulfill({status:400,json:{}});
    etapas++;
    const agora=etapa==='embarque'?'2020-01-01 14:05Z':'2020-01-01 14:50Z';
    const o=JSON.parse(await sql("select ensaio_despacho.registrar_execucao('"+id+"','"+user.id+"','"+etapa+"',true,'"+agora+"')"));
    return r.fulfill({status:o.estado==='registrado'?200:409,json:o});
   }
   if(r.request().method()==='GET'){
    const row=await sql("select jsonb_build_object('estado','ordem_simulada','id',id,'sinalPagoCentavos',sinal_pago,'saldoPresencialCentavos',saldo_presencial,'mensagemEnviada',false,'saldoPresencialRegistrado',exists(select 1 from ensaio_despacho.recebimentos_presenciais s where s.ordem=o.id),'execucao',case when exists(select 1 from ensaio_despacho.execucao e where e.ordem=o.id and e.etapa='conclusao') then 'concluido' when exists(select 1 from ensaio_despacho.execucao e where e.ordem=o.id and e.etapa='embarque') then 'em_andamento' else 'aguarda_embarque' end) from ensaio_despacho.ordens o where reserva='"+id+"'");
    return r.fulfill({json:row?JSON.parse(row):{estado:'sem_ordem'}});
   }
   if(r.request().method()!=='POST')return r.fulfill({status:405,json:{}});
   posts++;
   const {motorista,veiculo}=r.request().postDataJSON();
   if(![1,2].includes(motorista)||![1,2].includes(veiculo))return r.fulfill({status:400,json:{}});
   const o=JSON.parse(await sql("select ensaio_despacho.gerar_ordem('"+id+"','"+user.id+"',"+motorista+","+veiculo+",'2020-01-01 10:00Z')"));
   return r.fulfill({status:o.estado==='ordem_simulada'?200:409,json:o});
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
 await page.reload();
 await expect(cartao.getByText('Saldo presencial registrado (teste)')).toBeVisible();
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

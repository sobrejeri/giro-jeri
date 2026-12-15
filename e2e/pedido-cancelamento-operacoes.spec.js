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
   if(!path.startsWith('/api/ensaio-ordem-sinal/'))return r.fulfill({json:[]});
   const execucao=path.endsWith('/execucao');
   const saldo=path.endsWith('/saldo-presencial');
   const id=path.split('/').at(execucao||saldo?-2:-1);
   if(!ids.includes(id)||role!=='admin'||r.request().headers().authorization!=='Bearer sessao-ordem-ficticia')return r.fulfill({status:404,json:{}});
   if(saldo){
    if(r.request().method()!=='POST')return r.fulfill({status:405,json:{}});
    const {valorCentavos,conferido}=r.request().postDataJSON();
    if(valorCentavos!==567||conferido!==true)return r.fulfill({status:400,json:{}});
    saldos++;
    const o=JSON.parse(await sql("select ensaio_despacho.registrar_presencial('"+id+"','"+user.id+"',567,true,'2030-01-01 14:55Z')"));
    return r.fulfill({status:o.estado==='confirmado_presencial'?200:409,json:o});
   }
   if(execucao){
    if(r.request().method()!=='POST')return r.fulfill({status:405,json:{}});
    const {etapa,observado}=r.request().postDataJSON();
    if(!['embarque','conclusao'].includes(etapa)||observado!==true)return r.fulfill({status:400,json:{}});
    etapas++;
    const agora=etapa==='embarque'?'2030-01-01 14:05Z':'2030-01-01 14:50Z';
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
   const o=JSON.parse(await sql("select ensaio_despacho.gerar_ordem('"+id+"','"+user.id+"',"+motorista+","+veiculo+",'2030-01-01 10:00Z')"));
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
});

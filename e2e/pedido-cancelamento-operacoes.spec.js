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

import {test,expect} from '@playwright/test';
const id='10000000-0000-4000-8000-000000000001',userId='10000000-0000-4000-8000-000000000002';
for(const role of ['admin','operator'])test('tela Operações lê revisão exclusivamente para '+role,async({page})=>{
 const u={id:userId,user_type:role,full_name:'Pessoa de teste'};
 let leituras=0;
 await page.addInitScript(user=>{
   localStorage.setItem('giro_coop_token','sessao-ficticia');
   localStorage.setItem('giro_coop_user',JSON.stringify(user));
 },u);
 await page.route('**/api/**',async r=>{
  const path=new URL(r.request().url()).pathname;
  if(path.endsWith('/sinal-hml/pedido-cancelamento')){
    leituras++;expect(r.request().method()).toBe('GET');expect(r.request().headers().authorization).toBe('Bearer sessao-ficticia');
    return r.fulfill({json:{estado:'em_revisao',solicitadoEm:'2026-12-15T10:00:00Z'}});
  }
  if(path.endsWith('/auth/me'))return r.fulfill({json:u});
  if(path.endsWith('/admin/operational'))return r.fulfill({json:{columns:{},cancelled:[]}});
  return r.fulfill({json:[]});
 });
 await page.goto('/dashboard?verCancelamentoHml='+id);
 await expect(page.getByText('Reservas',{exact:true}).filter({visible:true}).first()).toBeVisible();
 const cartao=page.getByRole('region',{name:'Pedido de cancelamento'});
 if(role==='admin'){
  await expect(cartao.getByText('Em revisão',{exact:true})).toBeVisible();
  await expect(cartao.getByText(/ainda não foi confirmado/)).toBeVisible();
  await expect(cartao.getByRole('button')).toHaveCount(0);
  expect(leituras).toBe(1);
 }else{
  await expect(cartao).toHaveCount(0);expect(leituras).toBe(0);
 }
});

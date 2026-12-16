import {test,expect} from '@playwright/test';
test('ida e volta entra no mesmo carrinho em dois trechos editáveis',async({page})=>{
 const ida={id:'ida',transfer_id:'rodoviario',origin_name:'Fortaleza',destination_name:'Jericoacoara',default_price:700};
 const volta={id:'volta',transfer_id:'rodoviario',origin_name:'Jericoacoara',destination_name:'Fortaleza',default_price:740};
 await page.addInitScript(()=>localStorage.setItem('giro_lang','pt'));
 page.on('pageerror',e=>console.log('Erro de tela: '+e.message));
 await page.route(url=>url.hostname!=='127.0.0.1',r=>r.abort());
 await page.route(url=>url.hostname==='127.0.0.1'&&url.pathname.startsWith('/api/'),r=>r.fulfill({json:new URL(r.request().url()).pathname==='/api/transfers/routes'?[ida,volta]:[]}));
 await page.goto('/transfers?rota=ida');
 const botao=page.getByRole('button',{name:'Ida e volta',exact:true});
 try{await expect(botao).toBeVisible()}catch(e){console.log('Tela: '+(await page.locator('body').innerText()).slice(0,1000));throw e;}
 await botao.click();
 await expect(botao).toHaveAttribute('aria-pressed','true');
 await page.getByRole('button',{name:'Adicionar ida e volta',exact:true}).click();
 await expect(page).toHaveURL(/\/carrinho$/);
 await expect(page.getByText('Ida',{exact:true})).toBeVisible();
 await expect(page.getByText('Volta',{exact:true})).toBeVisible();
 const itens=await page.evaluate(()=>JSON.parse(localStorage.getItem('turiva_cart_v1')));
 expect(itens.map(i=>[i.id,i.unit_price,i.round_trip_leg])).toEqual([['ida',700,'outbound'],['volta',740,'return']]);
 expect(itens.every(i=>i.dateIso===''&&i.time==='')).toBe(true);
});

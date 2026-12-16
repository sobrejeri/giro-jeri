import {test,expect} from '@playwright/test';

test('abre todos os passeios da região numa lista vertical, incluindo categorias próprias',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('giro_lang','pt'));
 page.on('pageerror', err=>console.log('ERRO PAGE: '+err.message));
 page.on('console', msg=>{if(msg.type()==='error')console.log('ERRO CONSOLE: '+msg.text().slice(0,500));});
 const categoria={id:'cat-1',name:'Vitrine de teste',is_exclusive:true};
 const tours=Array.from({length:7},(_,i)=>({
  id:'ensaio-'+i,name:'Passeio de teste '+i,duration_hours:3,base_price:100,
  tags:i===0?['Lagoas']:[],...(i===6?{categorias:[categoria]}:{})
 }));
 await page.route(url=>url.hostname!=='127.0.0.1',r=>r.abort());
 await page.route(url=>url.hostname==='127.0.0.1'&&url.pathname.startsWith('/api/'),async r=>{
  const path=new URL(r.request().url()).pathname;
  return r.fulfill({json:path==='/api/tours'?{tours}:[]});
 });
 await page.goto('/passeios?turivaPreview=1&variant=novo');
 const abrir=page.getByRole('button',{name:'Ver todos os passeios',exact:true});
 try { await expect(abrir).toBeVisible({timeout:10000}); } catch(e){console.log('PÁGINA: '+page.url()+' '+(await page.locator('body').innerText()).slice(0,1200));throw e;}
 await expect(abrir).toHaveAttribute('aria-expanded','false');
 await abrir.click();
 const catalogo=page.getByRole('region',{name:'Todos os passeios',exact:true});
 await expect(catalogo).toBeVisible();
 for(const tour of tours)await expect(catalogo.getByText(tour.name,{exact:true})).toHaveCount(1);
 await expect(catalogo.getByText('Passeio de teste 6',{exact:true})).toBeVisible();
 expect(await catalogo.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 await page.getByRole('button',{name:'Voltar aos destaques',exact:true}).click();
 await expect(catalogo).toHaveCount(0);
 await expect(abrir).toBeVisible();
});

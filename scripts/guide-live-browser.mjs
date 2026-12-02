import assert from 'node:assert/strict';
import {chromium,devices} from '@playwright/test';
const site='https://turivabrasil.com';
const browser=await chromium.launch();
try {
 for(const [name,device] of [['desktop',devices['Desktop Chrome']],['mobile',devices['Pixel 5']]]){
  const context=await browser.newContext({...device,locale:'pt-BR',serviceWorkers:'block'});
  try{
   const page=await context.newPage();
   page.setDefaultTimeout(30000);
   await page.goto(site+'/eventos/?aba=guia',{waitUntil:'domcontentloaded'});
   // First-time visitors must choose a real registered service region.
   const picker=page.locator('div.fixed.bottom-0').filter({has:page.locator('div[class*="max-h-[30vh]"]')});
   const region=picker.locator('div[class*="max-h-[30vh]"] button').first();
   await region.waitFor({state:'visible'});
   await region.click();
   await picker.waitFor({state:'hidden'});
   assert.ok(await page.evaluate(()=>localStorage.getItem('giro_region')));
   console.log('PASS: '+name+' first-visit region selection');
   const select=page.getByRole('combobox',{name:'Pesquisar em'});
   await select.locator('option[value="destino:arvore-da-preguica"]').waitFor({state:'attached'});
   await select.selectOption('destino:arvore-da-preguica');
   const itinerary=page.locator('#meu-roteiro');
   await itinerary.getByRole('combobox').selectOption('arvore-da-preguica');
   await itinerary.getByRole('button',{name:'Adicionar parada'}).click();
   const link=itinerary.getByRole('link',{name:'Árvore da Preguiça',exact:true});
   await link.waitFor();
   assert.equal(await link.getAttribute('href'),'https://conteudo.turivabrasil.com/destinos/arvore-da-preguica/');
   await page.reload({waitUntil:'domcontentloaded'});
   await itinerary.getByRole('link',{name:'Árvore da Preguiça',exact:true}).waitFor();
   await page.getByRole('combobox',{name:'Pesquisar em'}).selectOption('destino:arvore-da-preguica');
   await page.getByRole('textbox',{name:'Pergunta ou pesquisa turística'}).fill('Árvore da Preguiça');
   await page.getByRole('button',{name:'Buscar',exact:true}).click();
   await page.getByRole('heading',{name:'Árvore da Preguiça',exact:true}).first().waitFor();
   await page.getByRole('link',{name:'Novidades',exact:true}).click();
   await page.getByRole('link',{name:'Novidades',exact:true}).waitFor();
   assert.equal(await page.getByRole('link',{name:'Novidades',exact:true}).getAttribute('aria-current'),'page');
   console.log('PASS: '+name+' real public guide, dynamic destination, itinerary persistence, search and Novidades');
  }finally{await context.close();}
 }
}finally{await browser.close();}

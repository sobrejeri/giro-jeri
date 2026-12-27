import {test,expect} from '@playwright/test'
import {readFileSync} from 'node:fs'
const lists=JSON.parse(readFileSync('packages/api/src/services/taxaJeri/portal-lists.json'))
const orderId='10000000-0000-4000-8000-000000000004'
test.use({serviceWorkers:'block',launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}})
for(const width of [320,390,430]){
 test.describe('Taxa de Turismo '+width+'px',()=>{
  test.use({viewport:{width,height:844},isMobile:true,hasTouch:true})
  test('formulário, login existente simulado, guia, baixa e voucher',async({page,context})=>{
   let orders=[],posts=0
   const errors=[]
   page.on('pageerror',e=>errors.push(e.message))
   await context.route('https://**',r=>r.abort())
   await context.route(url=>['localhost','127.0.0.1'].includes(url.hostname)&&url.pathname.startsWith('/api/'),async r=>{
    const {pathname}=new URL(r.request().url()),method=r.request().method()
    const json=data=>r.fulfill({json:data})
    if(pathname==='/api/taxa-jeri/config')return json({mode:'homologacao',officialEmission:false,payments:false,prices:{base:4150},lists})
    if(pathname==='/api/taxa-jeri/me')return json({verified:true,phone:'•••• 0000'})
    if(pathname==='/api/taxa-jeri/pedidos'&&method==='GET')return json({orders})
    if(pathname==='/api/taxa-jeri/pedidos'&&method==='POST'){
     const data=r.request().postDataJSON()
     expect(++posts).toBe(1);expect(data.consent).toBe(true)
     expect(data.travelers[0].birth).toBe('1990-01-01')
     orders=[{id:orderId,snapshot:{arrival:data.arrival,departure:data.departure},jobs:[{id:orderId,name:data.travelers[0].name,stage:'generate',hasBoleto:false,hasVoucher:false}]}]
     return json({snapshot:data})
    }
    if(pathname.startsWith('/api/taxa-jeri/documentos/'))return json({file:{content:'JVBERi0xLjQKJUVPRg=='},mock:true})
    return json([])
   })
   await page.addInitScript(()=>{localStorage.setItem('giro_token','fixture-token');localStorage.setItem('giro_user',JSON.stringify({id:'10000000-0000-4000-8000-000000000001',user_type:'admin',full_name:'Teste',phone_verified:true}))})
   await page.goto('/taxa-turismo')
   const taxa=page.locator('.taxa-shell')
   await expect(taxa.getByRole('heading',{name:'Taxa de Turismo',exact:true})).toBeVisible()
   const taxTab=taxa.getByRole('link',{name:'Taxa de Turismo',exact:true})
   expect(await taxTab.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.querySelector('svg').getBoundingClientRect().width>=16)).toBe(true)
   await taxa.getByLabel('Nome da hospedagem').fill('HOTEL DEMO')
   await taxa.getByRole('button',{name:'Continuar',exact:true}).click()
   await taxa.getByLabel('Cidade',{exact:true}).selectOption({index:1})
   await taxa.getByLabel('Endereço',{exact:true}).fill('RUA FICTICIA')
   await taxa.getByLabel('Nome completo').fill('Pessoa Teste')
   await taxa.getByLabel('Nascimento').fill('01011990')
   await taxa.getByLabel('CPF',{exact:true}).fill('52998224725')
   await expect(taxa.getByLabel('CPF',{exact:true})).toHaveValue('529.982.247-25')
   await expect(taxa.getByLabel('Nascimento')).toHaveValue('01/01/1990')
   await taxa.getByRole('button',{name:'+ Adicionar viajante',exact:true}).click()
   await expect(taxa.locator('.taxa-counter')).toContainText('1 de 2')
   await taxa.getByRole('button',{name:'Remover viajante',exact:true}).last().click()
   await taxa.getByRole('button',{name:'Revisar solicitação'}).click()
   await taxa.getByLabel('Confirmo que usei dados fictícios').check()
   await expect(taxa.getByRole('heading',{name:'Revise antes de solicitar'})).toBeVisible()
   await taxa.getByRole('button',{name:'Solicitar demonstração'}).click()
   await expect(taxa.getByText('Aguardando guia',{exact:true})).toBeVisible()
   await expect(taxa.getByRole('button',{name:'Voucher de demonstração'})).toHaveCount(0)
   Object.assign(orders[0].jobs[0],{stage:'payment',hasBoleto:true})
   await taxa.getByRole('button',{name:'Atualizar',exact:true}).click()
   await expect(taxa.getByRole('button',{name:'Guia de demonstração'})).toBeVisible()
   await expect(taxa.getByRole('button',{name:'Voucher de demonstração'})).toHaveCount(0)
   Object.assign(orders[0].jobs[0],{stage:'done',hasVoucher:true})
   await taxa.getByRole('button',{name:'Atualizar',exact:true}).click()
   await expect(taxa.getByRole('button',{name:'Voucher de demonstração'})).toBeVisible()
   const download=page.waitForEvent('download')
   await taxa.getByRole('button',{name:'Voucher de demonstração'}).click()
   expect((await download).suggestedFilename()).toContain('DEMONSTRACAO.pdf')
   expect(await taxa.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
   expect(errors).toEqual([])
  })
 })
}

for(const [lang,title,arrival,privacy] of [['en','Tourism Tax','Arrival','Privacy policy'],['es','Tasa Turística','Llegada','Política de privacidad']]){
 test('traduz formulário e aviso de privacidade '+lang,async({page,context})=>{
  await page.addInitScript(l=>{localStorage.setItem('giro_lang',l);localStorage.setItem('giro_token','fixture-token');localStorage.setItem('giro_user',JSON.stringify({id:'10000000-0000-4000-8000-000000000001',user_type:'admin'}))},lang)
  await context.route('https://**',r=>r.abort())
  await context.route(url=>['localhost','127.0.0.1'].includes(url.hostname)&&url.pathname.startsWith('/api/'),r=>r.fulfill({json:r.request().url().endsWith('/taxa-jeri/config')?{mode:'homologacao',prices:{base:4150},lists}:[]}))
  await page.goto('/taxa-turismo')
  const taxa=page.locator('.taxa-shell')
  await expect(taxa.getByRole('heading',{name:title,exact:true})).toBeVisible()
  await expect(taxa.getByLabel(arrival,{exact:true})).toBeVisible()
  await expect(taxa.getByRole('link',{name:privacy})).toBeVisible()
  expect(await taxa.getByRole('link',{name:title,exact:true}).evaluate(el=>el.scrollWidth<=el.clientWidth&&el.querySelector('svg').getBoundingClientRect().width>=16)).toBe(true)
 })
}

for(const role of [null,'tourist','operator']){
 test('bloqueia acesso direto à Taxa para '+(role||'visitante'),async({page,context})=>{
  await page.addInitScript(role=>{if(role){localStorage.setItem('giro_token','fixture-token');localStorage.setItem('giro_user',JSON.stringify({id:'10000000-0000-4000-8000-000000000001',user_type:role}))}},role)
  let calls=0
  await context.route('https://**',r=>r.abort())
  await context.route(url=>['localhost','127.0.0.1'].includes(url.hostname)&&url.pathname.startsWith('/api/'),r=>{if(r.request().url().includes('/api/taxa-jeri/'))calls++;return r.fulfill({json:[]})})
  await page.goto('/taxa-turismo')
  await expect(page).toHaveURL(/\/passeios/)
  await expect(page.locator('.taxa-shell')).toHaveCount(0)
  expect(calls).toBe(0)
 })
}

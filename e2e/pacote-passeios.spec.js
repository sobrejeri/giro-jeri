import { expect, test } from '@playwright/test'

test('o aéreo só entra ao escolher e ganha agenda própria', async ({ page }) => {
 const voo = {id:'voo', name:'Voo de teste', categories:{slug:'voos-panoramicos'}, is_private_enabled:false, is_shared_enabled:true, shared_price_per_person:130}
 const origem = {id:'leste', name:'Leste', kind:'tour', people:2, dateIso:'2030-01-05', time:'14:00', origin_text:'Jericoacoara', vehicles:[]}
 await page.addInitScript(item => {localStorage.setItem('giro_lang','pt'); localStorage.setItem('turiva_cart_v1',JSON.stringify([item]))}, origem)
 await page.route(url => url.hostname !== '127.0.0.1', r => r.abort())
 await page.route(url => url.hostname === '127.0.0.1' && url.pathname.startsWith('/api/'), r => {
   const path = new URL(r.request().url()).pathname
   return r.fulfill({json:path==='/api/tours'?[voo]:path==='/api/tours/voo'?voo:[]})
 })
 const carrinho = () => page.evaluate(()=>JSON.parse(localStorage.getItem('turiva_cart_v1')).map(({id,dateIso,time})=>[id,dateIso,time]))
 await page.goto('/carrinho')
 await expect(page.getByRole('button',{name:'Adicionar outro passeio',exact:true})).toBeVisible()
 const aereo = page.getByRole('button',{name:'Adicionar passeio aéreo',exact:true})
 await expect(aereo).toBeVisible()
 expect(await carrinho()).toEqual([['leste','2030-01-05','14:00']])
 await aereo.click()
 await expect.poll(carrinho).toEqual([['leste','2030-01-05','14:00'],['voo','','']])
 await expect(page.getByRole('button',{name:'Fechar edição',exact:true})).toBeVisible()
 await expect(page.locator('body > :not(#root)').getByRole('button',{name:'Escolher data',exact:true})).toBeVisible()
})

test('aéreo sob cotação não entra no carrinho como preço fixo', async ({ page }) => {
 const voo = {id:'voo-cotacao', name:'Aéreo sob cotação', categories:{slug:'voos-panoramicos'}, quote_only:true}
 await page.addInitScript(() => {
   localStorage.setItem('giro_lang','pt')
   localStorage.setItem('turiva_cart_v1',JSON.stringify([{id:'leste', name:'Leste', kind:'tour', people:2, dateIso:'2030-01-05', time:'14:00', origin_text:'Jericoacoara', vehicles:[]}]))
 })
 await page.route(url => url.hostname !== '127.0.0.1', r => r.abort())
 await page.route(url => url.hostname === '127.0.0.1' && url.pathname.startsWith('/api/'), r => r.fulfill({
   json:new URL(r.request().url()).pathname==='/api/tours'?[voo]:[],
 }))
 await page.goto('/carrinho')
 await page.getByRole('button',{name:'Pedir cotação do passeio aéreo',exact:true}).click()
 await expect(page).toHaveURL(/\/passeio-personalizado\?passeio=voo-cotacao$/)
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('turiva_cart_v1')).map(i=>i.id))).toEqual(['leste'])
})

test('depois de enviar a cotação de passeio, explica que o operador responde pelo WhatsApp', async ({page})=>{
 const passeio={id:'passeio-ficticio',name:'Passeio fictício',quote_only:true,meeting_point_name:'Ponto de teste'}
 let enviados=0
 await page.clock.setFixedTime(new Date('2026-12-16T09:00:00.000Z'))
 await page.addInitScript(()=>{
  localStorage.setItem('giro_lang','pt')
  localStorage.setItem('giro_token','turista-ficticio')
  localStorage.setItem('giro_user',JSON.stringify({id:'turista-ficticio', user_type:'tourist'}))
  localStorage.setItem('giro_region',JSON.stringify({id:'regiao-ficticia',name:'Região de teste'}))
  localStorage.setItem('giro_region_manual','1')
 })
 await page.route(u=>u.hostname!=='127.0.0.1',r=>r.abort())
 await page.route(u=>u.hostname==='127.0.0.1'&&u.pathname.startsWith('/api/'),r=>{
  const p=new URL(r.request().url()).pathname
  if(p==='/api/tours/'+passeio.id)return r.fulfill({json:passeio})
  if(p==='/api/tour-quotes' && r.request().method()==='POST'){
   enviados++
   return r.fulfill({status:201,json:{id:'cotacao-ficticia'}})
  }
  return r.fulfill({json:[]})
 })
 await page.goto('/passeio-personalizado?passeio='+passeio.id)
 await page.getByPlaceholder('Descreva o veículo (ex.: buggy, 4x4)').fill('Buggy fictício')
 await page.getByRole('button',{name:'Pedir cotação do passeio'}).click()
 await expect(page.getByText(/^A Turiva te chama no WhatsApp/)).toBeVisible()
 await expect(page.getByRole('link',{name:/Falar com a Turiva agora/})).toBeVisible()
 await expect(page.getByRole('button',{name:'Ver minhas cotações'})).toBeVisible()
 expect(enviados).toBe(1)
})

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
 await expect(page.getByRole('button',{name:/Escolher data/i})).toBeVisible()
})

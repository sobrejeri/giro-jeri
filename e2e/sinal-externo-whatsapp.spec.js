import { expect, test } from '@playwright/test'
const id = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
const operador = 'http://127.0.0.1:5184'
const turista = 'http://127.0.0.1:5183'
const admin = { id:'admin-ficticio', full_name:'Admin teste', user_type:'admin' }
const row = {id,codigo:'COT-FICTICIA',total:20000,sinal:3000,saldo:17000}
test('Admin registra 15% e o cliente vê a baixa sem uma segunda cobrança', async ({page})=>{
 let estado='elegivel'
 const posts=[],gateway=[]
 await page.addInitScript(({admin,id})=>{
  if(location.port==='5184'){
   localStorage.setItem('giro_coop_token','admin-ficticio')
   localStorage.setItem('giro_coop_user',JSON.stringify(admin))
  }else{
   localStorage.setItem('giro_token','cliente-ficticio')
   history.replaceState({usr:{existing_booking_id:id,total_price:200,service_type:'transfer',service_name:'Translado fictício'},idx:0,key:'ensaio'},'')
  }
 },{admin,id})
 await page.route(u=>u.hostname!=='127.0.0.1', r=>r.abort())
 await page.route(u=>u.hostname==='127.0.0.1'&&u.pathname.startsWith('/api/'),async r=>{
  const {pathname}=new URL(r.request().url())
  if(pathname.endsWith('/controle/sinais-externos'))return r.fulfill({json:{lista:[{...row,estado,meio:estado==='elegivel'?null:'pix_externo'}]}})
  if(pathname.endsWith('/sinal-externo')){
   if(r.request().method()==='POST'){
    const body=r.request().postDataJSON();posts.push(body)
    estado=body.acao==='preparar'?'pendente':'confirmado'
   }
   return r.fulfill({json:{...row,estado,meio:'pix_externo'}})
  }
  if(pathname.includes('/payments/'))gateway.push(pathname)
  if(pathname.endsWith('/me'))return r.fulfill({json:{user:admin}})
  return r.fulfill({json:[]})
 })
 await page.goto(operador+'/dashboard')
 await page.getByText(/Sinais e cancelamentos/).click()
 await page.getByText('Sinal externo combinado no WhatsApp',{exact:true}).click()
 await expect(page.getByText('COT-FICTICIA',{exact:true})).toBeVisible()
 await page.getByLabel('Meio combinado no WhatsApp').selectOption('pix_externo')
 await page.getByRole('checkbox',{name:/Confirmei no WhatsApp/}).check()
 await page.getByRole('button',{name:'Preparar registro do sinal'}).click()
 await expect(page.getByText('Aguardando pagamento externo',{exact:true})).toBeVisible()
 await expect(page.getByRole('button',{name:'Confirmar recebimento do sinal'})).toBeDisabled()
 await page.getByLabel('Referência da transação ou aprovação').fill('E'+'A'.repeat(31))
 await page.getByRole('checkbox',{name:/Conferi no banco/}).check()
 await page.getByRole('button',{name:'Confirmar recebimento do sinal'}).click()
 await expect(page.getByRole('heading',{name:'COT-FICTICIA'})).toBeVisible()
 await expect(page.getByText('Sinal externo confirmado',{exact:true})).toBeVisible()
 expect(posts.map(p=>p.acao)).toEqual(['preparar','confirmar'])
 expect(posts[1].valor_centavos).toBe(3000)
 await page.goto(turista+'/checkout/pagamento')
 await expect(page.getByRole('heading',{name:'Sinal confirmado'})).toBeVisible()
 await expect(page.getByText(/Saldo de 85%/)).toContainText('170,00')
 await expect(page.getByRole('button',{name:'Acompanhar reserva'})).toBeVisible()
 expect(gateway).toEqual([])
})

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

test('Minhas reservas abre cotações aceitas e mostra o sinal sem abrir outra cobrança', async ({ page }) => {
 const normal='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb'
 const pendente={...row,estado:'pendente',meio:'pix_externo'}
 let estado=pendente
 let listarReserva=false
 const cotacoes=[{id:'cotacao-whatsapp',booking_id:id,origin_place_name:'Origem de teste',destination_place_name:'Destino de teste'},
   {id:'cotacao-normal',booking_id:normal,origin_place_name:'Outra origem',destination_place_name:'Outro destino'}]
   .map(q=>({...q,status:'accepted',quoted_price:200,service_date:'2099-01-15',service_time:'11:00',people_count:1}))
 const erros=[], cobrancas=[]
 page.on('pageerror', e=>erros.push(e.message))
 await page.addInitScript(()=>{
  localStorage.setItem('giro_token','cliente-ficticio')
  localStorage.setItem('giro_user',JSON.stringify({id:'cliente-ficticio',full_name:'Cliente teste',user_type:'tourist'}))
 })
 await page.route(u=>u.hostname!=='127.0.0.1',r=>r.abort())
 await page.route(u=>u.hostname==='127.0.0.1'&&u.pathname.startsWith('/api/'),r=>{
  const p=new URL(r.request().url()).pathname
  if(p==='/api/transfers/quotes') return r.fulfill({json:cotacoes})
  if(p==='/api/bookings' && listarReserva) return r.fulfill({json:[{id,booking_code:'TESTE-WA-01',booking_mode:'private',payment_model:'deposit',status_operational:'new',status_commercial:'awaiting_payment',total_amount:200,service_type:'transfer',service_date:'2099-01-15',service_time:'11:00',people_count:1}]})
  if(p==='/api/bookings/'+id+'/sinal-externo') return r.fulfill({json:estado})
  if(p==='/api/bookings/'+normal+'/sinal-externo') return r.fulfill({json:{estado:'indisponivel'}})
  if(p==='/api/bookings/'+id) return r.fulfill({json:{id,booking_code:row.codigo,booking_mode:'private',
   payment_model:'deposit',status_operational:estado.estado==='pendente'?'new':'awaiting_dispatch',
   status_commercial:estado.estado==='pendente'?'awaiting_payment':'paid',total_amount:200,service_type:'transfer',service_date:'2099-01-15',service_time:'11:00',people_count:1}})
  if(p.startsWith('/api/payments/')) cobrancas.push(p)
  return r.fulfill({json:[]})
 })
 await page.goto(turista+'/minhas-reservas')
 await expect(page.getByRole('link',{name:'Enviar comprovante'})).toBeVisible()
 await expect(page.getByRole('link',{name:'Enviar comprovante'})).toHaveAttribute('href',/wa\.me\//)
 await expect(page.getByRole('button',{name:/^Pagar/})).toHaveCount(1)
 listarReserva=true
 await page.goto(turista+'/minhas-reservas')
 await expect(page.getByText('TESTE-WA-01',{exact:true})).toBeVisible()
 await expect(page.getByText('Origem de teste → Destino de teste')).toHaveCount(0)
 const cta=page.getByRole('link',{name:'Enviar comprovante'})
 await expect(cta).toHaveCount(1)
 const box=await cta.boundingBox()
 expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width)
 await page.goto(turista+'/minhas-reservas/'+id)
 await expect(page.getByText('Sinal aguardando confirmação',{exact:true})).toBeVisible()
 estado={...pendente,estado:'confirmado'}
 await expect(page.getByText('Sinal confirmado',{exact:true})).toBeVisible({timeout:15000})
 expect(erros).toEqual([])
 expect(cobrancas).toEqual([])
})

test('baixa no painel pede valores e dados de todos os passageiros',async ({page})=>{
 let estado='pendente'
 const baixas=[]
 await page.addInitScript(admin=>{
  localStorage.setItem('giro_coop_token','admin-ficticio')
  localStorage.setItem('giro_coop_user',JSON.stringify(admin))
 },admin)
 await page.route(u=>u.hostname!=='127.0.0.1',r=>r.abort())
 await page.route(u=>u.hostname==='127.0.0.1'&&u.pathname.startsWith('/api/'),async r=>{
  const {pathname}=new URL(r.request().url())
  if(pathname.endsWith('/controle/sinais-externos')) return r.fulfill({json:{lista:[{...row,estado,meio:'pix_externo',exige_dados_ordem:true,quantidade_passageiros:2}]}})
  if(pathname.endsWith('/sinal-externo') && r.request().method()==='POST'){
   baixas.push(r.request().postDataJSON())
   estado='confirmado'
   return r.fulfill({json:{...row,estado}})
  }
  if(pathname.endsWith('/me')) return r.fulfill({json:{user:admin}})
  return r.fulfill({json:[]})
 })
 await page.goto(operador+'/dashboard')
 await page.getByText(/Sinais e cancelamentos/).click()
 await page.getByText('Sinal externo combinado no WhatsApp',{exact:true}).click()
 await page.getByLabel('Referência da transação ou aprovação').fill('E'+'A'.repeat(31))
 await page.getByRole('checkbox',{name:/Conferi no banco/}).check()
 const enviar=page.getByRole('button',{name:'Confirmar sinal e salvar dados da OS'})
 await expect(enviar).toBeDisabled()
 await page.getByLabel('Valor total cobrado').fill('200,00')
 await page.getByLabel('Sinal recebido').fill('30,00')
 await page.getByLabel('Nome completo (Responsável)').fill('Pessoa Responsável')
 await page.getByLabel('CPF (Responsável)').fill('529.982.247-25')
 await expect(enviar).toBeDisabled()
 await page.getByLabel('Nome completo (Passageiro 2)').fill('Outra Pessoa')
 await page.getByLabel('CPF (Passageiro 2)').fill('111.444.777-35')
 await enviar.click()
 await expect(page.getByText('Sinal externo confirmado',{exact:true})).toBeVisible()
 expect(baixas).toHaveLength(1)
 expect(baixas[0].dados_ordem.passageiros).toHaveLength(1)
 expect(baixas[0].valor_centavos).toBe(3000)
})

test('link e PDF da OS mostram os valores separados e documentos mascarados',async ({page})=>{
 await page.route(u=>u.hostname!=='127.0.0.1',r=>r.abort())
 const dados={
   booking:{id,booking_code:'OS-FICTICIA',service_type:'transfer',booking_mode:'private',service_date:'2099-01-15',people_count:2,total_amount:200,
    users:{full_name:'Conta Fictícia'}},
   assignment:{driver_name:'Motorista Fictício'},vehicles:[],pdf_no_servidor:true,
   operador:{name:'Cooperativa Exemplo',user_type:'operator',cnpj:'12.345.678/0001-95'},
   dados_ordem:{responsavel:{nome:'Pessoa Responsável',cpf:'***.***.***-25'},responsavel_viaja:true,
    passageiros:[{nome:'Outra Pessoa',cpf:'***.***.***-35'}],total_centavos:20000,sinal_centavos:3000,saldo_centavos:17000},
 }
 const {generateOrderPDF}=await import('../packages/operador/src/lib/orderPDF.js')
 const pdf=Buffer.from(generateOrderPDF({...dados.booking,dados_ordem:dados.dados_ordem},{driver_name:dados.assignment.driver_name},dados.operador).output('arraybuffer'))
 let downloads=0
 await page.route(u=>u.hostname==='127.0.0.1'&&u.pathname.startsWith('/api/'),r=>{
   if(new URL(r.request().url()).pathname.endsWith('/pdf')){
     downloads++
     return r.fulfill({contentType:'application/pdf',body:pdf})
   }
   return r.fulfill({json:dados})
 })
 await page.goto(operador+'/os/token-ficticio')
 await expect(page.getByText('Cooperativa Exemplo',{exact:true})).toBeVisible()
 await expect(page.getByText('CNPJ: 12.345.678/0001-95',{exact:true})).toBeVisible()
 await expect(page.getByText('Sinal confirmado',{exact:true})).toBeVisible()
 await expect(page.getByText('Saldo direto ao prestador',{exact:true})).toBeVisible()
 await expect(page.getByText('Outra Pessoa',{exact:true})).toBeVisible()
 await expect(page.getByText('***.***.***-35',{exact:true})).toBeVisible()
 await expect(page.getByText(/52998224725|11144477735/)).toHaveCount(0)
 const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Baixar PDF'}).click()])
 expect(download.suggestedFilename()).toBe('OS-OS-FICTICIA.pdf')
 expect(downloads).toBe(1)
 expect(pdf.toString('latin1')).toContain('12.345.678/0001-95')
 expect(pdf.toString('latin1')).not.toMatch(/Turiva|TURIVA/)
})

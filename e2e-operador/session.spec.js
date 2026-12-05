import { test, expect } from '@playwright/test'

test.use({ launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} })

const account = key => ({id:'operator-fixture-'+key,full_name:'Operador Teste '+key,user_type:'operator',operator_segment:'parking'})
const lotName = key => '[FICTÍCIO] Unidade '+key
const authFor = key => ({token:'fixture-'+key,refresh_token:'fixture-refresh-'+key,user:account(key)})

for (const separateTab of [false,true]) {
test('painel de estacionamento isola operadores na '+(separateTab?'troca em outra aba':'troca na mesma aba'),async ({page,context})=>{
  let releaseB
  const waitB=new Promise(resolve=>{releaseB=resolve})
  await page.addInitScript(auth=>{
    localStorage.setItem('giro_coop_user',JSON.stringify(auth.user))
    localStorage.setItem('giro_coop_token',auth.token)
    localStorage.setItem('giro_coop_refresh',auth.refresh_token)
  },authFor('A'))
  await context.route('**/*',async route=>{
    const request=route.request()
    const url=new URL(request.url())
    if (!['localhost','127.0.0.1'].includes(url.hostname)) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const key=request.headers().authorization==='Bearer fixture-B'?'B':'A'
    if(url.pathname==='/api/auth/login') return route.fulfill({json:authFor('B')})
    if(url.pathname==='/api/auth/me') return route.fulfill({json:{user:account(key)}})
    if(url.pathname==='/api/parking/partner/my-lots'){
      if(key==='B') await waitB
      return route.fulfill({json:{data:[{id:'lot-fixture-'+key,name:lotName(key),capacity:0,is_active:false,parking_tariffs:[]}]}})
    }
    return route.fulfill({json:{data:[]}})
  })
  try {
    await page.goto('/estacionamento/meu-local')
    await expect(page.getByRole('button',{name:'Identificação '+lotName('A')})).toBeVisible()
    const loginTab = separateTab ? await context.newPage() : page
    if (separateTab) await loginTab.goto('/login')
    else await page.getByRole('button',{name:'Sair',exact:true}).click()
    await expect(loginTab).toHaveURL(/\/login/)
    await loginTab.getByPlaceholder('CNPJ do operador ou seu CPF',{exact:true}).fill('00000000000')
    await loginTab.locator('input[type="password"]').fill('fixture-only-password')
    await loginTab.getByRole('button',{name:'Entrar',exact:true}).click()
    await expect(loginTab).not.toHaveURL(/\/login/)
    await expect(page).toHaveURL(/\/estacionamento\/meu-local$/)
    // No server response for B yet: A must not be presented as an interim value.
    await expect(page.getByRole('button',{name:'Identificação '+lotName('A')})).toHaveCount(0,{timeout:1500})
    releaseB()
    await expect(page.getByRole('button',{name:'Identificação '+lotName('B')})).toBeVisible()
    await expect(page.getByRole('button',{name:'Identificação '+lotName('A')})).toHaveCount(0)
  } finally { releaseB() }
})
}

import {defineConfig,devices} from '@playwright/test'
const env={VITE_API_URL:'',VITE_SUPABASE_URL:'http://127.0.0.1:54321',VITE_SUPABASE_ANON_KEY:'ficticia'}
export default defineConfig({
 testDir:'./e2e',testMatch:'sinal-externo-whatsapp.spec.js',workers:1,
 projects:[{name:'celular',use:devices['Pixel 5']},{name:'desktop',use:devices['Desktop Chrome']}],
 use:{locale:'pt-BR',timezoneId:'America/Fortaleza',serviceWorkers:'block'},
 webServer:[
  {command:'npm run dev -w packages/turista -- --host 127.0.0.1 --port 5183',url:'http://127.0.0.1:5183',env,reuseExistingServer:false},
  {command:'npm run dev -w packages/operador -- --host 127.0.0.1 --port 5184',url:'http://127.0.0.1:5184',env,reuseExistingServer:false},
 ]
})

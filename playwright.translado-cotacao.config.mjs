import {defineConfig,devices} from '@playwright/test'
export default defineConfig({
 testDir:'./e2e', testMatch:'translado-cotacao-definida.spec.js',workers:1,
 projects:[{name:'celular',use:devices['Pixel 5']},{name:'desktop',use:devices['Desktop Chrome']}],
 use:{locale:'pt-BR',timezoneId:'America/Fortaleza',serviceWorkers:'block',baseURL:'http://127.0.0.1:5173'},
 webServer:{command:'npm run dev -w packages/turista -- --host 127.0.0.1',url:'http://127.0.0.1:5173',
 env:{VITE_API_URL:'',VITE_SUPABASE_URL:'http://127.0.0.1:54321',VITE_SUPABASE_ANON_KEY:'chave-ficticia-local'},reuseExistingServer:false,timeout:30000}
})

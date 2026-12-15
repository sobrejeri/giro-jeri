import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
 testDir:'./e2e',testMatch:'pedido-cancelamento-operacoes.spec.js',workers:1,retries:0,
 use:{...devices['Pixel 5'],locale:'pt-BR',serviceWorkers:'block',baseURL:'http://127.0.0.1:5174'},
 webServer:{command:'npm run dev -w packages/operador -- --host 127.0.0.1',url:'http://127.0.0.1:5174',
 env:{VITE_TURIVA_CANCELAMENTO_SINAL_HML:'1',VITE_TURIVA_ORDEM_SINAL_HML:'1',VITE_API_URL:'',VITE_SUPABASE_URL:'http://127.0.0.1:54321',VITE_SUPABASE_ANON_KEY:'ficticia'},reuseExistingServer:false,timeout:30000}
});

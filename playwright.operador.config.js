import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e-operador',
  use: { baseURL:'http://localhost:5174', serviceWorkers:'block' },
  workers: 1,
  webServer: [
    {command:'npm run dev --workspace=packages/operador',url:'http://localhost:5174',reuseExistingServer:!process.env.CI},
    {command:'npm run dev --workspace=packages/turista',url:'http://localhost:5173',reuseExistingServer:!process.env.CI},
  ],
})

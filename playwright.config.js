import { defineConfig, devices } from '@playwright/test'
import { config } from 'dotenv'
config({ path: '.env.test' })

const ipv4Only = process.env.PLAYWRIGHT_LOOPBACK === '127.0.0.1'
const baseURL = ipv4Only ? 'http://127.0.0.1:5173' : 'http://localhost:5173'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: 1,
  workers: 1,
  reporter: 'html',
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    locale: 'pt-BR',
  },
  projects: [
    {
      name: 'mobile-chrome',
      use: { ...devices['Pixel 5'] },
    },
  ],
  webServer: [
    {
      command: ipv4Only ? 'npm run dev -w packages/turista -- --host 127.0.0.1' : 'npm run dev:turista',
      url: baseURL,
      reuseExistingServer: true,
      timeout: 30000,
    },
    ...(process.env.PLAYWRIGHT_TRANSFER_OPERATOR === 'true' ? [{
      command: 'npm run dev -w packages/operador -- --host 127.0.0.1',
      url: 'http://127.0.0.1:5174',
      reuseExistingServer: false,
      timeout: 30000,
    }] : []),
  ],
})

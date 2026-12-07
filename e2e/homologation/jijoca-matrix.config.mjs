import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:5175';
export default defineConfig({
  testDir: '.',
  testMatch: 'jijoca-matrix.spec.mjs',
  workers: 1,
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 5'] } },
  ],
  timeout: 45000,
  reporter: 'line',
  use: {
    baseURL,
    locale: 'pt-BR',
    actionTimeout: 7000,
    serviceWorkers: 'block',
    launchOptions: { executablePath: process.env.TEST_CHROMIUM || undefined },
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --strictPort',
    cwd: new URL('../../packages/admin/', import.meta.url).pathname,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 30000,
    env: {
      VITE_API_URL: baseURL,
      VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
      VITE_SUPABASE_ANON_KEY: 'local-browser-test-only',
    },
  },
});

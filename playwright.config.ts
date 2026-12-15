import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173';
const useExternalServer = Boolean(process.env.E2E_BASE_URL);

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  ...(useExternalServer
    ? {}
    : {
        webServer: {
          command: 'node ./node_modules/tsx/dist/cli.mjs src/adapters/local.ts',
          url: 'http://127.0.0.1:4173/api/health',
          reuseExistingServer: false,
          timeout: 60_000,
          env: {
            ...process.env,
            PORT: '4173',
            PGLITE_DATA_DIR: ':memory:',
            BETTER_AUTH_URL: 'http://127.0.0.1:4173',
            NODE_ENV: 'development',
          },
        },
      }),
});

import { defineConfig, devices } from '@playwright/test'

// The dev server's port: 3000 unless E2E_PORT says otherwise (when another app already uses 3000).
const BASE_URL = `http://localhost:${process.env.E2E_PORT ?? '3000'}`

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/admin-global-setup.ts',
  fullyParallel: true,
  expect: { timeout: 15_000 },
  use: { baseURL: BASE_URL, trace: 'on-first-retry' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npm run dev -- -p ${process.env.E2E_PORT ?? '3000'}`,
    url: BASE_URL,
    reuseExistingServer: true,
    timeout: 120_000,
    // AI menu import reads a canned menu in tests; no real provider is ever called (src/lib/ai/config.ts).
    env: { SERVDECK_FAKE_AI: '1' },
  },
})

import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/admin-global-setup.ts',
  fullyParallel: true,
  expect: { timeout: 15_000 },
  use: { baseURL: 'http://localhost:3000', trace: 'on-first-retry' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:3000',
    reuseExistingServer: true,
    timeout: 120_000,
    // AI menu import reads a canned menu in tests; no real provider is ever called (src/lib/ai/config.ts).
    env: { SERVDECK_FAKE_AI: '1' },
  },
})

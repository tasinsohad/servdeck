import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx'],
    environment: 'node',
    // Bangla is off by default in the app (src/lib/languages.ts). The suite runs with it on so the Bangla paths
    // stay tested; tests/unit/english-only.test.ts switches it off to test the default.
    env: { NEXT_PUBLIC_BANGLA: '1' },
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
})

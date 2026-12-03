import { defineConfig, devices } from '@playwright/test'

import { CONSOLE_ORIGIN, CONSOLE_PORT } from './tests/support/consolePort.ts'

// Tests run against the production build served by `vite preview`, so what is
// tested is what Firebase Hosting will serve.
export default defineConfig({
  testDir: './tests',
  // Runs only under playwright.hosting.config.ts (Firebase emulator).
  testIgnore: ['**/hosting.spec.ts', '**/e2e-staging-authoring.spec.ts'],
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: CONSOLE_ORIGIN,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npm run build && npm run preview -- --host 127.0.0.1 --port ${CONSOLE_PORT} --strictPort`,
    url: CONSOLE_ORIGIN,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})

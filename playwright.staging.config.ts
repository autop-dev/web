import { defineConfig, devices } from '@playwright/test'

import { loadStagingConfig } from './tests/support/stagingAuthoring.ts'

const loaded = loadStagingConfig()
const configuredOverall = loaded.config?.overallMs ?? 3_000_000

export default defineConfig({
  testDir: './tests',
  testMatch: 'e2e-staging-authoring.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: configuredOverall,
  expect: { timeout: 15_000 },
  use: {
    baseURL: loaded.config?.consoleOrigin,
    storageState: loaded.config?.storageState,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [{ name: 'staging-chromium', use: { ...devices['Desktop Chrome'] } }],
})

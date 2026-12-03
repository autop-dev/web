import { defineConfig, devices } from '@playwright/test'

// Pre-deploy smoke of what Firebase Hosting will serve: the production build
// (`npm run build:prod`, API https://api.autop.dev) behind the Hosting
// emulator, which applies firebase.json's rewrites and headers — the real CSP
// included. The API is stubbed at https://api.autop.dev by tests/support/mockApi.ts
// (allowed by connect-src, intercepted before the network). CI and local runs
// need the Firebase CLI (`firebase`). Nothing is
// deployed; the emulator serves dist/ on 127.0.0.1:5055.
process.env.E2E_API = 'https://api.autop.dev'
process.env.E2E_CONSOLE = 'http://127.0.0.1:5055'

export default defineConfig({
  testDir: './tests',
  testMatch: ['hosting.spec.ts', 'auth.spec.ts', 'security.spec.ts'],
  // The session-cookie test needs the console and API on one site, as
  // app.autop.dev and api.autop.dev are in production; 127.0.0.1 and
  // api.autop.dev are not, so the browser withholds the SameSite=Lax cookie.
  grepInvert: /carry the session cookie/,
  fullyParallel: true,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:5055', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run build:prod && firebase emulators:start --only hosting --project autopilot-88d34',
    url: 'http://127.0.0.1:5055',
    reuseExistingServer: false,
    timeout: 180_000,
  },
})

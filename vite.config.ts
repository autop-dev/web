import { resolve } from 'node:path'

import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// The Content-Security-Policy the console ships with (firebase.json holds the
// production copy with connect-src https://api.autop.dev; tests/csp.spec.ts
// keeps the two in step). `vite preview` serves the build under the same
// policy with connect-src set to this build's API, so the Playwright suite
// fails if anything needs an inline script, a third-party asset, or a
// request to another origin.
export function contentSecurityPolicy(apiUrl: string): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' https://avatars.githubusercontent.com",
    "font-src 'self'",
    `connect-src ${apiUrl}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const api = (env.VITE_API_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '')
  return {
    plugins: [react()],
    build: {
      // No inline assets: everything is a same-origin file the CSP admits.
      assetsInlineLimit: 0,
      sourcemap: false,
      rollupOptions: {
        input: {
          index: resolve(process.cwd(), 'index.html'),
          'ant-candidate': resolve(process.cwd(), 'src/design/antCandidate.tsx'),
        },
        output: { entryFileNames: (chunk) => chunk.name === 'ant-candidate' ? 'assets/ant-candidate.js' : 'assets/[name]-[hash].js' },
      },
    },
    preview: {
      headers: {
        'Content-Security-Policy': contentSecurityPolicy(api),
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
      },
    },
  }
})

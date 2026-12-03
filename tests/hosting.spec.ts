import { readdirSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { contentSecurityPolicy } from '../vite.config'
import { API, mockApi } from './support/mockApi'

// What Firebase Hosting serves for app.autop.dev (playwright.hosting.config.ts).
test.describe('Firebase Hosting (emulator) serving the production build', () => {
  test('the production build talks to https://api.autop.dev', () => {
    expect(API).toBe('https://api.autop.dev')
  })

  test('every page carries the production CSP and security headers', async ({ request }) => {
    for (const path of ['/', '/projects/p-alpha', '/signin']) {
      const r = await request.get(path)
      expect(r.status()).toBe(200)
      const h = r.headers()
      expect(h['content-security-policy']).toBe(contentSecurityPolicy('https://api.autop.dev'))
      expect(h['x-content-type-options']).toBe('nosniff')
      expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin')
      expect(h['cross-origin-opener-policy']).toBe('same-origin')
      expect(h['strict-transport-security']).toContain('max-age=31536000')
    }
  })

  test('HTML is revalidated on every load; hashed assets are immutable', async ({ request }) => {
    // Deep links are SPA rewrites to index.html: a cached copy after a deploy
    // would point at hashed assets that no longer exist.
    for (const path of ['/', '/index.html', '/jobs/j-1']) {
      expect((await request.get(path)).headers()['cache-control']).toBe('no-cache')
    }
    const js = readdirSync(join(import.meta.dirname, '..', 'dist', 'assets')).find((f) => f.endsWith('.js'))!
    const asset = await request.get(`/assets/${js}`)
    expect(asset.headers()['cache-control']).toBe('public, max-age=31536000, immutable')
  })

  test('favicon is a static SVG under Hosting rewrites', async ({ request }) => {
    // The catch-all rewrite must not answer for the icon. The query string
    // keeps any cached copy out of the answer.
    const r = await request.get(`/favicon.svg?fresh=${Date.now()}`)
    expect(r.status()).toBe(200)
    expect(r.headers()['content-type']).toContain('image/svg+xml')
    const body = await r.text()
    expect(body).toMatch(/<svg[\s>]/)
    expect(body).toContain('http://www.w3.org/2000/svg')
    expect(body).not.toMatch(/<!doctype html|<html/i)
  })

  test('a deep link renders the console under the CSP with no violation', async ({ page }) => {
    const violations: string[] = []
    page.on('console', (m) => {
      if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text())
    })
    const api = await mockApi(page)
    await page.goto('/orgs')
    await expect(page.getByRole('heading', { level: 1, name: 'Organisations' })).toBeVisible()
    expect(api.requests.some((r) => r.url.origin === 'https://api.autop.dev')).toBe(true)
    expect(violations).toEqual([])
  })
})

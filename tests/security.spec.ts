import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { contentSecurityPolicy } from '../vite.config'
import { CSRF, ENROLL_TOKEN, mockApi, WS } from './support/mockApi'
import { signOut } from './support/shell'

const root = join(import.meta.dirname, '..')

// Every TypeScript source file under src/, with its path relative to the repo.
function sourceFiles(): { path: string; text: string }[] {
  return readdirSync(join(root, 'src'), { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile() && /\.tsx?$/.test(d.name))
    .map((d) => {
      const path = join(d.parentPath, d.name)
      return { path: path.slice(root.length + 1), text: readFileSync(path, 'utf8') }
    })
}

test.describe('content security policy', () => {
  test('firebase.json ships the preview policy with connect-src limited to the API', () => {
    const config = JSON.parse(readFileSync(join(root, 'firebase.json'), 'utf8')) as {
      hosting: { headers: { source: string; headers: { key: string; value: string }[] }[] }
    }
    const all = config.hosting.headers.find((h) => h.source === '**')!
    const csp = all.headers.find((h) => h.key === 'Content-Security-Policy')!.value
    expect(csp).toBe(contentSecurityPolicy('https://api.autop.dev'))
    expect(csp).not.toContain('unsafe-inline')
    expect(csp).not.toContain('unsafe-eval')
  })

  test('the build has no inline script, no third-party asset and no Firebase SDK', () => {
    const html = readFileSync(join(root, 'dist', 'index.html'), 'utf8')
    for (const tag of html.match(/<script[^>]*>[\s\S]*?<\/script>/g) ?? []) {
      expect(tag).toMatch(/<script[^>]*src="\/assets\/[^"]+"[^>]*><\/script>/)
    }
    expect(html).not.toMatch(/https?:\/\/(?!api\.autop\.dev)[a-z]/i)
    const assets = readdirSync(join(root, 'dist', 'assets'))
    const bundle = assets.filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(root, 'dist', 'assets', f), 'utf8'))
    const code = bundle.join('\n')
    expect(code).not.toMatch(/firebase/i)
    // Our own source never renders HTML from data or evaluates strings
    // (React itself contains the prop name, so the source is what is checked).
    // Web storage is allowlisted separately, below.
    const source = sourceFiles()
      .map((f) => f.text)
      .join('\n')
    expect(source).not.toMatch(/dangerouslySetInnerHTML|innerHTML|eval\(/)
    // Customer-visible text says Autop; "autopilot" appears only in the D41
    // control-repository name `<project>-autopilot`.
    const mentions = code.match(/[Aa]utopilot[^"'`]{0,20}/g) ?? []
    expect(mentions.every((m) => m.startsWith('autopilot'))).toBe(true)
  })

  // Spec 024 US6: the sidebar preference is the console's only stored value.
  // One module touches web storage, through one key, and never sessionStorage;
  // after toggles, sign-in, runner enrollment and sign-out the browser holds
  // that true/false and nothing else (no session, CSRF, token or workspace).
  test('sidebar_storage_allowlist_keeps_credentials_out', async ({ page, context }) => {
    const touching = sourceFiles().filter((f) => /localStorage|sessionStorage|\bStorage\b|indexedDB|document\.cookie/.test(f.text))
    expect(touching.map((f) => f.path)).toEqual([join('src', 'lib', 'sidebarPreference.ts')])
    const helper = touching[0].text
    expect(helper).not.toMatch(/sessionStorage|indexedDB|document\.cookie|addEventListener/)
    expect(helper.match(/'autop\.[^']*'/g)).toEqual(["'autop.sidebar.collapsed.v1'"])
    expect(helper.match(/localStorage\.\w+/g)).toEqual(['localStorage.getItem', 'localStorage.setItem'])
    expect(helper).toContain("collapsed ? 'true' : 'false'")

    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.setViewportSize({ width: 1280, height: 900 })
    const mock = await mockApi(page)
    const stored = () => page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }))
    await page.goto('/')
    await expect(page.locator('main h1')).toBeVisible()
    // Signed in, nothing is stored until the tenant toggles.
    expect(await stored()).toEqual({ local: {}, session: {} })
    await page.getByRole('button', { name: 'Collapse menu' }).click()
    await page.getByRole('button', { name: 'Expand menu' }).click()
    await page.getByRole('button', { name: 'Collapse menu' }).click()
    expect(await stored()).toEqual({ local: { 'autop.sidebar.collapsed.v1': 'true' }, session: {} })

    await page.goto('/runners/new')
    await page.getByLabel('Name').fill('studio-2')
    await page.getByRole('checkbox', { name: 'claude' }).check()
    await page.getByRole('button', { name: 'Create runner' }).click()
    const panel = page.getByTestId('enrollment')
    await expect(panel).toContainText('This token is shown once')
    await panel.getByRole('button', { name: 'Show' }).click()
    await expect(panel.getByLabel('Enrollment token')).toHaveText(ENROLL_TOKEN)
    expect(await stored()).toEqual({ local: { 'autop.sidebar.collapsed.v1': 'true' }, session: {} })

    await signOut(page)
    await expect(page).toHaveURL(/\/signin\?signed_out=1$/)
    expect(mock.mutations().some((r) => r.url.pathname === '/api/v1/session/logout')).toBe(true)
    const after = await stored()
    expect(after).toEqual({ local: { 'autop.sidebar.collapsed.v1': 'true' }, session: {} })
    const dump = JSON.stringify(after)
    for (const secret of [CSRF, ENROLL_TOKEN, WS, 'atc_session', 'acme', 'studio-2']) expect(dump).not.toContain(secret)
  })

  test('pages load under the CSP without violations', async ({ page }) => {
    const violations: string[] = []
    page.on('console', (m) => {
      if (/Content Security Policy|Refused to/.test(m.text())) violations.push(m.text())
    })
    await mockApi(page)
    for (const path of ['/', '/orgs', '/projects/p-alpha', '/projects/p-alpha/board', '/runners', '/jobs/j-live']) {
      await page.goto(path)
      await expect(page.locator('main h1')).toBeVisible()
    }
    expect(violations).toEqual([])
  })
})

test.describe('layout', () => {
  const pages = [
    '/signin',
    '/',
    '/orgs',
    '/projects',
    '/projects/new',
    '/projects/p-alpha',
    '/projects/p-alpha/settings',
    '/projects/p-alpha/board',
    '/runners',
    '/runners/new', '/runners/r-mini/edit',
    '/jobs',
    '/jobs/j-live',
  ]
  for (const path of pages) {
    test(`no horizontal overflow at phone width: ${path}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await mockApi(page, { signedIn: path !== '/signin' })
      await page.goto(path)
      await expect(page.locator('main h1')).toBeVisible()
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      )
      expect(overflow).toBe(false)
    })
  }

  test('keyboard users can skip to content and see focus', async ({ page }) => {
    await mockApi(page)
    await page.goto('/')
    await expect(page.locator('main h1')).toBeVisible()
    await page.keyboard.press('Tab')
    const skip = page.getByRole('link', { name: 'Skip to content' })
    await expect(skip).toBeFocused()
    const outline = await skip.evaluate((el) => getComputedStyle(el).outlineStyle)
    expect(outline).not.toBe('none')
  })
})

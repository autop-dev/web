// Console design (control specs/006-console-design). Each test is named for
// the acceptance scenario it proves; the API is the stateful stub.

import { expect, type Locator, type Page, test } from '@playwright/test'

import {
  addJobContext,
  addAttentionMix,
  addLongLabels,
  addLongOutcomeJob,
  addMixedJobs,
  inGroups,
  addOverviewProblems,
  addLongProjectWork,
  addRunnerStates,
  API,
  CONSOLE,
  LONG_LOGIN,
  LONG_ESCALATION_TARGET,
  LONG_REPO,
  CONTEXT_PROJECT,
  CONTEXT_RUNNER,
  LONG_RUNNER,
  LONG_TARGET_REPO,
  LONG_WORD,
  type MockApi,
  mockApi,
  OVERVIEW_ESCALATIONS,
  targetText,
  UNSAFE_TARGET,
  WS,
} from './support/mockApi'
import { accountToggle, workspacePicker, signOut } from './support/shell'

// Approved landing-refinement tokens, as computed colors.
const CANVAS = 'rgb(245, 245, 239)'
const PANEL = 'rgb(255, 254, 250)'
const LINE = 'rgb(216, 221, 207)'
const SAGE = 'rgb(66, 99, 34)'
const MUTED = 'rgb(96, 105, 90)'
const AMBER = 'rgb(131, 85, 15)'
const AMBER_BG = 'rgb(251, 241, 220)'
// Spec 041: the brand accent is the favicon's gold, drawn on graphite.
const GOLD = 'rgb(235, 192, 119)'
const GRAPHITE = 'rgb(32, 36, 31)'

const SCHEMES = ['light', 'dark'] as const
const FONT_FILES = ['/fonts/geist-latin.woff2', '/fonts/jetbrains-mono-latin.woff2']
const NON_LATIN = 'Проект 日本語 مشروع'

const style = (page: Page, selector: string, property: string) =>
  page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property)

test.describe('US1 consistent readable console identity', () => {
  for (const colorScheme of SCHEMES) {
    test(`S1.1 identity-and-text-size (${colorScheme} preference)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme })

      const mock = await mockApi(page, { signedIn: false })
      await page.goto('/signin')
      await expect(page.locator('main h1')).toBeVisible()
      expect(await style(page, 'body', 'background-color')).toBe(CANVAS)
      expect(await style(page, 'section.panel', 'background-color')).toBe(PANEL)
      expect(await style(page, 'section.panel', 'border-top-style')).toBe('solid')
      expect(await style(page, 'section.panel', 'border-top-color')).toBe(LINE)
      expect(await style(page, '.btn--primary', 'background-color')).toBe('rgb(32, 36, 31)')
      expect(parseFloat(await style(page, 'body', 'font-size'))).toBeGreaterThanOrEqual(16)
      expect(parseFloat(await style(page, 'section.panel p', 'font-size'))).toBeGreaterThanOrEqual(16)

      mock.signedIn = true
      await page.goto('/')
      await expect(page.locator('main h1')).toHaveText('Overview')
      // Spec 024 US5: Overview shows problem panels only (no jobs table or totals).
      await expect(page.locator('.attention__group').first()).toBeVisible()
      expect(await style(page, 'body', 'background-color')).toBe(CANVAS)
      expect(await style(page, '.attention__group', 'background-color')).toBe(AMBER_BG)
      expect(await style(page, '.attention__group', 'border-top-style')).toBe('solid')
      expect(await style(page, '.attention__group', 'border-top-color')).toBe(LINE)
      expect(await style(page, '.panel__header a', 'color')).toBe(SAGE)
      expect(parseFloat(await style(page, 'body', 'font-size'))).toBeGreaterThanOrEqual(16)
      expect(parseFloat(await style(page, '.checklist li, .plain li', 'font-size'))).toBeGreaterThanOrEqual(16)
    })
  }

  for (const fonts of ['loaded', 'blocked'] as const) {
    test(`S1.2 local-font-fallback (fonts ${fonts})`, async ({ page }) => {
      const requested: { url: string; type: string }[] = []
      page.on('request', (r) => requested.push({ url: r.url(), type: r.resourceType() }))
      if (fonts === 'blocked') await page.route('**/fonts/**', (route) => route.abort())

      const mock = await mockApi(page)
      mock.projects[0].name = NON_LATIN
      mock.projects[0].slug = NON_LATIN
      // Advanced owns the deletion confirmation and its project-slug code sample.
      await page.goto('/projects/p-alpha/advanced')
      const heading = page.locator('main h1')
      await expect(heading).toContainText(NON_LATIN)
      const codeSample = page.locator('.project-danger code')
      await expect(codeSample).toHaveText(NON_LATIN)
      await expect(codeSample).toBeVisible()
      const settled = await page.evaluate(async () => {
        await document.fonts.ready
        return [...document.fonts].map((f) => ({ family: f.family.replace(/["']/g, ''), status: f.status }))
      })

      // The embedded faces are named first, with a system fallback behind each.
      const body = await style(page, 'body', 'font-family')
      const code = await style(page, '.project-danger code', 'font-family')
      expect(body).toMatch(/^Geist,/)
      expect(body).toContain('system-ui')
      expect(body).toMatch(/sans-serif$/)
      expect(code).toMatch(/^"?JetBrains Mono"?,/)
      expect(code).toContain('ui-monospace')
      expect(code).toMatch(/monospace$/)
      expect(await style(page, 'main h1', 'font-family')).toBe(body)

      // Only the two same-origin files are ever asked for; nothing remote.
      const fontRequests = requested.filter((r) => r.type === 'font').map((r) => r.url)
      expect([...new Set(fontRequests)].sort()).toEqual(FONT_FILES.map((f) => `${CONSOLE}${f}`))
      const origins = new Set(requested.map((r) => new URL(r.url).origin))
      expect([...origins].filter((o) => o !== CONSOLE && o !== new URL(API).origin)).toEqual([])

      expect(settled.map((f) => f.family).sort()).toEqual(['Geist', 'JetBrains Mono'])
      expect(settled.every((f) => f.status === (fonts === 'loaded' ? 'loaded' : 'error'))).toBe(true)

      // Latin and non-Latin body, heading and code text all have ink.
      for (const target of [heading, codeSample, page.locator('.nav__link').first()]) {
        await expect(target).toBeVisible()
        const box = await target.boundingBox()
        expect(box!.width).toBeGreaterThan(8)
        expect(box!.height).toBeGreaterThan(8)
      }
      expect(await style(page, 'body', 'visibility')).toBe('visible')
      expect(await page.evaluate(() => getComputedStyle(document.body).opacity)).toBe('1')
    })
  }

  test('S1.2 local-font-fallback (embedded faces swap and stay within 400–600)', async ({ page, request }) => {
    await mockApi(page, { signedIn: false })
    await page.goto('/signin')
    await expect(page.locator('main h1')).toBeVisible()
    const faces = await page.evaluate(() =>
      [...document.fonts].map((f) => ({ weight: f.weight, display: f.display })),
    )
    expect(faces).toEqual([
      { weight: '400 600', display: 'swap' },
      { weight: '400 600', display: 'swap' },
    ])
    for (const selector of ['main h1', 'main h2', '.btn--primary']) {
      const weight = Number(await style(page, selector, 'font-weight'))
      expect(weight).toBeGreaterThanOrEqual(400)
      expect(weight).toBeLessThanOrEqual(600)
    }
    for (const file of [...FONT_FILES, '/fonts/geist-OFL.txt', '/fonts/jetbrains-mono-OFL.txt']) {
      const response = await request.get(file)
      expect(response.status(), file).toBe(200)
      if (file.endsWith('.txt')) expect(await response.text()).toContain('SIL OPEN FONT LICENSE')
    }
  })

  for (const colorScheme of SCHEMES) {
    test(`S1.3 text-contrast (${colorScheme} preference)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme })
      const seen = new Set<string>()
      const failures: string[] = []
      const routes: { path: string; signedIn: boolean; before?: () => Promise<void> }[] = [
        { path: '/signin?error=state&waitlist=1', signedIn: false },
        { path: '/', signedIn: true },
        { path: '/jobs', signedIn: true },
        { path: '/runners', signedIn: true },
        { path: '/orgs', signedIn: true },
        { path: '/projects', signedIn: true },
        { path: '/orgs/800', signedIn: true },
        { path: '/projects/p-alpha/about', signedIn: true },
        { path: '/projects/p-alpha/settings', signedIn: true },
        { path: '/projects/p-alpha/authoring', signedIn: true },
        { path: '/projects/p-alpha/authoring/as-open', signedIn: true },
        { path: '/projects/p-alpha/authoring/as-setup', signedIn: true },
        { path: '/runners/new', signedIn: true },
        { path: '/jobs/j-live', signedIn: true },
        {
          path: '/projects/p-alpha/advanced',
          signedIn: true,
          // Typing the short name enables the danger button (disabled is exempt).
          before: () => page.getByLabel('Project short name').fill('alpha'),
        },
      ]
      await page.addInitScript(installColorMath)
      const mock = await mockApi(page)
      for (const route of routes) {
        mock.signedIn = route.signedIn
        await page.goto(route.path)
        await expect(page.locator('main h1')).toBeVisible()
        await page.waitForLoadState('networkidle')
        await route.before?.()
        const report = await page.evaluate(measureTextContrast)
        report.kinds.forEach((k) => seen.add(k))
        failures.push(...report.failures.map((f) => `${route.path}: ${f}`))
      }
      expect(failures).toEqual([])
      // Every kind of text the scenario names was actually measured.
      expect([...seen].sort()).toEqual(['error', 'muted', 'normal', 'primary', 'warning'])
    })
  }

  test('S1.5 brand-accent-gold', async ({ page, request }) => {
    await mockApi(page)
    await page.goto('/')
    await expect(page.locator('main h1')).toBeVisible()

    // The tower mark wears the favicon's gold, on the graphite field.
    expect(await style(page, '.brand-mark', 'color')).toBe(GOLD)
    expect(await style(page, '.brand-mark', 'background-color')).toBe(GRAPHITE)

    // Keyboard focus in the main navigation draws a solid gold ring.
    const inNav = () => page.evaluate(() => !!document.activeElement?.closest('nav[aria-label="Main"]'))
    for (let presses = 0; presses < 12 && !(await inNav()); presses++) await page.keyboard.press('Tab')
    expect(await inNav()).toBe(true)
    const ring = await page.evaluate(() => {
      const cs = getComputedStyle(document.activeElement!)
      return { color: cs.outlineColor, style: cs.outlineStyle }
    })
    expect(ring).toEqual({ color: GOLD, style: 'solid' })

    // Selected text is graphite on gold.
    const selection = await page.evaluate(() => {
      const cs = getComputedStyle(document.querySelector('main')!, '::selection')
      return { background: cs.backgroundColor, color: cs.color }
    })
    expect(selection).toEqual({ background: GOLD, color: GRAPHITE })

    // No served stylesheet still carries the lime or its token.
    const sheets = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((link) => link.href),
    )
    expect(sheets.length).toBeGreaterThan(0)
    for (const href of sheets) {
      const response = await request.get(href)
      expect(response.status(), href).toBe(200)
      const css = await response.text()
      expect(css, href).not.toMatch(/ccff5f/i)
      expect(css, href).not.toMatch(/--lime\b/)
    }
  })
})

type Route = { path: string; signedIn?: boolean; seed?: (mock: MockApi) => void; before?: () => Promise<void> }

test.describe('US2 accessible shared components', () => {
  test('S2.1 shared-route-components', async ({ page }) => {
    const mock = await mockApi(page)
    const routes: Route[] = [
      { path: '/signin?error=state&waitlist=1', signedIn: false },
      { path: '/' },
      { path: '/orgs' },
      { path: '/orgs/800' },
      { path: '/projects' },
      { path: '/projects/new' },
      { path: '/projects/p-alpha' },
      {
        path: '/projects/p-alpha/settings',
        before: async () => {
          await page.getByLabel('Board number').fill('x')
          await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Advanced', exact: true }).click()
          await page.getByLabel('Configuration (JSON)').fill('{"scheduler": {"engine": "llm"}}')
          await page.getByRole('button', { name: 'Save configuration' }).click()
          await expect(page.getByText('The project config was refused')).toBeVisible()
        },
      },
      { path: '/projects/p-alpha/about' },
      { path: '/projects/p-alpha/authoring' },
      { path: '/projects/p-alpha/authoring/as-open' },
      { path: '/projects/p-alpha/authoring/as-setup' },
      { path: '/runners' },
      {
        path: '/runners/new',
        before: async () => {
          await page.getByLabel('Name').fill('studio-2')
          await page.getByRole('checkbox', { name: 'claude' }).check()
          await page.getByRole('button', { name: 'Create runner' }).click()
          await expect(page.getByTestId('enrollment')).toBeVisible()
          await page.getByText('Manual install').click()
        },
      },
      { path: '/runners/r-mini/edit' },
      { path: '/jobs' },
      { path: '/jobs/j-long', seed: (m) => void addLongOutcomeJob(m) },
    ]
    const seen = new Set<string>()
    const failures: string[] = []
    for (const route of routes) {
      mock.signedIn = route.signedIn ?? true
      route.seed?.(mock)
      await page.goto(route.path)
      await expect(page.locator('main h1')).toBeVisible()
      await page.waitForLoadState('networkidle')
      await route.before?.()
      const report = await page.evaluate(measureSharedStyling)
      report.kinds.forEach((k) => seen.add(k))
      failures.push(...report.failures.map((f) => `${route.path}: ${f}`))
    }
    expect(failures).toEqual([])
    expect([...seen].sort()).toEqual(['badge', 'button', 'card', 'error', 'field', 'panel', 'table'])
  })

  test('S2.1 shared-route-components (labels, validation, disabled and confirmation kept)', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/projects/p-alpha/settings')
    const board = page.getByLabel('Board number')
    await expect(board).toHaveAttribute('aria-invalid', 'false')
    await board.fill('x')
    await expect(board).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByRole('button', { name: 'Save details' })).toBeDisabled()
    const editor = page.getByLabel('Configuration (JSON)')
    await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Advanced', exact: true }).click()
    await editor.fill('{"scheduler": ')
    await page.getByRole('button', { name: 'Save configuration' }).click()
    await expect(editor).toHaveAttribute('aria-invalid', 'true')
    await expect(editor).toHaveAccessibleDescription(/Not valid JSON/)
    await expect(page.getByRole('alert').filter({ hasText: 'Not valid JSON' })).toBeVisible()
    expect(mock.mutations()).toHaveLength(0)

    // A destructive confirmation is reachable and dismissible from the keyboard.
    await page.goto('/jobs/j-live')
    await expect(page.locator('main h1')).toBeVisible()
    await page.getByRole('button', { name: 'Cancel', exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Keep' })).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(page.getByRole('button', { name: 'Cancel job' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Keep' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Cancel job' })).toHaveCount(0)
    expect(mock.mutations()).toHaveLength(0)
    await page.getByRole('button', { name: 'Cancel', exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Keep' })).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(page.getByRole('button', { name: 'Cancel job' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect.poll(() => mock.mutations().map((r) => `${r.method} ${r.url.pathname.split('/').pop()}`)).toEqual([
      'POST cancel',
    ])
  })

  for (const forcedColors of ['none', 'active'] as const) {
    test(`S2.2 noncolor-forced-colors-focus (forced colors ${forcedColors})`, async ({ page }) => {
      await page.emulateMedia({ forcedColors })
      await mockApi(page)
      const px = (selector: string, property: string) => style(page, selector, property).then(parseFloat)

      await page.goto('/projects/p-alpha/settings')
      await expect(page.locator('main h1')).toBeVisible()
      expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(forcedColors === 'active')

      // Invalid fields carry a heavier boundary and a text message, not only red.
      await page.getByLabel('Board number').fill('x')
      expect(await px('#s-board', 'border-left-width')).toBeGreaterThanOrEqual(6)
      expect(await px('#s-board', 'border-top-width')).toBeGreaterThan(await px('#s-name', 'border-top-width'))
      expect(await style(page, '#s-board', 'border-left-style')).toBe('solid')
      await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Advanced', exact: true }).click()
      await page.getByLabel('Configuration (JSON)').fill('[]')
      await page.getByRole('button', { name: 'Save configuration' }).click()
      await expect(page.locator('#config-parse-error')).toHaveText('The configuration must be a JSON object.')
      expect(await px('#config-parse-error', 'border-left-width')).toBeGreaterThanOrEqual(6)
      expect(await px('#config-parse-error', 'font-weight')).toBe(600)

      // Disabled stays a native state and, under forced colours, is not just faded.
      const save = page.getByRole('button', { name: 'Save details', includeHidden: true })
      await expect(save).toBeDisabled()
      const opacity = Number(await save.evaluate((el) => getComputedStyle(el).opacity))
      expect(opacity).toBe(forcedColors === 'active' ? 1 : 0.55)

      // Keyboard focus: from the editor, Tab reaches the next control with a visible ring.
      await page.getByLabel('Configuration (JSON)').focus()
      await page.keyboard.press('Tab')
      const ring = await page.evaluate(() => {
        const cs = getComputedStyle(document.activeElement!)
        return { text: document.activeElement!.textContent, style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) }
      })
      expect(ring).toEqual({ text: 'Format', style: 'solid', width: 3 })

      // Status badges are words in a bordered, weighted chip.
      await page.goto('/jobs')
      await expect(page.locator('.badge').first()).toBeVisible()
      const badges = await page.locator('.badge').evaluateAll((els) =>
        els.map((el) => {
          const cs = getComputedStyle(el)
          return { text: el.textContent!.trim(), border: cs.borderTopStyle, weight: cs.fontWeight }
        }),
      )
      expect(new Set(badges.map((b) => b.text))).toEqual(new Set(['leased', 'succeeded', 'needs human', 'queued']))
      expect(badges.every((b) => b.border === 'solid' && b.weight === '600')).toBe(true)

    })
  }

  test('S2.3 control-contrast-target-motion', async ({ page }) => {
    await page.addInitScript(installColorMath)
    const mock = await mockApi(page)
    const routes: Route[] = [
      { path: '/signin?error=state', signedIn: false },
      { path: '/' },
      { path: '/orgs' },
      { path: '/projects' },
      { path: '/orgs/800' },
      { path: '/projects/new' },
      { path: '/projects/p-alpha' },
      { path: '/projects/p-alpha/settings', before: () => page.getByLabel('Board number').fill('x') },
      { path: '/projects/p-alpha/about' },
      { path: '/projects/p-alpha/authoring' },
      { path: '/projects/p-alpha/authoring/as-open', before: () => page.getByLabel('Message', { exact: true }).fill('Follow up') },
      { path: '/projects/p-alpha/authoring/as-setup' },
      { path: '/chat', before: () => page.getByLabel('Message', { exact: true }).fill('Start a chat') },
      { path: '/runners' },
      { path: '/runners/new' },
      { path: '/jobs' },
      { path: '/jobs/j-live' },
    ]
    const failures: string[] = []
    let controls = 0
    let focused = 0
    for (const route of routes) {
      mock.signedIn = route.signedIn ?? true
      await page.goto(route.path)
      await expect(page.locator('main h1')).toBeVisible()
      await page.waitForLoadState('networkidle')
      // From a fresh load every keyboard stop, in order, shows a 3:1 ring of
      // at least 2px, until focus leaves the document.
      for (let stop = 0; ; stop++) {
        await page.keyboard.press('Tab')
        const ring = await page.evaluate(measureFocusRing)
        if (!ring) break
        focused++
        if (ring.failure) failures.push(`${route.path}: ${ring.failure}`)
        if (stop === 150) throw new Error(`${route.path}: focus never left the page`)
      }
      await route.before?.()
      const report = await page.evaluate(measureControls)
      controls += report.controls
      failures.push(...report.failures.map((f) => `${route.path}: ${f}`))
    }
    expect(failures).toEqual([])
    expect(controls).toBeGreaterThan(50)
    expect(focused).toBeGreaterThan(50)
  })

  test('S2.3 control-contrast-target-motion (reduced motion)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await mockApi(page)
    await page.goto('/jobs/j-live')
    await expect(page.locator('main h1')).toBeVisible()
    const probe = await page.evaluate(() => {
      const el = document.createElement('div')
      el.style.cssText = 'transition: opacity 2s; animation: spin 2s infinite; scroll-behavior: smooth'
      document.querySelector('main')!.append(el)
      const cs = getComputedStyle(el)
      const result = {
        transition: cs.transitionDuration,
        animation: cs.animationName,
        scroll: cs.scrollBehavior,
        running: document.getAnimations().length,
      }
      el.remove()
      return result
    })
    expect(probe).toEqual({ transition: '0s', animation: 'none', scroll: 'auto', running: 0 })
  })
})

const SOURCES = {
  runners: `GET /api/v1/workspaces/${WS}/runners`,
  escalations: `GET /api/v1/workspaces/${WS}/escalations`,
  jobs: `GET /api/v1/workspaces/${WS}/jobs`,
} as const
const SERVER_ERROR = { status: 500, detail: 'the plane hiccuped' }

test.describe('US4 attention first on Overview', () => {
  const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
  const calls = (mock: MockApi, key: keyof typeof SOURCES) =>
    mock.requests.filter((r) => `${r.method} ${r.url.pathname}` === SOURCES[key]).length

  // Spec 024 US5 supersedes the category order (offline before paused), the
  // recent-jobs sample and the inventory totals; separate counts, links and
  // source states remain.
  test('S4.1 attention-category-order', async ({ page }) => {
    const mock = await mockApi(page)
    addAttentionMix(mock)
    await page.goto('/')
    const attention = region(page, 'Needs attention')
    await expect(attention).toBeVisible()
    expect(await page.locator('main h2').allTextContents()).toEqual(['Needs attention'])

    // Three separately labelled categories, each with its own count and no sum.
    await expect(attention.locator('h3')).toHaveText(['Open escalations', 'Offline runners', 'Paused projects'])
    const escalations = region(page, 'Open escalations')
    await expect(escalations.locator('.attention__count')).toHaveText('2 open')
    await expect(escalations).toContainText('acme/web#61')
    await expect(escalations).toContainText('acme/api#70')
    await expect(escalations).not.toContainText('acme/api#12')
    const paused = region(page, 'Paused projects')
    await expect(paused.locator('.attention__count')).toHaveText('1 paused')
    await expect(paused).toContainText('paused by maria for a release freeze')
    await expect(paused).not.toContainText('Alpha')
    const offline = region(page, 'Offline runners')
    await expect(offline.locator('.attention__count')).toHaveText('1 offline')
    await expect(offline).toContainText('laptop')
    for (const other of ['macmini-1', 'retired-box', 'studio-drain']) await expect(offline).not.toContainText(other)
    await expect(attention).not.toContainText(/\b4\b/)
    // Categories with items carry a heavy left rule, not only colour.
    for (const group of [escalations, paused, offline]) {
      expect(await group.evaluate((el) => parseFloat(getComputedStyle(el).borderLeftWidth))).toBeGreaterThanOrEqual(6)
    }

    // Each category links to the existing surface for its source.
    await expect(escalations.getByRole('link', { name: 'Jobs needing a human' })).toHaveAttribute('href', '/jobs?state=attention')
    await expect(escalations.getByRole('link', { name: 'Alpha' })).toHaveAttribute('href', '/projects/p-alpha')
    await expect(paused.getByRole('link', { name: 'Beta' })).toHaveAttribute('href', '/projects/p-beta')
    await expect(paused.getByRole('link', { name: 'Projects' })).toHaveAttribute('href', '/projects')
    await expect(offline.getByRole('link', { name: 'Runners' })).toHaveAttribute('href', '/runners')
    await paused.getByRole('link', { name: 'Beta' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Beta' })).toBeVisible()
  })

  test('S4.1 attention-category-order (long categories are capped, unknown projects unlinked)', async ({ page }) => {
    const mock = await mockApi(page)
    for (let n = 0; n < 7; n++) mock.runners.push({ ...mock.runners[1], id: `r-off-${n}`, name: `offline-${n}` })
    mock.projects[0].status = 'paused'
    mock.projects[0].paused_reason = 'budget_exhausted'
    mock.escalations.push({ ...mock.escalations[0], target: 'acme/api#99', project_id: 'p-gone' })
    await page.goto('/')
    const offline = region(page, 'Offline runners')
    await expect(offline.locator('.attention__count')).toHaveText('8 offline')
    await expect(offline.locator('li')).toHaveCount(6)
    await expect(offline.locator('li').last()).toHaveText('and 3 more')
    await expect(region(page, 'Paused projects')).toContainText('Alpha — budget exhausted')
    const gone = region(page, 'Open escalations').locator('li').filter({ hasText: 'acme/api#99' })
    await expect(gone).toBeVisible()
    // Its GitHub target is linked (spec 010); the unknown project is not.
    await expect(gone.getByRole('link')).toHaveCount(1)
    await expect(gone.getByRole('link')).toHaveAccessibleName('acme/api#99 (opens GitHub)')
  })

  test('S4.3 loading-error-stale-retry (loading)', async ({ page }) => {
    const mock = await mockApi(page)
    const release = [mock.hold(SOURCES.runners), mock.hold(SOURCES.escalations)]
    await page.goto('/')
    await expect(page.locator('main h1')).toHaveText('Overview')
    await expect(region(page, 'Open escalations').getByRole('status')).toHaveText('Loading escalations…')
    await expect(region(page, 'Offline runners').getByRole('status')).toHaveText('Loading runners…')
    // Loading is never shown as a zero, an empty list or a clear workspace.
    await expect(region(page, 'Open escalations').locator('.attention__count')).toHaveCount(0)
    await expect(region(page, 'Offline runners').locator('.attention__count')).toHaveCount(0)
    await expect(page.getByText('No items to display.')).toHaveCount(0)

    release.forEach((r) => r())
    await expect(region(page, 'Offline runners')).toContainText('laptop')
    await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toHaveCount(0)
  })

  test('S4.3 loading-error-stale-retry (initial errors)', async ({ page }) => {
    const mock = await mockApi(page)
    for (const key of [SOURCES.runners, SOURCES.escalations]) mock.failures[key] = SERVER_ERROR
    await page.goto('/')
    for (const name of ['Open escalations', 'Offline runners']) {
      const area = region(page, name)
      await expect(area.getByRole('alert')).toContainText('the plane hiccuped')
      await expect(area.getByRole('button', { name: 'Try again' })).toBeVisible()
      await expect(area.locator('.attention__count, li')).toHaveCount(0)
    }
    await expect(page.getByText('No items to display.')).toHaveCount(0)
    // An unavailable runner list does not turn into a "create a runner" step.
    await expect(region(page, 'Getting started')).toHaveCount(0)

    // Each retry asks again for its own source only.
    mock.failures = {}
    const before = { runners: calls(mock, 'runners'), escalations: calls(mock, 'escalations') }
    await region(page, 'Open escalations').getByRole('button', { name: 'Try again' }).click()
    await expect(region(page, 'Open escalations')).toContainText('acme/web#61')
    expect(calls(mock, 'escalations')).toBe(before.escalations + 1)
    expect(calls(mock, 'runners')).toBe(before.runners)
    await region(page, 'Offline runners').getByRole('button', { name: 'Try again' }).click()
    await expect(region(page, 'Offline runners')).toContainText('laptop')
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('S4.3 loading-error-stale-retry (failed refresh keeps stale data)', async ({ page }) => {
    await page.clock.install()
    const mock = await mockApi(page)
    await page.goto('/')
    const offline = region(page, 'Offline runners')
    await expect(offline).toContainText('laptop')
    const before = calls(mock, 'runners')

    // The existing runners poll (15 s) fails; its data stays, labelled.
    mock.failures[SOURCES.runners] = SERVER_ERROR
    await page.clock.runFor(15_000)
    await expect(offline.locator('.stale')).toContainText('Stale: refreshing runners failed')
    expect(calls(mock, 'runners')).toBeGreaterThan(before)
    await expect(offline).toContainText('laptop')
    await expect(offline.locator('.attention__count')).toHaveText('1 offline')

    // Retrying a source that now answers clears its stale label.
    delete mock.failures[SOURCES.runners]
    await offline.getByRole('button', { name: 'Try again' }).click()
    await expect(offline.locator('.stale')).toHaveCount(0)
    await expect(offline.getByRole('alert')).toHaveCount(0)
  })

  test('S4.4 empty-onboarding', async ({ page }) => {
    const mock = await mockApi(page, { empty: true })
    const release = mock.hold(SOURCES.runners)
    await page.goto('/')
    // Not "no items" while one attention source is still loading.
    await expect(region(page, 'Offline runners').getByRole('status')).toHaveText('Loading runners…')
    await expect(page.getByText('No items to display.')).toHaveCount(0)
    release()
    await expect(region(page, 'Needs attention').getByText('No items to display.', { exact: true })).toBeVisible()
    await expect(region(page, 'Needs attention').locator('h3')).toHaveCount(0)

    // Onboarding stays actionable.
    const started = region(page, 'Getting started')
    await expect(started.getByRole('link')).toHaveText([
      'Choose an organisation to connect to Autop',
      'Create a project',
      'Create and enroll a runner',
    ])
    await expect(page.getByRole('heading', { name: 'Missing an organisation?' })).toBeVisible()
    await started.getByRole('link', { name: 'Create a project' }).click()
    await expect(page).toHaveURL(/\/projects\/new$/)
  })
})

test.describe('spec 024 US5 problem-first Overview', () => {
  const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
  const overflow = (page: Page) =>
    page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  const box = async (page: Page, name: string) => (await region(page, name).boundingBox())!
  const ORDER = ['Open escalations', 'Offline runners', 'Paused projects']

  for (const size of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    test(`overview_problem_geometry_and_order (${size.width}x${size.height})`, async ({ page }) => {
      await page.setViewportSize(size)
      const mock = await mockApi(page)
      addOverviewProblems(mock)
      await page.goto('/')
      const attention = region(page, 'Needs attention')
      await expect(attention.locator('h3')).toHaveText(ORDER)
      const [lead, offline, paused] = await Promise.all(ORDER.map((n) => box(page, n)))
      if (size.width === 1280) {
        // The lead panel spans the grid; the two secondary panels share a row under it.
        expect(lead.width).toBeGreaterThanOrEqual(1.8 * offline.width)
        expect(lead.width).toBeGreaterThanOrEqual(1.8 * paused.width)
        expect(lead.y + lead.height).toBeLessThanOrEqual(offline.y)
        expect(Math.abs(offline.y - paused.y)).toBeLessThan(1)
        expect(offline.x).toBeLessThan(paused.x)
        const groups = (await attention.locator('.attention__groups').boundingBox())!
        expect(Math.abs(lead.width - groups.width)).toBeLessThan(1)
      } else {
        // Stacked in the same order, each the full width.
        expect(lead.y + lead.height).toBeLessThanOrEqual(offline.y)
        expect(offline.y + offline.height).toBeLessThanOrEqual(paused.y)
        expect(Math.abs(lead.width - offline.width)).toBeLessThan(1)
      }
      expect(await overflow(page)).toBe(0)
    })
  }

  test('overview_empty_and_no_positive_sections', async ({ page }) => {
    const mock = await mockApi(page)
    // Escalations and paused projects are empty; offline runners are not.
    mock.escalations = []
    await page.goto('/')
    const attention = region(page, 'Needs attention')
    await expect(attention.locator('h3')).toHaveText(['Offline runners'])
    await expect(region(page, 'Offline runners').locator('.attention__count')).toHaveText('1 offline')
    await expect(region(page, 'Open escalations')).toHaveCount(0)
    await expect(region(page, 'Paused projects')).toHaveCount(0)
    const noPositive = async () => {
      await expect(page.locator('main')).not.toContainText(/\b0 (open|offline|paused)\b/)
      await expect(page.locator('main')).not.toContainText(/Nothing needs attention|all clear|No (open|paused|offline)/i)
      expect(await page.locator('main h2').allTextContents()).not.toEqual(
        expect.arrayContaining([expect.stringMatching(/Inventory|Recent jobs/)]),
      )
      await expect(page.locator('main .stat, main table')).toHaveCount(0)
    }
    await noPositive()
    // Overview no longer asks for jobs.
    expect(mock.requests.filter((r) => `${r.method} ${r.url.pathname}` === SOURCES.jobs)).toHaveLength(0)

    // Every category current and empty: one neutral line, nothing else.
    mock.runners = mock.runners.filter((r) => r.status !== 'offline')
    await page.reload()
    await expect(attention).toHaveText('Needs attentionNo items to display.')
    await expect(attention.locator('h3')).toHaveCount(0)
    await noPositive()
    // A configured workspace has no setup left to show.
    await expect(region(page, 'Getting started')).toHaveCount(0)
  })

  test('overview_problem_caps_literal_offline', async ({ page }) => {
    const mock = await mockApi(page)
    addOverviewProblems(mock)
    await page.goto('/')

    const escalations = region(page, 'Open escalations')
    await expect(escalations.locator('.attention__count')).toHaveText(`${OVERVIEW_ESCALATIONS} open`)
    // Spec 039: rows show the bare reference of the plane's `issue:` scope.
    const open = mock.escalations.filter((e) => e.status === 'open').map((e) => targetText(String(e.target)))
    expect(open).toHaveLength(OVERVIEW_ESCALATIONS)
    await expect(escalations.locator('li strong')).toHaveText(open.slice(0, 10).map((t) => `${t} (opens GitHub)`))
    await expect(escalations.locator('li').last()).toHaveText('and 2 more')
    await expect(escalations).not.toContainText(open[10])
    await expect(escalations.getByRole('link', { name: `${open[0]} (opens GitHub)` })).toBeVisible()
    await expect(escalations.getByRole('link', { name: 'Jobs needing a human' })).toHaveAttribute('href', '/jobs?state=attention')

    // Offline is the literal status only: pending, draining and revoked never count.
    const offline = region(page, 'Offline runners')
    await expect(offline.locator('.attention__count')).toHaveText('7 offline')
    await expect(offline.locator('li strong')).toHaveText(['laptop', 'offline-1', 'offline-2', 'offline-3', 'offline-4'])
    await expect(offline.locator('li').last()).toHaveText('and 2 more')
    for (const other of ['macmini-1', 'pending-box', 'draining-box', 'revoked-box']) await expect(offline).not.toContainText(other)
    await expect(offline.getByRole('link', { name: 'Runners' })).toHaveAttribute('href', '/runners')

    const paused = region(page, 'Paused projects')
    await expect(paused.locator('.attention__count')).toHaveText('7 paused')
    await expect(paused.locator('li a')).toHaveText(['Paused 0', 'Paused 1', 'Paused 2', 'Paused 3', 'Paused 4'])
    await expect(paused.locator('li').last()).toHaveText('and 2 more')
    await expect(paused.getByRole('link', { name: 'Paused 0' })).toHaveAttribute('href', '/projects/p-paused-0')
    await expect(paused.getByRole('link', { name: 'Projects' })).toHaveAttribute('href', '/projects')
  })

  test('overview_source_failure_independence', async ({ page }) => {
    await page.clock.install()
    const mock = await mockApi(page)
    addAttentionMix(mock)
    const projectsSource = `GET /api/v1/workspaces/${WS}/projects`
    // Escalations still loading; runners failed; projects answered.
    const release = mock.hold(SOURCES.escalations)
    mock.failures[SOURCES.runners] = SERVER_ERROR
    await page.goto('/')
    const escalations = region(page, 'Open escalations')
    const offline = region(page, 'Offline runners')
    const paused = region(page, 'Paused projects')
    await expect(escalations.getByRole('status')).toHaveText('Loading escalations…')
    await expect(offline.getByRole('alert')).toContainText('the plane hiccuped')
    await expect(offline.getByRole('button', { name: 'Try again' })).toBeVisible()
    for (const area of [escalations, offline]) await expect(area.locator('.attention__count, li')).toHaveCount(0)
    await expect(page.getByText('No items to display.')).toHaveCount(0)
    // The paused category from the loaded project list stays usable.
    await expect(paused.locator('.attention__count')).toHaveText('1 paused')
    await expect(paused.getByRole('link', { name: 'Beta' })).toHaveAttribute('href', '/projects/p-beta')

    release()
    await expect(escalations.locator('.attention__count')).toHaveText('2 open')
    await expect(offline.getByRole('alert')).toBeVisible()

    // A failed project list leaves escalations and runners usable.
    mock.failures = { [projectsSource]: SERVER_ERROR }
    await page.reload()
    await expect(page.locator('main h1')).toHaveText('Overview')
    await expect(paused.getByRole('alert')).toContainText('the plane hiccuped')
    await expect(paused.locator('.attention__count, li')).toHaveCount(0)
    await expect(escalations.locator('.attention__count')).toHaveText('2 open')
    await expect(offline.locator('.attention__count')).toHaveText('1 offline')
    await expect(escalations.getByRole('link', { name: 'acme/web#61 (opens GitHub)' })).toBeVisible()
    // Unknown setup is not shown as a step to do.
    await expect(region(page, 'Getting started')).toHaveCount(0)

    // A stale runner list keeps its items, labelled, beside the failed projects.
    mock.failures[SOURCES.runners] = SERVER_ERROR
    await page.clock.runFor(15_000)
    await expect(offline.locator('.stale')).toContainText('Stale: refreshing runners failed')
    await expect(offline).toContainText('laptop')
    await expect(page.getByText('No items to display.')).toHaveCount(0)

    // Retry asks for projects only, and paused projects come back.
    mock.failures = {}
    await paused.getByRole('button', { name: 'Try again' }).click()
    await expect(paused.locator('.attention__count')).toHaveText('1 paused')
    await expect(offline.locator('.stale')).toBeVisible()
  })

  for (const size of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    test(`overview_unfinished_setup_and_responsive_links (${size.width}x${size.height})`, async ({ page }) => {
      await page.setViewportSize(size)
      const mock = await mockApi(page)
      // A new tenant: no organisation or project yet, one enrolled runner now
      // offline, and an escalation with long target and policy text.
      mock.orgs = []
      mock.projects = []
      mock.runners = [{ ...mock.runners[1], name: LONG_RUNNER }]
      mock.escalations = [
        { ...mock.escalations[0], target: LONG_ESCALATION_TARGET, policy_id: LONG_WORD, project_id: null },
      ]
      await page.goto('/')

      const started = region(page, 'Getting started')
      await expect(started.getByRole('link')).toHaveText([
        'Choose an organisation to connect to Autop',
        'Create a project',
      ])
      await expect(started.getByRole('link', { name: 'Create a project' })).toHaveAttribute('href', '/projects/new')
      // No completed steps and no congratulations.
      await expect(started).not.toContainText(/runner|done|✓|congrat/i)

      const escalations = region(page, 'Open escalations')
      await expect(
        escalations.getByRole('link', { name: `${targetText(LONG_ESCALATION_TARGET)} (opens GitHub)` }),
      ).toBeVisible()
      await expect(region(page, 'Offline runners')).toContainText(LONG_RUNNER)
      expect(await overflow(page)).toBe(0)

      const guide = page.locator('main').getByRole('link', { name: 'How to steer the coder and reviewer' })
      await guide.focus()
      await expect(guide).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL(/\/guide\/collaborate$/)
      await page.goBack()
      await region(page, 'Open escalations').getByRole('link', { name: 'Jobs needing a human' }).click()
      await expect(page).toHaveURL(/\/jobs\?state=attention$/)
    })
  }

  for (const size of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    test(`overview_guidance_without_escalations (${size.width}x${size.height})`, async ({ page }) => {
      await page.setViewportSize(size)
      const mock = await mockApi(page)
      // Only offline runners and paused projects: the escalations panel is gone,
      // the collaboration guidance is not (FR-023).
      addOverviewProblems(mock)
      mock.escalations = []
      await page.goto('/')
      await expect(region(page, 'Needs attention').locator('h3')).toHaveText(['Offline runners', 'Paused projects'])
      await expect(region(page, 'Open escalations')).toHaveCount(0)
      const guide = page.locator('main').getByRole('link', { name: 'How to steer the coder and reviewer' })
      await expect(guide).toBeVisible()
      expect(await overflow(page)).toBe(0)
      await guide.focus()
      await expect(guide).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL(/\/guide\/collaborate$/)

      // Nothing at all to attend to: the guidance still stays.
      mock.runners = mock.runners.filter((r) => r.status !== 'offline')
      mock.projects = mock.projects.filter((p) => p.status !== 'paused')
      await page.goto('/')
      await expect(page.getByText('No items to display.')).toBeVisible()
      await expect(page.locator('main').getByRole('link', { name: 'How to steer the coder and reviewer' })).toBeVisible()
    })
  }
})

// Page coordinates of a locator's box.
const yOf = async (locator: Locator) => (await locator.boundingBox())!.y

test.describe('US6 scannable project work', () => {
  // Spec 010 supersedes S6.1's placement: open escalations are on Overview
  // only. The project opens on Jobs (queue before recent jobs); the facts lead
  // Settings; the header and every tab remain mounted.
  test('S6.1 project-attention-before-summary (escalations on Overview only)', async ({ page }) => {
    const mock = await mockApi(page)
    expect(mock.escalations.some((e) => e.project_id === 'p-alpha' && e.status === 'open')).toBe(true)
    await page.goto('/projects/p-alpha')
    const queue = page.getByRole('region', { name: /^Queue/ })
    await expect(queue).toBeVisible()
    await expect(page.getByRole('region', { name: 'Needs a human' })).toHaveCount(0)

    // Jobs contains the queue and recent history; both project actions are in the heading.
    const sections = () =>
      page.locator('main section[aria-labelledby]').evaluateAll((els) => els.map((el) => el.getAttribute('aria-labelledby')))
    expect(await sections()).toEqual(['queue', 'recent-jobs'])

    // Project state stays in the header, above the sections, with the section
    // tabs; Sweep now and Implement issue are the owner's heading actions.
    await expect(page.locator('.page-header .badge')).toHaveText('active')
    await expect(page.locator('.page-header').getByRole('button')).toHaveText(['Sweep now', 'Implement issue'])
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toHaveCount(0)
    await expect(queue.locator('.panel__header').getByRole('button')).toHaveCount(0)
    const projectTabs = page.getByRole('navigation', { name: 'Project sections' })
    for (const name of ['Runners', 'Members', 'Settings', 'Advanced']) {
      await expect(projectTabs.getByRole('link', { name, exact: true })).toBeVisible()
    }
    expect(await yOf(page.locator('.page-header'))).toBeLessThan(await yOf(queue))
    await expect(page.getByRole('button', { name: 'Delete project' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: '← Projects' })).toHaveAttribute('href', '/projects')

    // Settings: Summary and Flows lead the forms, with pausing in Dispatch.
    await page.goto('/projects/p-alpha/settings')
    await expect(page.getByRole('region', { name: 'Summary', exact: true })).toBeVisible()
    expect((await sections()).slice(0, 2)).toEqual(['summary', 'routing'])
    const dispatch = page.getByRole('region', { name: 'Dispatch', exact: true })
    await expect(dispatch.getByRole('button', { name: 'Pause project' })).toBeEnabled()

    // Advanced ends with the separated destructive task.
    await projectTabs.getByRole('link', { name: 'Advanced', exact: true }).click()
    await expect(page.locator('main h2:visible')).toHaveText(['Advanced configuration', 'Danger zone'])
    const danger = page.getByRole('region', { name: 'Danger zone' })
    expect(await yOf(page.getByRole('form', { name: 'Advanced configuration' }))).toBeLessThan(await yOf(danger))
    await projectTabs.getByRole('link', { name: 'Jobs', exact: true }).click()
    await expect(page).toHaveURL('/projects/p-alpha/jobs')
    await expect(page.getByRole('region', { name: /^Queue/ })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Implement an issue' })).toHaveCount(0)
    // /work is the same section.
    await page.goto('/projects/p-alpha/work')
    await expect(page).toHaveURL('/projects/p-alpha/jobs')
    await expect(page.getByRole('region', { name: /^Queue/ })).toBeVisible()
    expect(await sections()).toEqual(['queue', 'recent-jobs'])
  })

  test('S6.2 queue-order-notices', async ({ page }) => {
    const mock = await mockApi(page)
    // Queue: the plane's start order, not priority order; truncation and holds kept.
    mock.queue = { ...mock.queue, truncated: true }
    await page.goto('/projects/p-alpha/work')
    const panel = page.getByRole('region', { name: /^Queue/ })
    await expect(panel.getByRole('heading', { name: 'Queue (4+)' })).toBeVisible()
    await expect(panel.getByRole('status')).toHaveText(
      'On hold: credential hold: sweeps wait for a new token, Resume or Sweep now.',
    )
    // Holds are amber like the other attention, not the blue of an info notice.
    expect(parseFloat(await style(page, '.queue-holds', 'border-left-width'))).toBeGreaterThanOrEqual(6)
    expect(await style(page, '.queue-holds', 'border-left-color')).toBe(AMBER)
    expect(await style(page, '.queue-holds', 'background-color')).toBe(AMBER_BG)
    const rows = panel.locator('tbody tr')
    await expect(rows.locator('td:first-child')).toHaveText(['1', '2', '3', '4'])
    await expect(rows.locator('td:nth-child(4) .priority')).toHaveText(['P0', 'P1', 'P2', 'P1'])
    const waiting = await rows.locator('.queue-waiting').evaluateAll((els) =>
      els.map((el) => ({ weight: getComputedStyle(el).fontWeight, color: getComputedStyle(el).color })),
    )
    const muted = await style(page, '.muted', 'color')
    expect(waiting.every((w) => w.weight === '600' && w.color !== muted)).toBe(true)
    // The held review's reason stands out from the other waits.
    expect(waiting[3].color).not.toBe(waiting[0].color)
  })

  // 390px phone width, and 1280×900 at 200% zoom (a 640×450 CSS viewport).
  for (const size of [
    { width: 390, height: 844 },
    { width: 640, height: 450 },
  ]) {
    test(`S6.3 project-mobile-zoom (${size.width}x${size.height})`, async ({ page }) => {
      await page.setViewportSize(size)
      const mock = await mockApi(page)
      addLongProjectWork(mock)
      const overflow = () =>
        page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

      await page.goto('/projects/p-alpha/work')
      const panel = page.getByRole('region', { name: /^Queue/ })
      await expect(panel.getByRole('heading', { name: 'Queue (5)' })).toBeVisible()
      await page.waitForLoadState('networkidle')
      expect(await overflow()).toBe(0)
      // Every queued item, its long target, priority and wait are on the page,
      // and the table fits its panel without a side scroller.
      const long = panel.locator('tbody tr').nth(4)
      await expect(long.getByRole('link', { name: `acme/${LONG_WORD}#77` })).toBeVisible()
      await expect(long.locator('.queue-priority--inline')).toHaveText('priority P0')
      await expect(long.locator('.queue-priority--inline .priority')).toBeVisible()
      await expect(long.locator('.queue-waiting')).toBeVisible()
      const wrap = await panel
        .locator('.table-wrap')
        .evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth, right: el.getBoundingClientRect().right }))
      expect(wrap.scroll).toBeLessThanOrEqual(wrap.client)
      expect(wrap.right).toBeLessThanOrEqual(size.width)
      await expect(page.getByRole('region', { name: 'Needs a human' })).toHaveCount(0)

    })
  }
})

// Runs in the page: the main region's width between its gutters.
function mainContentWidth(): number {
  const main = document.querySelector('main')!
  const cs = getComputedStyle(main)
  return main.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
}

const SHELL_ROUTES = [
  '/',
  '/orgs',
  '/orgs/800',
  '/projects/new',
  '/projects/p-alpha',
  '/projects/p-alpha/pulls',
  '/projects/p-alpha/jobs',
  '/projects/p-alpha/settings',
  '/projects/p-alpha/advanced',
  '/projects/p-alpha/authoring',
  '/runners',
  '/runners/new',
  '/runners/r-mini/edit',
  '/jobs',
  '/jobs/j-live',
]

// Runs in the page: the sidebar has local graphite-surface tokens.
function fgToken(): string {
  const probe = document.createElement('span')
  probe.style.color = 'var(--fg)'
  document.querySelector('nav[aria-label="Main"]')!.append(probe)
  const color = getComputedStyle(probe).color
  probe.remove()
  return color
}

// Runs in the page: the indication a navigation link paints.
function linkIndication(el: Element) {
  const cs = getComputedStyle(el)
  return {
    line: cs.textDecorationLine,
    borders: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth],
    borderColor: cs.borderColor,
    radius: cs.borderRadius,
    color: cs.color,
    background: cs.backgroundColor,
  }
}

const TRANSPARENT = 'rgba(0, 0, 0, 0)'
// The main navigation is one flat list on every viewport.
const NAV_LABELS = ['Chat', 'Overview', 'Projects', 'Jobs', 'Runners', 'Organisations']

// Runs in the page: the focused element's name as a keyboard user hears it
// (the brand and the account avatar carry theirs in aria-label).
function activeName(): string {
  const el = document.activeElement
  return el?.getAttribute('aria-label') ?? el?.textContent?.trim() ?? ''
}
// Spec 024 US6: the one value the console keeps in browser storage.
const SIDEBAR_KEY = 'autop.sidebar.collapsed.v1'

// Runs in the page: everything in web storage.
function readStorage() {
  return { local: { ...localStorage }, session: { ...sessionStorage } }
}

test.describe('US3 responsive shell', () => {
  for (const width of [1280, 1920]) {
    test(`S3.1 desktop-width-readable-sections (${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await mockApi(page)

      // Dashboard and table routes: brand top left, account top right, the
      // navigation a narrow column of stacked links at the left, and the
      // content beside it wide enough for panels and tables.
      for (const path of ['/', '/jobs', '/orgs']) {
        await page.goto(path)
        await expect(page.locator('main h1')).toBeVisible()
        // Overview has problem panels and Organisations has compact rows.
        const contentSelector = path === '/' ? 'main .attention__group' : path === '/orgs' ? 'main .org-list' : 'main .table'
        await expect(page.locator(contentSelector).first()).toBeVisible()
        await expect(page.locator('header.topbar .brand')).toHaveCount(1)
        await expect(page.locator('header.topbar .nav__link')).toHaveCount(0)
        const shell = await page.evaluate(() => {
          const box = (el: Element) => {
            const r = el.getBoundingClientRect()
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }
          }
          const topbar = document.querySelector('header.topbar')!
          return {
            vw: document.documentElement.clientWidth,
            rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
            gutter: parseFloat(getComputedStyle(topbar).paddingRight),
            topbar: box(topbar),
            brand: box(document.querySelector('.brand')!),
            account: box(document.querySelector('.account')!),
            // The task action stays in the bar; profile is in the sidebar footer.
            task: box(document.querySelector('.account .chat-new')!),
            avatar: box(document.querySelector('.nav__footer .account-menu__toggle')!),
            nav: box(document.querySelector('nav[aria-label="Main"]')!),
            links: [...document.querySelectorAll('.nav__link')].map((el) => ({ ...box(el), text: el.textContent })),
          }
        })
        expect(shell.account.top, path).toBeGreaterThanOrEqual(shell.topbar.top - 0.5)
        expect(shell.account.bottom, path).toBeLessThanOrEqual(shell.topbar.bottom + 0.5)
        expect(shell.account.left, path).toBeGreaterThanOrEqual(shell.brand.right)
        expect(shell.account.right, path).toBeLessThanOrEqual(shell.vw + 0.5)
        expect(shell.task.right, path).toBeGreaterThanOrEqual(shell.vw - shell.gutter - 0.5)
        expect(shell.task.right, path).toBeLessThanOrEqual(shell.vw - shell.gutter + 0.5)
        expect(shell.avatar.left, path).toBeGreaterThanOrEqual(shell.nav.left)
        expect(shell.avatar.right, path).toBeLessThanOrEqual(shell.nav.right)
        expect(shell.avatar.top, path).toBeGreaterThan(shell.links.at(-1)!.bottom)
        expect(shell.nav.width, path).toBeLessThanOrEqual(14 * shell.rem)
        expect(shell.nav.left, path).toBe(0)
        expect(shell.links.map((l) => l.text), path).toEqual(NAV_LABELS)
        expect(new Set(shell.links.map((l) => l.left)).size, path).toBe(1)
        const tops = shell.links.map((l) => l.top)
        expect(new Set(tops).size, path).toBe(NAV_LABELS.length)
        expect([...tops].sort((a, b) => a - b), path).toEqual(tops)
        const content = await page.evaluate(mainContentWidth)
        expect(content, path).toBeGreaterThanOrEqual(0.75 * width)
        expect(shell.nav.width + content, path).toBeGreaterThanOrEqual(0.9 * width)
        const wide = path === '/'
          ? 'main .attention__group--lead'
          : path === '/orgs' ? 'main .org-list' : 'main .table-wrap'
        const wraps = await page.locator(wide).evaluateAll((els) => els.map((el) => el.clientWidth))
        expect(Math.max(...wraps), path).toBeGreaterThanOrEqual(0.9 * content)
      }

      // Form routes: every form is at most 48rem, prose at most 75ch, and the
      // limits are what bind on a wide screen.
      let boundForms = 0
      let boundProse = 0
      let boxes = 0
      const formRoutes = ['/projects/new', '/projects/p-alpha/settings', '/runners/new', '/runners/r-mini/edit', '/jobs']
      for (const path of [...formRoutes, '/projects/p-alpha/jobs']) {
        await page.goto(path)
        await expect(page.locator('main h1')).toBeVisible()
        if (path === '/projects/p-alpha/jobs') await page.getByRole('button', { name: 'Implement issue' }).click()
        await page.waitForLoadState('networkidle')
        const report = await page.evaluate(() => {
          const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
          const shown = (el: Element) => el.getBoundingClientRect().width > 0
          const forms = [...document.querySelectorAll('main form')].filter(shown).map((el) => ({
            width: el.getBoundingClientRect().width,
            max: 48 * rem,
          }))
          const prose = [...document.querySelectorAll('main p:not(.panel, .form-error), main .steps')].filter(shown).map((el) => {
            // Out of flow, so a flex or grid parent cannot shrink the probe.
            const probe = document.createElement('span')
            probe.style.cssText = 'position:absolute;width:75ch;height:0;visibility:hidden'
            el.append(probe)
            const max = probe.getBoundingClientRect().width
            probe.remove()
            return { width: el.getBoundingClientRect().width, max }
          })
          // Paragraphs drawn as boxes (notices, errors) are not prose: they
          // span their container like the panels beside them.
          const boxed = [...document.querySelectorAll('main p.panel, main p.form-error')].filter(shown).map((el) => {
            const parent = el.parentElement!
            const cs = getComputedStyle(parent)
            const container = parent.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
            return { width: el.getBoundingClientRect().width, container }
          })
          return { forms, prose, boxed }
        })
        for (const form of report.forms) expect(form.width, `${path} form`).toBeLessThanOrEqual(form.max + 0.5)
        for (const p of report.prose) expect(p.width, `${path} paragraph`).toBeLessThanOrEqual(p.max + 0.5)
        for (const box of report.boxed) expect(box.width, `${path} boxed paragraph`).toBeGreaterThanOrEqual(box.container - 0.5)
        boxes += report.boxed.length
        const bound = report.forms.filter((f) => Math.abs(f.width - f.max) < 0.5).length
        if (formRoutes.includes(path)) expect(bound, `${path} form at 48rem`).toBeGreaterThan(0)
        boundForms += bound
        boundProse += report.prose.filter((p) => Math.abs(p.width - p.max) < 0.5).length
      }
      expect(boundForms).toBeGreaterThan(0)
      expect(boundProse).toBeGreaterThan(0)
      expect(boxes).toBeGreaterThan(0)
    })
  }

  // Above 40rem the column and the brand/account row show, and the column
  // narrows so the content still takes at least 75% of the viewport.
  test('S3.1 desktop-width-readable-sections (40rem to 80rem)', async ({ page }) => {
    await mockApi(page)
    for (const width of [640, 641, 720, 800, 801, 900, 1024, 1040, 1041, 1100, 1200, 1279]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/jobs')
      await expect(page.locator('main h1')).toBeVisible()
      const nav = page.locator('nav[aria-label="Main"]')
      const drawer = width <= 640
      await expect(page.getByRole('button', { name: 'Menu', exact: true }), `${width}px`).toBeVisible({ visible: drawer })
      await expect(nav, `${width}px`).toBeVisible({ visible: !drawer })
      const report = await page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
        return {
          rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          nav: box('nav[aria-label="Main"]'),
          topbar: box('header.topbar'),
          brand: box('.brand'),
          account: box('.account'),
          links: [...document.querySelectorAll('.nav__link')].map((el) => el.scrollWidth - el.clientWidth),
        }
      })
      const content = await page.evaluate(mainContentWidth)
      expect(report.overflow, `${width}px`).toBe(0)
      expect(content, `${width}px`).toBeGreaterThanOrEqual(0.75 * width)
      if (!drawer) {
        expect(report.nav.left, `${width}px`).toBe(0)
        expect(report.nav.width, `${width}px`).toBeLessThanOrEqual(14 * report.rem)
        expect(report.nav.width + content, `${width}px`).toBeGreaterThanOrEqual(0.9 * width)
        expect(report.links, `${width}px`).toEqual(Array(NAV_LABELS.length).fill(0))
        expect(report.account.top, `${width}px`).toBeGreaterThanOrEqual(report.topbar.top - 0.5)
        expect(report.account.bottom, `${width}px`).toBeLessThanOrEqual(report.topbar.bottom + 0.5)
        expect(report.account.left, `${width}px`).toBeGreaterThanOrEqual(report.brand.right)
        expect(report.account.right, `${width}px`).toBeLessThanOrEqual(width + 0.5)
      }
    }
  })

  test('S1.2 outlined-selection', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await mockApi(page)
    await page.goto('/')
    await expect(page.locator('main h1')).toBeVisible()
    const fg = await page.evaluate(fgToken)
    const current = page.locator('.nav__link[aria-current="page"]')
    const outlined = { line: 'none', borders: ['1px', '1px', '1px', '1px'], borderColor: fg, radius: '8px', color: fg, background: TRANSPARENT }

    for (const path of SHELL_ROUTES) {
      await page.goto(path)
      await expect(page.locator('main h1')).toBeVisible()
      await expect(current, path).toHaveCount(1)
      expect(await current.evaluate(linkIndication), path).toEqual(outlined)
      // A hovered link takes the foreground colour, never a fill.
      const other = page.locator('.nav__link:not([aria-current])').first()
      await other.hover()
      const hovered = await other.evaluate(linkIndication)
      expect({ color: hovered.color, background: hovered.background }, path).toEqual({ color: fg, background: TRANSPARENT })
      await page.mouse.move(1279, 899)
    }

    // The open drawer indicates the same way.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/runners')
    await expect(page.locator('main h1')).toBeVisible()
    await page.getByRole('button', { name: 'Menu', exact: true }).click()
    await expect(current).toBeVisible()
    await expect(current).toHaveText('Runners')
    expect(await current.evaluate(linkIndication)).toEqual(outlined)

    // Under forced colours the border still marks the selected page.
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.emulateMedia({ forcedColors: 'active' })
    await page.goto('/projects/p-alpha/about')
    await expect(page.locator('main h1')).toBeVisible()
    await expect(current).toHaveText('Projects')
    expect(await current.evaluate((el) => getComputedStyle(el).borderStyle)).toBe('solid')
    expect(await current.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe('none')
  })

  const NARROW = [
    { label: '390px', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
    // A 1280×900 window at 200% zoom lays out a 640×450 CSS-pixel viewport.
    { label: '1280px at 200% zoom', viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 },
  ]
  for (const size of NARROW) {
    test.describe(size.label, () => {
      test.use({ viewport: size.viewport, deviceScaleFactor: size.deviceScaleFactor })

      test(`S3.2 mobile-zoom-long-text (${size.label})`, async ({ page }) => {
        const mock = await mockApi(page)
        addLongLabels(mock)
        const toggle = page.locator('button.menu-toggle')
        const nav = page.locator('nav[aria-label="Main"]')
        let tables = 0
        for (const path of SHELL_ROUTES) {
          await page.goto(path)
          await expect(page.locator('main h1')).toBeVisible()
          await page.waitForLoadState('networkidle')

          // Closed drawer: "Menu" and the brand on the bar, the links hidden.
          await expect(toggle, path).toBeVisible()
          await expect(toggle, path).toHaveAttribute('aria-expanded', 'false')
          const navId = await nav.getAttribute('id')
          expect(navId, path).toBeTruthy()
          await expect(toggle, path).toHaveAttribute('aria-controls', navId!)
          await expect(page.locator('header.topbar .brand'), path).toBeVisible()
          await expect(page.locator('.nav__link')).toHaveCount(NAV_LABELS.length)
          for (const link of await page.locator('.nav__link').all()) await expect(link, path).toBeHidden()

          const report = await page.evaluate(() => {
            const vw = document.documentElement.clientWidth
            const inside = (el: Element) => {
              const r = el.getBoundingClientRect()
              return r.left >= -0.5 && r.right <= vw + 0.5
            }
            const main = getComputedStyle(document.querySelector('main')!)
            const tables = [...document.querySelectorAll('main .table')].map((table) => {
              const wrap = table.closest('.table-wrap')
              return {
                wrapped: !!wrap,
                inside: !!wrap && inside(wrap),
                // The wrapper, not the document, is the horizontal scroller.
                scroller: !!wrap && ['auto', 'scroll'].includes(getComputedStyle(wrap).overflowX),
              }
            })
            const bar = document.querySelector('header.topbar')!.getBoundingClientRect()
            const account = document.querySelector('.account')!.getBoundingClientRect()
            return {
              overflow: document.documentElement.scrollWidth - vw,
              // The account stays on the bar's one row: no account row under it.
              accountInBar: account.top >= bar.top - 0.5 && account.bottom <= bar.bottom + 0.5,
              account: [...document.querySelectorAll('.account__login, .account .btn, .account-menu__toggle')].every(inside),
              // No sidebar column: the content spans the viewport between its gutters.
              spanned: vw - parseFloat(main.paddingLeft) - parseFloat(main.paddingRight),
              tables,
            }
          })
          expect(report.overflow, path).toBe(0)
          expect(report.accountInBar, path).toBe(true)
          expect(report.account, path).toBe(true)
          expect(Math.abs((await page.evaluate(mainContentWidth)) - report.spanned), path).toBeLessThan(0.5)
          // The long login is the avatar's name; its text is out of sight on a phone.
          await expect(page.locator('.account-menu__who strong')).toHaveText(LONG_LOGIN)
          await expect(page.locator('.account-menu__who')).toBeHidden()
          await expect(accountToggle(page)).toBeHidden()
          await expect(page.getByRole('button', { name: 'Sign out' })).toBeHidden()
          for (const table of report.tables) expect(table, path).toEqual({ wrapped: true, inside: true, scroller: true })
          tables += report.tables.length

          // Open drawer: every link inside the viewport, still no overflow.
          await toggle.click()
          await expect(toggle, path).toHaveAttribute('aria-expanded', 'true')
          const open = await page.evaluate(() => {
            const vw = document.documentElement.clientWidth
            return {
              overflow: document.documentElement.scrollWidth - vw,
              linksInside: [...document.querySelectorAll('.nav__link')].every((el) => {
                const r = el.getBoundingClientRect()
                return r.width > 0 && r.left >= -0.5 && r.right <= vw + 0.5
              }),
            }
          })
          expect(open, path).toEqual({ overflow: 0, linksInside: true })
          await expect(accountToggle(page)).toBeVisible()
          await expect(accountToggle(page)).toHaveAccessibleName(`Account: ${LONG_LOGIN}`)
        }
        expect(tables).toBeGreaterThan(3)
        // The long names were actually rendered on the routes above.
        await page.goto('/jobs')
        await expect(page.locator('main')).toContainText(LONG_REPO)
      })

      test(`S1.4 drawer-pointer (${size.label})`, async ({ page }) => {
        await mockApi(page)
        await page.goto('/')
        await expect(page.locator('main h1')).toBeVisible()
        const toggle = page.getByRole('button', { name: 'Menu', exact: true })
        const nav = page.locator('nav[aria-label="Main"]')
        const links = page.locator('.nav__link')

        await toggle.click()
        await expect(toggle).toHaveAttribute('aria-expanded', 'true')
        await expect(nav).toBeVisible()
        await expect(page.locator('.nav-backdrop')).toBeVisible()
        const drawer = await nav.evaluate((el) => {
          const r = el.getBoundingClientRect()
          const vw = document.documentElement.clientWidth
          return {
            vw,
            left: r.left,
            width: r.width,
            overflow: document.documentElement.scrollWidth - vw,
            dim: getComputedStyle(document.querySelector('.nav-backdrop')!).backgroundColor,
            links: [...el.querySelectorAll('.nav__link')].map((l) => {
              const b = l.getBoundingClientRect()
              return { left: b.left, top: b.top, right: b.right }
            }),
          }
        })
        expect(drawer.left).toBe(0)
        expect(drawer.width).toBeLessThanOrEqual(0.85 * drawer.vw + 0.5)
        expect(drawer.overflow).toBe(0)
        expect(drawer.dim).toBe('rgba(0, 0, 0, 0.5)')
        expect(new Set(drawer.links.map((l) => l.left)).size).toBe(1)
        expect(new Set(drawer.links.map((l) => l.top)).size).toBe(NAV_LABELS.length)
        expect(drawer.links.every((l) => l.right <= drawer.vw)).toBe(true)

        // Choosing a page closes the drawer and focuses the new heading.
        await nav.getByRole('link', { name: 'Runners' }).click()
        await expect(page).toHaveURL('/runners')
        await expect(toggle).toHaveAttribute('aria-expanded', 'false')
        for (const link of await links.all()) await expect(link).toBeHidden()
        await expect(page.locator('main h1')).toHaveText('Runners')
        await expect(page.locator('main h1')).toBeFocused()
        await expect(nav.locator('[aria-current="page"]')).toHaveText(['Runners'])

        // A tap outside the drawer, on the backdrop, closes it in place.
        await toggle.click()
        await expect(toggle).toHaveAttribute('aria-expanded', 'true')
        await page.locator('.nav-backdrop').click({ position: { x: drawer.vw - 10, y: 200 } })
        await expect(toggle).toHaveAttribute('aria-expanded', 'false')
        await expect(nav).toBeHidden()
        await expect(page).toHaveURL('/runners')
        await expect(toggle).toBeFocused()

        // "Menu" stays above the open drawer, so pressing it again closes it.
        await toggle.click()
        await expect(toggle).toHaveAttribute('aria-expanded', 'true')
        await toggle.click()
        await expect(toggle).toHaveAttribute('aria-expanded', 'false')
        await expect(nav).toBeHidden()
        await expect(toggle).toBeFocused()

        // A pointer interaction inside the drawer (a tap on its padding, which
        // leaves focus on the body) keeps its focus cycle active.
        await toggle.click()
        const padding = async () => {
          await nav.click({ position: { x: 4, y: 4 } })
          expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
        }
        await padding()
        await page.keyboard.press('Tab')
        await expect(nav.getByRole('link', { name: 'Chat' })).toBeFocused()
        await padding()
        await page.keyboard.press('Shift+Tab')
        await expect(accountToggle(page)).toBeFocused()
        await page.keyboard.press('Tab')
        await expect(nav.getByRole('link', { name: 'Chat' })).toBeFocused()
        await expect(toggle).toHaveAttribute('aria-expanded', 'true')
        await page.keyboard.press('Escape')
        await expect(toggle).toHaveAttribute('aria-expanded', 'false')

        // Back and Forward close the drawer, and it stays closed on return.
        await toggle.click()
        await expect(toggle).toHaveAttribute('aria-expanded', 'true')
        await page.goBack()
        await expect(page).toHaveURL('/')
        await expect(toggle).toHaveAttribute('aria-expanded', 'false')
        await expect(page.locator('main h1')).toHaveText('Overview')
        // Focus is on "Menu" or the new heading, never on a hidden link.
        expect(await page.evaluate(() => document.activeElement?.matches('button.menu-toggle, main h1'))).toBe(true)
        await page.goForward()
        await expect(page).toHaveURL('/runners')
        await expect(page.locator('main h1')).toHaveText('Runners')
        await expect(toggle).toHaveAttribute('aria-expanded', 'false')
        await expect(nav).toBeHidden()

        // Choosing the current page closes the drawer and keeps focus visible on "Menu".
        await toggle.click()
        await nav.getByRole('link', { name: 'Runners' }).click()
        await expect(toggle).toHaveAttribute('aria-expanded', 'false')
        await expect(toggle).toBeFocused()

        // Widening past the drawer breakpoint closes it.
        await toggle.click()
        await expect(toggle).toHaveAttribute('aria-expanded', 'true')
        await page.setViewportSize({ width: 1280, height: 900 })
        await expect(page.locator('button.menu-toggle')).toHaveAttribute('aria-expanded', 'false')
      })
    })
  }

  test('S1.5 drawer-keyboard', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await mockApi(page)
    await page.goto('/')
    await expect(page.locator('main h1')).toBeVisible()
    const toggle = page.getByRole('button', { name: 'Menu', exact: true })
    const nav = page.locator('nav[aria-label="Main"]')
    const link = (name: string) => nav.getByRole('link', { name, exact: true })
    const ringed = async (name: string) => {
      await expect(link(name)).toBeFocused()
      expect(await link(name).evaluate((el) => getComputedStyle(el).outlineStyle), name).toBe('solid')
    }

    for (let stop = 0; stop < 4 && !(await toggle.evaluate((el) => el === document.activeElement)); stop++) {
      await page.keyboard.press('Tab')
    }
    await expect(toggle).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    // The drawer opens on its first link; the combined profile button is its last stop.
    const [first, ...rest] = NAV_LABELS
    await ringed(first)

    // Tab stays inside the open drawer and wraps; Shift+Tab wraps back.
    for (const name of rest) {
      await page.keyboard.press('Tab')
      await ringed(name)
    }
    await page.keyboard.press('Tab')
    await expect(accountToggle(page)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByLabel('Workspace', { exact: true })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(accountToggle(page)).toBeFocused()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('group', { name: 'Account' })).toBeHidden()
    await page.keyboard.press('Tab')
    await ringed(first)
    await page.keyboard.press('Shift+Tab')
    await expect(accountToggle(page)).toBeFocused()

    // Escape closes and returns focus to "Menu".
    await page.keyboard.press('Escape')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(toggle).toBeFocused()
    await expect(link('Overview')).toBeHidden()

    // Following a link from the keyboard closes the drawer on the new page.
    await page.keyboard.press('Enter')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await ringed(first)
    await page.keyboard.press('Shift+Tab')
    await expect(accountToggle(page)).toBeFocused()
    for (const name of ['Organisations', 'Runners', 'Jobs']) {
      await page.keyboard.press('Shift+Tab')
      await ringed(name)
    }
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL('/jobs')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(page.locator('main h1')).toHaveText('Jobs')
    await expect(page.locator('main h1')).toBeFocused()
  })

  for (const width of [1280, 390]) {
    test(`S3.3 shell-keyboard-navigation (${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      const mock = await mockApi(page)
      const narrow = width === 390

      // The session banner renders after the bar (which holds New Task on
      // every width) and before the content, across the full width. A GitHub
      // banner stays until dismissed (an outage banner clears itself on the
      // next successful answer, so it is a race here).
      mock.failures[`GET /api/v1/workspaces/${WS}/runners`] = { status: 502, detail: 'GitHub unavailable' }
      await page.goto('/')
      await expect(page.locator('.banner')).toBeVisible()
      const banner = await page.locator('.banner').evaluate((el) => {
        const r = el.getBoundingClientRect()
        const bar = document.querySelector('header.topbar')!
        return {
          afterBar: !!(bar.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING),
          before: el.nextElementSibling?.tagName,
          belowBar: r.top >= bar.getBoundingClientRect().bottom - 0.5,
          belowAccount: r.top >= document.querySelector('.account')!.getBoundingClientRect().bottom - 0.5,
          left: r.left,
          width: r.width,
          vw: document.documentElement.clientWidth,
        }
      })
      expect(banner.afterBar).toBe(true)
      expect(banner.before).toBe('MAIN')
      expect(banner.belowBar).toBe(true)
      expect(banner.belowAccount).toBe(true)
      expect(banner.left).toBe(0)
      expect(banner.width).toBe(banner.vw)
      delete mock.failures[`GET /api/v1/workspaces/${WS}/runners`]

      // From the top, Tab walks skip link, (Menu), brand, New Task,
      // then the desktop sidebar links, profile/workspace button and collapse
      // toggle before reaching the content.
      await page.goto('/')
      await expect(page.locator('main h1')).toBeVisible()
      const expected = narrow
        ? ['Skip to content', 'Menu', 'Autop', '＋ New Task']
        : ['Skip to content', 'Autop', '＋ New Task', ...NAV_LABELS, 'Account: maria', 'Collapse menu']
      const stops: string[] = []
      for (let i = 0; i < expected.length; i++) {
        await page.keyboard.press('Tab')
        stops.push(await page.evaluate(activeName))
      }
      expect(stops).toEqual(expected)
      await page.keyboard.press('Tab')
      expect(await page.evaluate(() => !!document.activeElement?.closest('main'))).toBe(true)

      // The skip link is the first stop and takes the keyboard into the content.
      await page.goto('/')
      await expect(page.locator('main h1')).toBeVisible()
      await page.keyboard.press('Tab')
      const skip = page.getByRole('link', { name: 'Skip to content' })
      await expect(skip).toBeFocused()
      expect(await skip.evaluate((el) => el.getBoundingClientRect().left)).toBeGreaterThanOrEqual(0)
      // Nothing (such as the phone top bar) is painted over the focused link.
      expect(
        await skip.evaluate((el) => {
          const r = el.getBoundingClientRect()
          return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el
        }),
      ).toBe(true)
      await page.keyboard.press('Enter')
      await page.keyboard.press('Tab')
      expect(await page.evaluate(() => !!document.activeElement?.closest('main'))).toBe(true)

      // Each main navigation link is reached from the content by keyboard
      // (backwards on desktop; through "Menu" and the drawer on a phone), with
      // a visible ring, and following it focuses the new page's heading and
      // marks it current.
      const nav = page.locator('nav[aria-label="Main"]')
      const toggle = page.getByRole('button', { name: 'Menu', exact: true })
      const focused = (el: Element) => el === document.activeElement
      for (const [label, path, title] of [
        ['Jobs', '/jobs', 'Jobs'],
        ['Runners', '/runners', 'Runners'],
        ['Organisations', '/orgs', 'Organisations'],
      ]) {
        if (narrow) {
          for (let stop = 0; stop < 8 && !(await toggle.evaluate(focused)); stop++) await page.keyboard.press('Shift+Tab')
          await expect(toggle).toBeFocused()
          await page.keyboard.press('Enter')
          await expect(toggle).toHaveAttribute('aria-expanded', 'true')
        }
        const link = nav.getByRole('link', { name: label })
        for (let stop = 0; stop < 8 && !(await link.evaluate(focused)); stop++) {
          await page.keyboard.press(narrow ? 'Tab' : 'Shift+Tab')
        }
        await expect(link).toBeFocused()
        expect(await link.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid')
        await page.keyboard.press('Enter')
        await expect(page).toHaveURL(path)
        await expect(page.locator('main h1')).toHaveText(title)
        await expect(page.locator('main h1')).toBeFocused()
        await expect(nav.locator('[aria-current="page"]')).toHaveText([label])
      }

      // The drawer opens on its first link; the desktop column ends on its
      // collapse toggle, after the combined profile/workspace button. Its
      // panel focuses the workspace picker, followed by Sign out.
      const signOutButton = page.getByRole('button', { name: 'Sign out' })
      const workspace = page.getByLabel('Workspace')
      if (narrow) {
        await toggle.click()
        await expect(nav.getByRole('link', { name: NAV_LABELS[0], exact: true })).toBeFocused()
        await page.keyboard.press('Escape')
      } else {
        await nav.getByRole('link', { name: 'Organisations', exact: true }).focus()
        await page.keyboard.press('Tab')
        await expect(accountToggle(page)).toBeFocused()
        await page.keyboard.press('Tab')
        await expect(page.getByRole('button', { name: 'Collapse menu' })).toBeFocused()
      }
      await expect(workspace).toBeHidden()
      await expect(signOutButton).toBeHidden()
      if (narrow) await toggle.click()
      await nav.getByRole('link', { name: 'Organisations', exact: true }).focus()
      await page.keyboard.press('Tab')
      const avatar = accountToggle(page)
      await expect(avatar).toBeFocused()
      expect(await avatar.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid')
      await page.keyboard.press('Enter')
      await expect(avatar).toHaveAttribute('aria-expanded', 'true')
      await expect(workspace).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(signOutButton).toBeFocused()
      expect(await signOutButton.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid')
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL(/\/signin\?signed_out=1$/)
      expect(mock.mutations().map((r) => `${r.method} ${r.url.pathname}`)).toEqual(['POST /api/v1/session/logout'])
    })
  }
})

// Spec 015 US2: an icon on every navigation link, and a desktop sidebar that
// collapses to an icon rail (remembered across reloads since spec 024 US6).

// Runs in the page: each navigation link's children, icon and label.
function readNavLinks() {
  return [...document.querySelectorAll('.nav__link')].map((el) => {
    const label = el.querySelector('.nav__label')
    const box = label?.getBoundingClientRect()
    const cs = label ? getComputedStyle(label) : null
    return {
      children: [...el.children].map((c) => `${c.tagName.toLowerCase()}.${c.getAttribute('class')}`),
      icons: el.querySelectorAll('svg').length,
      ariaHidden: el.querySelector('svg')?.getAttribute('aria-hidden') ?? null,
      markup: el.querySelector('svg')?.innerHTML ?? '',
      title: el.getAttribute('title'),
      label: el.textContent,
      labelBox: { width: box?.width ?? 0, height: box?.height ?? 0, clipped: cs?.clip !== 'auto' },
    }
  })
}

// Runs in the page: the navigation's width and the document's overflow.
function readNavGeometry() {
  return {
    rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
    nav: document.querySelector('nav[aria-label="Main"]')!.getBoundingClientRect().width,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }
}

// Runs in the page: the rule and fill a rail link paints.
function railIndication(el: Element) {
  const cs = getComputedStyle(el)
  return {
    width: cs.borderBottomWidth,
    borders: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth],
    radius: cs.borderRadius,
    style: cs.borderBottomStyle,
    rule: cs.borderBottomColor,
    color: cs.color,
    background: cs.backgroundColor,
    line: cs.textDecorationLine,
  }
}

test.describe('Spec 015 US2 navigation icons and collapsible rail', () => {
  const expectIcons = async (page: Page, where: string) => {
    const nav = page.locator('nav[aria-label="Main"]')
    const links = await page.evaluate(readNavLinks)
    expect(links.map((l) => l.label), where).toEqual(NAV_LABELS)
    for (const link of links) {
      expect({ children: link.children, icons: link.icons, ariaHidden: link.ariaHidden }, `${where} ${link.label}`).toEqual({
        children: ['svg.nav__icon', 'span.nav__label'],
        icons: 1,
        ariaHidden: 'true',
      })
      expect(link.markup, `${where} ${link.label}`).not.toBe('')
    }
    // Every page has its own glyph.
    expect(new Set(links.map((l) => l.markup)).size, where).toBe(NAV_LABELS.length)
    for (const name of NAV_LABELS) {
      const link = nav.getByRole('link', { name, exact: true })
      await expect(link, `${where} ${name}`).toHaveCount(1)
      await expect(link, `${where} ${name}`).toHaveAccessibleName(name)
      await expect(link.locator('svg.nav__icon'), `${where} ${name}`).toBeVisible()
    }
  }

  test('S2.1 nav-icons', async ({ page }) => {
    const requests: { type: string; path: string }[] = []
    page.on('request', (r) => requests.push({ type: r.resourceType(), path: new URL(r.url()).pathname }))
    await page.setViewportSize({ width: 1280, height: 900 })
    await mockApi(page)
    await page.goto('/')
    await expect(page.locator('main h1')).toBeVisible()
    await page.waitForLoadState('networkidle')
    const atLoad = requests.length
    await expectIcons(page, '1280px')

    // The open phone drawer shows the same icons beside the same labels.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Menu', exact: true }).click()
    await expect(page.locator('nav[aria-label="Main"]')).toBeVisible()
    await expectIcons(page, '390px drawer')
    await page.waitForLoadState('networkidle')

    // The icons are bundled markup: nothing is fetched for them after load,
    // and the load itself fetched only the favicon and the console's fonts.
    const after = requests.slice(atLoad).filter((r) => ['image', 'font'].includes(r.type) || r.path.endsWith('.svg'))
    expect(after).toEqual([])
    const assets = requests.filter((r) => ['image', 'font'].includes(r.type) || r.path.endsWith('.svg'))
    for (const asset of assets) expect(['/favicon.svg', ...FONT_FILES], asset.type).toContain(asset.path)
  })

  test('S2.2 sidebar-collapse', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await mockApi(page)
    await page.goto('/')
    await expect(page.locator('main h1')).toBeVisible()
    const nav = page.locator('nav[aria-label="Main"]')
    const collapse = page.getByRole('button', { name: 'Collapse menu' })
    const expand = page.getByRole('button', { name: 'Expand menu' })

    await expect(collapse).toBeVisible()
    await expect(collapse).toHaveAttribute('aria-expanded', 'true')
    const navId = await nav.getAttribute('id')
    expect(navId).toBeTruthy()
    await expect(collapse).toHaveAttribute('aria-controls', navId!)

    // Collapsed: a rail of icons at most 4rem wide; the labels are hidden from
    // sight yet stay each link's name and its tooltip; the toggle keeps focus.
    await collapse.click()
    await expect(expand).toBeFocused()
    await expect(expand).toHaveAttribute('aria-expanded', 'false')
    await expect(expand).toHaveAttribute('aria-controls', navId!)
    await expect(collapse).toHaveCount(0)
    const rail = await page.evaluate(readNavGeometry)
    expect(rail.nav).toBeLessThanOrEqual(4 * rail.rem)
    expect(rail.overflow).toBe(0)
    const links = await page.evaluate(readNavLinks)
    for (const link of links) {
      expect(link.labelBox, link.label!).toEqual({ width: 1, height: 1, clipped: true })
      expect(link.title, link.label!).toBe(link.label)
    }
    for (const name of NAV_LABELS) {
      await expect(nav.getByRole('link', { name, exact: true })).toHaveAccessibleName(name)
      await expect(nav.getByRole('link', { name, exact: true }).locator('svg.nav__icon')).toBeVisible()
    }
    // The icons stack in one column inside the rail.
    const icons = await nav.locator('.nav__icon').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect()
        return { left: r.left, top: r.top, right: r.right }
      }),
    )
    expect(new Set(icons.map((i) => i.left)).size).toBe(1)
    expect(new Set(icons.map((i) => i.top)).size).toBe(NAV_LABELS.length)
    expect(icons.every((i) => i.right <= rail.nav)).toBe(true)
    expect(await page.evaluate(mainContentWidth)).toBeGreaterThanOrEqual(0.85 * 1280)

    // Expanded again: the sidebar, its visible labels and no tooltips.
    await expand.click()
    await expect(collapse).toBeFocused()
    await expect(collapse).toHaveAttribute('aria-expanded', 'true')
    const sidebar = await page.evaluate(readNavGeometry)
    expect(sidebar.nav).toBeLessThanOrEqual(14 * sidebar.rem)
    expect(sidebar.nav).toBeGreaterThan(4 * sidebar.rem)
    for (const link of await page.evaluate(readNavLinks)) {
      expect(link.labelBox.width, link.label!).toBeGreaterThan(1)
      expect(link.title, link.label!).toBeNull()
    }
    for (const name of NAV_LABELS) await expect(nav.getByText(name, { exact: true })).toBeVisible()
  })

  // SC-001 on every console route: the rail is at most 4rem and the content
  // takes at least 85% of the window, back to the sidebar when expanded.
  for (const width of [1280, 1920]) {
    test(`S2.2 sidebar-collapse geometry on every route (${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await mockApi(page)
      for (const path of SHELL_ROUTES) {
        await page.goto(path)
        await expect(page.locator('main h1')).toBeVisible()
        await page.getByRole('button', { name: 'Collapse menu' }).click()
        await expect(page.getByRole('button', { name: 'Expand menu' }), path).toBeVisible()
        const rail = await page.evaluate(readNavGeometry)
        expect(rail.nav, path).toBeLessThanOrEqual(4 * rail.rem)
        expect(rail.overflow, path).toBe(0)
        expect(await page.evaluate(mainContentWidth), path).toBeGreaterThanOrEqual(0.85 * width)

        await page.getByRole('button', { name: 'Expand menu' }).click()
        await expect(page.getByRole('button', { name: 'Collapse menu' }), path).toBeVisible()
        const sidebar = await page.evaluate(readNavGeometry)
        expect(sidebar.nav, path).toBeLessThanOrEqual(14 * sidebar.rem)
        expect(sidebar.nav, path).toBeGreaterThan(4 * sidebar.rem)
        expect(sidebar.overflow, path).toBe(0)
        expect(await page.evaluate(mainContentWidth), path).toBeGreaterThanOrEqual(0.75 * width)
      }
    })
  }

  test('S2.3 rail-indication', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await mockApi(page)
    await page.goto('/')
    await expect(page.locator('main h1')).toBeVisible()
    const fg = await page.evaluate(fgToken)
    const current = page.locator('.nav__link[aria-current="page"]')
    const ruled = { width: '1px', borders: ['1px', '1px', '1px', '1px'], radius: '8px', style: 'solid', rule: fg, color: fg, background: TRANSPARENT, line: 'none' }

    // Collapsed once, the rail is remembered on every later route (spec 024 US6).
    for (const [n, path] of SHELL_ROUTES.entries()) {
      await page.goto(path)
      await expect(page.locator('main h1')).toBeVisible()
      if (n === 0) await page.getByRole('button', { name: 'Collapse menu' }).click()
      await expect(page.getByRole('button', { name: 'Expand menu' })).toBeVisible()
      await expect(current, path).toHaveCount(1)
      expect(await current.evaluate(railIndication), path).toEqual(ruled)
      // A hovered link takes the foreground colour, never a fill or a rule.
      const other = page.locator('.nav__link:not([aria-current])').first()
      await other.hover()
      const hovered = await other.evaluate(railIndication)
      expect({ color: hovered.color, background: hovered.background, rule: hovered.rule }, path).toEqual({
        color: fg,
        background: TRANSPARENT,
        rule: TRANSPARENT,
      })
      await page.mouse.move(1279, 899)
      const fills = await page.locator('.nav__link').evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor))
      expect(fills, path).toEqual(Array(NAV_LABELS.length).fill(TRANSPARENT))
    }

    // Expanded again, the same rounded border marks the selected item.
    await page.getByRole('button', { name: 'Expand menu' }).click()
    await expect(current).toHaveText('Jobs')
    expect(await current.evaluate(linkIndication)).toEqual({
      line: 'none',
      borders: ['1px', '1px', '1px', '1px'],
      borderColor: fg,
      radius: '8px',
      color: fg,
      background: TRANSPARENT,
    })
    const other = page.locator('.nav__link:not([aria-current])').first()
    await other.hover()
    const hovered = await other.evaluate(linkIndication)
    expect({ color: hovered.color, background: hovered.background }).toEqual({ color: fg, background: TRANSPARENT })

    // Under forced colours the rule, a border, still marks the page in the rail.
    await page.emulateMedia({ forcedColors: 'active' })
    await page.goto('/projects/p-alpha/about')
    await expect(page.locator('main h1')).toBeVisible()
    await page.getByRole('button', { name: 'Collapse menu' }).click()
    await expect(current).toHaveAccessibleName('Projects')
    const forced = await current.evaluate(railIndication)
    expect({ width: forced.width, style: forced.style }).toEqual({ width: '1px', style: 'solid' })
    expect(forced.rule).not.toBe(TRANSPARENT)
    // Only the current page is ruled: the other links' rules match the
    // rail's own background, so they paint nothing.
    const nav = await page.locator('nav[aria-label="Main"]').evaluate((el) => getComputedStyle(el).backgroundColor)
    const others = await page
      .locator('.nav__link:not([aria-current])')
      .evaluateAll((els) => els.map((el) => getComputedStyle(el).borderBottomColor))
    expect(others).toEqual(Array(NAV_LABELS.length - 1).fill(nav))
    expect(forced.rule).not.toBe(nav)
    // Expanded again, so the next page loads expanded (spec 024 US6).
    await page.getByRole('button', { name: 'Expand menu' }).click()

    // On a page longer than the window the toggle stays within reach.
    await page.emulateMedia({ forcedColors: 'none' })
    await page.goto('/jobs/j-live')
    await expect(page.locator('main h1')).toBeVisible()
    for (const size of [
      { width: 1280, height: 600 },
      { width: 700, height: 576 },
    ]) {
      await page.setViewportSize(size)
      for (const name of ['Collapse menu', 'Expand menu']) {
        const toggle = page.getByRole('button', { name })
        await expect(toggle, `${size.width}x${size.height}`).toBeInViewport()
        // Inside the column and below the last link, never over it.
        const box = await toggle.evaluate((el) => {
          const r = el.getBoundingClientRect()
          const nav = el.closest('nav')!.getBoundingClientRect()
          const last = [...el.closest('nav')!.querySelectorAll('.nav__link')].at(-1)!.getBoundingClientRect()
          return { left: r.left >= nav.left, right: r.right <= nav.right - 1, below: r.top >= last.bottom }
        })
        expect(box, `${size.width}x${size.height} ${name}`).toEqual({ left: true, right: true, below: true })
        await toggle.click()
      }
    }
  })

  test('S2.4 keyboard-order-with-toggle', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await mockApi(page)
    await page.goto('/')
    await expect(page.locator('main h1')).toBeVisible()
    const sequence = (toggle: string) => ['Skip to content', 'Autop', '＋ New Task', ...NAV_LABELS, 'Account: maria', toggle]
    const stop = () =>
      page.evaluate(() => ({
        name: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.trim() ?? '',
        ring: getComputedStyle(document.activeElement!).outlineStyle,
      }))
    const walk = async (first: { name: string; ring: string }[]) => {
      const stops = first
      while (stops.length < sequence('Collapse menu').length) {
        await page.keyboard.press('Tab')
        stops.push(await stop())
      }
      // The next stop is the first focusable element inside the content.
      await page.keyboard.press('Tab')
      expect(await page.evaluate(() => !!document.activeElement?.closest('main'))).toBe(true)
      expect((await stop()).ring).toBe('solid')
      return stops
    }

    // Expanded, from the top.
    const expanded = await walk([])
    expect(expanded.map((s) => s.name)).toEqual(sequence('Collapse menu'))
    expect(expanded.every((s) => s.ring === 'solid')).toBe(true)

    // Enter on the toggle collapses the rail and keeps focus on it.
    const collapse = page.getByRole('button', { name: 'Collapse menu' })
    const focused = (el: Element) => el === document.activeElement
    for (let n = 0; n < 4 && !(await collapse.evaluate(focused)); n++) await page.keyboard.press('Shift+Tab')
    await expect(collapse).toBeFocused()
    await page.keyboard.press('Enter')
    const expand = page.getByRole('button', { name: 'Expand menu' })
    await expect(expand).toBeFocused()
    await expect(expand).toHaveAttribute('aria-expanded', 'false')
    expect(await expand.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid')

    // Collapsed, the same order from the top with "Expand menu" in its place.
    const skip = page.getByRole('link', { name: 'Skip to content' })
    for (let n = 0; n < 12 && !(await skip.evaluate(focused)); n++) await page.keyboard.press('Shift+Tab')
    await expect(skip).toBeFocused()
    const collapsed = await walk([await stop()])
    expect(collapsed.map((s) => s.name)).toEqual(sequence('Expand menu'))
    expect(collapsed.every((s) => s.ring === 'solid')).toBe(true)

    // Enter again expands it, focus still on the toggle.
    for (let n = 0; n < 4 && !(await expand.evaluate(focused)); n++) await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Enter')
    await expect(collapse).toBeFocused()
    await expect(collapse).toHaveAttribute('aria-expanded', 'true')
  })

  // Spec 024 US6 supersedes spec 015's "this page load only": the desktop
  // choice is remembered in this browser profile, and only after a toggle.
  test('sidebar_preference_survives_reload_and_reopen', async ({ page, context }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await mockApi(page)
    await page.goto('/')
    await expect(page.locator('main h1')).toBeVisible()
    expect(await page.evaluate(readStorage)).toEqual({ local: {}, session: {} })
    const nav = page.locator('nav[aria-label="Main"]')
    const collapse = page.getByRole('button', { name: 'Collapse menu' })
    const expand = page.getByRole('button', { name: 'Expand menu' })

    await collapse.focus()
    await page.keyboard.press('Enter')
    await expect(expand).toBeFocused()
    expect(await expand.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid')
    expect(await page.evaluate(readStorage)).toEqual({ local: { [SIDEBAR_KEY]: 'true' }, session: {} })

    // Collapsed survives navigation, a reload and a second tab of the profile.
    await nav.getByRole('link', { name: 'Runners' }).click()
    await expect(page.locator('main h1')).toHaveText('Runners')
    await expect(expand).toHaveAttribute('aria-expanded', 'false')
    await page.reload()
    await expect(page.locator('main h1')).toHaveText('Runners')
    await expect(expand).toHaveAttribute('aria-expanded', 'false')
    const rail = await page.evaluate(readNavGeometry)
    expect(rail.nav).toBeLessThanOrEqual(4 * rail.rem)
    expect(rail.overflow).toBe(0)
    await expect(nav.locator('[aria-current="page"]')).toHaveAttribute('title', 'Runners')

    const reopened = await context.newPage()
    await reopened.setViewportSize({ width: 1280, height: 900 })
    await mockApi(reopened)
    await reopened.goto('/jobs')
    await expect(reopened.locator('main h1')).toBeVisible()
    await expect(reopened.getByRole('button', { name: 'Expand menu' })).toHaveAttribute('aria-expanded', 'false')
    const reopenedRail = await reopened.evaluate(readNavGeometry)
    expect(reopenedRail.nav).toBeLessThanOrEqual(4 * reopenedRail.rem)
    await reopened.close()

    // Expanding is remembered the same way, with the toggle's name, state
    // and focus intact.
    await expand.focus()
    await page.keyboard.press('Enter')
    await expect(collapse).toBeFocused()
    await expect(collapse).toHaveAttribute('aria-expanded', 'true')
    expect(await page.evaluate(readStorage)).toEqual({ local: { [SIDEBAR_KEY]: 'false' }, session: {} })
    await page.reload()
    await expect(page.locator('main h1')).toBeVisible()
    await expect(collapse).toHaveAttribute('aria-expanded', 'true')
    const sidebar = await page.evaluate(readNavGeometry)
    expect(sidebar.nav).toBeLessThanOrEqual(14 * sidebar.rem)
    expect(sidebar.nav).toBeGreaterThan(4 * sidebar.rem)
    await collapse.focus()
    expect(await collapse.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid')
  })

  test('sidebar_heading_removed_navigation_preserved', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await mockApi(page)
    await page.goto('/projects/p-alpha')
    await expect(page.locator('main h1')).toBeVisible()
    const nav = page.locator('nav[aria-label="Main"]')
    const links = nav.locator('.nav__link')
    // The links lead the navigation without a heading; the workspace picker
    // sits below the links in the footer.
    await expect(nav.getByLabel('Workspace', { exact: true })).toBeHidden()
    expect(await nav.evaluate((el) => el.firstElementChild?.classList.contains('nav__link'))).toBe(true)
    await expect(nav.locator('.nav__eyebrow, h1, h2, h3, h4, h5, h6, [role="heading"]')).toHaveCount(0)
    for (const [n, name] of NAV_LABELS.entries()) await expect(links.nth(n)).toHaveAccessibleName(name)
    await expect(links).toHaveCount(NAV_LABELS.length)
    await expect(nav.locator('[aria-current="page"]')).toHaveAccessibleName('Projects')

    // Choosing a page still moves the current mark and focuses its heading.
    await nav.getByRole('link', { name: 'Jobs' }).click()
    await expect(page.locator('main h1')).toBeFocused()
    await expect(nav.locator('[aria-current="page"]')).toHaveAccessibleName('Jobs')

    // The phone drawer keeps the same links and wraps between its first and last.
    await page.setViewportSize({ width: 390, height: 844 })
    const menu = page.getByRole('button', { name: 'Menu', exact: true })
    await menu.focus()
    await page.keyboard.press('Enter')
    await expect(nav).toBeVisible()
    await expect(nav.getByLabel('Workspace', { exact: true })).toBeHidden()
    for (const [n, name] of NAV_LABELS.entries()) await expect(links.nth(n)).toHaveAccessibleName(name)
    const first = nav.getByRole('link', { name: NAV_LABELS[0], exact: true })
    await expect(first).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(accountToggle(page)).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(first).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(nav).toBeHidden()
    await expect(menu).toBeFocused()
    await expect(menu).toHaveAttribute('aria-expanded', 'false')
    expect((await page.evaluate(readNavGeometry)).overflow).toBe(0)
  })

  test('sidebar_storage_invalid_and_throwing', async ({ page, context }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await mockApi(page)
    await page.goto('/')
    await expect(page.locator('main h1')).toBeVisible()
    // Absent, and anything but exactly "true", is expanded.
    await expect(page.getByRole('button', { name: 'Collapse menu' })).toHaveAttribute('aria-expanded', 'true')
    for (const value of ['yes', 'TRUE', '1', '"true"', ' true', '']) {
      await page.evaluate(([key, v]) => localStorage.setItem(key, v), [SIDEBAR_KEY, value])
      await page.reload()
      await expect(page.locator('main h1')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Collapse menu' }), value).toHaveAttribute('aria-expanded', 'true')
    }

    // Storage that throws on every access, on reads only, or on writes only
    // (blocked, broken or full): the shell renders expanded, toggling works
    // for the page load, and navigation and sign-out go on without an error.
    const breakers = {
      blocked: () => {
        Object.defineProperty(window, 'localStorage', {
          configurable: true,
          get() {
            throw new DOMException('The operation is insecure.', 'SecurityError')
          },
        })
      },
      reads: () => {
        Storage.prototype.getItem = () => {
          throw new DOMException('denied', 'SecurityError')
        }
      },
      writes: () => {
        Storage.prototype.setItem = () => {
          throw new DOMException('full', 'QuotaExceededError')
        }
      },
    }
    for (const [label, breaker] of Object.entries(breakers)) {
      const broken = await context.newPage()
      const errors: string[] = []
      broken.on('pageerror', (e) => errors.push(e.message))
      await broken.setViewportSize({ width: 1280, height: 900 })
      await broken.addInitScript(breaker)
      await mockApi(broken)
      await broken.goto('/')
      await expect(broken.locator('main h1'), label).toBeVisible()
      const collapse = broken.getByRole('button', { name: 'Collapse menu' })
      const expand = broken.getByRole('button', { name: 'Expand menu' })
      await expect(collapse, label).toHaveAttribute('aria-expanded', 'true')
      await collapse.click()
      await expect(expand, label).toBeFocused()
      const rail = await broken.evaluate(readNavGeometry)
      expect(rail.nav, label).toBeLessThanOrEqual(4 * rail.rem)
      await broken.locator('nav[aria-label="Main"]').getByRole('link', { name: 'Runners' }).click()
      await expect(broken.locator('main h1'), label).toHaveText('Runners')
      await expect(expand, label).toHaveAttribute('aria-expanded', 'false')
      await expand.click()
      await expect(collapse, label).toHaveAttribute('aria-expanded', 'true')
      await signOut(broken)
      await expect(broken).toHaveURL(/\/signin\?signed_out=1$/)
      await expect(broken.getByText('You are signed out.'), label).toBeVisible()
      expect(errors, label).toEqual([])
      // The breaker really took effect.
      const access = await broken.evaluate(() => {
        try {
          localStorage.setItem('probe', 'x')
          return localStorage.getItem('probe') === 'x' ? 'ok' : 'odd'
        } catch {
          return 'threw'
        }
      })
      expect(access, label).toBe('threw')
      await broken.close()
    }
  })

  // Text contrast and every keyboard stop's ring hold collapsed and expanded,
  // on every console route.
  for (const path of SHELL_ROUTES) {
    test(`S2.5 collapsed-and-expanded contrast and focus (${path})`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.addInitScript(installColorMath)
      await mockApi(page)
      await page.goto(path)
      await expect(page.locator('main h1')).toBeVisible()
      await page.waitForLoadState('networkidle')

      const failures: string[] = []
      const sweep = async (state: string) => {
        for (const colorScheme of SCHEMES) {
          await page.emulateMedia({ colorScheme })
          const report = await page.evaluate(measureTextContrast)
          failures.push(...report.failures.map((f) => `${state} ${colorScheme}: ${f}`))
        }
        // From the top (the focused skip link, or nothing), every keyboard
        // stop in order until focus leaves the document.
        let stops = 0
        for (let ring = await page.evaluate(measureFocusRing); stops <= 150; stops++) {
          if (ring?.failure) failures.push(`${state}: ${ring.failure}`)
          await page.keyboard.press('Tab')
          ring = await page.evaluate(measureFocusRing)
          if (!ring) break
        }
        expect(stops, state).toBeGreaterThan(path === '/projects/new' ? 1 : 8)
        expect(stops, `${state}: focus never left the page`).toBeLessThanOrEqual(150)
      }
      await sweep('expanded')
      await page.getByRole('button', { name: 'Collapse menu' }).focus()
      await page.keyboard.press('Enter')
      await expect(page.getByRole('button', { name: 'Expand menu' })).toBeFocused()
      // Back to the top of the document, so the sweep starts from the skip link.
      const skip = page.getByRole('link', { name: 'Skip to content' })
      for (let n = 0; n < 12 && !(await skip.evaluate((el) => el === document.activeElement)); n++) {
        await page.keyboard.press('Shift+Tab')
      }
      await expect(skip).toBeFocused()
      await sweep('collapsed')
      await expect(page.getByRole('button', { name: 'Expand menu' })).toBeVisible()
      expect(failures).toEqual([])
      expect(await page.evaluate(readStorage)).toEqual({ local: { [SIDEBAR_KEY]: 'true' }, session: {} })
    })
  }

  // Under reduced motion collapsing and expanding is instant on every route:
  // nothing in the shell transitions or animates, and the rail is at its
  // final width the moment the toggle is pressed.
  test('S2.5 collapse-under-reduced-motion (every route)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await mockApi(page)
    const motion = () =>
      page.evaluate(() => {
        const els = [...document.querySelectorAll('.app, .nav, .nav__link, .nav__icon, .nav__label, .nav__collapse, main')]
        const moving: string[] = []
        for (const el of els) {
          for (const pseudo of [null, '::before']) {
            const cs = getComputedStyle(el, pseudo)
            const durations = [...cs.transitionDuration.split(','), ...cs.animationDuration.split(',')]
            if (cs.animationName !== 'none' || durations.some((d) => parseFloat(d) !== 0)) {
              moving.push(`${el.tagName.toLowerCase()}.${el.getAttribute('class')}${pseudo ?? ''}`)
            }
          }
        }
        return { moving, running: document.getAnimations().length }
      })
    for (const path of SHELL_ROUTES) {
      await page.goto(path)
      await expect(page.locator('main h1')).toBeVisible()
      await page.getByRole('button', { name: 'Collapse menu' }).click()
      const rail = await page.evaluate(readNavGeometry)
      expect(rail.nav, path).toBeLessThanOrEqual(4 * rail.rem)
      expect(await motion(), `${path} collapsed`).toEqual({ moving: [], running: 0 })
      await page.getByRole('button', { name: 'Expand menu' }).click()
      const sidebar = await page.evaluate(readNavGeometry)
      expect(sidebar.nav, path).toBeGreaterThan(4 * sidebar.rem)
      expect(await motion(), `${path} expanded`).toEqual({ moving: [], running: 0 })
    }
  })

  const NARROW = [
    { label: '390px', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
    { label: '1280px at 200% zoom', viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 },
  ]
  for (const size of NARROW) {
    test.describe(size.label, () => {
      test.use({ viewport: size.viewport, deviceScaleFactor: size.deviceScaleFactor })

      test(`S2.5 collapse-and-narrow (${size.label})`, async ({ page }) => {
        await mockApi(page)
        // Collapsed on a wide window first, then narrowed.
        await page.setViewportSize({ width: 1280, height: 900 })
        await page.goto('/')
        await expect(page.locator('main h1')).toBeVisible()
        await page.getByRole('button', { name: 'Collapse menu' }).click()
        await expect(page.getByRole('button', { name: 'Expand menu' })).toBeVisible()
        await page.setViewportSize(size.viewport)

        // No toggle to see or reach; the drawer shows icons and labels.
        await expect(page.locator('button.nav__collapse')).toBeHidden()
        await expect(page.getByRole('button', { name: /^(Collapse|Expand) menu$/ })).toHaveCount(0)
        const nav = page.locator('nav[aria-label="Main"]')
        await page.getByRole('button', { name: 'Menu', exact: true }).click()
        await expect(nav).toBeVisible()
        for (const link of await page.locator('.nav__link').all()) {
          await expect(link.locator('.nav__icon')).toBeVisible()
          await expect(link.locator('.nav__label')).toBeVisible()
        }
        for (const link of await page.evaluate(readNavLinks)) expect(link.labelBox.width, link.label!).toBeGreaterThan(1)
        expect((await page.evaluate(readNavGeometry)).overflow).toBe(0)
        // Tab cycles the drawer's links without reaching a hidden toggle.
        const [first, ...rest] = NAV_LABELS
        await expect(nav.getByRole('link', { name: first, exact: true })).toBeFocused()
        for (const name of rest) {
          await page.keyboard.press('Tab')
          await expect(nav.getByRole('link', { name, exact: true })).toBeFocused()
        }
        await page.keyboard.press('Tab')
        await expect(accountToggle(page)).toBeFocused()
        await page.keyboard.press('Tab')
        await expect(nav.getByRole('link', { name: first, exact: true })).toBeFocused()
        await page.keyboard.press('Escape')
        await expect(nav).toBeHidden()
        expect((await page.evaluate(readNavGeometry)).overflow).toBe(0)

        // A reload on the narrow viewport keeps the same drawer; the only
        // stored value is the desktop preference.
        await page.reload()
        await expect(page.locator('main h1')).toBeVisible()
        await expect(page.locator('button.nav__collapse')).toBeHidden()
        expect(await page.evaluate(readStorage)).toEqual({ local: { [SIDEBAR_KEY]: 'true' }, session: {} })
      })

      test(`sidebar_mobile_ignores_desktop_preference (${size.label})`, async ({ page }) => {
        await mockApi(page)
        await page.setViewportSize({ width: 1280, height: 900 })
        await page.goto('/')
        await expect(page.locator('main h1')).toBeVisible()
        await page.getByRole('button', { name: 'Collapse menu' }).click()
        await expect(page.getByRole('button', { name: 'Expand menu' })).toBeFocused()

        // Loaded narrow with collapsed remembered: the drawer has icons and
        // labels and no toggle, and nothing overflows.
        await page.setViewportSize(size.viewport)
        await page.reload()
        await expect(page.locator('main h1')).toBeVisible()
        await expect(page.getByRole('button', { name: /^(Collapse|Expand) menu$/ })).toHaveCount(0)
        const nav = page.locator('nav[aria-label="Main"]')
        await page.getByRole('button', { name: 'Menu', exact: true }).click()
        await expect(nav).toBeVisible()
        for (const link of await page.locator('.nav__link').all()) {
          await expect(link.locator('.nav__icon')).toBeVisible()
          await expect(link.locator('.nav__label')).toBeVisible()
        }
        // Visible labels need no rail tooltip repeating them.
        for (const link of await page.evaluate(readNavLinks)) {
          expect(link.labelBox.width, link.label!).toBeGreaterThan(1)
          expect(link.labelBox.clipped, link.label!).toBe(false)
          expect(link.title, link.label!).toBeNull()
        }
        await expect(nav.locator('button.nav__collapse')).toBeHidden()
        expect((await page.evaluate(readNavGeometry)).overflow).toBe(0)
        await page.keyboard.press('Escape')
        await expect(nav).toBeHidden()
        expect((await page.evaluate(readNavGeometry)).overflow).toBe(0)

        // Back on the desktop the remembered rail returns, unchanged, with
        // each icon's tooltip.
        await page.setViewportSize({ width: 1280, height: 900 })
        await expect(page.getByRole('button', { name: 'Expand menu' })).toHaveAttribute('aria-expanded', 'false')
        await expect(page.locator('.nav__link').first()).toHaveAttribute('title', 'Chat')
        const rail = await page.evaluate(readNavGeometry)
        expect(rail.nav).toBeLessThanOrEqual(4 * rail.rem)
        expect(rail.overflow).toBe(0)
        expect(await page.evaluate(readStorage)).toEqual({ local: { [SIDEBAR_KEY]: 'true' }, session: {} })
      })

      // SC-002 on every console route with the long login and repository:
      // collapsed on a wide window, then narrowed, nothing overflows with the
      // drawer closed or open. (Never collapsed is S3.2.)
      test(`S2.5 collapsed-then-narrow overflow on every route (${size.label})`, async ({ page }) => {
        const mock = await mockApi(page)
        addLongLabels(mock)
        const menu = page.getByRole('button', { name: 'Menu', exact: true })
        const nav = page.locator('nav[aria-label="Main"]')
        const fit = () =>
          page.evaluate(() => {
            const vw = document.documentElement.clientWidth
            const inside = (el: Element) => {
              const r = el.getBoundingClientRect()
              return r.left >= -0.5 && r.right <= vw + 0.5
            }
            return {
              overflow: document.documentElement.scrollWidth - vw,
              account: [...document.querySelectorAll('.account__login, .account .btn')].every(inside),
              links: [...document.querySelectorAll('.nav__link')].every((el) => el.getBoundingClientRect().width === 0 || inside(el)),
            }
          })
        // Collapsed once, the rail is remembered on every later route (spec 024 US6).
        for (const [n, path] of SHELL_ROUTES.entries()) {
          await page.setViewportSize({ width: 1280, height: 900 })
          await page.goto(path)
          await expect(page.locator('main h1')).toBeVisible()
          if (n === 0) await page.getByRole('button', { name: 'Collapse menu' }).click()
          await expect(page.getByRole('button', { name: 'Expand menu' }), path).toBeVisible()
          await page.setViewportSize(size.viewport)
          await page.waitForLoadState('networkidle')

          // Drawer closed.
          await expect(page.locator('button.nav__collapse'), path).toBeHidden()
          await expect(menu, path).toHaveAttribute('aria-expanded', 'false')
          await expect(nav, path).toBeHidden()
          await expect(page.locator('.account-menu__who strong'), path).toHaveText(LONG_LOGIN)
          expect(await fit(), `${path} closed`).toEqual({ overflow: 0, account: true, links: true })

          // Drawer open: icons with labels, every link inside the viewport.
          await menu.click()
          await expect(menu, path).toHaveAttribute('aria-expanded', 'true')
          await expect(nav, path).toBeVisible()
          for (const link of await page.locator('.nav__link').all()) {
            await expect(link.locator('.nav__icon'), path).toBeVisible()
            await expect(link.locator('.nav__label'), path).toBeVisible()
          }
          expect(await fit(), `${path} open`).toEqual({ overflow: 0, account: true, links: true })

          // Closed again.
          await page.keyboard.press('Escape')
          await expect(nav, path).toBeHidden()
          expect(await fit(), `${path} closed again`).toEqual({ overflow: 0, account: true, links: true })
        }
        // The long names were actually rendered.
        await page.goto('/jobs')
        await expect(page.locator('main')).toContainText(LONG_REPO)
      })
    })
  }
})

test.describe('compact runner overview', () => {
  test('keeps list scope compact and moves controls to detail', async ({ page }) => {
    const mock = await mockApi(page)
    addRunnerStates(mock)
    await page.goto('/runners')

    const list = page.getByRole('list', { name: 'Runners' })
    const mini = list.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'macmini-1', exact: true }) })
    await expect(mini).toContainText('Configured projects')
    await expect(mini).not.toContainText(/Repositories|Runtimes|Concurrency|Last seen/)
    await expect(mini.getByRole('button')).toHaveCount(0)
    await mini.getByRole('link', { name: 'macmini-1' }).click()
    const detail = page.getByRole('region', { name: 'Runner details' })
    await expect(detail.getByRole('button', { name: 'Drain', exact: true })).toBeVisible()
    await expect(detail.getByRole('button', { name: 'Re-enroll' })).toBeVisible()
    await expect(detail.getByRole('button', { name: 'Revoke' })).toBeVisible()
  })
})
// Runs in the page: every visible text is at least 14px, and the shared
// component kinds present on the route are drawn with solid or dashed borders.
function measureSharedStyling(): { kinds: string[]; failures: string[] } {
  const KINDS: [string, string, string][] = [
    ['button', '.btn', 'top'],
    ['field', 'input:not([type="checkbox"]):not([type="radio"]), select, textarea', 'top'],
    ['panel', '.panel, .empty, .stat', 'top'],
    ['card', '.card, .board-card, .project-list__link', 'top'],
    ['badge', '.badge', 'top'],
    ['error', '.form-error, .panel--error', 'left'],
    ['table', '.table th, .table td', 'bottom'],
  ]
  const kinds = new Set<string>()
  const failures: string[] = []
  const visible = (el: Element) => {
    const rect = el.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility === 'visible'
  }
  for (const [kind, selector, side] of KINDS) {
    for (const el of document.querySelectorAll(selector)) {
      if (!visible(el)) continue
      kinds.add(kind)
      // Chat's textarea and controls share the composer boundary.
      const boundary = el.matches('.app--chat .composer textarea') ? el.closest('.composer__input')! : el
      const cs = getComputedStyle(boundary, el.matches('.chat-send, .chat-stop') ? '::before' : null)
      const borderStyle = cs.getPropertyValue(`border-${side}-style`)
      const width = parseFloat(cs.getPropertyValue(`border-${side}-width`))
      if (borderStyle === 'none' || width < 1) failures.push(`${kind} ${el.className} has no ${side} border`)
    }
  }
  for (const el of document.querySelectorAll('body *')) {
    const hasText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())
    if (!hasText || el.closest('.visually-hidden') || !visible(el)) continue
    const size = parseFloat(getComputedStyle(el).fontSize)
    if (size < 14) failures.push(`${el.tagName.toLowerCase()}.${el.className} "${el.textContent?.trim().slice(0, 24)}" ${size}px`)
  }
  return { kinds: [...kinds], failures }
}

// Runs in the page: each enabled control's boundary (its border, or its own
// fill) is 3:1 against what is painted behind it, and each target is 24×24
// or spaced so a 24px circle on it touches no other target (WCAG 2.5.8).
function measureControls(): { controls: number; failures: string[] } {
  const { contrast, over, painted, parse } = window.colorMath
  const shown = (el: Element) => {
    const rect = el.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0 && !el.closest('.visually-hidden') && getComputedStyle(el).visibility === 'visible'
  }
  const name = (el: Element) => `${el.tagName.toLowerCase()}.${el.className} "${(el.textContent || el.id).trim().slice(0, 24)}"`
  const failures: string[] = []

  const controls = [
    ...document.querySelectorAll('.btn, input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), select, textarea'),
  ].filter((el) => shown(el) && !el.matches(':disabled'))
  for (const el of controls) {
    const boundary = el.matches('.app--chat .composer textarea') ? el.closest('.composer__input')! : el
    const compact = el.matches('.chat-send, .chat-stop')
    const cs = getComputedStyle(boundary, compact ? '::before' : null)
    const behind = painted(boundary.parentElement!).bg
    const fill = compact ? over(parse(cs.backgroundColor), behind) : painted(boundary).bg
    const border = over(parse(cs.borderTopColor), fill)
    const ratio = Math.max(contrast(fill, behind), cs.borderTopStyle === 'none' ? 0 : contrast(border, behind))
    if (ratio < 3) failures.push(`${name(el)} boundary ${ratio.toFixed(2)}:1`)
  }

  // Links in running text are exempt (inline targets).
  const targets = [...document.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, summary')]
    .filter((el) => shown(el) && !el.matches(':disabled'))
    .filter((el) => !(el.matches('a') && el.parentElement!.closest('p, li') && getComputedStyle(el).display === 'inline'))
  const boxes = targets.map((el) => ({ el, rect: el.getBoundingClientRect() }))
  const small = boxes.filter(({ rect }) => rect.width < 23.99 || rect.height < 23.99)
  const center = (rect: DOMRect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
  for (const target of small) {
    const c = center(target.rect)
    for (const other of boxes) {
      if (other.el === target.el || other.el.contains(target.el) || target.el.contains(other.el)) continue
      const dx = Math.max(other.rect.left - c.x, 0, c.x - other.rect.right)
      const dy = Math.max(other.rect.top - c.y, 0, c.y - other.rect.bottom)
      const o = center(other.rect)
      const circles = small.includes(other) && Math.hypot(o.x - c.x, o.y - c.y) < 24
      if (Math.hypot(dx, dy) < 12 || circles) {
        failures.push(`${name(target.el)} ${target.rect.width.toFixed(0)}×${target.rect.height.toFixed(0)} crowds ${name(other.el)}`)
        break
      }
    }
  }
  return { controls: controls.length, failures }
}

// Runs in the page: the focused element's ring, or null once focus has left
// the document's controls.
function measureFocusRing(): { failure: string | null } | null {
  const el = document.activeElement
  if (!el || el === document.body) return null
  const { contrast, painted, parse } = window.colorMath
  const label = `${el.tagName.toLowerCase()}.${el.className} "${(el.textContent || el.id).trim().slice(0, 24)}"`
  // Chat's textarea shares the composer boundary (as measureControls does):
  // the box shows focus as a solid border plus a box-shadow ring in the same colour.
  const boundary = el.matches('.app--chat .composer textarea') ? el.closest('.composer__input')! : null
  if (boundary) {
    const cs = getComputedStyle(boundary)
    const spread = parseFloat(/(-?[\d.]+)px\)?$/.exec(cs.boxShadow.split(/,(?![^(]*\))/)[0]?.trim() ?? '')?.[1] ?? '0')
    const width = (cs.borderTopStyle === 'none' ? 0 : parseFloat(cs.borderTopWidth)) + Math.max(spread, 0)
    const ratio = contrast(parse(cs.borderTopColor), painted(boundary.parentElement!).bg)
    if (width < 2) return { failure: `${label} has no focus ring` }
    if (ratio < 3) return { failure: `${label} focus ring ${ratio.toFixed(2)}:1` }
    return { failure: null }
  }
  const cs = getComputedStyle(el)
  const ratio = contrast(parse(cs.outlineColor), painted(el.parentElement!).bg)
  if (cs.outlineStyle === 'none' || parseFloat(cs.outlineWidth) < 2) return { failure: `${label} has no focus ring` }
  if (ratio < 3) return { failure: `${label} focus ring ${ratio.toFixed(2)}:1` }
  return { failure: null }
}

type Rgba = { r: number; g: number; b: number; a: number }
declare global {
  interface Window {
    colorMath: {
      parse: (value: string) => Rgba
      contrast: (a: Rgba, b: Rgba) => number
      over: (top: Rgba, under: Rgba, alpha?: number) => Rgba
      painted: (el: Element) => { bg: Rgba; opacity: number }
    }
  }
}

// Runs in the page: the WCAG colour math every measurement shares, as
// window.colorMath. `painted` blends the backgrounds (and opacity) of `el`
// and its ancestors from the root down.
function installColorMath() {
  const parse = (value: string): Rgba => {
    const [r, g, b, a = 1] = (value.match(/[\d.]+/g) ?? []).map(Number)
    return { r, g, b, a }
  }
  const luminance = ({ r, g, b }: Rgba) => {
    const [lr, lg, lb] = [r, g, b].map((channel) => {
      const c = channel / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
  }
  const contrast = (a: Rgba, b: Rgba) => {
    const [x, y] = [luminance(a), luminance(b)]
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
  }
  const over = (top: Rgba, under: Rgba, alpha = top.a): Rgba => ({
    r: top.r * alpha + under.r * (1 - alpha),
    g: top.g * alpha + under.g * (1 - alpha),
    b: top.b * alpha + under.b * (1 - alpha),
    a: 1,
  })
  const painted = (el: Element) => {
    const chain: Element[] = []
    for (let node: Element | null = el; node; node = node.parentElement) chain.unshift(node)
    let bg: Rgba = { r: 255, g: 255, b: 255, a: 1 }
    let opacity = 1
    for (const node of chain) {
      const cs = getComputedStyle(node)
      opacity *= Number(cs.opacity)
      const fill = parse(cs.backgroundColor)
      bg = over(fill, bg, fill.a * opacity)
    }
    return { bg, opacity }
  }
  window.colorMath = { parse, contrast, over, painted }
}

// Runs in the page: WCAG contrast of every visible text-bearing element
// against the backgrounds painted behind it, with alpha and opacity blended
// in. Normal text needs 4.5:1; large text (24px, or 18.66px bold) needs 3:1.
// Disabled controls are exempt.
function measureTextContrast(): { kinds: string[]; failures: string[] } {
  const { contrast, over, painted, parse } = window.colorMath
  const KINDS: [string, string][] = [
    ['error', '.panel--error, .badge--bad, .btn--danger, .btn--danger-outline, .form-error, .cross'],
    ['warning', '.badge--warn, .banner, .priority--p1'],
    ['primary', '.btn--primary, a:not(.btn):not(.stat):not(.brand):not(.nav__link)'],
    ['muted', '.muted, .tagline, .help, .stat__label, .nav__link:not([aria-current]), thead th, dt'],
  ]
  const kinds = new Set<string>()
  const failures: string[] = []
  for (const el of document.querySelectorAll('body *')) {
    const hasText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())
    if (!hasText || el.closest(':disabled, .visually-hidden, .skip-link')) continue
    const rect = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    if (rect.width === 0 || rect.height === 0 || cs.visibility !== 'visible') continue
    const size = parseFloat(cs.fontSize)
    const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700)
    // The text is painted over the element's own background, then its parents'.
    const { bg, opacity } = painted(el)
    const color = parse(cs.color)
    const ratio = contrast(over(color, bg, color.a * opacity), bg)
    kinds.add(KINDS.find(([, selector]) => el.closest(selector))?.[0] ?? 'normal')
    if (ratio < (large ? 3 : 4.5)) {
      const name = `${el.tagName.toLowerCase()}.${el.className} "${el.textContent?.trim().slice(0, 24)}"`
      failures.push(`${name} ${ratio.toFixed(2)}:1 (${cs.color} on ${cs.backgroundColor})`)
    }
  }
  return { kinds: [...kinds], failures }
}

test.describe('US5 scannable jobs', () => {
  const ATTENTION = ['exhausted', 'failed', 'needs human']

  test('S5.1 job-state-hierarchy-order', async ({ page }) => {
    const mock = await mockApi(page)
    const order = addMixedJobs(mock)
    const consumers = [
      { path: '/jobs', ids: inGroups(mock, order) },
      { path: '/projects/p-alpha/jobs', ids: order.filter((id) => mock.jobs.find((j) => j.id === id)!.project_id === 'p-alpha') },
    ]
    for (const { path, ids } of consumers) {
      await page.goto(path)
      await expect(page.locator('main .table--jobs tbody tr:not(.job-group)')).toHaveCount(ids.length)
      await expect(page.getByRole('table', { name: 'Jobs' })).toBeVisible()
      // Jobs adds its two group rows' headers (spec 031).
      const groups = path === '/jobs' ? 2 : 0
      await expect(page.getByRole('table', { name: 'Jobs' }).getByRole('rowheader')).toHaveCount(ids.length + groups)
      const rows = await page.evaluate(readJobRows)

      // The API's newest-first order (Jobs: in-flight first, spec 031),
      // attention states left among the rest.
      expect(rows.map((r) => r.href), path).toEqual(ids.map((id) => `/jobs/${id}`))
      // Marked and unmarked rows share one text edge.
      expect(new Set(rows.map((r) => r.left)).size, path).toBe(1)
      if (path === '/jobs') {
        expect(rows.map((r) => r.state)).toEqual([
          'leased',
          'queued',
          'exhausted',
          'succeeded',
          'failed',
          'needs human',
          'cancelled',
          'skipped',
        ])
      }

      for (const row of rows) {
        const where = `${path} ${row.href}`
        // Job identity, then target, then state, in weight; time steps back.
        expect(row.job, where).toMatchObject({ weight: 600, mono: true })
        expect(row.target.mono, where).toBe(true)
        expect(row.target.weight, where).toBeLessThan(row.job.weight)
        expect(row.target.size, where).toBeLessThanOrEqual(row.job.size)
        expect(row.badge.weight, where).toBe(600)
        expect(Math.min(row.job.size, row.target.size, row.badge.size), where).toBeGreaterThanOrEqual(14)
        expect(row.meta, where).toMatchObject({ color: MUTED })
        expect(row.meta!.size, where).toBeLessThan(row.job.size)
        // Attention states are words in a heavier chip, with a solid mark in
        // the badge's own tone beside the row; the others carry no mark.
        if (ATTENTION.includes(row.state)) {
          expect(row.badge.border, where).toBe(2)
          expect(row.badge.height, where).toBeCloseTo(rows[0].badge.height, 1)
          expect(row.mark.style, where).toBe('solid')
          expect(row.mark.width, where).toBeGreaterThanOrEqual(4)
          expect(row.mark.color, where).toBe(row.badge.color)
          expect(row.clear, where).toBeGreaterThan(5)
        } else {
          expect(row.badge.border, where).toBe(1)
          expect(row.mark.style, where).toBe('none')
        }
      }
    }
  })

  test('S5.2 filter-url-safe-link-contract', async ({ page }) => {
    const mock = await mockApi(page)
    addMixedJobs(mock)
    const at = () => {
      const url = new URL(page.url())
      return `${url.pathname}${url.search}`
    }
    const params = () => [...mock.requests.filter((r) => r.url.pathname.endsWith('/jobs')).at(-1)!.url.searchParams]
    const attention = [
      ['state', 'needs_human'],
      ['state', 'failed'],
      ['state', 'exhausted'],
    ]
    // Housekeeping (worktree cleanup) is the project's, never a job row.
    const EXCLUDE = ['exclude_kind', 'reap_worktrees']
    // Entries only: the default list adds spec 031 group rows.
    const rows = page.locator('main tbody tr:not(.job-group)')

    // A deep link fills the native filters and asks the API exactly as before.
    await page.goto('/jobs?project=p-alpha&state=attention&kind=implement')
    await expect(page.getByLabel('Project')).toHaveValue('p-alpha')
    await expect(page.getByLabel('State')).toHaveValue('attention')
    await expect(page.getByLabel('Kind')).toHaveValue('implement')
    await expect(rows).toHaveCount(1)
    expect(params()).toEqual([['project_id', 'p-alpha'], ...attention, ['kind', 'implement'], EXCLUDE, ['limit', '100']])

    await page.getByLabel('Kind').selectOption('')
    await expect.poll(at).toBe('/jobs?project=p-alpha&state=attention')
    await expect(rows).toHaveCount(3)
    expect(params()).toEqual([['project_id', 'p-alpha'], ...attention, EXCLUDE, ['limit', '100']])

    await page.getByLabel('Project').selectOption('p-beta')
    await expect.poll(at).toBe('/jobs?project=p-beta&state=attention')
    await expect(page.getByRole('heading', { name: 'No jobs match' })).toBeVisible()
    expect(params()).toEqual([['project_id', 'p-beta'], ...attention, EXCLUDE, ['limit', '100']])

    await page.getByLabel('Project').selectOption('')
    await expect.poll(at).toBe('/jobs?state=attention')
    await expect(rows).toHaveCount(3)
    expect(params()).toEqual([...attention, EXCLUDE, ['limit', '100']])

    await page.getByLabel('State').selectOption('')
    await expect.poll(at).toBe('/jobs')
    await expect(rows).toHaveCount(8)
    expect(params()).toEqual([EXCLUDE, ['limit', '100']])

    // Targets link only to GitHub, in a new tab without an opener; a target
    // that is not a GitHub reference stays text. Spec 024 US3 put Project
    // before the target, now under Repository.
    const targets = await rows.evaluateAll((trs) =>
      trs.map((tr) => (tr as HTMLTableRowElement).cells[2].querySelector('a')?.getAttribute('href') ?? null),
    )
    expect(targets).toEqual([
      'https://github.com/acme/api/issues/42',
      'https://github.com/acme/web/issues/63',
      `https://github.com/${LONG_TARGET_REPO}/issues/1024`,
      'https://github.com/acme/api/issues/57',
      'https://github.com/acme/web/issues/88',
      'https://github.com/acme/web/issues/61',
      'https://github.com/acme/web/issues/90',
      null,
    ])
    await expect(rows.last().getByRole('cell').nth(1)).toHaveText(UNSAFE_TARGET)
    const links = await page.locator('main a').evaluateAll((els) =>
      els.map((a) => ({ href: a.getAttribute('href')!, target: a.getAttribute('target'), rel: a.getAttribute('rel') })),
    )
    for (const link of links) {
      if (link.href.startsWith('/')) expect(link, link.href).toEqual({ href: link.href, target: null, rel: null })
      else expect(link, link.href).toEqual({ href: link.href, target: '_blank', rel: 'noopener noreferrer' })
      expect(link.href).toMatch(/^(\/jobs\/j-[a-z]+|\/projects\/p-[a-z]+|https:\/\/github\.com\/)/)
    }
    await expect(
      page.getByRole('link', { name: `${LONG_TARGET_REPO}#1024 (opens GitHub)` }),
    ).toHaveAttribute('href', `https://github.com/${LONG_TARGET_REPO}/issues/1024`)

    // Opening a job leaves the filtered list one Back away.
    await page.getByLabel('State').selectOption('attention')
    await expect.poll(at).toBe('/jobs?state=attention')
    await page.getByRole('row', { name: /acme\/web#88/ }).getByRole('link', { name: 'implement' }).click()
    await expect.poll(at).toBe('/jobs/j-failed?return_to=%2Fjobs%3Fstate%3Dattention')
    await expect(page.locator('main h1')).toBeVisible()
    await page.goBack()
    await expect.poll(at).toBe('/jobs?state=attention')
    await expect(page.getByLabel('State')).toHaveValue('attention')
    await expect(rows).toHaveCount(3)
  })

  for (const size of [
    { label: '390px', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
    // A 1280×900 window at 200% zoom lays out a 640×450 CSS-pixel viewport.
    { label: '1280px at 200% zoom', viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 },
  ]) {
    test.describe(size.label, () => {
      test.use({ viewport: size.viewport, deviceScaleFactor: size.deviceScaleFactor })

      test(`S5.3 jobs-mobile-zoom (${size.label})`, async ({ page }) => {
        const mock = await mockApi(page)
        const order = addMixedJobs(mock)
        const rows = page.locator('main tbody tr:not(.job-group)')

        // On Jobs and both tables that reuse it, every row's job is on screen
        // and the page never scrolls sideways; so are the Jobs filters. Spec
        // 024 US3 (S3.4) supersedes the table never scrolling: its project,
        // repository and runner columns scroll inside the table's wrapper.
        // Overview no longer shows recent jobs (spec 024 US5).
        for (const path of ['/projects/p-alpha/jobs', '/jobs']) {
          await page.goto(path)
          await expect(page.locator('main .table--jobs tbody tr:not(.job-group)').first()).toBeVisible()
          if (path === '/jobs') await page.locator('.jobs-filters-disclosure summary').click()
          const report = await page.evaluate(measureJobsFit)
          expect(report.overflow, path).toBe(0)
          expect(report.wrapOverflow, path).toBe('auto')
          expect(report.rows.every((r) => r.shown), path).toBe(true)
          expect(Math.min(...report.rows.map((r) => r.clear)), path).toBeGreaterThan(5)
          expect(report.rows.map((r) => r.target), path).toContain(`${LONG_TARGET_REPO}#1024 (opens GitHub)`)
          if (path === '/jobs') {
            expect(report.rows.map((r) => r.target)).toContain(UNSAFE_TARGET)
            expect(report.filters).toEqual(Array(6).fill(true))
          }
        }
        await expect(rows).toHaveCount(order.length)

        // The filters still work at this size, including a long project name.
        await page.getByLabel('Project').selectOption('p-beta')
        await expect(rows).toHaveCount(1)
        await page.getByLabel('Project').selectOption('')
        await page.getByLabel('State').selectOption('attention')
        await expect(rows).toHaveCount(3)
        await page.getByLabel('Kind').selectOption('address_issue_comment')
        await expect(rows).toHaveCount(1)
        // The row may sit below the fold at this height; it is reached by
        // scrolling down.
        const target = rows.getByRole('link', { name: `${LONG_TARGET_REPO}#1024 (opens GitHub)` })
        await target.scrollIntoViewIfNeeded()
        await expect(target).toBeInViewport()
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
      })
    })
  }
})

// Runs in the page: whether the job table and the filters fit the viewport,
// with each row's job, target and state on screen.
function measureJobsFit() {
  const width = document.documentElement.clientWidth
  const shown = (el: Element | null) => {
    const rect = el?.getBoundingClientRect()
    return !!rect && rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.right <= width + 0.5
  }
  const table = document.querySelector('main .table--jobs')!
  const wrap = table.closest('.table-wrap')!
  return {
    overflow: document.documentElement.scrollWidth - width,
    wrapOverflow: getComputedStyle(wrap).overflowX,
    filters: [...document.querySelectorAll('main form.filters label, main form.filters select')].map(shown),
    rows: [...table.querySelectorAll('tbody tr:not(.job-group)')].map((tr) => {
      const head = tr.querySelector('th')!
      // On a phone the attention mark moves from the first cell to the whole
      // (stacked) row, so the mark is read from whichever draws it, and the
      // clearance is from the mark or the scrolling wrapper's edge, whichever
      // is nearer the link: both would clip its focus ring.
      const drawn = (el: Element) => {
        const cs = getComputedStyle(el, '::before')
        return cs.display !== 'none' && cs.borderLeftStyle !== 'none' ? parseFloat(cs.borderLeftWidth) || 0 : 0
      }
      const marked = drawn(head) ? head : drawn(tr) ? tr : null
      const markRight = marked ? marked.getBoundingClientRect().left + drawn(marked) : -Infinity
      return {
        shown: shown(tr.querySelector('th a')),
        target: tr.querySelector('td:nth-child(3)')!.textContent,
        // room between any mark (or the wrapper's edge) and the job link for its focus ring
        clear: head.querySelector('a')!.getBoundingClientRect().left - Math.max(markRight, wrap.getBoundingClientRect().left),
      }
    }),
  }
}

// Runs in the page: what each job row says and how heavily it says it.
function readJobRows() {
  const font = (el: Element) => {
    const cs = getComputedStyle(el)
    const mono = /^"?JetBrains Mono"?,/.test(cs.fontFamily)
    return { size: parseFloat(cs.fontSize), weight: Number(cs.fontWeight), mono, color: cs.color }
  }
  return [...document.querySelectorAll<HTMLTableRowElement>('main .table--jobs tbody tr:not(.job-group)')].map((tr) => {
    const link = tr.cells[0].querySelector('a')!
    const badge = tr.querySelector('.badge')!
    const mark = getComputedStyle(tr.cells[0], '::before')
    return {
      href: new URL(link.href).pathname,
      state: badge.textContent!,
      left: link.getBoundingClientRect().left,
      // room between the mark and the link for its 3px focus ring at 2px out
      clear: link.getBoundingClientRect().left - tr.cells[0].getBoundingClientRect().left - parseFloat(mark.borderLeftWidth),
      job: font(link),
      target: font(tr.cells[2].firstElementChild!),
      badge: {
        ...font(badge),
        border: parseFloat(getComputedStyle(badge).borderTopWidth),
        height: badge.getBoundingClientRect().height,
      },
      meta: tr.cells[5] ? font(tr.cells[5]) : null,
      mark: { style: mark.borderLeftStyle, width: parseFloat(mark.borderLeftWidth), color: mark.borderLeftColor },
    }
  })
}

// Control spec 024-console-operations, user story 7: single-value selects
// keep their native control but draw the chevron 0.6rem in from the right.
test.describe('Spec 024 US7 inset select chevrons', () => {
  const SELECT_ROUTES: { path: string; ids: string[]; before?: (page: Page) => Promise<void> }[] = [
    { path: '/jobs', ids: ['f-project', 'f-state', 'f-kind'] },
    { path: '/projects/p-alpha/settings', ids: ['s-control'] },
    {
      path: '/projects/p-alpha/jobs',
      ids: ['impl-repo'],
      before: async (page) => {
        await page.getByRole('button', { name: 'Implement issue' }).click()
        await expect(page.getByRole('dialog', { name: 'Implement an issue' })).toBeVisible()
      },
    },
    {
      path: '/projects/new',
      ids: ['control-repo'],
      // an organisation and a valid short name enable the control repository step
      before: async (page) => {
        await page.getByRole('radio', { name: 'acme', exact: true }).check()
        await page.getByRole('button', { name: 'Continue' }).click()
        await page.getByLabel('Project name').fill('Alpha')
        await page.getByRole('button', { name: 'Continue' }).click()
        await expect(page.locator('#control-repo')).toBeEnabled()
      },
    },
  ]

  for (const size of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    test(`select_chevron_inset_and_text_clearance (${size.width}x${size.height})`, async ({ page }) => {
      await page.setViewportSize(size)
      await mockApi(page)
      for (const route of SELECT_ROUTES) {
        await page.goto(route.path)
        await expect(page.locator('main h1')).toBeVisible()
        await page.waitForLoadState('networkidle')
        await route.before?.(page)
        const selects = await page.evaluate(readSelects)
        expect(selects.map((s) => s.id)).toEqual(expect.arrayContaining(route.ids))
        for (const s of selects) {
          // the console's own chevron, on the right, about 0.6rem in
          expect(s, `${route.path} #${s.id}`).toMatchObject({ appearance: 'none', chevron: true, disabled: false })
          expect(s.insetRem, `${route.path} #${s.id}`).toBeGreaterThanOrEqual(0.5)
          expect(s.insetRem, `${route.path} #${s.id}`).toBeLessThanOrEqual(0.75)
          // the text box ends at least 0.25rem before the chevron starts
          expect(s.clearance, `${route.path} #${s.id}`).toBeGreaterThanOrEqual(4)
          // no motion even when motion is allowed
          expect(s.transition).toBe('0s')
        }
      }
    })
  }

  test('select_native_keyboard_disabled_long_values', async ({ page }) => {
    const origins = new Set<string>()
    page.on('request', (r) => origins.add(new URL(r.url()).origin))
    await page.setViewportSize({ width: 390, height: 844 })
    const mock = await mockApi(page)
    addLongLabels(mock)
    const longName = mock.projects[0].name as string

    // A long selected project stays a labelled native select inside the phone width.
    await page.goto('/jobs?project=p-alpha')
    await expect(page.locator('main h1')).toHaveText('Jobs')
    await page.locator('.jobs-filters-disclosure summary').click()
    const project = page.getByLabel('Project')
    await expect(project).toHaveValue('p-alpha')
    expect(await project.evaluate((el: HTMLSelectElement) => el.selectedOptions[0].text)).toBe(longName)
    await expect(page.locator('label[for="f-project"]')).toBeVisible()
    const fit = await page.evaluate(() => {
      const el = document.getElementById('f-project')!
      return {
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        right: el.getBoundingClientRect().right,
        width: window.innerWidth,
      }
    })
    expect(fit.overflow).toBe(0)
    expect(fit.right).toBeLessThanOrEqual(fit.width)
    const clipped = (await page.evaluate(readSelects)).find((s) => s.id === 'f-project')!
    expect(clipped.clearance).toBeGreaterThanOrEqual(4)

    // Keyboard: Tab moves between the selects with a visible ring, and
    // typing selects an option natively (no custom menu).
    await project.focus()
    await page.keyboard.press('Tab')
    const ring = await page.evaluate(() => {
      const cs = getComputedStyle(document.activeElement!)
      return { id: document.activeElement!.id, style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) }
    })
    expect(ring.id).toBe('f-state')
    expect(ring.style).toBe('solid')
    expect(ring.width).toBeGreaterThanOrEqual(2)
    expect(await page.locator('#f-kind').evaluate((el) => el.getAttribute('role') ?? el.tagName)).toBe('SELECT')
    await page.locator('#f-kind').focus()
    await page.keyboard.press('i')
    await expect(page.locator('#f-kind')).toHaveValue('implement')
    await expect(page).toHaveURL(/kind=implement/)
    await page.locator('#f-kind').selectOption('')
    await expect(page).not.toHaveURL(/kind=/)

    // Disabled stays native and readable, with its chevron and dashed border.
    await page.goto('/projects/new')
    await expect(page.locator('main h1')).toBeVisible()
    await page.getByRole('radio', { name: 'acme', exact: true }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Project name').fill('Gamma')
    await page.getByRole('button', { name: 'Continue' }).click()
    const releaseControl = mock.hold(`POST /api/v1/workspaces/${WS}/orgs/800/control-repo`)
    await page.getByRole('button', { name: 'Create gamma-autopilot for me' }).click()
    await expect(page.getByRole('button', { name: 'Creating…' })).toBeDisabled()
    const control = page.getByLabel('Control repository')
    await expect(control).toBeDisabled()
    await expect(page.locator('label[for="control-repo"]')).toBeVisible()
    const disabled = (await page.evaluate(readSelects)).find((s) => s.id === 'control-repo')!
    expect(disabled).toMatchObject({ appearance: 'none', chevron: true, disabled: true, border: 'dashed' })
    expect(disabled.text).toBe('Choose a repository…')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    releaseControl()

    // No origin beyond the console and the API.
    const allowed = [new URL(API).origin, new URL(CONSOLE).origin]
    expect([...origins].filter((o) => !allowed.includes(o))).toEqual([])
  })

  for (const forcedColors of ['none', 'active'] as const) {
    test(`select_forced_colors_reduced_motion_and_focus (forced colors ${forcedColors})`, async ({ page }) => {
      await page.emulateMedia({ forcedColors, reducedMotion: 'reduce' })
      await page.addInitScript(installColorMath)
      await mockApi(page)
      await page.goto('/jobs')
      await expect(page.locator('main h1')).toHaveText('Jobs')
      await page.waitForLoadState('networkidle')

      // Open the navigation on phones so the workspace picker is measured too.
      await workspacePicker(page)
      const selects = await page.evaluate(readSelects)
      expect(selects.map((s) => s.id)).toEqual(['workspace-select', 'f-project', 'f-state', 'f-kind'])
      for (const s of selects) {
        // Forced palettes get the native arrow back; otherwise the drawn
        // chevron is the text colour, at least 3:1 against the control.
        if (forcedColors === 'active') expect(s).toMatchObject({ appearance: 'auto', chevron: false })
        else {
          expect(s).toMatchObject({ appearance: 'none', chevron: true })
          expect(s.chevronContrast).toBeGreaterThanOrEqual(3)
        }
        // nothing about the control moves
        expect(s.transition).toBe('0s')
      }
      expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
      if (forcedColors === 'none') {
        const report = await page.evaluate(measureControls)
        expect(report.failures.filter((f) => f.startsWith('select'))).toEqual([])
      }
      await page.keyboard.press('Escape')
      await expect(accountToggle(page)).toHaveAttribute('aria-expanded', 'false')

      // Every select takes keyboard focus with a visible ring.
      await page.locator('#f-project').focus()
      for (const id of ['f-project', 'f-state', 'f-kind']) {
        const ring = await page.evaluate(() => ({
          id: document.activeElement!.id,
          style: getComputedStyle(document.activeElement!).outlineStyle,
          width: parseFloat(getComputedStyle(document.activeElement!).outlineWidth),
        }))
        expect(ring).toMatchObject({ id, style: 'solid' })
        expect(ring.width).toBeGreaterThanOrEqual(2)
        if (forcedColors === 'none') expect((await page.evaluate(measureFocusRing))!.failure).toBeNull()
        await page.keyboard.press('Tab')
      }
      await page.locator('#f-state').selectOption('attention')
      await expect(page).toHaveURL(/state=attention/)
    })
  }
})

// Runs in the page: every visible single-value select, with where its drawn
// chevron sits (from the outer right edge) and how far its text box stops
// short of the chevron's left edge.
function readSelects() {
  const root = parseFloat(getComputedStyle(document.documentElement).fontSize)
  const fromRight = (value: string) => {
    const offset = /calc\(100% - ([\d.]+)px\)|right ([\d.]+)px/.exec(value)
    if (offset) return parseFloat(offset[1] ?? offset[2])
    return value.trim() === '100%' || value.trim() === 'right' ? 0 : NaN
  }
  return [...document.querySelectorAll<HTMLSelectElement>('select:not([multiple]):not([size])')]
    .filter((el) => el.getBoundingClientRect().width > 0)
    .map((el) => {
      const cs = getComputedStyle(el)
      const chevron = cs.backgroundImage.includes('gradient')
      const insets = cs.backgroundPositionX.split(',').map(fromRight)
      const widths = cs.backgroundSize.split(',').map((v) => parseFloat(v))
      const left = Math.max(...insets.map((inset, i) => inset + (widths[i] ?? widths[0])))
      const text = el.selectedOptions[0]?.text ?? ''
      const colorMath = window.colorMath
      return {
        id: el.id,
        text,
        appearance: cs.appearance,
        chevron,
        disabled: el.matches(':disabled'),
        border: cs.borderTopStyle,
        transition: cs.transitionDuration,
        insetRem: Math.min(...insets) / root,
        clearance: parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth) - left,
        chevronContrast: colorMath ? colorMath.contrast(colorMath.parse(cs.color), colorMath.painted(el).bg) : NaN,
      }
    })
}

// Spec 024 US3 (S3.4): the shared job table's context columns at both sizes.
for (const viewport of [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
]) {
  test.describe(`job context ${viewport.width}px`, () => {
    test.use({ viewport })

    test(`shared_job_context_mobile_keyboard_no_fanout (${viewport.width}px)`, async ({ page }) => {
      const mock = await mockApi(page)
      const order = addJobContext(mock)
      const inAlpha = order.filter((id) => mock.jobs.find((j) => j.id === id)!.project_id === 'p-alpha')
      for (const { path, ids } of [
        { path: '/jobs', ids: inGroups(mock, order) },
        { path: '/projects/p-alpha/jobs', ids: inAlpha.slice(0, 10) },
      ]) {
        await page.goto(path)
        const table = page.getByRole('table', { name: 'Jobs' })
        const rows = table.locator('tbody tr:not(.job-group)')
        await expect(rows).toHaveCount(ids.length)
        // The API's order (Jobs: grouped), every job still a link, attention rows still marked.
        expect(await rows.locator('th a').evaluateAll((els) => els.map((a) => new URL((a as HTMLAnchorElement).href).pathname)), path).toEqual(
          ids.map((id) => `/jobs/${id}`),
        )
        const marked = await rows.evaluateAll((trs) => trs.map((tr) => tr.classList.contains('job-attention')))
        expect(marked, path).toEqual(
          ids.map((id) => ['failed', 'exhausted', 'needs_human'].includes(String(mock.jobs.find((j) => j.id === id)!.state))),
        )
        // Every row keeps its state; on a phone it is reached by scrolling the
        // table's wrapper, which spec 024 US3 allows.
        await expect(rows.locator('.badge'), path).toHaveCount(ids.length)
        for (const badge of await rows.locator('.badge').all()) await expect(badge, path).toBeVisible()
        // Context columns are named for assistive technology at every size.
        for (const name of ['Project', 'Repository', 'Runner']) {
          await expect(table.getByRole('columnheader', { name }), path).toBeVisible()
        }
        // Long names wrap or scroll inside the table's wrapper, never the page.
        const fit = await page.evaluate(() => {
          const wrap = document.querySelector('main .table--jobs')!.closest('.table-wrap')!
          return {
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            wrap: getComputedStyle(wrap).overflowX,
          }
        })
        expect(fit, path).toEqual({ overflow: 0, wrap: 'auto' })

        // By keyboard: job, then its project, then its repository, each
        // focused visibly and brought into view inside the wrapper.
        const first = rows.first()
        await first.locator('th a').focus()
        await expect(first.locator('th a'), path).toBeFocused()
        for (const column of [0, 1]) {
          await page.keyboard.press('Tab')
          const target = first.getByRole('cell').nth(column).getByRole('link')
          await expect(target, path).toBeFocused()
          await expect(target, path).toBeInViewport()
          expect(await target.evaluate((el) => getComputedStyle(el).outlineStyle), path).not.toBe('none')
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
      }
      // Runner context in the long-named project's row reads in full.
      await page.goto('/jobs')
      await expect(page.getByRole('cell', { name: CONTEXT_RUNNER })).toHaveText(CONTEXT_RUNNER)
      await expect(page.getByRole('cell', { name: CONTEXT_PROJECT })).toHaveCount(2)
      // Not one per-row detail read on either page.
      for (const id of order) expect(mock.jobFetches(id), id).toBe(0)
    })
  })
}

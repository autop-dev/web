// Spec 010 US1: human escalations live on Overview only, and their valid
// GitHub targets are links. Everything is stubbed at the network layer.

import { expect, type Locator, type Page, test } from '@playwright/test'

import {
  addAttentionMix,
  addEscalationTargets,
  addLoginEscalation,
  BARE_TARGET,
  LONG_ESCALATION_TARGET,
  LONG_TARGET_REPO,
  MALFORMED_TARGETS,
  type MockApi,
  mockApi,
  PR_TARGET,
  PR_TARGET_TEXT,
  targetText,
  WS,
} from './support/mockApi'

const SOURCES = {
  runners: `GET /api/v1/workspaces/${WS}/runners`,
  escalations: `GET /api/v1/workspaces/${WS}/escalations`,
  jobs: `GET /api/v1/workspaces/${WS}/jobs`,
} as const
const SERVER_ERROR = { status: 500, detail: 'the plane hiccuped' }

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const calls = (mock: MockApi, key: keyof typeof SOURCES) =>
  mock.requests.filter((r) => `${r.method} ${r.url.pathname}` === SOURCES[key]).length
/** The row whose target reads exactly `text` (a link's text plus its suffix). */
const row = (page: Page, text: string) => {
  const exact = new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?: \\(opens GitHub\\))?$`)
  return region(page, 'Open escalations')
    .locator('li')
    .filter({ has: page.locator('strong').filter({ hasText: exact }) })
}
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

/** The link's visible label: its text without the screen-reader suffix. */
const visibleLabel = (link: Locator) =>
  link.evaluate((a) =>
    [...a.childNodes]
      .filter((n) => !(n instanceof HTMLElement && n.classList.contains('visually-hidden')))
      .map((n) => n.textContent)
      .join(''),
  )

async function expectTargetLink(link: Locator, label: string, href: string) {
  await expect(link).toHaveAttribute('href', href)
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(link).toHaveAccessibleName(`${label} (opens GitHub)`)
  expect(await visibleLabel(link)).toBe(label)
}

test.describe('US1 human escalations on Overview', () => {
  test('S1.1 overview-pr-target-link', async ({ page }) => {
    const mock = await mockApi(page)
    addEscalationTargets(mock)
    await page.goto('/')
    // Spec 039: the plane's `pr:` scope links to the pull request, and the
    // row shows the bare reference.
    const link = row(page, PR_TARGET_TEXT).getByRole('link', { name: `${PR_TARGET_TEXT} (opens GitHub)` })
    await expectTargetLink(link, PR_TARGET_TEXT, 'https://github.com/acme/api/pull/57')

    // Reachable from the keyboard: Tab lands on the link itself.
    await page.locator('main h1').click()
    await tabTo(page, link)
    await expect(link).toBeFocused()
  })

  test('S1.2 malformed-target-text', async ({ page }) => {
    const mock = await mockApi(page)
    addEscalationTargets(mock)
    await page.goto('/')
    for (const target of MALFORMED_TARGETS) {
      const item = row(page, target)
      await expect(item).toBeVisible()
      // Readable text, the same characters, and no link of any kind for it.
      await expect(item.locator('strong')).toHaveText(target)
      await expect(item.locator('strong a')).toHaveCount(0)
    }
    // No escalation link anywhere points off GitHub or at a script.
    const hrefs = await region(page, 'Open escalations')
      .locator('strong a')
      .evaluateAll((els) => els.map((a) => a.getAttribute('href') ?? ''))
    expect(hrefs.length).toBeGreaterThan(0)
    for (const href of hrefs) expect(href).toMatch(/^https:\/\/github\.com\/[^/]+\/[^/]+\/(issues|pull)\/\d+$/)
    await expect(page.locator('a[href^="javascript:" i]')).toHaveCount(0)
  })

  test('S1.4 open-escalation-links-and-metadata', async ({ page }) => {
    const mock = await mockApi(page)
    addEscalationTargets(mock)
    await page.goto('/')
    const escalations = region(page, 'Open escalations')
    await expect(escalations.locator('.attention__count')).toHaveText('10 open')

    // Open only, in the API's order, each with its policy, time and project.
    const open = mock.escalations.filter((e) => e.status === 'open')
    expect(open).toHaveLength(10)
    await expect(escalations.locator('li')).toHaveCount(open.length)
    await expect(escalations.locator('li strong')).toContainText(open.map((e) => targetText(String(e.target))))
    await expect(escalations).not.toContainText('acme/api#12')
    for (const e of open) {
      const item = row(page, targetText(String(e.target)))
      await expect(item).toContainText(` — ${e.policy_id} · `)
      await expect(item.locator('time')).toHaveAttribute('datetime', String(e.created_at))
    }
    await expect(row(page, PR_TARGET_TEXT).getByRole('link', { name: 'Alpha' })).toHaveAttribute('href', '/projects/p-alpha')
    await expect(row(page, targetText(LONG_ESCALATION_TARGET)).getByRole('link', { name: 'Alpha' })).toHaveCount(0)

    // Every valid target has its own matching link by its scope, a bare one
    // as before (spec 039); the rest have none.
    const valid: [string, string][] = [
      [PR_TARGET, 'https://github.com/acme/api/pull/57'],
      [LONG_ESCALATION_TARGET, `https://github.com/${LONG_TARGET_REPO}/pull/4242`],
      ['issue:acme/web#61', 'https://github.com/acme/web/issues/61'],
      [BARE_TARGET, 'https://github.com/acme/api/issues/13'],
    ]
    expect(open.map((e) => String(e.target))).toEqual(expect.arrayContaining(valid.map(([target]) => target)))
    await expect(escalations.locator('strong a')).toHaveCount(valid.length)
    for (const [target, href] of valid) {
      const label = targetText(target)
      await expectTargetLink(row(page, label).locator('strong a'), label, href)
    }
    await expect(escalations.getByRole('link', { name: 'Jobs needing a human' })).toHaveAttribute(
      'href',
      '/jobs?state=attention',
    )
  })

  test('overview_paused_link_and_delete_landing: paused links', async ({ page }) => {
    const mock = await mockApi(page)
    addAttentionMix(mock)
    await page.goto('/')
    const paused = region(page, 'Paused projects')
    await expect(paused.getByRole('link', { name: 'Projects' })).toHaveAttribute('href', '/projects')
    await expect(paused.getByRole('link', { name: 'Beta' })).toHaveAttribute('href', '/projects/p-beta')
  })

  test('S1.5 inherited-attention-resource-states', async ({ page }) => {
    await page.clock.install()
    const mock = await mockApi(page)
    addAttentionMix(mock)
    for (const key of Object.values(SOURCES)) mock.failures[key] = SERVER_ERROR
    const release = Object.values(SOURCES).map((key) => mock.hold(key))
    await page.goto('/')
    const escalations = region(page, 'Open escalations')

    // Loading: a status, never a count, a list or "nothing".
    await expect(escalations.getByRole('status')).toHaveText('Loading escalations…')
    await expect(escalations.locator('.attention__count, li')).toHaveCount(0)
    await expect(page.getByText('No items to display.')).toHaveCount(0)

    // Error: its own message and retry, beside the other categories.
    release.forEach((r) => r())
    for (const name of ['Open escalations', 'Offline runners']) {
      await expect(region(page, name).getByRole('alert')).toContainText('the plane hiccuped')
    }
    await expect(escalations.locator('a[target="_blank"]')).toHaveCount(0)
    await expect(region(page, 'Paused projects').locator('.attention__count')).toHaveText('1 paused')

    // Retry asks again for escalations only, and the linked rows appear.
    mock.failures = {}
    const before = { runners: calls(mock, 'runners'), escalations: calls(mock, 'escalations') }
    await escalations.getByRole('button', { name: 'Try again' }).click()
    await expect(escalations.locator('.attention__count')).toHaveText('2 open')
    await expect(escalations.getByRole('link', { name: 'acme/web#61 (opens GitHub)' })).toBeVisible()
    await expect(escalations.getByRole('link', { name: 'acme/api#70 (opens GitHub)' })).toBeVisible()
    expect(calls(mock, 'escalations')).toBe(before.escalations + 1)
    expect(calls(mock, 'runners')).toBe(before.runners)

    // Spec 024 US5 order: escalations, offline runners, paused projects.
    await expect(page.locator('main h2')).toHaveText(['Needs attention'])
    await expect(region(page, 'Needs attention').locator('h3')).toHaveText([
      'Open escalations',
      'Offline runners',
      'Paused projects',
    ])

    // Escalations do not poll, so stale data shows on the polled sources:
    // their failed refresh is labelled while the escalation links stay put.
    await region(page, 'Offline runners').getByRole('button', { name: 'Try again' }).click()
    await expect(region(page, 'Offline runners')).toContainText('laptop')
    mock.failures[SOURCES.runners] = SERVER_ERROR
    await page.clock.runFor(15_000)
    await expect(region(page, 'Offline runners').locator('.stale')).toContainText('Stale: refreshing runners failed')
    await expect(escalations.locator('.stale, [role="alert"]')).toHaveCount(0)
    await expect(escalations.locator('strong a')).toHaveCount(2)

    // Spec 024 US5: an empty but loaded list shows no category and no zero.
    mock.escalations = []
    delete mock.failures[SOURCES.runners]
    await page.reload()
    await expect(region(page, 'Offline runners')).toContainText('laptop')
    await expect(escalations).toHaveCount(0)
    await expect(page.getByText(/^No open escalations\.$|\b0 open\b/)).toHaveCount(0)
  })

  for (const size of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    test(`S1.6 long-target-keyboard-mobile (${size.width}x${size.height})`, async ({ page }) => {
      await page.setViewportSize(size)
      const mock = await mockApi(page)
      addEscalationTargets(mock)
      await page.goto('/')
      const label = targetText(LONG_ESCALATION_TARGET)
      const link = row(page, label).locator('strong a')
      await expectTargetLink(link, label, `https://github.com/${LONG_TARGET_REPO}/pull/4242`)
      await page.waitForLoadState('networkidle')
      expect(await overflow(page)).toBe(0)

      // The whole target is readable inside its panel: wrapped, not clipped.
      const group = await region(page, 'Open escalations').boundingBox()
      const box = (await link.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(group!.x)
      expect(box.x + box.width).toBeLessThanOrEqual(group!.x + group!.width)
      expect(box.x + box.width).toBeLessThanOrEqual(size.width)
      // Inline elements report no scroll width, so measure the block row.
      expect(await link.evaluate((a) => a.closest('li')!.scrollWidth <= a.closest('li')!.clientWidth)).toBe(true)

      // Keyboard focus reaches it and is visibly outlined.
      await page.locator('main h1').click()
      await tabTo(page, link)
      const focus = await link.evaluate((a) => {
        const cs = getComputedStyle(a)
        return { visible: a.matches(':focus-visible'), style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) }
      })
      expect(focus.visible).toBe(true)
      expect(focus.style).not.toBe('none')
      expect(focus.width).toBeGreaterThanOrEqual(2)
      expect(await overflow(page)).toBe(0)
    })
  }

  test('S1.6 login escalation names the runner and links to runners', async ({ page }) => {
    const mock = await mockApi(page)
    addLoginEscalation(mock)
    await page.goto('/')
    const escalations = region(page, 'Open escalations')
    await expect(escalations.locator('.attention__count')).toHaveText('2 open')
    const item = row(page, 'runner macmini-1 · codex login failed')
    const link = item.getByRole('link', { name: 'runner macmini-1 · codex login failed' })
    await expect(link).toHaveAttribute('href', '/runners')
    await expect(link).not.toHaveAttribute('target', /.*/)
    // The runner target is not a GitHub object: no target text, policy or external link.
    await expect(item).not.toContainText('runner:r-mini')
    await expect(item).not.toContainText('runner-provider-auth')
    await expect(item.locator('a[href^="https://"]')).toHaveCount(0)
    await expect(item.locator('time')).toHaveAttribute('datetime', String(mock.escalations[0].created_at))
    await expect(item).toHaveText(/^runner macmini-1 · codex login failed · \S/)
    // GitHub targets keep their links beside it.
    await expect(row(page, 'acme/web#61').getByRole('link', { name: /acme\/web#61/ })).toBeVisible()
    await link.click()
    await expect(page).toHaveURL(/\/runners$/)
    await expect(page.getByRole('heading', { name: 'Runners', level: 1 })).toBeVisible()
  })
})

test.describe('US1 Project detail without the human block', () => {
  test('S1.3 project-detail-without-human-block-or-fetch', async ({ page }) => {
    const mock = await mockApi(page)
    addEscalationTargets(mock)
    expect(mock.escalations.some((e) => e.project_id === 'p-alpha' && e.status === 'open')).toBe(true)
    await page.goto('/projects/p-alpha/settings')
    await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()

    // Settings begins with the project facts; Jobs leads with the queue.
    for (const name of [/^Summary$/, /^Flows$/]) {
      await expect(page.getByRole('region', { name })).toBeVisible()
    }
    await page.waitForLoadState('networkidle')
    const order = await page.locator('main section[aria-labelledby]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('aria-labelledby')),
    )
    expect(order[0]).toBe('summary')
    await page.getByRole('navigation', { name: 'Project sections' })
      .getByRole('link', { name: 'Jobs', exact: true }).click()
    await expect(page).toHaveURL('/projects/p-alpha/jobs')
    await expect(page.getByRole('region', { name: /^Queue/ })).toBeVisible()
    await expect(page.locator('.page-header').getByRole('button', { name: 'Implement issue' })).toBeVisible()

    // No escalation block, no escalation text and no escalation request.
    await expect(page.getByRole('region', { name: 'Needs a human' })).toHaveCount(0)
    await expect(page.locator('main')).not.toContainText('ci-fix-attempt-cap')
    await expect(page.locator('main')).not.toContainText('review-loop-cap')
    expect(mock.requests.filter((r) => r.url.pathname.includes('/escalations'))).toHaveLength(0)

    // Its project actions still work: Sweep now in the heading, pause and
    // resume in the Settings page's Dispatch panel.
    await page.locator('.page-header').getByRole('button', { name: 'Sweep now' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Sweep requested' })).toBeVisible()
    for (const name of ['Advanced', 'Settings']) await expect(page.getByRole('link', { name, exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'Settings', exact: true }).click()
    const dispatch = page.locator('section[aria-labelledby="dispatch"]')
    await dispatch.getByRole('button', { name: 'Pause project' }).click()
    await page.getByRole('dialog', { name: 'Pause project confirmation' }).getByRole('button', { name: 'Pause project' }).click()
    await expect(dispatch.getByRole('status').filter({ hasText: 'Project paused' })).toBeVisible()
    await dispatch.getByRole('button', { name: 'Resume project' }).click()
    await expect(dispatch.getByRole('status').filter({ hasText: 'Project resumed' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Needs a human' })).toHaveCount(0)
    expect(mock.requests.filter((r) => r.url.pathname.includes('/escalations'))).toHaveLength(0)
  })
})

/** Press Tab until `target` has focus; fails if it is never reached. */
async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press('Tab')
    if (await target.evaluate((el) => el === document.activeElement)) return
  }
  throw new Error('the link was not reachable with Tab')
}

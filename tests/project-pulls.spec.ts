// Spec 037 US4: the project page's Pull requests panel, the plane's last
// merge decision and hold reasons per PR, against the stubbed API.

import { expect, type Page, test } from '@playwright/test'

import { addLongPulls, type MockApi, mockApi, WS } from './support/mockApi'

const PULLS = `/api/v1/workspaces/${WS}/projects/p-alpha/pulls`

const panel = (page: Page) => page.getByRole('region', { name: /^Pull requests/ })
const pullsCalls = (mock: MockApi) => mock.requests.filter((r) => r.url.pathname === PULLS).length

test('pulls_panel_rows_links_badges_and_reasons', async ({ page }) => {
  await mockApi(page)
  await page.goto('/projects/p-alpha/pulls')
  const pulls = panel(page)
  await expect(pulls.getByRole('heading', { name: 'Pull requests (4)' })).toBeVisible()
  // Pull requests has its own focused tab.
  const order = await page.locator('main section[aria-labelledby]').evaluateAll((els) =>
    els.map((el) => el.getAttribute('aria-labelledby')),
  )
  expect(order).toEqual(['pulls'])

  const rows = pulls.getByRole('row')
  // Header + four rows, newest captured first, as the plane returns them.
  await expect(rows).toHaveCount(5)
  await expect(rows.nth(1).getByRole('rowheader')).toContainText('acme/api#71')
  await expect(rows.nth(2).getByRole('rowheader')).toContainText('acme/web#60')
  await expect(rows.nth(3).getByRole('rowheader')).toContainText('acme/api#69')
  await expect(rows.nth(4).getByRole('rowheader')).toContainText('acme/web#58')

  const wait = rows.nth(2)
  await expect(wait.getByRole('link', { name: /^acme\/web#60/ })).toHaveAttribute(
    'href',
    'https://github.com/acme/web/pull/60',
  )
  await expect(wait.locator('.badge')).toHaveText('wait')
  await expect(wait.locator('.badge')).toHaveClass(/badge--wait/)
  // The tone wins over App.css's later .badge rule (--warn #83550f).
  await expect(wait.locator('.badge')).toHaveCSS('color', 'rgb(131, 85, 15)')
  await expect(wait.getByRole('cell').last()).toHaveText(
    'checks-pending:Autop / ci-fix; human-not-approved-current-head:alice',
  )
  await expect(wait.locator('.pull-head')).toHaveText('60abcde')

  await expect(rows.nth(1).locator('.badge')).toHaveText('merge')
  await expect(rows.nth(1).getByRole('cell').last()).toHaveText('—')
  await expect(rows.nth(1).getByText('Add rate limits')).toBeVisible()
  await expect(rows.nth(3).locator('.badge')).toHaveText('merge-failed')
  await expect(rows.nth(3).getByRole('cell').last()).toHaveText('merge-command-failed:405')
  await expect(rows.nth(4).locator('.badge')).toHaveText('disabled')
  // No head recorded: a dash, not an empty cell.
  await expect(rows.nth(4).locator('.pull-head')).toHaveText('—')
})

test('pulls_panel_renders_plane_text_as_text', async ({ page }) => {
  const mock = await mockApi(page)
  // US4 scenario 2's own inputs: a reason carrying markup, a javascript: title.
  const reason = 'checks-failed:<a href="javascript:window.__pwned=2">ci</a><script>window.__pwned=3</script>'
  mock.pulls.pulls.push(mock.pull('acme/web', 57, 'wait', [reason], 11, { title: 'javascript:window.__pwned=4' }))
  await page.goto('/projects/p-alpha/pulls')
  const pulls = panel(page)
  await expect(pulls.getByText('Fix login <img src=x onerror="window.__pwned=1">')).toBeVisible()
  await expect(pulls.locator('img')).toHaveCount(0)
  const marked = pulls.getByRole('row').nth(5)
  await expect(marked.getByRole('cell').last()).toHaveText(reason)
  await expect(marked.getByText('javascript:window.__pwned=4', { exact: true })).toBeVisible()
  await expect(pulls.locator('script')).toHaveCount(0)
  // The row's only link is its GitHub PR; the title and reason link nothing.
  await expect(marked.getByRole('link')).toHaveCount(1)
  await expect(marked.getByRole('link')).toHaveAttribute('href', 'https://github.com/acme/web/pull/57')
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()

  // The javascript: row is text, never a link; every link is a GitHub PR.
  const hostile = pulls.getByRole('row').nth(3)
  await expect(hostile).toContainText('acme/api#69')
  await expect(hostile.getByRole('link')).toHaveCount(0)
  const hrefs = await pulls.getByRole('link').evaluateAll((els) => els.map((el) => el.getAttribute('href')))
  expect(hrefs).toEqual([
    'https://github.com/acme/api/pull/71',
    'https://github.com/acme/web/pull/60',
    'https://github.com/acme/web/pull/58',
    'https://github.com/acme/web/pull/57',
  ])
})

test('pulls_panel_empty_and_error_states', async ({ page }) => {
  const mock = await mockApi(page)
  mock.pulls = { pulls: [], truncated: false }
  await page.goto('/projects/p-alpha/pulls')
  await expect(panel(page).getByRole('heading', { name: 'Pull requests (0)' })).toBeVisible()
  await expect(panel(page)).toContainText('No pull request has been evaluated yet.')

  // A failed read: the error panel with a retry; the rest of the page renders.
  mock.failures[`GET ${PULLS}`] = { status: 503, detail: 'the state store is down' }
  await page.reload()
  await expect(panel(page).getByRole('alert')).toBeVisible()
  await expect(panel(page).getByRole('button', { name: 'Try again' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Project sections' })).toBeVisible()

  // Retrying a read that now answers brings the rows back.
  delete mock.failures[`GET ${PULLS}`]
  mock.pulls = { pulls: [mock.pull('acme/api', 71, 'merge', [], 1)], truncated: true }
  await panel(page).getByRole('button', { name: 'Try again' }).click()
  await expect(panel(page).getByRole('heading', { name: 'Pull requests (1+)' })).toBeVisible()
  await expect(panel(page).getByRole('alert')).toHaveCount(0)
})

test('pulls_panel_refreshes_every_ten_seconds_only', async ({ page }) => {
  await page.clock.install()
  const mock = await mockApi(page)
  await page.goto('/projects/p-alpha/pulls')
  await expect(panel(page).getByRole('heading', { name: 'Pull requests (4)' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(pullsCalls(mock)).toBe(1)
  const before = mock.requests.length
  const seen = new Set(mock.requests.map((r) => `${r.method} ${r.url.pathname}`))

  await page.clock.runFor(11_000)
  await expect.poll(() => pullsCalls(mock)).toBe(2)
  // The panel adds no other request: nothing new beyond the page's own polls.
  const added = mock.requests.slice(before).map((r) => `${r.method} ${r.url.pathname}`)
  expect(added.filter((key) => !seen.has(key))).toEqual([])
  expect(added.filter((key) => key === `GET ${PULLS}`)).toHaveLength(1)
})

for (const size of [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`pulls_panel_no_overflow_both_viewports (${size.width}x${size.height})`, async ({ page }) => {
    await page.setViewportSize(size)
    const mock = await mockApi(page)
    addLongPulls(mock)
    await page.goto('/projects/p-alpha/pulls')
    const pulls = panel(page)
    await expect(pulls.getByRole('heading', { name: 'Pull requests (5)' })).toBeVisible()
    await expect(pulls.getByRole('row').nth(2)).toContainText('label-missing:')
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    ).toBe(0)
    for (const el of [pulls, pulls.locator('.table-wrap')]) {
      expect(await el.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0)
    }
    // The reasons wrap onto several lines rather than widening the table.
    const reasons = pulls.getByRole('row').nth(2).getByRole('cell').last()
    const box = await reasons.boundingBox()
    expect(box!.height).toBeGreaterThan(40)
  })
}

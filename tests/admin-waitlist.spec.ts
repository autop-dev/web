import { expect, type Page, test } from '@playwright/test'

import { CONSOLE, CSRF, mockApi, type MockApi } from './support/mockApi'

const LIST = '/api/v1/admin/waitlist'
const grantPath = (id: number) => `${LIST}/${id}/grant`

function makeAdmin(mock: MockApi) {
  mock.platformAdmin = true
}

async function openWaitlist(page: Page, mock: MockApi) {
  makeAdmin(mock)
  await page.goto('/admin/waitlist')
  await expect(page.getByRole('heading', { name: 'Waitlist' })).toBeVisible()
}

for (const role of ['owner', 'member'] as const) {
  test(`admin_sees_waitlist_nav_and_list (${role})`, async ({ page }) => {
    const mock = await mockApi(page)
    mock.workspaces[0].role = role
    await openWaitlist(page, mock)

    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Waitlist' })).toBeVisible()
    const rows = page.getByRole('table', { name: /Accounts waiting/ }).getByRole('row')
    await expect(rows).toHaveCount(3)
    await expect(rows.nth(1)).toContainText('octocat')
    await expect(rows.nth(1)).toContainText('The Octocat')
    await expect(rows.nth(1)).toContainText('3')
    await expect(rows.nth(1).getByRole('time')).toHaveCount(2)
    await expect(rows.nth(2)).toContainText('hubot')
    await expect(rows.nth(2)).toContainText('Not provided')
    await expect(page.getByRole('button', { name: 'Grant access' })).toHaveCount(2)
    if (role === 'member') {
      const nav = page.getByRole('navigation', { name: 'Main' })
      for (const name of ['Chat', 'Runners', 'Organisations']) {
        await expect(nav.getByRole('link', { name, exact: true })).toHaveCount(0)
      }
    }
  })
}

test('grant_confirms_posts_once_and_removes_row', async ({ page }) => {
  const mock = await mockApi(page)
  await openWaitlist(page, mock)

  const octocat = page.getByRole('row').filter({ hasText: 'octocat' })
  await octocat.getByRole('button', { name: 'Grant access' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Keep' }).click()
  expect(mock.requests.filter((request) => request.method === 'POST' && request.url.pathname.startsWith(LIST))).toHaveLength(0)

  await octocat.getByRole('button', { name: 'Grant access' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Grant access' }).evaluate((button) => {
    if (!(button instanceof HTMLButtonElement)) throw new Error('expected a button')
    button.click()
    button.click()
  })
  await expect(octocat).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('octocat now has access')

  const posts = mock.requests.filter((request) => request.method === 'POST' && request.url.pathname === grantPath(101))
  expect(posts).toHaveLength(1)
  expect(posts[0].headers['x-csrf-token']).toBe(CSRF)
})

for (const role of ['owner', 'member', 'viewer'] as const) {
  test(`non_admin_has_no_waitlist_route_or_requests (${role})`, async ({ page }) => {
    const mock = await mockApi(page)
    mock.workspaces[0].role = role
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Waitlist' })).toHaveCount(0)

    await page.goto('/admin/waitlist')
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
    expect(mock.requests.filter((request) => request.url.pathname.startsWith('/api/v1/admin/'))).toHaveLength(0)

    const originalMe = mock.me.bind(mock)
    mock.me = () => {
      const { platform_admin: _omitted, ...me } = originalMe()
      return me
    }
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
    expect(mock.requests.filter((request) => request.url.pathname.startsWith('/api/v1/admin/'))).toHaveLength(0)
  })
}

test('waitlist_errors_keyboard_and_mobile', async ({ page }) => {
  const mock = await mockApi(page)
  await openWaitlist(page, mock)

  mock.failures[`POST ${grantPath(101)}`] = { status: 404, detail: 'not found' }
  mock.waitlist = mock.waitlist.filter((entry) => entry.github_user_id !== 101)
  const octocat = page.getByRole('row').filter({ hasText: 'octocat' })
  await octocat.getByRole('button', { name: 'Grant access' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Grant access' }).click()
  await expect(octocat).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('octocat is no longer waiting')

  mock.failures[`GET ${LIST}`] = { status: 503, detail: 'waitlist temporarily unavailable' }
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByRole('alert')).toContainText('Autop is temporarily unavailable')
  await expect(page.getByRole('row').filter({ hasText: 'hubot' })).toBeVisible()
  delete mock.failures[`GET ${LIST}`]
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('row').filter({ hasText: 'octocat' })).toHaveCount(0)

  for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${size.width}px overflow`).toBeLessThanOrEqual(0)
    const grantButtons = page.getByRole('button', { name: 'Grant access' })
    const buttonCount = await grantButtons.count()
    expect(buttonCount).toBeGreaterThan(0)
    for (let index = 0; index < buttonCount; index += 1) {
      const button = grantButtons.nth(index)
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      let reached = false
      for (let step = 0; step < 30; step += 1) {
        await page.keyboard.press('Tab')
        if (await button.evaluate((candidate) => candidate === document.activeElement)) {
          reached = true
          break
        }
      }
      expect(reached, `Grant access ${index + 1} reachable at ${size.width}px`).toBe(true)
      await expect(button).toHaveCSS('outline-style', 'solid')
    }
  }
})

test('grant_and_refresh_keep_the_latest_waitlist_in_both_response_orders', async ({ page }) => {
  const mock = await mockApi(page)
  await openWaitlist(page, mock)

  const releaseGrant = mock.hold(`POST ${grantPath(101)}`)
  const octocat = page.getByRole('row').filter({ hasText: 'octocat' })
  await octocat.getByRole('button', { name: 'Grant access' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Grant access' }).click()
  await expect.poll(() => mock.requests.filter((request) => request.method === 'POST' && request.url.pathname === grantPath(101)).length).toBe(1)

  mock.waitlist.push({
    github_user_id: 303,
    login: 'mona',
    name: 'Mona Lisa',
    avatar_url: null,
    attempts: 1,
    first_seen_at: new Date().toISOString(),
    last_seen_at: new Date().toISOString(),
  })
  await page.getByRole('button', { name: 'Refresh' }).evaluate((button) => {
    if (!(button instanceof HTMLButtonElement)) throw new Error('expected a button')
    button.click()
  })
  await expect(page.getByRole('row').filter({ hasText: 'mona' })).toBeVisible()
  releaseGrant()
  await expect(octocat).toHaveCount(0)
  await expect(page.getByRole('row').filter({ hasText: 'mona' })).toBeVisible()

  let releaseRefresh!: () => void
  let markRefreshStarted!: () => void
  const refreshHeld = new Promise<void>((resolve) => { releaseRefresh = resolve })
  const refreshStarted = new Promise<void>((resolve) => { markRefreshStarted = resolve })
  await page.route(`**${LIST}`, async (route) => {
    const snapshot = structuredClone(mock.waitlist)
    markRefreshStarted()
    await refreshHeld
    await route.fulfill({
      status: 200,
      headers: {
        'access-control-allow-origin': CONSOLE,
        'access-control-allow-credentials': 'true',
        'content-type': 'application/json',
      },
      body: JSON.stringify(snapshot),
    })
  })

  await page.getByRole('button', { name: 'Refresh' }).click()
  await refreshStarted
  const hubot = page.getByRole('row').filter({ hasText: 'hubot' })
  await hubot.getByRole('button', { name: 'Grant access' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Grant access' }).click()
  await expect(hubot).toHaveCount(0)
  releaseRefresh()
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeEnabled()
  await expect(hubot).toHaveCount(0)
  await expect(page.getByRole('row').filter({ hasText: 'mona' })).toBeVisible()
})

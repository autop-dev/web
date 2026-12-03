import { expect, type Page, test } from '@playwright/test'

import { addSharedWorkspace, mockApi, SHARED_WS, WS } from './support/mockApi'
import { accountToggle, closeAccountMenu, openAccountMenu, selectWorkspace, signOut, workspacePicker } from './support/shell'

async function expectRoleLine(page: Page, role: string): Promise<void> {
  await workspacePicker(page)
  await expect(page.locator('#workspace-select option:checked')).toContainText(`(${role.toLowerCase()})`)
  await expect(page.getByLabel('Workspace', { exact: true })).toBeVisible()
  await closeAccountMenu(page)
}

test('profile_and_workspace_share_round_sidebar_button', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: 'Main' })
  const selector = nav.getByLabel('Workspace', { exact: true })
  const collapse = nav.getByRole('button', { name: 'Collapse menu' })
  await expect(selector).toBeHidden()
  await expect(selector).toHaveValue(WS)
  await expect(page.locator('.account select')).toHaveCount(0)
  const bounds = (await nav.boundingBox())!
  expect(bounds.y + bounds.height).toBe(900)
  const pickerBounds = (await accountToggle(page).boundingBox())!
  expect(pickerBounds.width).toBe(pickerBounds.height)
  expect(await accountToggle(page).evaluate((el) => getComputedStyle(el).borderRadius)).toBe('50%')
  const toggleBounds = (await collapse.boundingBox())!
  expect(pickerBounds.y).toBeGreaterThan(700)
  expect(pickerBounds.y + pickerBounds.height).toBeLessThan(toggleBounds.y)
  expect(toggleBounds.width).toBeLessThanOrEqual(32)
  await expect(collapse).toHaveText('')

  await selectWorkspace(page, SHARED_WS)
  await expect(page.locator('.workspace-announcement')).toHaveText(
    'Workspace changed to Acme shared. Overview is now open.',
  )
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeFocused()
  await selectWorkspace(page, WS)
  await collapse.click()
  await expect(selector).toBeHidden()
  await openAccountMenu(page)
  await expect(selector).toHaveAccessibleName('Workspace')
  await expect(selector).toBeVisible()
  await expect(selector.locator('option')).toHaveText(['maria (owner)', 'Acme shared (viewer)'])
  await selector.selectOption(SHARED_WS)
  await expect(page.locator('.workspace-announcement')).toHaveText(
    'Workspace changed to Acme shared. Overview is now open.',
  )
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeFocused()

  const panel = await openAccountMenu(page)
  await expect(panel.getByLabel('Workspace')).toBeVisible()
  await expect(panel.getByLabel('Workspace')).toBeFocused()
  await expect(panel.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(accountToggle(page)).toBeFocused()
  await openAccountMenu(page)
  await page.locator('main h1').click()
  await expect(panel).toBeHidden()
})

test('select_owned_and_shared_workspace', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  await page.goto('/')

  const selector = page.getByLabel('Workspace')
  await expect(selector).toHaveValue(WS)
  await expectRoleLine(page, 'Owner')
  const before = mock.requests.length
  await selectWorkspace(page, SHARED_WS)

  await expect(selector).toHaveValue(SHARED_WS)
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeFocused()
  await expectRoleLine(page, 'Viewer')
  await expect.poll(() => mock.requests.slice(before).some((request) => request.url.pathname.includes(`/workspaces/${SHARED_WS}/`))).toBe(true)
  expect(mock.requests.slice(before).filter((request) => request.url.pathname.includes(`/workspaces/${WS}/`))).toHaveLength(0)

  // A forged id is not in the current accessible list and causes neither a
  // selection change nor a request.
  const mark = mock.requests.length
  await selector.evaluate((element) => {
    const select = element as HTMLSelectElement
    select.append(new Option('Forged', 'ffffffff-ffff-4fff-8fff-ffffffffffff'))
    select.value = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await expect(selector).toHaveValue(SHARED_WS)
  expect(mock.requests.slice(mark).some((request) => request.url.pathname.includes('ffffffff-ffff'))).toBe(false)

  await signOut(page)
  await expect(page).toHaveURL(/\/signin\?signed_out=1$/)
  expect(mock.mutations().at(-1)?.url.pathname).toBe('/api/v1/session/logout')
})

test('switch_discards_detail_stream_and_late_response', async ({ page }) => {
  await page.clock.install()
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  mock.holdStream = true
  await page.goto('/jobs/j-live')
  await expect(page.getByTestId('job-log')).toBeVisible()
  await expect.poll(() => mock.streamCalls.length).toBeGreaterThan(0)

  const release = mock.hold(`GET /api/v1/workspaces/${WS}/jobs/j-live`)
  const detailReads = () => mock.requests.filter((request) => request.url.pathname === `/api/v1/workspaces/${WS}/jobs/j-live`).length
  const firstReads = detailReads()
  await page.clock.runFor(10_000)
  await expect.poll(detailReads).toBe(firstReads + 1)

  const streams = mock.streamCalls.length
  await selectWorkspace(page, SHARED_WS)
  await expect(page).toHaveURL(/\/$/)
  const heading = page.getByRole('heading', { level: 1, name: 'Overview' })
  await expect(heading).toBeVisible()
  await expect(heading).toBeFocused()
  await expect(page.getByTestId('job-log')).toHaveCount(0)
  release()
  await page.clock.runFor(20_000)
  await expect(heading).toBeVisible()
  await expect(page.locator('main')).not.toContainText('acme/api#42')
  expect(mock.streamCalls).toHaveLength(streams)
  expect(mock.requests.filter((request) => request.url.pathname.includes(`/workspaces/${SHARED_WS}/jobs/j-live`))).toHaveLength(0)
})

test('default_selection_and_unknown_role_fail_closed', async ({ page }) => {
  const mock = await mockApi(page)
  mock.workspaces.unshift({ id: SHARED_WS, name: 'Acme shared', is_default: true, role: 'viewer' })
  await page.goto('/')
  const selector = page.getByLabel('Workspace')
  await expect(selector).toHaveValue(WS)

  await selectWorkspace(page, SHARED_WS)
  await expect(selector).toHaveValue(SHARED_WS)
  expect(await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }))).toEqual({ local: {}, session: {} })
  await page.reload()
  await expect(selector).toHaveValue(WS)

  mock.workspaces = [
    { id: SHARED_WS, name: 'First accessible', is_default: false },
    { id: WS, name: 'Second accessible', is_default: false, role: 'unexpected' },
  ]
  await page.reload()
  await expect(selector).toHaveValue(SHARED_WS)
  await expectRoleLine(page, 'Unknown role')
  await expect(page.getByText('Owner', { exact: true })).toHaveCount(0)

  await selectWorkspace(page, WS)
  await expectRoleLine(page, 'Unknown role')
  await expect(page.getByText('Owner', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Workspace access unavailable' })).toBeVisible()
  // Malformed roles must not mount management forms, even on a deep link.
  for (const role of [undefined, 'unexpected']) {
    mock.workspaces = [{ id: WS, name: 'Unknown', is_default: true, role }]
    for (const path of ['/projects/new', '/projects/p1/settings', '/runners/new', '/runners/r1/edit', '/setup']) {
      const before = mock.requests.length
      await page.goto(path)
      await expect(page.getByRole('heading', { name: 'Workspace access unavailable' })).toBeVisible()
      await expect(page.locator('main form')).toHaveCount(0)
      expect(mock.requests.slice(before).filter((request) => request.url.pathname.includes('/workspaces/'))).toEqual([])
      expect(mock.mutations()).toEqual([])
    }
  }
})

test('selector_keyboard_mobile_and_signin_copy', async ({ browser }) => {
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport })
    const mock = await mockApi(page)
    addSharedWorkspace(mock)
    await page.goto('/')
    // Reach the native picker in the sidebar or open phone drawer.
    const selector = await workspacePicker(page)
    await expect(selector).toBeVisible()
    await expect(selector).toBeFocused()
    // Native type-ahead works on macOS and Linux without a platform popup.
    await page.keyboard.press('a')
    await expect(selector).toHaveValue(SHARED_WS)
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeFocused()
    await expect(accountToggle(page)).toHaveAttribute('aria-expanded', 'false')
    await expectRoleLine(page, 'Viewer')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    mock.signedIn = false
    await page.goto('/signin')
    await expect(page.getByText(/Owners connect organisations they own/)).toBeVisible()
    await expect(page.getByText(/Viewers do not need to own an organisation/)).toBeVisible()
    await expect(page.getByText(/must first be admitted, sign in separately/)).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.close()
  }
})

import { expect, type Page, test } from '@playwright/test'

import { API, addSharedWorkspace, CSRF, mockApi, SHARED_WS, WS, type MockApi } from './support/mockApi'
import { accountToggle, closeAccountMenu, workspacePicker, selectWorkspace, signOut } from './support/shell'

const meReads = (mock: MockApi) =>
  mock.requests.filter((request) => request.method === 'GET' && request.url.pathname === '/api/v1/me').length

async function navigateInApp(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => {
    history.pushState(null, '', to)
    dispatchEvent(new PopStateEvent('popstate'))
  }, path)
}

async function returnFocus(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
  })
}

// Read the role in the sidebar footer, opening the drawer on phones.
async function expectRoleLine(page: Page, role: string): Promise<void> {
  await workspacePicker(page)
  await expect(page.locator('#workspace-select option:checked')).toContainText(`(${role.toLowerCase()})`)
  await expect(page.getByLabel('Workspace', { exact: true })).toBeVisible()
  await closeAccountMenu(page)
}

// Sign out lives in the same panel; it must stay reachable even while the
// workspace list is unavailable.
async function expectSignOutAvailable(page: Page): Promise<void> {
  await accountToggle(page).click()
  await expect(accountToggle(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await closeAccountMenu(page)
}

async function selectShared(page: Page, mock: MockApi): Promise<void> {
  if (!mock.workspaces.some((workspace) => workspace.id === SHARED_WS)) addSharedWorkspace(mock)
  await returnFocus(page)
  await expect(page.getByLabel('Workspace')).toContainText('Acme shared')
  await selectWorkspace(page, SHARED_WS)
  await expectRoleLine(page, 'Viewer')
}

test('revoke_poll_focus_and_stream_notification', async ({ page }) => {
  await page.clock.install()
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  await page.goto('/')
  await selectWorkspace(page, SHARED_WS)
  await navigateInApp(page, '/projects')
  await expect(page.getByRole('link', { name: 'Alpha' })).toBeVisible()

  mock.workspaces = mock.workspaces.filter((workspace) => workspace.id !== SHARED_WS)
  const beforePoll = meReads(mock)
  await page.clock.runFor(15_000)
  await expect(page.getByLabel('Workspace')).toHaveValue(WS)
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('alert')).toContainText('Access to the selected workspace was removed')
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toHaveCount(0)
  expect(meReads(mock)).toBe(beforePoll + 1)

  await selectShared(page, mock)
  await navigateInApp(page, '/runners')
  mock.workspaces = mock.workspaces.filter((workspace) => workspace.id !== SHARED_WS)
  const beforeFocus = meReads(mock)
  await returnFocus(page)
  await expect(page.getByLabel('Workspace')).toHaveValue(WS)
  expect(meReads(mock)).toBe(beforeFocus + 1)

  await selectShared(page, mock)
  mock.streamEndState = 'access_revoked'
  mock.streamRevokesWorkspace = SHARED_WS
  mock.streamCalls = []
  const beforeStream = meReads(mock)
  await navigateInApp(page, '/jobs/j-live')
  await expect(page.getByTestId('job-log')).toBeVisible()
  await page.clock.runFor(5_000)
  await expect(page.getByLabel('Workspace')).toHaveValue(WS)
  await expect(page.getByTestId('job-log')).toHaveCount(0)
  expect(meReads(mock)).toBe(beforeStream + 1)
  expect(mock.mutations()).toEqual([])
})

test('hidden_tab_refresh_preserves_data_until_revoked_or_failed', async ({ page }) => {
  await page.clock.install()
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  await page.goto('/')
  await selectWorkspace(page, SHARED_WS)
  await navigateInApp(page, '/projects')
  await expect(page.getByRole('link', { name: 'Alpha' })).toBeVisible()

  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const hiddenReads = meReads(mock)
  await page.clock.runFor(30_000)
  expect(meReads(mock)).toBe(hiddenReads)

  mock.workspaces = mock.workspaces.filter((workspace) => workspace.id !== SHARED_WS)
  const release = mock.hold('GET /api/v1/me')
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(() => meReads(mock)).toBe(hiddenReads + 1)
  await expect(page.getByText('Checking workspace access…')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Alpha' })).toBeVisible()
  release()
  await expect(page.getByLabel('Workspace')).toHaveValue(WS)

  await selectShared(page, mock)
  await navigateInApp(page, '/projects')
  mock.failures['GET /api/v1/me'] = { status: 503, detail: 'membership store unavailable' }
  await returnFocus(page)
  await expect(page.getByRole('heading', { name: 'Workspace access unavailable' })).toBeVisible()
  await expect(page.getByText(/Workspace data is hidden/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Alpha' })).toHaveCount(0)
  await expect(page.getByText('Owner', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
  await expectSignOutAvailable(page)

  delete mock.failures['GET /api/v1/me']
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByLabel('Workspace')).toHaveValue(SHARED_WS)
  await expectRoleLine(page, 'Viewer')
  expect(mock.mutations()).toEqual([])
})

test('stream_revoke_and_terminal_completion', async ({ page }) => {
  await page.clock.install()
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  await page.goto('/')
  await selectWorkspace(page, SHARED_WS)
  mock.streamEndState = 'access_revoked'
  mock.streamRevokesWorkspace = SHARED_WS
  mock.streamCalls = []
  const beforeRevoke = meReads(mock)
  await navigateInApp(page, '/jobs/j-live')
  await expect(page.getByTestId('job-log')).toBeVisible()
  await page.clock.runFor(5_000)
  await expect(page.getByLabel('Workspace')).toHaveValue(WS)
  await expect(page.getByTestId('job-log')).toHaveCount(0)
  expect(meReads(mock)).toBe(beforeRevoke + 1)
  // The revocation switched the workspace on its own; nothing the person
  // did not open may appear, least of all the account panel over the banner.
  await expect(accountToggle(page)).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('group', { name: 'Account' })).toBeHidden()

  mock.streamEndState = null
  mock.streamRevokesWorkspace = null
  mock.streamCalls = []
  await page.getByRole('button', { name: 'Dismiss' }).click()
  const beforeTerminal = meReads(mock)
  await navigateInApp(page, '/jobs/j-live')
  await expect(page.getByTestId('job-log')).toBeVisible()
  await page.clock.runFor(5_000)
  await expect(page.getByText('Job finished')).toBeVisible()
  await expect(page.getByTestId('job-log')).toContainText('worktree ready at feat/issue-42')
  expect(meReads(mock)).toBe(beforeTerminal)
  await expect(page.getByText(/Access to the selected workspace was removed/)).toHaveCount(0)

  await page.reload()
  await expect(page.getByLabel('Workspace')).toHaveValue(WS)
  await selectShared(page, mock)
  mock.streamCalls = []
  mock.holdStream = true
  await navigateInApp(page, '/jobs/j-live')
  await expect(page.getByTestId('job-log')).toBeVisible()
  const streamPath = `GET /api/v1/workspaces/${SHARED_WS}/jobs/j-live/events/stream`
  const eventsPath = `GET /api/v1/workspaces/${SHARED_WS}/jobs/j-live/events`
  const jobPath = `GET /api/v1/workspaces/${SHARED_WS}/jobs/j-live`
  mock.failures[streamPath] = { status: 500, detail: 'stream dropped' }
  mock.failures[eventsPath] = { status: 404, detail: 'not found' }
  mock.failures[jobPath] = { status: 404, detail: 'not found' }
  const beforeFallback = meReads(mock)
  await page.clock.runFor(4_500)
  await expect(page.getByText(/Not found/)).toBeVisible()
  await expect(page.getByTestId('job-log')).toHaveCount(0)
  await expect(page.getByLabel('Workspace')).toHaveValue(SHARED_WS)
  await expectRoleLine(page, 'Viewer')
  expect(meReads(mock)).toBe(beforeFallback + 1)
  expect(mock.mutations()).toEqual([])
})

test('disposed stream fallback 404 preserves the new workspace draft (FR-016)', async ({ page }) => {
  await page.clock.install()
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  await page.goto('/')
  await selectWorkspace(page, SHARED_WS)

  const eventsPath = `/api/v1/workspaces/${SHARED_WS}/jobs/j-live/events`
  mock.failures[`GET ${eventsPath}/stream`] = { status: 500, detail: 'stream dropped' }
  mock.failures[`GET ${eventsPath}`] = { status: 404, detail: 'not found' }
  const release = mock.hold(`GET ${eventsPath}`)
  await navigateInApp(page, '/jobs/j-live')
  await expect(page.getByText('Reconnecting…', { exact: true })).toBeVisible()
  await page.clock.runFor(4_500)
  await expect.poll(() => mock.requests.some((request) => request.url.pathname === eventsPath)).toBe(true)

  await selectWorkspace(page, WS)
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByTestId('job-log')).toHaveCount(0)
  await navigateInApp(page, '/projects/p-alpha/authoring/as-open')
  const composer = page.getByLabel('Message', { exact: true })
  await composer.fill('Keep this unsent draft in my own workspace')
  const beforeFallback = meReads(mock)
  const streamReads = () => mock.requests.filter((request) => request.url.pathname === `${eventsPath}/stream`).length
  const beforeStreams = streamReads()

  const response = page.waitForResponse((response) => new URL(response.url()).pathname === eventsPath)
  release()
  const fallback = await response
  expect(fallback.status()).toBe(404)
  await fallback.finished()
  await page.clock.runFor(1_000)

  await expect(composer).toHaveValue('Keep this unsent draft in my own workspace')
  await expect(page.getByLabel('Workspace')).toHaveValue(WS)
  await expectRoleLine(page, 'Owner')
  expect(meReads(mock)).toBe(beforeFallback)
  expect(streamReads()).toBe(beforeStreams)
  expect(mock.mutations()).toEqual([])
})

test('stale_response_switch_signout_and_no_workspaces', async ({ page }) => {
  await page.clock.install()
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  await page.goto('/')
  await expect(page.getByLabel('Workspace')).toHaveValue(WS)

  let release = mock.hold('GET /api/v1/me')
  await page.clock.runFor(15_000)
  await selectWorkspace(page, SHARED_WS)
  release()
  await expect(page.getByLabel('Workspace')).toHaveValue(SHARED_WS)
  await expectRoleLine(page, 'Viewer')

  const beforeDeleteRefresh = meReads(mock)
  release = mock.hold('GET /api/v1/me')
  await page.clock.runFor(15_000)
  await expect.poll(() => meReads(mock)).toBe(beforeDeleteRefresh + 1)
  const deleted = await page.evaluate(
    async ({ api, csrf }) =>
      (
        await fetch(`${api}/api/v1/me`, {
          method: 'DELETE',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
          body: JSON.stringify({ confirm_login: 'maria' }),
        })
      ).status,
    { api: API, csrf: CSRF },
  )
  expect(deleted).toBe(204)
  expect(
    mock.requests.some(
      (request) =>
        request.method === 'DELETE' &&
        request.url.pathname === '/api/v1/me' &&
        (request.body as { confirm_login?: string }).confirm_login === 'maria',
    ),
  ).toBe(true)
  await navigateInApp(page, '/projects')
  await expect(page).toHaveURL(/\/signin(?:\?|$)/)
  release()
  await page.clock.runFor(0)
  await expect(page.getByLabel('Workspace')).toHaveCount(0)
  await expect(page.locator('.workspace-content')).toHaveCount(0)

  mock.signedIn = true
  await page.goto('/')
  await expect(page.getByLabel('Workspace')).toHaveValue(WS)
  const beforeSignOutRefresh = meReads(mock)
  const membershipRelease = mock.hold('GET /api/v1/me')
  await page.clock.runFor(15_000)
  await expect.poll(() => meReads(mock)).toBe(beforeSignOutRefresh + 1)
  const logoutRelease = mock.hold('POST /api/v1/session/logout')
  await signOut(page)
  await expect.poll(() =>
    mock.requests.some(
      (request) => request.method === 'POST' && request.url.pathname === '/api/v1/session/logout',
    ),
  ).toBe(true)
  const readsDuringLogout = meReads(mock)
  await returnFocus(page)
  await page.clock.runFor(15_000)
  expect(meReads(mock)).toBe(readsDuringLogout)
  logoutRelease()
  await expect(page).toHaveURL(/\/signin(?:\?.*)?$/)
  membershipRelease()
  await page.clock.runFor(0)
  await expect(page).toHaveURL(/\/signin(?:\?.*)?$/)
  await expect(page.getByLabel('Workspace')).toHaveCount(0)
  await expect(page.locator('.workspace-content')).toHaveCount(0)

  mock.signedIn = true
  mock.workspaces = []
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Workspace access unavailable' })).toBeVisible()
  await expect(page.getByText('Your account has no accessible workspace.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
  await expectSignOutAvailable(page)
  await expect(page.locator('.workspace-content')).toHaveCount(0)
  expect(mock.mutations().map((request) => request.url.pathname)).toEqual([
    '/api/v1/me',
    '/api/v1/session/logout',
  ])
})


test('access validation failure conceals owner chat history and composer', async ({ page }) => {
  const mock = await mockApi(page)
  await page.goto('/projects/p-alpha/authoring/as-open')
  await expect(page.getByRole('complementary', { name: 'Chat history' })).toBeVisible()
  await expect(page.getByLabel('Message', { exact: true })).toBeVisible()
  mock.failures['GET /api/v1/me'] = { status: 503, detail: 'membership store unavailable' }
  await returnFocus(page)
  await expect(page.getByRole('heading', { name: 'Workspace access unavailable' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Chat history' })).toHaveCount(0)
  await expect(page.getByLabel('Message', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'New Task' })).toHaveCount(0)
  await expectSignOutAvailable(page)
  delete mock.failures['GET /api/v1/me']
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('complementary', { name: 'Chat history' })).toBeVisible()
  expect(mock.mutations()).toEqual([])
})

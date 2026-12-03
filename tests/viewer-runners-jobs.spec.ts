import { expect, type Page, test } from '@playwright/test'

import {
  addEmptySharedRunnerJobWorkspace,
  addOwnerRunnerJobWorkspace,
  addRunnerConfiguredProjectFixtures,
  addRunnerStates,
  addSharedRunnerJobWorkspace,
  addSharedWorkspace,
  AUTH_FAILURE,
  ENROLL_TOKEN,
  mockApi,
  SHARED_WS,
  WS,
  type MockApi,
} from './support/mockApi'
import { closeAccountMenu, openAccountMenu, workspacePicker, selectWorkspace } from './support/shell'

// Read the role in the sidebar footer, opening the drawer on phones.
async function expectRoleLine(page: Page, role: string): Promise<void> {
  await workspacePicker(page)
  await expect(page.locator('#workspace-select option:checked')).toContainText(`(${role.toLowerCase()})`)
  await expect(page.getByLabel('Workspace', { exact: true })).toBeVisible()
  await closeAccountMenu(page)
}

async function selectViewer(page: Page, mock: MockApi): Promise<void> {
  if (!mock.workspaces.some((workspace) => workspace.id === SHARED_WS)) addSharedRunnerJobWorkspace(mock)
  await page.goto('/')
  await expect(page.getByLabel('Workspace')).toBeAttached()
  // Selection uses the sidebar footer and closes the phone drawer.
  await selectWorkspace(page, SHARED_WS)
  await expectRoleLine(page, 'Viewer')
}

test('viewer login health without detail has no empty remedy; owner keeps direct-host instructions', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedRunnerJobWorkspace(mock)
  mock.runners[0].execution = 'direct-host'
  ;(mock.runners[0].capabilities as { runtime_auth: unknown }).runtime_auth = { codex: { state: 'failed', detail: '' } }
  await page.goto('/runners/r-mini')
  await expect(page.getByText('codex login', { exact: true })).toBeVisible()

  await selectWorkspace(page, SHARED_WS)
  await navigateInApp(page, '/runners/r-mini')
  await expect(page.getByText('login failed', { exact: true })).toBeVisible()
  await expect(page.locator('.runner__remedy')).toHaveCount(0)
  for (const badge of await page.locator('.runner__runtimes .badge').all()) {
    expect(await badge.evaluate((element) => {
      const card = element.closest('.card')!.getBoundingClientRect()
      const bounds = element.getBoundingClientRect()
      return bounds.left >= card.left && bounds.right <= card.right
    })).toBe(true)
  }
  await expectNoRunnerManagement(page)
  expect(mock.mutations()).toEqual([])
})

test('switching workspaces disposes the owner enrollment panel', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedRunnerJobWorkspace(mock)
  await page.goto('/runners/r-mini')
  await page.getByRole('button', { name: 'Re-enroll' }).first().click()
  await page.getByRole('button', { name: 'Issue a new token' }).click()
  await expect(page.getByTestId('enrollment')).toBeVisible()
  await page.getByRole('button', { name: 'Show', exact: true }).click()
  await expect(page.getByText(ENROLL_TOKEN, { exact: true })).toBeVisible()
  const mark = mock.mutations().length

  await selectWorkspace(page, SHARED_WS)
  await navigateInApp(page, '/runners')
  await expect(page.getByRole('heading', { name: 'macmini-1' })).toBeVisible()
  await expectNoRunnerManagement(page)

  await selectWorkspace(page, WS)
  await navigateInApp(page, '/runners')
  await expect(page.getByRole('link', { name: 'New runner' })).toBeVisible()
  await expect(page.getByTestId('enrollment')).toHaveCount(0)
  await expect(page.getByText(ENROLL_TOKEN)).toHaveCount(0)
  expect(mock.mutations()).toHaveLength(mark)
})

async function navigateInApp(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => {
    history.pushState(null, '', to)
    dispatchEvent(new PopStateEvent('popstate'))
  }, path)
}

async function expectNoRunnerManagement(page: Page): Promise<void> {
  for (const name of ['New runner', 'Edit', 'Drain', 'Resume claiming', 'Re-enroll', 'Revoke', 'Restart', 'Force restart', 'Force update']) {
    await expect(page.getByRole('button', { name, exact: true }).or(page.getByRole('link', { name, exact: true }))).toHaveCount(0)
  }
  await expect(page.getByTestId('enrollment')).toHaveCount(0)
  await expect(page.getByText(ENROLL_TOKEN)).toHaveCount(0)
}

async function expectFocusAndNoOverflow(page: Page): Promise<void> {
  await page.keyboard.press('Tab')
  const focused = page.locator(':focus')
  await expect(focused).toBeVisible()
  const focusStyle = await focused.evaluate((element) => {
    const style = getComputedStyle(element)
    return `${style.outlineStyle} ${style.outlineWidth} ${style.boxShadow}`
  })
  expect(focusStyle).not.toBe('none 0px none')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test(`viewer_runner_job_action_inventory ${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const mock = await mockApi(page)
    addSharedRunnerJobWorkspace(mock)
    await selectViewer(page, mock)

    const runnersPath = `GET /api/v1/workspaces/${SHARED_WS}/runners`
    mock.failures[runnersPath] = { status: 500, detail: 'temporary runner read failure' }
    await navigateInApp(page, '/runners')
    await expect(page.getByText('temporary runner read failure')).toBeVisible()
    delete mock.failures[runnersPath]
    await page.getByRole('button', { name: 'Retry Runners' }).click()

    await expect(page.getByRole('heading', { name: 'macmini-1' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'laptop' })).toBeVisible()
    await expect(page.getByText('online', { exact: true })).toBeVisible()
    await expect(page.getByText('offline', { exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'macmini-1' }).click()
    await expect(page.getByText('login failed', { exact: true })).toBeVisible()
    await expect(page.getByText(AUTH_FAILURE, { exact: true })).toBeVisible()
    await expect(page.getByText(/autop agent auth/)).toHaveCount(0)
    await expect(page.getByText(/Sign in again on the runner/)).toHaveCount(0)
    await expectNoRunnerManagement(page)
    await expectFocusAndNoOverflow(page)

    await navigateInApp(page, '/jobs')
    await expect(page.getByRole('link', { name: 'implement' }).first()).toBeVisible()
    await expect(page.getByText('leased', { exact: true })).toBeVisible()
    await expect(page.getByText('succeeded', { exact: true })).toBeVisible()
    await expect(page.locator('main time').first()).toBeAttached()
    await expectFocusAndNoOverflow(page)

    await navigateInApp(page, '/jobs/j-live')
    await expect(page.getByRole('region', { name: 'Outcome' })).toContainText('leased')
    const status = page.getByRole('region', { name: 'Status' })
    await expect(status).toContainText('Queue wait')
    await expect(status).toContainText('Run time')
    await expect(status.locator('time').first()).toBeVisible()
    const log = page.getByTestId('job-log')
    await expect(log).toContainText('<img src=x onerror="window.__pwned=1"> <b>not bold</b>')
    await expect(log.locator('img, b')).toHaveCount(0)
    await expect(log).toContainText('tests passed (42 passed)')
    await expect(log).toContainText('provider token: [REDACTED]')
    await expect(log).not.toContainText('\u001b')
    await expect(page.getByRole('button', { name: 'Cancel' })).toHaveCount(0)

    await navigateInApp(page, '/jobs/j-review')
    await expect(page.getByRole('region', { name: 'Outcome' })).toContainText('Approved at 3f2c1ab')
    await expect(page.getByRole('region', { name: 'Attempts' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'GitHub actions by Autop' })).toContainText('label #57')
    await expect(page.getByRole('button', { name: 'Re-run' })).toHaveCount(0)
    await expectFocusAndNoOverflow(page)
    expect(mock.mutations()).toEqual([])
  })
}

test('viewer_runner_direct_routes_no_credentials', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedRunnerJobWorkspace(mock)
  await selectViewer(page, mock)

  for (const path of ['/runners/new', '/runners/r-mini/edit']) {
    const mark = mock.requests.length
    await navigateInApp(page, path)
    await expect(page).toHaveURL(new RegExp(`${path.replaceAll('/', '\\/')}$`))
    await expect(page.getByRole('heading', { name: 'Read-only workspace' })).toBeVisible()
    await expect(page.getByText('Only the workspace owner can use this management page.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Return to the workspace overview' })).toHaveAttribute('href', '/')
    await expect(page.locator('main form')).toHaveCount(0)
    await expect(page.getByTestId('enrollment')).toHaveCount(0)
    await expect(page.getByText(ENROLL_TOKEN)).toHaveCount(0)
    expect(mock.requests.slice(mark).filter((request) => request.url.pathname.includes('/workspaces/'))).toEqual([])
  }
  await openAccountMenu(page)
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await closeAccountMenu(page)
  await page.getByRole('link', { name: 'Return to the workspace overview' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()
  expect(mock.mutations()).toEqual([])
})

test('owner_regression_and_viewer_mobile_empty_states', async ({ browser }) => {
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    const viewer = await browser.newPage({ viewport })
    const shared = await mockApi(viewer)
    addEmptySharedRunnerJobWorkspace(shared)
    await selectViewer(viewer, shared)
    await navigateInApp(viewer, '/runners')
    await expect(viewer.getByRole('heading', { name: 'No runners yet' })).toBeVisible()
    await expect(viewer.getByText('No runners are connected to this shared workspace.')).toBeVisible()
    await expect(viewer.getByText(/Create a runner|one-time token/)).toHaveCount(0)
    await expectNoRunnerManagement(viewer)
    await expectFocusAndNoOverflow(viewer)
    await navigateInApp(viewer, '/jobs')
    await expect(viewer.getByRole('heading', { name: 'No jobs match' })).toBeVisible()
    await expectFocusAndNoOverflow(viewer)
    expect(shared.mutations()).toEqual([])
    await viewer.close()

    const owner = await browser.newPage({ viewport })
    const owned = await mockApi(owner)
    addOwnerRunnerJobWorkspace(owned)
    await owner.goto('/runners')
    await expect(owner.getByRole('link', { name: 'New runner' })).toBeVisible()
    await owner.getByRole('link', { name: 'macmini-1' }).click()
    await expect(owner.getByRole('link', { name: 'Edit' }).first()).toBeVisible()
    await expect(owner.getByRole('button', { name: 'Drain' }).first()).toBeVisible()
    await expect(owner.getByRole('button', { name: 'Revoke' }).first()).toBeVisible()
    await owner.getByRole('button', { name: 'Re-enroll' }).first().click()
    await expect(owner.getByRole('button', { name: 'Keep' })).toBeFocused()
    expect(owned.mutations()).toEqual([])
    await owner.getByRole('button', { name: 'Issue a new token' }).click()
    await expect(owner.getByTestId('enrollment')).toBeVisible()
    await expectFocusAndNoOverflow(owner)

    await navigateInApp(owner, '/jobs/j-review')
    await owner.getByRole('button', { name: 'Re-run' }).click()
    await expect(owner.getByRole('button', { name: 'Keep' })).toBeFocused()
    expect(owned.mutations()).toHaveLength(1)
    await owner.getByRole('button', { name: 'Start again' }).click()
    await expect(owner).toHaveURL(/\/jobs\/j-rerun$/)
    await navigateInApp(owner, '/jobs/j-queued')
    await owner.getByRole('button', { name: 'Cancel' }).click()
    await expect(owner.getByRole('button', { name: 'Keep' })).toBeFocused()
    expect(owned.mutations()).toHaveLength(2)
    await owner.getByRole('button', { name: 'Cancel job' }).click()
    await expect(owner.getByRole('region', { name: 'Outcome' })).toContainText('cancellation requested')
    expect(owned.mutations().map((request) => request.url.pathname.split('/').at(-1))).toEqual([
      'enrollment',
      'rerun',
      'cancel',
    ])
    await expectFocusAndNoOverflow(owner)
    await owner.close()
  }
})

for (const role of [null, 'unexpected']) {
  test(`runner and job management fail closed for role ${role}`, async ({ page }) => {
    const mock = await mockApi(page)
    addSharedWorkspace(mock, role)
    await page.goto('/')
    await selectWorkspace(page, SHARED_WS)
    await expectRoleLine(page, 'Unknown role')
    const mark = mock.requests.length
    for (const path of ['/runners', '/jobs/j-live', '/jobs/j-review', '/runners/new', '/runners/r-mini/edit']) {
      await navigateInApp(page, path)
      await expect(page.getByRole('heading', { name: 'Workspace access unavailable' })).toBeVisible()
      await expect(page.locator('main form')).toHaveCount(0)
      await expectNoRunnerManagement(page)
      await expect(page.getByRole('button', { name: /^(Cancel|Re-run)$/ })).toHaveCount(0)
    }
    expect(mock.requests.slice(mark).filter((request) => request.url.pathname.includes('/workspaces/'))).toEqual([])
    expect(mock.mutations()).toEqual([])
  })
}

// Main added load history and update/restart controls after US7 branched.
// Keep the current load/status visible, without requesting a non-allowlisted read.
test('viewer sees runner control outcomes without management or load-history requests', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedRunnerJobWorkspace(mock)
  addRunnerStates(mock)
  await selectViewer(page, mock)
  await navigateInApp(page, '/runners')
  await page.getByRole('link', { name: 'mini-waiting' }).click()
  await expect(page.getByText('Waiting for the host helper to update to 0.5.0')).toBeVisible()
  await navigateInApp(page, '/runners/r-fail')
  await expect(page.getByText(/Update to 0.5.0 failed/)).toBeVisible()
  await navigateInApp(page, '/runners/r-mini')
  await expect(page.getByText(/CPU /).first()).toBeVisible()
  await expectNoRunnerManagement(page)
  await expect(page.getByRole('button', { name: /Cancel|Dismiss|Update/ })).toHaveCount(0)
  await expect(page.getByText(/Update on the machine|autop runner setup/)).toHaveCount(0)
  expect(mock.requests.filter((request) => request.url.pathname.includes(`/workspaces/${SHARED_WS}/`) && /\/(load|control)$/.test(request.url.pathname))).toEqual([])
  expect(mock.mutations()).toEqual([])
})

test('runner_configured_projects_viewer', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedRunnerJobWorkspace(mock)
  addRunnerConfiguredProjectFixtures(mock)
  await selectViewer(page, mock)
  await navigateInApp(page, '/runners/r-mini')

  const detail = page.getByRole('region', { name: 'Runner details' })
  const row = detail.getByText('Configured projects').locator('xpath=following-sibling::dd[1]')
  await expect(row.getByRole('link', { name: 'Alpha' })).toHaveAttribute('href', '/projects/p-alpha')
  await expect(row.getByRole('link', { name: 'Beta' })).toHaveAttribute('href', '/projects/p-beta')
  await expect(row).toContainText('2 of 3 repositories ready')
  await expectNoRunnerManagement(page)
  expect(mock.requests.some((request) => request.method === 'GET'
    && request.url.pathname === `/api/v1/workspaces/${SHARED_WS}/projects`)).toBe(true)
  expect(mock.requests.some((request) => request.method === 'GET'
    && request.url.pathname === `/api/v1/workspaces/${SHARED_WS}/orgs/800/repos`)).toBe(true)
  expect(mock.mutations()).toEqual([])
})

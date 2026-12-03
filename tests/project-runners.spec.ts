import { expect, type Page, test } from '@playwright/test'

import {
  addProjectRunnerFixtures,
  CSRF,
  mockApi,
  SHARED_WS,
  type MockApi,
  WS,
} from './support/mockApi'
import { selectWorkspace } from './support/shell'

const ownerPath = `/api/v1/workspaces/${WS}/projects/p-alpha/runners`
const memberPath = `/api/v1/workspaces/${SHARED_WS}/projects/p-alpha/runners`

async function navigateInApp(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => {
    history.pushState(null, '', to)
    dispatchEvent(new PopStateEvent('popstate'))
  }, path)
}

function setRunnerLimit(mock: MockApi, projectMaxJobs: number | null, runnerMaxJobs: number) {
  const runner = mock.servingRunners['p-alpha'].find((item) => item.runner_id === 'r-studio')
  if (!runner) throw new Error('studio serving runner fixture is missing')
  Object.assign(runner, { project_max_jobs: projectMaxJobs, runner_max_jobs: runnerMaxJobs })
}

async function openRunners(
  page: Page,
  mock: MockApi,
  persona: 'owner' | 'member',
  configure?: (mock: MockApi) => void,
) {
  addProjectRunnerFixtures(mock, persona)
  configure?.(mock)
  if (persona === 'owner') {
    await page.goto('/projects/p-alpha/runners')
  } else {
    await page.goto('/')
    await selectWorkspace(page, SHARED_WS)
    await navigateInApp(page, '/projects/p-alpha/runners')
  }
  await expect(page).toHaveURL('/projects/p-alpha/runners')
  await expect(page.getByRole('region', { name: 'Runners' })).toBeVisible()
}

test('no project limit line', async ({ page }) => {
  const mock = await mockApi(page)
  await openRunners(page, mock, 'owner', (api) => setRunnerLimit(api, null, 5))
  const studio = page.getByRole('listitem').filter({ hasText: 'studio' })
  await expect(studio).toContainText('No project limit · runner cap 5')
})

test('limit and cap line', async ({ page }) => {
  const mock = await mockApi(page)
  await openRunners(page, mock, 'owner', (api) => setRunnerLimit(api, 1, 5))
  const studio = page.getByRole('listitem').filter({ hasText: 'studio' })
  await expect(studio).toContainText('Up to 1 job at a time for this project · runner cap 5')
})

test('runner cap applies notice', async ({ page }) => {
  const mock = await mockApi(page)
  await openRunners(page, mock, 'owner', (api) => setRunnerLimit(api, 8, 2))
  const studio = page.getByRole('listitem').filter({ hasText: 'studio' })
  await expect(studio).toContainText('Up to 8 jobs at a time for this project · runner cap 2 · runner cap 2 applies')
})

test('owner saves once', async ({ page }) => {
  const mock = await mockApi(page)
  await openRunners(page, mock, 'owner', (api) => setRunnerLimit(api, null, 5))
  const studio = page.getByRole('listitem').filter({ hasText: 'studio' })
  const patchPath = `${ownerPath}/r-studio`
  const release = mock.hold(`PATCH ${patchPath}`)
  await studio.getByRole('button', { name: 'Edit limit' }).click()
  await studio.getByLabel('Project job limit').fill('2')
  await studio.getByRole('button', { name: 'Save', exact: true }).evaluate((button) => {
    if (!(button instanceof HTMLButtonElement)) throw new Error('expected button')
    button.click()
    button.click()
  })
  await expect.poll(() => mock.requests.filter((request) =>
    request.method === 'PATCH' && request.url.pathname === patchPath,
  ).length).toBe(1)
  release()
  await expect(studio).toContainText('Up to 2 jobs at a time for this project · runner cap 5')
  const patches = mock.requests.filter((request) => request.method === 'PATCH' && request.url.pathname === patchPath)
  expect(patches).toHaveLength(1)
  expect(patches[0].body).toEqual({ project_max_jobs: 2 })
  expect(patches[0].headers['x-csrf-token']).toBe(CSRF)
})

test('owner removes limit', async ({ page }) => {
  const mock = await mockApi(page)
  await openRunners(page, mock, 'owner', (api) => setRunnerLimit(api, 2, 5))
  const studio = page.getByRole('listitem').filter({ hasText: 'studio' })
  await studio.getByRole('button', { name: 'Edit limit' }).click()
  await studio.getByRole('button', { name: 'Remove limit' }).click()
  await expect(studio).toContainText('No project limit · runner cap 5')
  const patches = mock.requests.filter((request) =>
    request.method === 'PATCH' && request.url.pathname === `${ownerPath}/r-studio`,
  )
  expect(patches).toHaveLength(1)
  expect(patches[0].body).toEqual({ project_max_jobs: null })
})

test('refusal keeps previous value', async ({ page }) => {
  const mock = await mockApi(page)
  const patchPath = `${ownerPath}/r-studio`
  mock.failures[`PATCH ${patchPath}`] = { status: 422, detail: 'project limit was refused' }
  await openRunners(page, mock, 'owner', (api) => setRunnerLimit(api, 1, 5))
  const studio = page.getByRole('listitem').filter({ hasText: 'studio' })
  await studio.getByRole('button', { name: 'Edit limit' }).click()
  await studio.getByLabel('Project job limit').fill('2')
  await studio.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(studio.getByRole('alert')).toContainText('project limit was refused')
  await expect(studio).toContainText('Up to 1 job at a time for this project · runner cap 5')
})

test('member sees no editor', async ({ page }) => {
  const mock = await mockApi(page)
  await openRunners(page, mock, 'member', (api) => setRunnerLimit(api, 1, 5))
  const studio = page.getByRole('listitem').filter({ hasText: 'studio' })
  await expect(studio).toContainText('Up to 1 job at a time for this project · runner cap 5')
  await expect(studio.getByRole('button', { name: 'Edit limit' })).toHaveCount(0)
})

test('older plane renders unchanged', async ({ page }) => {
  const mock = await mockApi(page)
  await openRunners(page, mock, 'owner')
  const studio = page.getByRole('listitem').filter({ hasText: 'studio' })
  await expect(studio).toContainText('owned by example-user')
  await expect(studio).toContainText('claude, codex')
  await expect(studio).not.toContainText(/project limit|runner cap/i)
  await expect(studio.getByRole('button', { name: 'Edit limit' })).toHaveCount(0)
})

test('tools after runtimes, absent field unchanged', async ({ page }) => {
  const mock = await mockApi(page)
  await openRunners(page, mock, 'owner')
  const section = page.getByRole('region', { name: 'Runners' })
  const studio = section.getByRole('listitem').filter({ hasText: 'studio' })
  const attached = section.getByRole('listitem').filter({ hasText: 'carol/macmini' })

  await expect(studio.getByText(/^claude, codex/)).toHaveText(
    'claude, codex · mobile-android, mobile-ios',
  )
  await expect(attached.getByText('claude, codex', { exact: true })).toBeVisible()
  await expect(attached).not.toContainText('mobile-android')
})

test('owner_sees_serving_runners_with_owners_and_readonly_attached', async ({ page }) => {
  const mock = await mockApi(page)
  await openRunners(page, mock, 'owner')
  const section = page.getByRole('region', { name: 'Runners' })
  const studio = section.getByRole('listitem').filter({ hasText: 'studio' })
  const attached = section.getByRole('listitem').filter({ hasText: 'carol/macmini' })
  await expect(studio).toContainText('owned by example-user')
  await expect(studio).toContainText('claude, codex')
  await expect(studio.getByText('attached', { exact: true })).toHaveCount(0)
  await expect(attached).toContainText('owned by carol')
  await expect(attached.getByText('attached', { exact: true })).toBeVisible()
  await expect(studio.getByRole('img', { name: 'example-user avatar' })).toHaveAttribute('src', '/favicon.svg')
  await expect(attached.getByRole('img', { name: 'carol avatar' })).toHaveAttribute('src', '/favicon.svg')
  await expect(section.getByRole('button', { name: 'Detach carol/macmini' })).toBeVisible()
  await expect(section.getByRole('button', { name: /Detach studio/ })).toHaveCount(0)

  await navigateInApp(page, '/runners')
  const row = page.getByRole('listitem').filter({ hasText: 'carol/macmini' })
  await expect(row).toContainText('attached · owned by carol')
  await row.getByRole('link', { name: 'carol/macmini' }).click()
  await expect(page.getByText('attached · owned by carol')).toBeVisible()
  for (const name of ['Edit', 'Drain', 'Re-enroll', 'Revoke', 'Restart']) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
    await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0)
  }
  await expect(page.getByText(/login state/i)).toHaveCount(0)
  await expect(page.getByText(/^Load$/)).toHaveCount(0)
  expect(mock.requests.filter((request) => request.url.pathname === `/api/v1/workspaces/${WS}/runners/r-carol-mini/load`)).toEqual([])
})

test('member_attaches_and_detaches_own_runner', async ({ page }) => {
  const mock = await mockApi(page)
  await openRunners(page, mock, 'member')
  const section = page.getByRole('region', { name: 'Runners' })
  await expect(section.getByRole('listitem').filter({ hasText: 'carol/macmini' })).toContainText('yours')
  const select = section.getByLabel('Attach a runner')
  await expect(select.locator('option')).toHaveText(['Select a runner', 'laptop'])
  expect(mock.requests.filter((request) =>
    request.method === 'GET' && request.url.pathname === `/api/v1/workspaces/${WS}/runners`,
  ).length).toBeGreaterThan(0)
  expect(mock.requests.filter((request) =>
    request.method === 'GET' && request.url.pathname === `/api/v1/workspaces/${SHARED_WS}/runners`,
  )).toEqual([])

  await select.selectOption(`${WS}:r-carol-laptop`)
  await section.getByRole('button', { name: 'Attach', exact: true }).evaluate((button) => {
    if (!(button instanceof HTMLButtonElement)) throw new Error('expected button')
    button.click()
    button.click()
  })
  await expect(section.getByRole('listitem').filter({ hasText: 'carol/laptop' })).toContainText('yours')
  await expect(section.getByText('All of your runners are already attached.')).toBeVisible()
  await expect(section.getByRole('link', { name: /Open your workspace's Runners/ })).toHaveCount(0)
  const posts = mock.requests.filter((request) => request.method === 'POST' && request.url.pathname === memberPath)
  expect(posts).toHaveLength(1)
  expect(posts[0].body).toEqual({ workspace_id: WS, runner_id: 'r-carol-laptop' })
  expect(posts[0].headers['x-csrf-token']).toBe(CSRF)

  await section.getByRole('button', { name: 'Detach carol/laptop' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Detach', exact: true }).click()
  await expect(section.getByText('carol/laptop')).toHaveCount(0)
  const deletes = mock.requests.filter((request) =>
    request.method === 'DELETE' && request.url.pathname === `${memberPath}/r-carol-laptop`,
  )
  expect(deletes).toHaveLength(1)
  expect(deletes[0].headers['x-csrf-token']).toBe(CSRF)
})

test('member_with_only_shadow_runners_gets_enrollment_link', async ({ page }) => {
  const mock = await mockApi(page)
  addProjectRunnerFixtures(mock, 'member')
  mock.runners = mock.runners.filter((runner) => runner.attached)
  mock.servingRunners['p-alpha'] = mock.servingRunners['p-alpha'].filter((runner) => !runner.mine)
  await page.goto('/')
  await selectWorkspace(page, SHARED_WS)
  await navigateInApp(page, '/projects/p-alpha/runners')

  const section = page.getByRole('region', { name: 'Runners' })
  await expect(section).toContainText('You have no runners to attach.')
  await expect(section.getByText('All of your runners are already attached.')).toHaveCount(0)
  await expect(section.getByLabel('Attach a runner')).toHaveCount(0)
  const ownRunners = section.getByRole('link', { name: /Open your workspace's Runners/ })
  await expect(ownRunners).toHaveAttribute('href', '/runners')
  await ownRunners.click()
  await expect(page.getByRole('heading', { level: 1, name: 'Runners' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'New runner' })).toBeVisible()
})

test('empty_states_viewer_hidden_and_errors', async ({ browser }) => {
  const memberPage = await browser.newPage()
  const memberMock = await mockApi(memberPage)
  addProjectRunnerFixtures(memberMock, 'member')
  memberMock.runners = []
  await memberPage.goto('/')
  await selectWorkspace(memberPage, SHARED_WS)
  await navigateInApp(memberPage, '/projects/p-alpha/runners')
  const emptySection = memberPage.getByRole('region', { name: 'Runners' })
  const ownRunners = emptySection.getByRole('link', { name: /Open your workspace's Runners/ })
  await expect(ownRunners).toHaveAttribute('href', '/runners')
  await ownRunners.click()
  await expect(memberPage.getByRole('heading', { level: 1, name: 'Runners' })).toBeVisible()
  await expect(memberPage.getByRole('link', { name: 'New runner' })).toBeVisible()
  await memberPage.close()

  const ownerPage = await browser.newPage()
  const ownerMock = await mockApi(ownerPage)
  addProjectRunnerFixtures(ownerMock, 'owner')
  ownerMock.servingRunners['p-alpha'] = ownerMock.servingRunners['p-alpha'].filter((runner) => !runner.attached)
  await ownerPage.goto('/projects/p-alpha/runners')
  const ownerSection = ownerPage.getByRole('region', { name: 'Runners' })
  await expect(ownerSection).toContainText('studio')
  await expect(ownerSection.getByLabel('Attach a runner')).toHaveCount(0)
  await ownerPage.close()

  const viewerPage = await browser.newPage()
  const viewerMock = await mockApi(viewerPage)
  viewerMock.workspaces[0].role = 'viewer'
  await viewerPage.goto('/projects/p-alpha/runners')
  await expect(viewerPage.getByRole('heading', { name: 'Read-only workspace' })).toBeVisible()
  await expect(viewerPage.getByRole('navigation', { name: 'Project sections' })).toHaveCount(0)
  expect(viewerMock.requests.filter((request) => request.url.pathname === ownerPath)).toEqual([])
  await viewerPage.close()

  const errorPage = await browser.newPage()
  const errorMock = await mockApi(errorPage)
  addProjectRunnerFixtures(errorMock, 'owner')
  errorMock.failures[`DELETE ${ownerPath}/r-carol-mini`] = { status: 404, detail: 'runner attachment not found' }
  await errorPage.goto('/projects/p-alpha/runners')
  const errorSection = errorPage.getByRole('region', { name: 'Runners' })
  await errorSection.getByRole('button', { name: 'Detach carol/macmini' }).click()
  await errorPage.getByRole('dialog').getByRole('button', { name: 'Detach', exact: true }).click()
  await expect(errorSection.getByRole('alert')).toContainText('Not found. It may have been deleted, or it is not part of your workspace.')
  await expect(errorSection).toContainText('studio')
  await expect(errorSection).toContainText('carol/macmini')
  await errorPage.close()

  const conflictPage = await browser.newPage()
  const conflictMock = await mockApi(conflictPage)
  addProjectRunnerFixtures(conflictMock, 'member')
  conflictMock.failures[`POST ${memberPath}`] = { status: 409, detail: 'runner is already attached elsewhere' }
  await conflictPage.goto('/')
  await selectWorkspace(conflictPage, SHARED_WS)
  await navigateInApp(conflictPage, '/projects/p-alpha/runners')
  const conflictSection = conflictPage.getByRole('region', { name: 'Runners' })
  await conflictSection.getByLabel('Attach a runner').selectOption(`${WS}:r-carol-laptop`)
  await conflictSection.getByRole('button', { name: 'Attach', exact: true }).click()
  await expect(conflictSection.getByRole('alert')).toContainText('runner is already attached elsewhere')
  await expect(conflictSection).toContainText('studio')
  await expect(conflictSection).toContainText('carol/macmini')
  await conflictPage.close()
})

test('project_runners_keyboard_and_screenshots', async ({ browser }, testInfo) => {
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport })
    const mock = await mockApi(page)
    await openRunners(page, mock, 'member')
    const section = page.getByRole('region', { name: 'Runners' })
    const select = section.getByLabel('Attach a runner')
    await select.selectOption(`${WS}:r-carol-laptop`)
    await select.focus()
    await expect(select).toBeFocused()
    await expect(select).toHaveCSS('outline-style', 'solid')
    await page.keyboard.press('Tab')
    await expect(section.getByRole('button', { name: 'Attach', exact: true })).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Shift+Tab')
    await expect(section.getByRole('button', { name: 'Detach carol/macmini' })).toBeFocused()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('button', { name: 'Keep' })).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(dialog.getByRole('button', { name: 'Detach', exact: true })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(dialog.getByRole('button', { name: 'Keep' })).toBeFocused()
    await page.keyboard.press('Escape')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (process.env.SCREENSHOTS) {
      await testInfo.attach(`project-runners-member-${viewport.width}x${viewport.height}`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: 'image/png',
      })
    }
    await page.close()

    const ownerPage = await browser.newPage({ viewport })
    const ownerMock = await mockApi(ownerPage)
    await openRunners(ownerPage, ownerMock, 'owner')
    const ownerSection = ownerPage.getByRole('region', { name: 'Runners' })
    const ownerDetach = ownerSection.getByRole('button', { name: 'Detach carol/macmini' })
    await ownerDetach.focus()
    await ownerPage.keyboard.press('Shift+Tab')
    await ownerPage.keyboard.press('Tab')
    await expect(ownerDetach).toBeFocused()
    await expect(ownerDetach).toHaveCSS('outline-style', 'solid')
    await ownerPage.keyboard.press('Enter')
    const ownerDialog = ownerPage.getByRole('dialog')
    await expect(ownerDialog.getByRole('button', { name: 'Keep' })).toBeFocused()
    await ownerPage.keyboard.press('Shift+Tab')
    await expect(ownerDialog.getByRole('button', { name: 'Detach', exact: true })).toBeFocused()
    await ownerPage.keyboard.press('Tab')
    await expect(ownerDialog.getByRole('button', { name: 'Keep' })).toBeFocused()
    await ownerPage.keyboard.press('Escape')
    expect(await ownerPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (process.env.SCREENSHOTS) {
      await testInfo.attach(`project-runners-owner-${viewport.width}x${viewport.height}`, {
        body: await ownerPage.screenshot({ fullPage: true }),
        contentType: 'image/png',
      })
    }
    await ownerPage.close()
  }
})

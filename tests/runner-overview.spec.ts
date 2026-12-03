import { expect, type Page, test } from '@playwright/test'

import {
  addLongLabels,
  addRunnerOverviewFixtures,
  addRunnerStates,
  addSharedWorkspace,
  LONG_RUNNER,
  mockApi,
  SHARED_WS,
  WS,
} from './support/mockApi'
import { closeAccountMenu, openAccountMenu, selectWorkspace } from './support/shell'

const path = (workspace: string, resource: 'projects' | 'runners') =>
  `/api/v1/workspaces/${workspace}/${resource}`

const row = (page: Page, name: string) =>
  page.getByRole('listitem').filter({ has: page.getByRole('link', { name, exact: true }) })

const attentionGroup = (page: Page, name: string) =>
  page.getByRole('region', { name, exact: true })

async function expectOfflineRunnerLinks(page: Page) {
  const attention = attentionGroup(page, 'Needs attention')
  await expect(attention.locator('h3')).toHaveText(['Open escalations', 'Offline runners'])
  const offline = attentionGroup(page, 'Offline runners')
  await expect(offline.locator('.attention__count')).toHaveText('7 offline')
  const links = offline.locator('li').getByRole('link')
  await expect(links).toHaveText(['macmini-1', 'laptop', 'offline-0', 'offline-1', 'offline-2'])
  expect(await links.evaluateAll((items) => items.map((item) => item.getAttribute('href')))).toEqual([
    '/runners/r-mini',
    '/runners/r-old',
    '/runners/r-off-0',
    '/runners/r-off-1',
    '/runners/r-off-2',
  ])
  for (let index = 0; index < 5; index++) await expect(offline.locator('li').nth(index)).toContainText('last seen')
  await expect(offline.locator('li').last()).toHaveText('and 2 more')
  await expect(offline.getByRole('link', { name: 'Runners', exact: true })).toHaveAttribute('href', '/runners')
}

test('ux052_us10_s1 offline runner names are distinct item links for owners and viewers', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  mock.runners[0].status = 'offline'
  for (let index = 0; index < 5; index++) {
    mock.runners.push({ ...mock.runners[1], id: `r-off-${index}`, name: `offline-${index}` })
  }
  await page.goto('/')
  await expectOfflineRunnerLinks(page)

  await selectWorkspace(page, SHARED_WS)
  // Account actions remain available after changing the selected workspace.
  await openAccountMenu(page)
  await expect(page.locator('#workspace-select option:checked')).toContainText('(viewer)')
  await closeAccountMenu(page)
  await expectOfflineRunnerLinks(page)
})

test('ux052_us10_s2 phone keyboard navigation focuses runner detail and the safe collection return', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockApi(page)
  await page.goto('/')

  const runner = attentionGroup(page, 'Offline runners').getByRole('link', { name: 'laptop', exact: true })
  await runner.focus()
  await expect(runner).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/runners\/r-old$/)
  await expect(page.getByRole('heading', { level: 1, name: 'laptop' })).toBeFocused()

  const back = page.locator('.back-link')
  await expect(back).toHaveAttribute('href', '/runners')
  await back.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/runners$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Runners' })).toBeFocused()
})

test('ux052_us10_s3 long runner links and independent retries survive target sizes and accessibility modes', async ({ browser }) => {
  const modes = [
    { name: 'desktop reduced motion', viewport: { width: 1280, height: 900 }, scale: 1, media: { reducedMotion: 'reduce' as const } },
    { name: 'phone forced colors', viewport: { width: 390, height: 844 }, scale: 1, media: { forcedColors: 'active' as const } },
    { name: '200% zoom', viewport: { width: 640, height: 450 }, scale: 2, media: {} },
  ]

  for (const mode of modes) {
    const context = await browser.newContext({ viewport: mode.viewport, deviceScaleFactor: mode.scale })
    const page = await context.newPage()
    await page.emulateMedia(mode.media)
    const mock = await mockApi(page)
    mock.runners[1].name = LONG_RUNNER
    mock.projects[0].status = 'paused'
    const projectsPath = `GET ${path(WS, 'projects')}`
    mock.failures[projectsPath] = { status: 503, detail: 'projects unavailable' }
    await page.goto('/')

    expect(await page.evaluate(() => devicePixelRatio), mode.name).toBe(mode.scale)
    if ('reducedMotion' in mode.media) {
      expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), mode.name).toBe(true)
    }
    if ('forcedColors' in mode.media) {
      expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches), mode.name).toBe(true)
    }

    const offline = attentionGroup(page, 'Offline runners')
    const runner = offline.getByRole('link', { name: LONG_RUNNER, exact: true })
    await expect(runner, mode.name).toHaveAttribute('href', '/runners/r-old')
    await expect(attentionGroup(page, 'Open escalations'), mode.name).toBeVisible()
    const paused = attentionGroup(page, 'Paused projects')
    await expect(paused.getByRole('button', { name: 'Try again' }), mode.name).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), mode.name).toBe(0)

    delete mock.failures[projectsPath]
    await paused.getByRole('button', { name: 'Try again' }).click()
    await expect(paused.getByRole('link', { name: 'Alpha' }), mode.name).toHaveAttribute('href', '/projects/p-alpha')
    await expect(runner, mode.name).toBeVisible()
    await context.close()
  }
})

test('runner_overview_compact_fields', async ({ page }) => {
  const mock = await mockApi(page)
  mock.runners[0].drain_requested = true
  await page.goto('/runners')
  const runner = row(page, 'macmini-1')
  await expect(runner.getByRole('link', { name: 'macmini-1' })).toHaveAttribute('href', '/runners/r-mini')
  await expect(runner).toContainText('online')
  await expect(runner).toContainText('Drain requested')
  await expect(runner).toContainText('Configured projects')
  await expect(runner).toContainText('Alpha')
  await expect(runner).not.toContainText(/Repositories|Runtimes|Concurrency|Last seen|Build|Protocol/)
  await expect(runner.getByRole('button')).toHaveCount(0)
})

test('runner_overview_configured_membership', async ({ page }) => {
  const mock = await mockApi(page)
  addRunnerOverviewFixtures(mock)
  await page.goto('/runners')

  const unrestricted = row(page, 'absent-policy')
  await expect(unrestricted.locator('.runner-projects__names li')).toHaveText([
    'Alpha', 'Shared name', 'Control only', 'Paused project', 'Shared name',
  ])
  const configured = row(page, 'macmini-1')
  await expect(configured.locator('.runner-projects__names li')).toHaveText(['Alpha', 'Shared name', 'Control only'])
  await expect(row(page, 'pending-no-reports').locator('.runner-projects__names li')).toHaveText(['Alpha', 'Control only'])
})

test('runner_overview_policy_edges', async ({ page }) => {
  const mock = await mockApi(page)
  addRunnerOverviewFixtures(mock)
  await page.goto('/runners')
  await expect(row(page, 'absent-policy')).toContainText('Paused project')
  await expect(row(page, 'laptop')).toContainText('No configured projects')
  await expect(row(page, 'unmatched')).toContainText('No configured projects')
})

test('runner_overview_project_read_states', async ({ page }) => {
  const mock = await mockApi(page)
  const projectKey = `GET ${path(WS, 'projects')}`
  const release = mock.hold(projectKey)
  await page.goto('/runners')
  const runner = row(page, 'macmini-1')
  await expect(runner).toContainText('Loading projects…')
  await expect(runner.getByRole('link', { name: 'macmini-1' })).toBeEnabled()
  release()
  await expect(runner).toContainText('Alpha')

  mock.failures[projectKey] = { status: 503, detail: 'projects unavailable' }
  await page.reload()
  await expect(runner).toContainText('Projects unavailable.')
  await expect(runner).not.toContainText('Alpha')
  await expect(runner.getByRole('link', { name: 'macmini-1' })).toHaveAttribute('href', '/runners/r-mini')
  delete mock.failures[projectKey]
  await runner.getByRole('button', { name: 'Try again' }).click()
  await expect(runner).toContainText('Alpha')
})

test('runner_overview_runner_states', async ({ page }) => {
  const mock = await mockApi(page)
  const runnerKey = `GET ${path(WS, 'runners')}`
  const release = mock.hold(runnerKey)
  await page.goto('/runners')
  await expect(page.getByText('Loading Runners…')).toBeVisible()
  release()
  await expect(page.getByRole('link', { name: 'New runner' })).toBeVisible()

  addRunnerStates(mock)
  await page.reload()
  for (const state of ['pending', 'offline', 'draining']) await expect(page.getByText(state, { exact: true }).first()).toBeVisible()
  await expect(page.getByText('1 revoked runner')).toBeVisible()
  await page.getByText('1 revoked runner').click()
  await expect(page.getByRole('link', { name: 'retired-box' })).toHaveAttribute('href', '/runners/r-gone')

  mock.runners = []
  await page.reload()
  await expect(page.getByRole('heading', { name: 'No runners yet' })).toBeVisible()
  mock.failures[runnerKey] = { status: 503, detail: 'runner list unavailable' }
  await page.reload()
  await expect(page.getByRole('button', { name: 'Retry Runners' })).toBeVisible()
  delete mock.failures[runnerKey]
})

test('runner_overview_refresh_identity', async ({ page }) => {
  await page.clock.install()
  const mock = await mockApi(page)
  addSharedWorkspace(mock, 'owner')
  mock.projects.push({
    ...mock.projects[0],
    id: 'p-beta',
    name: 'Beta',
    slug: 'beta',
    repo_ids: [8101],
    control_repo_id: 8102,
  })
  await page.goto('/runners')
  const runner = row(page, 'macmini-1')
  await expect(runner).toContainText('Alpha')
  await expect(runner).toContainText('Beta')

  await runner.getByRole('link', { name: 'macmini-1' }).click()
  await page.getByRole('region', { name: 'Runner details' }).getByRole('link', { name: 'Edit' }).click()
  await page.getByRole('checkbox', { name: 'Alpha', exact: true }).check()
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page).toHaveURL(/\/runners\/r-mini$/)
  await page.locator('.back-link').click()
  await expect(row(page, 'macmini-1')).toContainText('Alpha')
  await expect(row(page, 'macmini-1')).not.toContainText('Beta')
  mock.runners[0].policy = { repo_ids: null, runtimes: null }

  mock.projects[0].name = 'Alpha refreshed'
  await page.clock.runFor(15_000)
  await expect(runner).toContainText('Alpha refreshed')

  const projectKey = `GET ${path(WS, 'projects')}`
  mock.failures[projectKey] = { status: 503, detail: 'refresh failed' }
  await page.clock.runFor(15_000)
  await expect(runner).toContainText('Projects unavailable.')
  await expect(runner).not.toContainText('Alpha refreshed')
  delete mock.failures[projectKey]
  await runner.getByRole('button', { name: 'Try again' }).click()
  await expect(runner).toContainText('Alpha refreshed')

  const releaseOld = mock.hold(projectKey)
  await page.reload()
  await expect(runner).toContainText('Loading projects…')
  mock.projects[0].name = 'Current workspace project'
  await selectWorkspace(page, SHARED_WS)
  // Workspace selection returns to Overview; reopen the list in that workspace.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Runners' }).click()
  await expect(row(page, 'macmini-1')).toContainText('Current workspace project')
  mock.projects[0].name = 'Delayed old workspace project'
  const delayedOldResponse = page.waitForResponse((response) =>
    response.request().method() === 'GET' && new URL(response.url()).pathname === path(WS, 'projects'))
  releaseOld()
  const response = await delayedOldResponse
  await response.finished()
  await page.clock.runFor(32)
  await expect(row(page, 'macmini-1')).not.toContainText('Delayed old workspace project')
})

test('runner_overview_keyboard_layout', async ({ page }) => {
  const mock = await mockApi(page)
  addRunnerStates(mock)
  addLongLabels(mock)
  mock.projects[0].name = `Project ${'very-long-name-'.repeat(12)}`
  for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size)
    await page.goto('/runners')
    const link = page.getByRole('link', { name: new RegExp('^buildfarm-') }).first()
    await link.focus()
    await expect(link).toBeFocused()
    expect(await link.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/runners\/r-drain$/)
    await page.goBack()
    await expect(page.getByRole('heading', { name: 'Runners' })).toBeVisible()
  }
  expect(LONG_RUNNER.length).toBeGreaterThan(63)
})

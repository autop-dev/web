import { expect, test } from '@playwright/test'

import {
  addRunnerConfiguredProjectFixtures,
  addRunnerStates,
  addSharedWorkspace,
  CSRF,
  ENROLL_TOKEN,
  LONG_RUNNER,
  LONG_WORD,
  mockApi,
  SHARED_WS,
  WS,
} from './support/mockApi'
import { selectWorkspace } from './support/shell'

const runnerPath = (id: string, suffix = '') => `/api/v1/workspaces/${WS}/runners/${id}${suffix}`

const TOOL_VERSION_LABELS: Record<string, string> = {
  macos: 'macOS',
  arch: 'Architecture',
  xcode: 'Xcode',
  ios_runtimes: 'iOS simulator runtimes',
  cocoapods: 'CocoaPods',
  flutter: 'Flutter (default)',
  flutter_installed: 'Flutter versions installed',
  dart: 'Dart',
  java: 'Java',
  android_cmdline_tools: 'Android command-line tools',
  android_platform_tools: 'Android platform-tools',
  android_emulator: 'Android emulator',
  android_platforms: 'Android platforms (API)',
  android_build_tools: 'Android build-tools',
  android_system_images: 'Android system images',
  android_home: 'Android SDK path',
  java_home: 'Java home',
  vendor_bundle: 'vendor_bundle',
}

test('mobile toolchain shows capabilities, every check and every version', async ({ page }) => {
  const mock = await mockApi(page)
  const caps = mock.runners[0].capabilities as {
    tools: string[]
    tool_checks: Record<string, string>
    tool_versions: Record<string, string>
  }
  await page.goto('/runners/r-mini')

  const toolchain = page.getByRole('region', { name: 'Mobile toolchain' })
  await expect(toolchain).toContainText(`Capabilities: ${caps.tools.join(', ')}`)
  for (const [name, state] of Object.entries(caps.tool_checks)) {
    const check = toolchain.locator('.runner-toolchain__checks li').filter({
      has: page.getByText(name, { exact: true }),
    })
    await expect(check).toContainText(name)
    await expect(check.getByText(state, { exact: true })).toBeVisible()
  }
  expect(Object.keys(TOOL_VERSION_LABELS)).toEqual(Object.keys(caps.tool_versions))
  for (const [name, value] of Object.entries(caps.tool_versions)) {
    const row = toolchain.getByRole('rowheader', { name: TOOL_VERSION_LABELS[name], exact: true }).locator('xpath=..')
    await expect(row.getByRole('listitem')).toHaveText(value.split(',').map((part) => part.trim()))
  }
})

test('unknown inherited version key renders under its raw name', async ({ page }) => {
  const mock = await mockApi(page)
  const versions = (mock.runners[0].capabilities as { tool_versions: Record<string, string> }).tool_versions
  Object.defineProperty(versions, '__proto__', {
    value: 'reported prototype version',
    enumerable: true,
  })
  await page.goto('/runners/r-mini')

  const row = page.getByRole('region', { name: 'Mobile toolchain' })
    .getByRole('rowheader', { name: '__proto__', exact: true })
    .locator('xpath=..')
  await expect(row.getByRole('listitem')).toHaveText(['reported prototype version'])
})

test('none reported keeps checks and versions', async ({ page }) => {
  const mock = await mockApi(page)
  const caps = mock.runners[0].capabilities as Record<string, unknown>
  caps.tools = []
  await page.goto('/runners/r-mini')

  const toolchain = page.getByRole('region', { name: 'Mobile toolchain' })
  await expect(toolchain.getByText('Capabilities:').locator('..')).toContainText('none reported')
  await expect(toolchain.getByRole('heading', { name: 'Checks' })).toBeVisible()
  await expect(toolchain.locator('.runner-toolchain__checks li')).toHaveCount(Object.keys(caps.tool_checks as object).length)
  await expect(toolchain.getByRole('heading', { name: 'Versions' })).toBeVisible()
  await expect(toolchain.getByRole('row')).toHaveCount(Object.keys(caps.tool_versions as object).length)
})

test('no section without the field', async ({ page }) => {
  const mock = await mockApi(page)
  delete (mock.runners[0].capabilities as Record<string, unknown>).tools
  await page.goto('/runners/r-mini')

  await expect(page.getByRole('region', { name: 'Mobile toolchain' })).toHaveCount(0)
  await expect(page.getByText('Reported runtimes')).toBeVisible()
  await expect(page.getByText('Repository policy')).toBeVisible()
})

test('re-enroll preselects mobile for a runner with a mobile tool', async ({ page }) => {
  await mockApi(page)
  await page.goto('/runners/r-mini')
  const detail = page.getByRole('region', { name: 'Runner details' })
  await detail.getByRole('button', { name: 'Re-enroll' }).click()
  await page.getByRole('button', { name: 'Issue a new token' }).click()

  await expect(page.getByTestId('enrollment').getByRole('radio', { name: 'Mobile (macOS)' })).toBeChecked()
})

test('re-enroll defaults to standard for a runner without a mobile tool', async ({ page }) => {
  const mock = await mockApi(page)
  const capabilities = mock.runners[0].capabilities as Record<string, unknown>
  capabilities.tools = ['build-cache']
  await page.goto('/runners/r-mini')
  const detail = page.getByRole('region', { name: 'Runner details' })
  await detail.getByRole('button', { name: 'Re-enroll' }).click()
  await page.getByRole('button', { name: 'Issue a new token' }).click()

  await expect(page.getByTestId('enrollment').getByRole('radio', { name: 'Standard' })).toBeChecked()
})

test('versions table wraps at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockApi(page)
  await page.goto('/runners/r-mini')

  await expect(page.getByRole('region', { name: 'Mobile toolchain' }).getByRole('table')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
})

test('ux052_us26_s1 collection and item templates preserve runner facts and role boundaries', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock, 'viewer')
  mock.runners[1].status = 'revoked'

  await page.goto('/runners')
  await expect(page.getByRole('heading', { level: 1, name: 'Runners' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'New runner' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'macmini-1', exact: true })).toHaveAttribute('href', '/runners/r-mini')
  await expect(page.getByText('Configured projects').first()).toBeVisible()
  await expect(page.getByText('Alpha').first()).toBeVisible()
  await page.getByText('1 revoked runner').click()
  await expect(page.getByRole('link', { name: 'laptop', exact: true })).toBeVisible()

  await page.getByRole('link', { name: 'macmini-1', exact: true }).click()
  const detail = page.getByRole('region', { name: 'Runner details' })
  await expect(page.getByRole('heading', { level: 1, name: 'macmini-1' })).toBeVisible()
  await expect(detail.getByRole('heading', { name: 'Health and policy' })).toBeVisible()
  await expect(detail.getByText('Configured projects')).toBeVisible()
  await expect(detail.getByText('Repository policy')).toBeVisible()
  await expect(detail.getByRole('link', { name: 'Edit' })).toBeVisible()

  await selectWorkspace(page, SHARED_WS)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Runners' }).click()
  await expect(page.getByRole('link', { name: 'New runner' })).toHaveCount(0)
  await page.getByText('1 revoked runner').click()
  await expect(page.getByRole('link', { name: 'laptop', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'macmini-1', exact: true }).click()
  await expect(detail.getByText('online', { exact: true })).toBeVisible()
  await expect(detail.getByText('Policy concurrency')).toBeVisible()
  await expect(detail.getByRole('link', { name: 'Edit' })).toHaveCount(0)
  await expect(detail.getByRole('button')).toHaveCount(0)
})

test('runner_detail_direct_reload', async ({ page }) => {
  const mock = await mockApi(page)
  const mini = mock.runners[0]
  await page.goto('/runners')
  await expect(page.getByRole('link', { name: 'macmini-1', exact: true })).toHaveAttribute('href', '/runners/r-mini')
  await page.getByRole('link', { name: 'macmini-1', exact: true }).click()
  await expect(page).toHaveURL(/\/runners\/r-mini$/)

  const detail = page.getByRole('region', { name: 'Runner details' })
  await expect(page.getByRole('heading', { level: 1, name: 'macmini-1' })).toBeVisible()
  await expect(detail).toContainText('online')
  for (const text of ['claude', 'codex', 'Alpha']) await expect(detail).toContainText(text)
  await expect(detail.getByText('Reported concurrency')).toBeVisible()
  await expect(detail.getByText('Policy concurrency')).toBeVisible()
  await expect(detail).toContainText('any project repository')
  await expect(detail).toContainText('autop-runner/0.4.0')
  await expect(detail).toContainText('Protocol')
  await expect(detail).toContainText('20')
  await expect(detail).toContainText('darwin/arm64')
  await expect(detail.getByText('Last seen', { exact: true }).locator('xpath=following-sibling::dd[1]').locator('time'))
    .toHaveAttribute('datetime', String(mini.last_seen_at))

  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'macmini-1' })).toBeVisible()
  expect(mock.requests.filter((r) => r.method === 'GET' && r.url.pathname === runnerPath('r-mini')).length).toBeGreaterThanOrEqual(2)

  Object.assign(mock.runners[1], {
    enrollment_pending: true,
    capabilities: { repos: [], runtimes: [], max_concurrent_jobs: null },
    policy: { repo_ids: [], runtimes: null },
    build_tag: null,
    protocol: null,
    os: null,
    arch: null,
  })
  await page.goto('/runners/r-old')
  await expect(detail).toContainText('An enrollment token is outstanding')
  await expect(detail).toContainText('none reported')
  await expect(detail).toContainText('none ready')
  await expect(detail).toContainText('not reported')
  await expect(detail.getByText('Policy concurrency').locator('xpath=following-sibling::dd[1]')).toHaveText('1')
  await expect(detail).toContainText('any runtime')
  await expect(detail.getByText('Repository policy').locator('xpath=following-sibling::dd[1]')).toHaveText('no project repositories')
})

test('runner_detail_revoked_readonly', async ({ page }) => {
  const mock = await mockApi(page)
  mock.runners[1].status = 'revoked'
  mock.runners[1].drain_requested = true
  mock.runners[1].enrollment_pending = true
  await page.goto('/runners')
  await page.getByText('1 revoked runner').click()
  const revokedLink = page.getByRole('link', { name: 'laptop', exact: true })
  await expect(revokedLink).toHaveAttribute('href', '/runners/r-old')
  await revokedLink.click()

  const detail = page.getByRole('region', { name: 'Runner details' })
  await expect(page.getByRole('heading', { level: 1, name: 'laptop' })).toBeVisible()
  await expect(detail).toContainText('revoked')
  await expect(detail.getByRole('link', { name: 'Alpha' })).toBeVisible()
  await expect(detail).toContainText('Drain requested: claiming no new jobs.')
  await expect(detail).not.toContainText('An enrollment token is outstanding')
  await expect(detail.getByRole('link', { name: 'Edit' })).toHaveCount(0)
  await expect(detail.getByRole('button')).toHaveCount(0)
  await expect(page.locator('.back-link')).toHaveAttribute('href', '/runners')

  // Retained maintenance records remain readable after revocation, but must
  // not expose cancellation or dismissal mutations outside the action bar.
  addRunnerStates(mock)
  for (const id of ['r-wait', 'r-fail']) {
    const runner = mock.runners.find((candidate) => candidate.id === id)!
    runner.status = 'revoked'
    await page.goto(`/runners/${id}`)
    await expect(detail).toContainText(id === 'r-wait'
      ? 'Waiting for the host helper to update'
      : 'Update to 0.5.0 failed')
    await expect(detail.getByRole('button')).toHaveCount(0)
    await expect(detail.getByRole('link', { name: 'Edit' })).toHaveCount(0)
  }
  expect(mock.mutations()).toHaveLength(0)
})

test('ux052_us26_s2 item recovery conceals runner detail on initial, polling, and missing failures', async ({ page }) => {
  await page.clock.install()
  const key = `GET ${runnerPath('r-mini')}`
  const mock = await mockApi(page, { failures: { [key]: { status: 503, detail: 'Runner read unavailable' } } })
  addSharedWorkspace(mock, 'owner')
  await page.goto('/runners/r-mini')
  await expect(page.getByRole('heading', { level: 1, name: 'Runner unavailable' })).toBeVisible()
  await expect(page.getByText('Autop is temporarily unavailable. Try again in a minute.')).toBeVisible()
  await expect(page.locator('.back-link')).toHaveAttribute('href', '/runners')
  delete mock.failures[key]
  await page.getByRole('button', { name: 'Retry Runner' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'macmini-1' })).toBeVisible()

  mock.failures[key] = { status: 503, detail: 'Runner poll unavailable' }
  await page.clock.runFor(15_000)
  await expect(page.getByRole('heading', { level: 1, name: 'Runner unavailable' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry Runner' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Runner details' })).toHaveCount(0)
  for (const stale of ['Configured projects', 'Repository policy', 'An enrollment token is outstanding']) {
    await expect(page.getByText(stale, { exact: false })).toHaveCount(0)
  }
  delete mock.failures[key]
  await page.getByRole('button', { name: 'Retry Runner' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'macmini-1' })).toBeVisible()

  const sharedPath = `/api/v1/workspaces/${SHARED_WS}/runners/r-mini`
  const releaseShared = mock.hold(`GET ${sharedPath}`)
  await selectWorkspace(page, SHARED_WS)
  await page.evaluate(() => {
    history.pushState(null, '', '/runners/r-mini')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page.getByText('Loading Runner…')).toBeVisible()
  await expect(page.getByText('macmini-1')).toHaveCount(0)
  releaseShared()
  await expect(page.getByRole('heading', { level: 1, name: 'macmini-1' })).toBeVisible()
  await selectWorkspace(page, WS)
  await page.evaluate(() => {
    history.pushState(null, '', '/runners/r-mini')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page.getByRole('heading', { level: 1, name: 'macmini-1' })).toBeVisible()

  for (const id of ['missing', 'foreign-workspace-runner']) {
    await page.goto(`/runners/${id}`)
    await expect(page.getByRole('heading', { level: 1, name: 'Runner unavailable' })).toBeVisible()
    await expect(page.getByText('This item may have been removed, or it is not available in this workspace.')).toBeVisible()
    await expect(page.locator('.back-link')).toHaveAttribute('href', '/runners')
    await expect(page.getByText('macmini-1')).toHaveCount(0)
    const requestsBeforeRetry = mock.requests.filter(
      (request) => request.method === 'GET' && request.url.pathname === runnerPath(id),
    ).length
    await page.getByRole('button', { name: 'Retry Runner' }).click()
    await expect.poll(() => mock.requests.filter(
      (request) => request.method === 'GET' && request.url.pathname === runnerPath(id),
    ).length).toBe(requestsBeforeRetry + 1)
    await expect(page.getByRole('heading', { level: 1, name: 'Runner unavailable' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Runner details' })).toHaveCount(0)
    for (const stale of ['Configured projects', 'Repository policy', 'An enrollment token is outstanding']) {
      await expect(page.getByText(stale, { exact: false })).toHaveCount(0)
    }
  }

  const release = mock.hold(`GET ${runnerPath('r-mini')}`)
  await page.goto('/runners/r-mini')
  await expect(page.getByText('Loading Runner…')).toBeVisible()
  await expect(page.locator('.back-link')).toHaveAttribute('href', '/runners')
  await page.evaluate(() => {
    history.pushState(null, '', '/runners/r-old')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page.getByRole('heading', { level: 1, name: 'laptop' })).toBeVisible()
  release()
  await expect(page.getByRole('heading', { level: 1, name: 'laptop' })).toBeVisible()
  await expect(page.getByText('macmini-1')).toHaveCount(0)
})

test('ux052_us26_s3 keyboard and pending controls retain gates, impact copy, and one request', async ({ page, browser }) => {
  const controlKey = `POST ${runnerPath('r-mini', '/control')}`
  const mock = await mockApi(page)
  addRunnerStates(mock)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' })
  await page.goto('/runners/r-mini')
  const detail = page.getByRole('region', { name: 'Runner details' })

  const restart = detail.getByRole('button', { name: 'Restart', exact: true })
  await restart.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Keep' })).toBeFocused()
  await expect(page.getByText('Finish current jobs, then restart macmini-1.')).toBeVisible()
  await page.getByRole('button', { name: 'Keep' }).press('Enter')
  expect(mock.mutations().filter((request) => request.url.pathname.endsWith('/control'))).toHaveLength(0)

  const emergency = detail.getByText('Emergency', { exact: true })
  await emergency.focus()
  await emergency.press('Enter')
  await expect(detail.locator('details.runner__emergency')).toHaveAttribute('open', '')
  const force = detail.getByRole('button', { name: 'Force update' })
  await expect(force).toBeVisible()
  await force.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Stop current jobs and update macmini-1 immediately.')).toBeVisible()
  const confirm = page.getByRole('button', { name: 'Stop macmini-1 now and update — running jobs are lost' })
  const release = mock.hold(controlKey)
  await confirm.press('Enter')
  const pendingUpdate = page.getByRole('button', { name: 'Requesting forced update for macmini-1…' })
  await expect(pendingUpdate).toBeDisabled()
  await expect.poll(() => mock.requests.filter((request) => request.method === 'POST' && request.url.pathname.endsWith('/control')).length).toBe(1)
  await pendingUpdate.press('Enter')
  expect(mock.requests.filter((request) => request.method === 'POST' && request.url.pathname.endsWith('/control'))).toHaveLength(1)
  release()
  await expect(detail.getByText('upgrading', { exact: true })).toBeVisible()

  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  const zoomContext = await browser.newContext({ viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 })
  const zoomPage = await zoomContext.newPage()
  await mockApi(zoomPage)
  await zoomPage.goto('/runners/r-mini')
  expect(await zoomPage.evaluate(() => devicePixelRatio)).toBe(2)
  expect(await zoomPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await zoomContext.close()

  await page.goto('/runners/r-old')
  await expect(page.getByRole('region', { name: 'Runner details' }).getByRole('button', { name: 'Restart', exact: true })).toHaveCount(0)
  await expect(page.getByText('Emergency', { exact: true })).toHaveCount(0)
})

test('runner_detail_actions_edit_enrollment', async ({ page }) => {
  const drainKey = `POST ${runnerPath('r-mini', '/drain')}`
  const mock = await mockApi(page, { failures: { [drainKey]: { status: 422, detail: 'Drain refused' } } })
  await page.goto('/runners/r-mini')
  const detail = page.getByRole('region', { name: 'Runner details' })

  await detail.getByRole('button', { name: 'Drain', exact: true }).click()
  await expect(page.getByText('Drain refused')).toBeVisible()
  await expect(detail.getByText('online', { exact: true })).toBeVisible()
  delete mock.failures[drainKey]

  const release = mock.hold(drainKey)
  await detail.getByRole('button', { name: 'Drain', exact: true }).click()
  await expect(detail.getByRole('button', { name: 'Drain', exact: true })).toBeDisabled()
  await expect(detail.getByRole('button', { name: 'Re-enroll' })).toBeDisabled()
  await expect(detail.getByRole('button', { name: 'Revoke' })).toBeDisabled()
  release()
  await expect(detail.getByText('draining', { exact: true })).toBeVisible()
  await detail.getByRole('button', { name: 'Resume claiming' }).click()
  await expect(detail.getByText('online', { exact: true })).toBeVisible()

  await detail.getByRole('button', { name: 'Re-enroll' }).click()
  await expect(detail.getByRole('button', { name: 'Keep' })).toBeFocused()
  await detail.getByRole('button', { name: 'Keep' }).click()
  await expect(mock.mutations().filter((r) => r.url.pathname.endsWith('/enrollment'))).toHaveLength(0)
  await detail.getByRole('button', { name: 'Re-enroll' }).click()
  await detail.getByRole('button', { name: 'Issue a new token' }).click()
  const panel = page.getByTestId('enrollment')
  await expect(panel).toContainText('Enroll macmini-1')
  await panel.getByRole('button', { name: 'Show' }).click()
  await expect(panel).toContainText(ENROLL_TOKEN)
  await panel.getByRole('button', { name: /Done/ }).click()
  await expect(panel).toHaveCount(0)

  await detail.getByRole('button', { name: 'Re-enroll' }).click()
  await detail.getByRole('button', { name: 'Issue a new token' }).click()
  await expect(page.getByTestId('enrollment')).toBeVisible()
  await page.locator('.back-link').click()
  await page.getByRole('link', { name: 'macmini-1', exact: true }).click()
  await expect(page.getByTestId('enrollment')).toHaveCount(0)
  await detail.getByRole('button', { name: 'Re-enroll' }).click()
  await detail.getByRole('button', { name: 'Issue a new token' }).click()
  await page.reload()
  await expect(page.getByTestId('enrollment')).toHaveCount(0)

  await detail.getByRole('link', { name: 'Edit' }).click()
  await expect(page).toHaveURL(/\/runners\/r-mini\/edit$/)
  await expect(page.locator('.back-link')).toHaveAttribute('href', '/runners/r-mini')
  await page.locator('.back-link').click()
  await detail.getByRole('link', { name: 'Edit' }).click()
  await page.getByLabel('Name').fill('studio-renamed')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page).toHaveURL(/\/runners\/r-mini$/)
  await expect(page.getByRole('heading', { level: 1, name: 'studio-renamed' })).toBeVisible()

  await page.goto('/runners/r-old')
  await page.getByRole('region', { name: 'Runner details' }).getByRole('button', { name: 'Revoke' }).click()
  await page.getByRole('button', { name: 'Revoke laptop' }).click()
  await expect(page.getByRole('region', { name: 'Runner details' }).getByText('revoked', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Runner details' }).getByRole('button')).toHaveCount(0)

  const mutations = mock.mutations()
  expect(mutations.every((request) => request.headers['x-csrf-token'] === CSRF)).toBe(true)
  expect(mutations.filter((request) => request.url.pathname === runnerPath('r-mini') && request.method === 'PATCH')).toHaveLength(1)
  expect(mock.requests.filter((request) => request.method === 'GET' && request.url.pathname === runnerPath('r-mini')).length).toBeGreaterThan(4)
})

test('runner_detail_keyboard_layout', async ({ page }) => {
  const mock = await mockApi(page)
  mock.projects[0].name = `Project ${LONG_WORD}`
  addRunnerStates(mock)
  for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size)
    await page.goto('/runners')
    const link = page.getByRole('link', { name: LONG_RUNNER, exact: true })
    await link.focus()
    await expect(link).toBeFocused()
    expect(await link.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/runners\/r-drain$/)
    await expect(page.getByRole('heading', { level: 1, name: LONG_RUNNER })).toBeVisible()
    await expect(page.getByRole('link', { name: `Project ${LONG_WORD}`, exact: true })).toBeVisible()
    const resume = page.getByRole('button', { name: 'Resume claiming' })
    await resume.focus()
    await expect(resume).toBeFocused()
    expect(await resume.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  }
})

test('runner_configured_projects', async ({ page }) => {
  const mock = await mockApi(page)
  addRunnerConfiguredProjectFixtures(mock)

  await page.goto('/runners/r-mini')
  const detail = page.getByRole('region', { name: 'Runner details' })
  const row = detail.getByText('Configured projects').locator('xpath=following-sibling::dd[1]')
  await expect(row.getByRole('link', { name: 'Alpha' })).toHaveAttribute('href', '/projects/p-alpha')
  await expect(row.getByRole('link', { name: 'Alpha' }).locator('xpath=..')).not.toContainText('repositories ready')
  await expect(row.getByRole('link', { name: 'Beta' })).toHaveAttribute('href', '/projects/p-beta')
  await expect(row).toContainText('2 of 3 repositories ready')
  await expect(row.getByText('Unmatched')).toHaveCount(0)
  await expect(row).not.toContainText('acme/api')
  await expect(detail.getByText('Reported repositories')).toHaveCount(0)

  await page.goto('/runners/r-old')
  await expect(detail.getByText('Configured projects').locator('xpath=following-sibling::dd[1]')).toHaveText('none ready')
})

test('runner_configured_projects_source_state', async ({ page }) => {
  await page.clock.install()
  const projectsPath = `/api/v1/workspaces/${WS}/projects`
  const reposPath = `/api/v1/workspaces/${WS}/orgs/800/repos`
  const mock = await mockApi(page)
  addRunnerConfiguredProjectFixtures(mock)
  const releaseProjects = mock.hold(`GET ${projectsPath}`)

  await page.goto('/runners/r-mini')
  const detail = page.getByRole('region', { name: 'Runner details' })
  await expect(detail.getByText('Loading Configured projects…')).toBeVisible()
  for (const fact of ['Reported runtimes', 'Reported concurrency', 'Repository policy']) {
    await expect(detail.getByText(fact)).toBeVisible()
  }
  await expect(detail.getByRole('link', { name: 'Edit' })).toBeVisible()
  await expect(detail.getByRole('button', { name: 'Drain', exact: true })).toBeVisible()
  releaseProjects()
  await expect(detail.getByRole('link', { name: 'Alpha' })).toBeVisible()

  mock.failures[`GET ${reposPath}`] = { status: 503, detail: 'Repository list unavailable' }
  await page.reload()
  await expect(detail.getByRole('button', { name: 'Retry Configured projects' })).toBeVisible()
  await expect(detail.getByText('Repository policy')).toBeVisible()
  const runnerReads = mock.requests.filter((request) => request.method === 'GET' && request.url.pathname === runnerPath('r-mini')).length
  const repoReads = mock.requests.filter((request) => request.method === 'GET' && request.url.pathname === reposPath).length
  delete mock.failures[`GET ${reposPath}`]
  await detail.getByRole('button', { name: 'Retry Configured projects' }).click()
  await expect(detail.getByRole('link', { name: 'Alpha' })).toBeVisible()
  expect(mock.requests.filter((request) => request.method === 'GET' && request.url.pathname === runnerPath('r-mini'))).toHaveLength(runnerReads)
  expect(mock.requests.filter((request) => request.method === 'GET' && request.url.pathname === reposPath)).toHaveLength(repoReads + 1)

  ;(mock.runners[0].capabilities as Record<string, unknown>).repos = []
  await page.clock.runFor(15_000)
  await expect(detail.getByText('Configured projects').locator('xpath=following-sibling::dd[1]')).toHaveText('none ready')
})

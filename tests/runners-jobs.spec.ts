import { expect, type Page, test } from '@playwright/test'

import {
  addInFlightMix,
  addJobContext,
  addLongOutcomeJob,
  CONTEXT_PROJECT,
  CONTEXT_RUNNER,
  CONTEXT_TARGETS,
  ENROLL_TOKEN,
  AUTH_FAILURE,
  LONG_EXPLANATION,
  LONG_NOTE,
  LONG_WORD,
  MARKDOWN_EXPLANATION,
  MARKDOWN_NOTE,
  mockApi,
  type MockApi,
  USAGE_COUNTERS,
  WS,
} from './support/mockApi'

test.describe('runner detail operations migrated from the overview', () => {
  test('keeps reported state, load, login guidance and maintenance controls', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/runners/r-mini')
    const detail = page.getByRole('region', { name: 'Runner details' })

    await expect(detail.getByRole('link', { name: 'Alpha' })).toBeVisible()
    await expect(detail).toContainText('CPU')
    await expect(detail).toContainText('RAM')
    await expect(detail).toContainText('login failed')
    await expect(detail).toContainText(AUTH_FAILURE)
    await expect(detail).toContainText('update available: 0.5.0')

    await detail.getByRole('button', { name: 'Restart', exact: true }).click()
    await detail.getByRole('button', { name: 'Drain and restart macmini-1' }).click()
    await expect(detail).toContainText('Finishing current jobs before restarting')
    await detail.getByRole('button', { name: 'Cancel' }).click()
    await expect(detail).toContainText('Restart cancelled')
    await detail.getByRole('button', { name: 'Dismiss' }).click()
    await expect(detail).not.toContainText('Restart cancelled')

    expect(mock.mutations().map((request) => [request.method, request.url.pathname, request.body])).toEqual([
      ['POST', `/api/v1/workspaces/${WS}/runners/r-mini/control`, { action: 'restart', mode: 'safe' }],
      ['DELETE', `/api/v1/workspaces/${WS}/runners/r-mini/control`, undefined],
      ['DELETE', `/api/v1/workspaces/${WS}/runners/r-mini/control`, undefined],
    ])
  })
})

test.describe('runner enrollment completion', () => {
  test('ux052_us14_s1', async ({ page }) => {
    await mockApi(page)
    await page.goto('/runners/new')
    await page.getByLabel('Name').fill('studio-2')
    await page.getByRole('button', { name: 'Create runner' }).click()

    const done = page.getByRole('button', { name: 'Done — I have copied the token' })
    await done.focus()
    await page.keyboard.press('Enter')

    await expect(page).toHaveURL(/\/runners\/r-studio-2$/)
    await expect(page.getByRole('heading', { level: 1, name: 'studio-2' })).toBeFocused()
    await expect(page.locator('.back-link')).toHaveAttribute('href', '/runners')
    await expect(page.locator('.back-link')).toContainText('Runners')
  })

  for (const [name, id] of [
    ['blank-id', '   '],
    ['absent-id', null],
    ['dot-segment-id', '..'],
    ['malformed-utf16-id', '\uD800'],
  ] as const) {
    test(`ux052_us14_s2 (${name})`, async ({ page }) => {
      const mock = await mockApi(page)
      mock.runnerEnrollmentId = id
      await page.goto('/runners/new')
      await page.getByLabel('Name').fill(name)
      await page.getByRole('button', { name: 'Create runner' }).click()
      await page.getByRole('button', { name: 'Done — I have copied the token' }).click()
      await expect(page).toHaveURL(/\/runners$/)
      await expect(page.getByRole('heading', { level: 1, name: 'Runners' })).toBeFocused()
    })
  }

  test('ux052_us14_s3', async ({ browser }) => {
    const modes = [
      { name: 'desktop reduced motion', viewport: { width: 1280, height: 900 }, scale: 1, media: { reducedMotion: 'reduce' as const } },
      { name: 'phone forced colors', viewport: { width: 390, height: 844 }, scale: 1, media: { forcedColors: 'active' as const } },
      { name: '200% zoom', viewport: { width: 640, height: 450 }, scale: 2, media: {} },
    ]

    for (const mode of modes) {
      const context = await browser.newContext({ viewport: mode.viewport, deviceScaleFactor: mode.scale })
      await context.grantPermissions(['clipboard-read', 'clipboard-write'])
      const page = await context.newPage()
      await page.emulateMedia(mode.media)
      const mock = await mockApi(page)
      const storage = () => page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }))

      await page.goto('/runners/new')
      await page.getByLabel('Name').fill('token-boundary')
      await page.getByRole('button', { name: 'Create runner' }).click()
      const panel = page.getByTestId('enrollment')
      const token = panel.getByLabel('Enrollment token')
      await expect(token, mode.name).toHaveText('•'.repeat(24))
      expect(await storage(), mode.name).toEqual({ local: {}, session: {} })
      expect((await panel.locator('pre.code').allTextContents()).join('\n'), mode.name).not.toContain(ENROLL_TOKEN)

      await panel.getByRole('button', { name: 'Show' }).click()
      await expect(token, mode.name).toHaveText(ENROLL_TOKEN)
      await panel.getByRole('button', { name: 'Copy token' }).click()
      expect(await page.evaluate(() => navigator.clipboard.readText()), mode.name).toBe(ENROLL_TOKEN)
      expect(page.url(), mode.name).not.toContain(ENROLL_TOKEN)
      expect(JSON.stringify(mock.requests), mode.name).not.toContain(ENROLL_TOKEN)

      const done = panel.getByRole('button', { name: 'Done — I have copied the token' })
      await done.focus()
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL(/\/runners\/r-token-boundary$/)
      await expect(page.getByTestId('enrollment')).toHaveCount(0)
      await page.reload()
      await expect(page.getByTestId('enrollment')).toHaveCount(0)
      await expect(page.locator('body'), mode.name).not.toContainText(ENROLL_TOKEN)
      expect(await storage(), mode.name).toEqual({ local: {}, session: {} })
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), mode.name).toBe(0)
      await context.close()
    }
  })
})

test.describe('runner task form and enrollment adoption', () => {
  test('ux052_us27_s1', async ({ page }) => {
    const mock = await mockApi(page)
    const project = mock.projects[0]
    const projectsPath = `/api/v1/workspaces/${WS}/projects`
    const releaseProjects = mock.hold(`GET ${projectsPath}`)

    await page.goto('/runners/new')
    await expect(page.getByLabel('Name')).toBeVisible()
    await expect(page.getByLabel('Jobs at once')).toBeVisible()
    await expect(page.getByRole('group', { name: 'Allowed runtimes' })).toBeVisible()
    await expect(page.getByRole('group', { name: 'Allowed projects' })).toContainText('Loading Projects…')
    await expect(page.locator('main .btn--primary')).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Create runner' })).toBeDisabled()

    mock.projects = []
    releaseProjects()
    await expect(page.getByRole('heading', { name: 'No projects yet' })).toBeVisible()
    await page.getByLabel('Name').fill('empty-projects')
    await expect(page.getByRole('button', { name: 'Create runner' })).toBeEnabled()

    mock.projects = [project]
    mock.failures[`GET ${projectsPath}`] = { status: 500, detail: 'project catalogue unavailable' }
    await page.goto('/runners/r-old/edit')
    const projects = page.getByRole('group', { name: 'Allowed projects' })
    await expect(projects).toContainText('project catalogue unavailable')
    await expect(projects.getByRole('button', { name: 'Retry Projects' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    await expect(page.locator('main .btn--primary')).toHaveCount(1)

    delete mock.failures[`GET ${projectsPath}`]
    mock.runners[1].status = 'revoked'
    await page.goto('/runners/r-old/edit')
    await expect(page.getByText('This runner is revoked; create a new one instead.')).toBeVisible()
    await expect(page.locator('main form')).toHaveCount(0)

    mock.workspaces[0].role = 'viewer'
    await page.goto('/runners/new')
    await expect(page.getByRole('heading', { name: 'Read-only workspace' })).toBeVisible()
    await expect(page.locator('main form')).toHaveCount(0)
    expect(mock.mutations()).toEqual([])
  })

  test('ux052_us27_s2', async ({ page }) => {
    const mock = await mockApi(page)
    const createPath = `/api/v1/workspaces/${WS}/runners`
    const releaseCreate = mock.hold(`POST ${createPath}`)
    await page.goto('/runners/new')
    await page.getByLabel('Name').fill('single-flight')
    await page.getByRole('checkbox', { name: 'claude' }).check()
    const create = page.getByRole('button', { name: 'Create runner' })
    await create.evaluate((button: HTMLButtonElement) => {
      button.click()
      button.click()
    })
    await expect.poll(() => mock.mutations().filter((request) => request.url.pathname === createPath).length).toBe(1)
    await expect(page.getByRole('button', { name: 'Creating…' })).toBeDisabled()
    await expect(page.getByLabel('Name')).toBeDisabled()
    await expect(page.getByRole('checkbox', { name: 'claude' })).toBeDisabled()
    await expect(page.getByRole('checkbox', { name: 'Alpha' })).toBeDisabled()
    releaseCreate()
    await expect(page.getByTestId('enrollment')).toBeVisible()

    const savePath = `/api/v1/workspaces/${WS}/runners/r-mini`
    const releaseSave = mock.hold(`PATCH ${savePath}`)
    await page.goto('/runners/r-mini/edit')
    await page.getByLabel('Name').fill('saved-draft')
    const save = page.getByRole('button', { name: 'Save changes' })
    await save.evaluate((button: HTMLButtonElement) => {
      button.click()
      button.click()
    })
    await expect.poll(() => mock.mutations().filter((request) => request.url.pathname === savePath).length).toBe(1)
    await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled()
    await expect(page.getByLabel('Jobs at once')).toBeDisabled()
    releaseSave()
    await expect(page).toHaveURL(/\/runners\/r-mini$/)

    const refusedPath = `/api/v1/workspaces/${WS}/runners/r-old`
    mock.failures[`PATCH ${refusedPath}`] = {
      status: 422,
      detail: [
        { loc: ['body', 'name'], msg: 'name is already in use' },
        { loc: ['body', 'repo_ids'], msg: 'project access was refused' },
      ],
    }
    await page.goto('/runners/r-old/edit')
    await page.getByLabel('Name').fill('kept-after-refusal')
    await page.getByRole('checkbox', { name: 'codex' }).check()
    await page.getByRole('button', { name: 'Save changes' }).click()
    const error = page.getByRole('alert').filter({ hasText: 'name is already in use' })
    await expect(error).toContainText('project access was refused')
    await expect(page.getByLabel('Name')).toHaveValue('kept-after-refusal')
    await expect(page.getByRole('checkbox', { name: 'codex' })).toBeChecked()
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled()
    expect(mock.mutations().filter((request) => request.url.pathname === refusedPath)).toHaveLength(1)
  })

  test('ux052_us27_s3', async ({ browser }) => {
    const modes = [
      { name: 'phone forced colors and reduced motion', viewport: { width: 390, height: 844 }, scale: 1 },
      { name: '200% zoom', viewport: { width: 640, height: 450 }, scale: 2 },
    ]

    for (const mode of modes) {
      const context = await browser.newContext({ viewport: mode.viewport, deviceScaleFactor: mode.scale })
      const page = await context.newPage()
      await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: () => Promise.reject(new Error('clipboard unavailable')) },
        })
      })
      const consoleMessages: string[] = []
      page.on('console', (message) => consoleMessages.push(message.text()))
      const mock = await mockApi(page)
      const storage = () => page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }))

      await page.goto('/runners/new')
      await page.getByLabel('Name').fill('safe-enrollment')
      await page.getByRole('button', { name: 'Create runner' }).click()
      const panel = page.getByTestId('enrollment')
      const token = panel.getByLabel('Enrollment token')
      await expect(token, mode.name).toHaveText('•'.repeat(24))
      expect((await panel.locator('pre.code').allTextContents()).join('\n'), mode.name).not.toContain(ENROLL_TOKEN)
      expect(page.url(), mode.name).not.toContain(ENROLL_TOKEN)
      expect(await storage(), mode.name).toEqual({ local: {}, session: {} })

      const reveal = panel.getByRole('button', { name: 'Show' })
      await reveal.focus()
      await page.keyboard.press('Enter')
      await expect(token, mode.name).toHaveText(ENROLL_TOKEN)
      const copy = panel.getByRole('button', { name: 'Copy token' })
      await copy.focus()
      await page.keyboard.press('Enter')
      await expect(panel.getByRole('button', { name: 'Copy failed' }), mode.name).toBeVisible()
      await panel.getByRole('button', { name: 'Hide' }).click()
      await expect(token, mode.name).toHaveText('•'.repeat(24))
      expect(page.url(), mode.name).not.toContain(ENROLL_TOKEN)
      expect(JSON.stringify(mock.requests), mode.name).not.toContain(ENROLL_TOKEN)
      expect(consoleMessages.join('\n'), mode.name).not.toContain(ENROLL_TOKEN)

      const done = panel.getByRole('button', { name: 'Done — I have copied the token' })
      await done.focus()
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL(/\/runners\/r-safe-enrollment$/)
      await expect(page.getByRole('heading', { level: 1, name: 'safe-enrollment' })).toBeFocused()
      await expect(page.locator('body'), mode.name).not.toContainText(ENROLL_TOKEN)
      expect(await storage(), mode.name).toEqual({ local: {}, session: {} })
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), mode.name).toBe(0)
      await context.close()
    }
  })
})

test.describe('runner edit', () => {
  test('edits projects, runtimes and concurrency in place (D101)', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/runners/r-mini')
    await page.getByRole('region', { name: 'Runner details' }).getByRole('link', { name: 'Edit' }).click()
    await expect(page).toHaveURL(/\/runners\/r-mini\/edit$/)
    await expect(page.getByRole('heading', { name: 'Edit macmini-1' })).toBeVisible()
    // The form starts from the runner's current policy.
    await expect(page.getByLabel('Name')).toHaveValue('macmini-1')
    await expect(page.getByLabel('Jobs at once')).toHaveValue('2')
    await expect(page.getByRole('checkbox', { name: 'claude' })).toBeChecked()
    await expect(page.getByRole('checkbox', { name: 'codex' })).toBeChecked()
    await expect(page.getByText('Ready on this runner: claude, codex.')).toBeVisible()

    await page.getByRole('checkbox', { name: 'codex' }).uncheck()
    await page.getByRole('checkbox', { name: 'Alpha' }).check()
    await page.getByLabel('Jobs at once').fill('3')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page).toHaveURL(/\/runners\/r-mini$/)

    const patch = mock.mutations().find((r) => r.method === 'PATCH')
    expect(patch?.url.pathname).toBe(`/api/v1/workspaces/${WS}/runners/r-mini`)
    expect(patch?.body).toEqual({ name: 'macmini-1', repo_ids: [8001, 8002, 8003], runtimes: ['claude'], max_concurrent_jobs: 3 })
    const detail = page.getByRole('region', { name: 'Runner details' })
    await expect(detail).toContainText('claude')
    await expect(detail).toContainText('3 repositories')
  })

  test('a repository the projects dropped leaves the policy on save', async ({ page }) => {
    // The old `acme/skills` was recreated under the same name with a new id;
    // the project now lists the new one, the runner's policy still the old.
    // Its id has no checkbox, so it must not ride along and make the plane
    // refuse every save ("policy names repositories outside your projects").
    const mock = await mockApi(page)
    mock.runners[1].policy = { repo_ids: [8001, 8999], runtimes: null }
    await page.goto('/runners/r-old/edit')
    await expect(page.getByRole('checkbox', { name: /Alpha/ })).toBeChecked({ indeterminate: true })
    await page.getByRole('checkbox', { name: /Alpha/ }).check()
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page).toHaveURL(/\/runners\/r-old$/)
    const patch = mock.mutations().find((r) => r.method === 'PATCH')
    expect(patch?.body).toEqual({ name: 'laptop', repo_ids: [8001, 8002, 8003], runtimes: null, max_concurrent_jobs: 1 })

    // Unticking every offered repository means "all", stale id included.
    mock.runners[1].policy = { repo_ids: [8999], runtimes: null }
    await page.goto('/runners/r-old/edit')
    await expect(page.getByRole('checkbox', { name: 'Alpha' })).not.toBeChecked()
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page).toHaveURL(/\/runners\/r-old$/)
    const again = mock.mutations().filter((r) => r.method === 'PATCH').at(-1)
    expect(again?.body).toMatchObject({ repo_ids: null })
  })

  test('saving an existing partial project policy does not expand it', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/runners/r-old/edit')
    await expect(page.getByRole('checkbox', { name: /Alpha/ })).toBeChecked({ indeterminate: true })
    await page.getByLabel('Name').fill('renamed')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page).toHaveURL(/\/runners\/r-old$/)
    expect(mock.mutations().find((r) => r.method === 'PATCH')?.body).toMatchObject({ repo_ids: [8001] })
  })

  test('project checkboxes include control repos, deduplicate and clear to all', async ({ page }) => {
    const mock = await mockApi(page)
    mock.projects.push({ ...mock.projects[0], id: 'p-beta', name: 'Beta', repo_ids: [8002] })
    await page.goto('/runners/new')
    await page.getByLabel('Name').fill('project-runner')
    const projects = page.getByRole('group', { name: 'Allowed projects' })
    await expect(projects.getByRole('checkbox')).toHaveCount(2)
    await expect(page.getByRole('checkbox', { name: /acme\// })).toHaveCount(0)
    await projects.getByRole('checkbox', { name: 'Beta', exact: true }).check()
    await page.getByRole('button', { name: 'Create runner' }).click()
    await expect(page.getByTestId('enrollment')).toBeVisible()
    expect(mock.mutations().find((r) => r.method === 'POST')?.body).toMatchObject({ repo_ids: [8002, 8003] })

    mock.runners[0].policy = { repo_ids: [8001, 8002, 8003], runtimes: ['claude', 'codex'] }
    await page.goto('/runners/r-mini/edit')
    await expect(projects.getByRole('checkbox', { name: 'Alpha', exact: true })).toBeChecked()
    await expect(projects.getByRole('checkbox', { name: 'Beta', exact: true })).toBeChecked()
    await projects.getByRole('checkbox', { name: 'Alpha', exact: true }).uncheck()
    await expect(projects.getByRole('checkbox', { name: 'Beta', exact: true })).not.toBeChecked()
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page).toHaveURL(/\/runners\/r-mini$/)
    expect(mock.mutations().find((r) => r.method === 'PATCH')?.body).toMatchObject({ repo_ids: null })
  })

  test('project loading failure blocks saves until retry succeeds', async ({ page }) => {
    const mock = await mockApi(page, { failures: { [`GET /api/v1/workspaces/${WS}/projects`]: { status: 502, detail: 'Projects unavailable' } } })
    await page.goto('/runners/r-old/edit')
    const projects = page.getByRole('group', { name: 'Allowed projects' })
    await expect(projects.getByRole('button', { name: 'Retry Projects' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    mock.failures = {}
    await projects.getByRole('button', { name: 'Retry Projects' }).click()
    await expect(projects.getByRole('checkbox', { name: /Alpha/ })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled()
  })

  test('a revoked runner offers no form', async ({ page }) => {
    const mock = await mockApi(page)
    mock.runners[1].status = 'revoked'
    await page.goto('/runners/r-old/edit')
    await expect(page.getByText('This runner is revoked; create a new one instead.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0)
  })
})

test.describe('jobs', () => {
  test('ux052_us9_s1', async ({ page }) => {
    const mock = await mockApi(page)
    const expected = addInFlightMix(mock)
    const entryOrder = () =>
      page.locator('tbody tr:not(.job-group)').evaluateAll((rows) =>
        rows.map((row) => {
          const link = row.querySelector('th a')
          if (link) return new URL((link as HTMLAnchorElement).href).pathname
          return `sweep ${row.querySelectorAll('td')[0].textContent!.split(' ')[0]}`
        }),
      )

    await page.goto('/jobs')
    const disclosure = page.getByText('Showing up to 100 matching entries.')
    await expect(disclosure).toBeVisible()
    expect(await entryOrder()).toEqual([...expected.running, ...expected.queued, ...expected.done])
    await expect(page.getByRole('navigation', { name: /pagination/i })).toHaveCount(0)
    await expect(page.getByText(/showing \d+ (?:of|from) \d+/i)).toHaveCount(0)

    const base = { ...mock.jobs[0] }
    mock.jobs = []
    mock.sweeps = []
    await page.reload()
    await expect(disclosure).toBeVisible()
    await expect(page.getByRole('heading', { name: 'No jobs match' })).toBeVisible()

    const at = (n: number) => new Date(Date.now() - n * 60_000).toISOString()
    mock.jobs = Array.from({ length: 100 }, (_, n) => ({ ...base, id: `j-us9-${n}`, created_at: at(2 * n + 1) }))
    mock.sweeps = Array.from({ length: 100 }, (_, n) => ({
      id: `s-us9-${n}`,
      project_id: 'p-alpha',
      report: null,
      started_at: at(2 * n + 2),
      finished_at: at(2 * n + 1),
    }))
    await page.reload()
    await expect(page.locator('tbody tr:not(.job-group)')).toHaveCount(100)
    await expect(disclosure).toBeVisible()
  })

  test('ux052_us9_s2', async ({ page }) => {
    const mock = await mockApi(page)
    const projectsPath = `/api/v1/workspaces/${WS}/projects`
    const releaseProjects = mock.hold(`GET ${projectsPath}`)
    await page.goto('/jobs?project=p-alpha')

    await expect(page.getByText('Loading projects…')).toBeVisible()
    await expect(page.getByLabel('Project')).toBeDisabled()
    await expect(page.getByLabel('Project')).toHaveAttribute('aria-describedby', 'projects-source-status')
    await expect(page.getByLabel('Project')).toHaveValue('p-alpha')
    await expect(page.locator('tbody tr:not(.job-group)')).not.toHaveCount(0)
    releaseProjects()
    await expect(page.getByLabel('Project')).toBeEnabled()
    await expect(page.getByLabel('Project')).toHaveValue('p-alpha')

    mock.failures[`GET ${projectsPath}`] = { status: 500, detail: 'project catalogue refresh failed' }
    const stale = page.getByRole('alert').filter({ hasText: 'Projects could not refresh' })
    await expect(stale).toContainText('showing the last loaded choices', { timeout: 20_000 })
    await expect(page.locator('tbody tr:not(.job-group)')).not.toHaveCount(0)
    await expect(page).toHaveURL(/project=p-alpha/)
    delete mock.failures[`GET ${projectsPath}`]
    await stale.getByRole('button', { name: 'Retry projects' }).click()
    await expect(stale).toHaveCount(0)

    mock.failures[`GET ${projectsPath}`] = { status: 500, detail: 'project catalogue unavailable' }
    await page.reload()
    await expect(page.getByRole('alert').filter({ hasText: 'Projects could not load' })).toBeVisible()
    await expect(page.getByLabel('Project')).toHaveValue('p-alpha')
    await expect(page).toHaveURL(/project=p-alpha/)
    await expect(page.locator('tbody tr:not(.job-group)')).not.toHaveCount(0)
  })

  test('ux052_us9_s3', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
    await mockApi(page)
    await page.goto('/jobs?project=p-alpha&state=attention&kind=implement')

    const summary = page.locator('.jobs-filter-summary')
    await expect(summary).toContainText('Project: Alpha')
    await expect(summary).toContainText('State: Needs attention')
    await expect(summary).toContainText('Kind: implement')
    const clear = page.getByRole('button', { name: 'Clear all' })
    await clear.focus()
    await expect(clear).toBeFocused()
    await clear.press('Enter')
    await expect(page).toHaveURL(/\/jobs$/)
    await expect(summary).toHaveCount(0)
    await expect(page.getByLabel('Project')).toHaveValue('')
    await expect(page.getByLabel('State')).toHaveValue('')
    await expect(page.getByLabel('Kind')).toHaveValue('')

    const jobLink = page.getByRole('table', { name: 'Jobs' }).getByRole('link', { name: 'implement' }).first()
    await expect(jobLink).toHaveAttribute('href', /return_to=%2Fjobs$/)
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    await page.setViewportSize({ width: 640, height: 450 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  })

  test('ux052_us28_s1', async ({ page }) => {
    const mock = await mockApi(page)
    addInFlightMix(mock)
    await page.goto('/jobs?project=p-alpha')

    await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible()
    await expect(page.getByText('Showing up to 100 matching entries.')).toBeVisible()
    await expect(page.locator('.jobs-filter-summary')).toContainText('Project: Alpha')
    await expect(page.getByRole('navigation', { name: /pagination/i })).toHaveCount(0)

    const table = page.getByRole('table', { name: 'Jobs' })
    await expect(table.locator('.job-group')).toHaveText(['Queued or running (7)', 'Finished'])
    const entries = await table.locator('tbody tr:not(.job-group)').evaluateAll((rows) =>
      rows.map((row) => row.querySelector<HTMLAnchorElement>('th a')?.pathname ?? row.querySelector('th')?.textContent?.trim()),
    )
    expect(entries.slice(0, 7)).toEqual([
      '/jobs/j-live',
      '/jobs/j-reconciling',
      '/jobs/j-cancelling',
      '/jobs/j-old-leased',
      '/jobs/j-queued-old',
      '/jobs/j-queued',
      '/jobs/j-queued-new',
    ])

    const item = table.getByRole('link', { name: 'implement' }).first()
    await expect(item).toHaveAttribute('href', '/jobs/j-live?return_to=%2Fjobs%3Fproject%3Dp-alpha')
    await item.click()
    await expect(page.locator('.back-link')).toHaveAttribute('href', '/jobs?project=p-alpha')
    await page.locator('.back-link').click()
    await expect(page).toHaveURL(/\/jobs\?project=p-alpha$/)
    await expect(page.getByLabel('Project')).toHaveValue('p-alpha')
  })

  test('ux052_us28_s2', async ({ page }) => {
    await page.clock.install()
    const mock = await mockApi(page)
    const jobsKey = `GET /api/v1/workspaces/${WS}/jobs`
    const sweepsKey = `GET /api/v1/workspaces/${WS}/sweeps`
    const projectsKey = `GET /api/v1/workspaces/${WS}/projects`
    mock.failures[jobsKey] = { status: 503, detail: 'jobs source offline' }
    mock.failures[sweepsKey] = { status: 503, detail: 'sweeps source offline' }
    mock.failures[projectsKey] = { status: 503, detail: 'projects source offline' }
    await page.goto('/jobs')

    for (const [name, key] of [
      ['Retry jobs', jobsKey],
      ['Retry projects', projectsKey],
    ] as const) {
      const retry = page.getByRole('button', { name })
      await expect(retry).toBeVisible()
      delete mock.failures[key]
      await retry.click()
      await expect(retry).toHaveCount(0)
    }
    await expect(page.getByRole('table', { name: 'Jobs' })).toBeVisible()
    expect(mock.requests.filter((request) => request.url.pathname.endsWith('/sweeps'))).toHaveLength(0)

    await page.goto('/jobs/missing?return_to=%2Fjobs%3Fstate%3Dattention')
    await expect(page.getByRole('heading', { level: 1, name: 'Job unavailable' })).toBeVisible()
    await expect(page.getByText(/Not found/)).toBeVisible()
    await expect(page.locator('.back-link')).toHaveAttribute('href', '/jobs?state=attention')
    await expect(page.getByRole('button', { name: 'Retry Job' })).toBeVisible()

    mock.events['j-review'] = [mock.ev(1, 0, 'claimed', {}), mock.ev(1, 1, 'log', { line: 'history line' })]
    mock.holdStream = true
    await page.goto('/jobs/j-review')
    await expect(page.getByTestId('job-log').getByRole('listitem')).toHaveCount(2)
    await page.getByRole('button', { name: 'Pause' }).click()
    await expect(page.getByText('Paused', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Resume' }).click()
    await expect.poll(() => mock.streamCalls.at(-1)?.url.searchParams.get('after')).toBe('1:1')
    mock.holdStream = false
    await page.goto('/jobs')

    const streamKey = `GET /api/v1/workspaces/${WS}/jobs/j-review/events/stream`
    mock.failures[streamKey] = { status: 500, detail: 'stream disconnected' }
    await page.goto('/jobs/j-review')
    await page.clock.runFor(4_500)
    await expect(page.getByText('Disconnected', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Reconnect' })).toBeVisible()
    delete mock.failures[streamKey]
    await page.getByRole('button', { name: 'Reconnect' }).click()
    await expect(page.getByText('Job finished')).toBeVisible()

    const attempts = page.getByRole('region', { name: 'Attempts' })
    const history = attempts.locator('details > summary')
    await expect(history).toHaveText('Review posted: APPROVE')
    await history.click()
    await expect(attempts.locator('pre')).toContainText('Review posted: APPROVE')
    const outcome = page.getByRole('region', { name: 'Outcome' })
    await expect(outcome).toContainText('Approved at 3f2c1ab')
    await expect(outcome.locator('script, img')).toHaveCount(0)
  })

  test('ux052_us28_s3', async ({ browser }) => {
    const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const phone = await phoneContext.newPage()
    await phone.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
    const mock = await mockApi(phone)
    mock.workspaces[0].role = 'viewer'

    await phone.goto('/jobs/j-live')
    await expect(phone.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0)
    await expect(phone.getByRole('region', { name: 'Status' })).toContainText('leased')
    await expect(phone.getByRole('region', { name: 'Log' })).toBeVisible()
    await phone.goto('/jobs/j-review')
    await expect(phone.getByRole('button', { name: 'Re-run', exact: true })).toHaveCount(0)

    mock.workspaces[0].role = 'owner'
    await phone.goto('/jobs/j-live')
    const cancelKey = `POST /api/v1/workspaces/${WS}/jobs/j-live/cancel`
    const release = mock.hold(cancelKey)
    const cancel = phone.getByRole('button', { name: 'Cancel', exact: true })
    await cancel.focus()
    await phone.keyboard.press('Enter')
    await expect(phone.getByRole('button', { name: 'Keep' })).toBeFocused()
    const confirm = phone.getByRole('button', { name: 'Cancel job' })
    await confirm.evaluate((button) => {
      if (!(button instanceof HTMLButtonElement)) throw new Error('expected button')
      button.click()
      button.click()
    })
    await expect.poll(() => mock.requests.filter((request) => `${request.method} ${request.url.pathname}` === cancelKey).length).toBe(1)
    release()
    const outcome = phone.getByRole('region', { name: 'Outcome' })
    await expect(outcome).toContainText('cancellation requested')
    expect(await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    expect(await phone.evaluate(() => document.getAnimations().length)).toBe(0)

    await phone.goto('/jobs/j-review')
    await phone.getByRole('button', { name: 'Re-run', exact: true }).click()
    await phone.getByRole('button', { name: 'Start again' }).click()
    await expect(phone).toHaveURL(/\/jobs\/j-rerun$/)
    expect(mock.mutations().map((request) => request.url.pathname.split('/').slice(-2).join('/'))).toEqual([
      'j-live/cancel',
      'j-review/rerun',
    ])
    await phoneContext.close()

    const zoomContext = await browser.newContext({ viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 })
    const zoom = await zoomContext.newPage()
    await zoom.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
    const zoomMock = await mockApi(zoom)
    zoomMock.workspaces[0].role = 'viewer'
    await zoom.goto('/jobs/j-review')
    expect(await zoom.evaluate(() => devicePixelRatio)).toBe(2)
    for (const name of ['Outcome', 'Status', 'Log', 'Attempts']) {
      await expect(zoom.getByRole('region', { name })).toBeVisible()
    }
    const back = zoom.locator('.back-link')
    await back.focus()
    await expect(back).toBeFocused()
    expect(await zoom.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    await zoomContext.close()
  })

  test('filters live in the URL and reach the API', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/jobs')
    // The header, four jobs and the two group rows (spec 031).
    await expect(page.getByRole('row')).toHaveCount(7)
    await page.getByLabel('State').selectOption('attention')
    await expect(page).toHaveURL(/state=attention/)
    await expect(page.getByRole('row')).toHaveCount(2)
    const last = mock.requests.filter((r) => r.url.pathname.endsWith('/jobs')).at(-1)!
    expect(last.url.searchParams.getAll('state')).toEqual(['needs_human', 'failed', 'exhausted'])
    await page.getByLabel('Kind').selectOption('implement')
    await expect(page.getByRole('heading', { name: 'No jobs match' })).toBeVisible()
  })

  test('live log streams, resumes from the last event, and renders text only', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/jobs/j-live')
    const log = page.getByTestId('job-log')
    await expect(log.getByRole('listitem')).toHaveCount(6)
    await expect(page.getByText('Job finished')).toBeVisible()
    // The first stream closed after 3 events; the console reconnected from
    // its last cursor and got the rest exactly once.
    expect(mock.streamCalls.length).toBe(2)
    expect(mock.streamCalls[0].url.searchParams.get('after')).toBeNull()
    expect(mock.streamCalls[1].url.searchParams.get('after')).toBe('1:2')
    // Hostile log text is shown literally, and terminal escapes are stripped.
    await expect(log).toContainText('<img src=x onerror="window.__pwned=1"> <b>not bold</b>')
    await expect(log.locator('img, b')).toHaveCount(0)
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    await expect(log).toContainText('tests passed (42 passed)')
    await expect(log).not.toContainText('\u001b')
  })

  test('pause and resume continue from the last cursor', async ({ page }) => {
    const mock = await mockApi(page)
    mock.events['j-review'] = [mock.ev(1, 0, 'claimed', {}), mock.ev(1, 1, 'log', { line: 'one' })]
    mock.holdStream = true
    await page.goto('/jobs/j-review')
    await expect(page.getByTestId('job-log').getByRole('listitem')).toHaveCount(2)
    await page.getByRole('button', { name: 'Pause' }).click()
    await expect(page.getByText('Paused', { exact: true })).toBeVisible()
    mock.events['j-review'].push(mock.ev(1, 2, 'log', { line: 'two' }))
    mock.holdStream = false
    await page.getByRole('button', { name: 'Resume' }).click()
    await expect(page.getByText('Job finished')).toBeVisible()
    await expect(page.getByTestId('job-log').getByRole('listitem')).toHaveCount(3)
    expect(mock.streamCalls.at(-1)?.url.searchParams.get('after')).toBe('1:1')
  })

  test('outcome headline, cancel and re-run', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/jobs/j-review')
    const outcome = page.getByRole('region', { name: 'Outcome' })
    await expect(outcome).toContainText('succeeded')
    await expect(outcome).toContainText('Approved at 3f2c1ab')
    await expect(outcome.getByRole('link', { name: /Pull request/ })).toHaveAttribute(
      'href',
      'https://github.com/acme/api/pull/57',
    )
    await expect(page.getByRole('region', { name: 'GitHub actions by Autop' })).toContainText('label #57')
    await page.getByRole('button', { name: 'Re-run' }).click()
    await page.getByRole('button', { name: 'Start again' }).click()
    await expect(page).toHaveURL(/\/jobs\/j-rerun$/)

    await page.goto('/jobs/j-queued')
    await page.getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('button', { name: 'Cancel job' }).click()
    await expect(page.getByRole('region', { name: 'Outcome' })).toContainText('cancellation requested')
    expect(mock.mutations().map((r) => r.url.pathname.split('/').slice(-2).join('/'))).toEqual([
      'j-review/rerun',
      'j-queued/cancel',
    ])
  })

  test('comment-driven jobs offer no re-run', async ({ page }) => {
    const mock = await mockApi(page)
    mock.jobs.push({ ...mock.jobs[1], id: 'j-addr', kind: 'address_review' })
    await page.goto('/jobs/j-addr')
    await expect(page.getByRole('region', { name: 'Outcome' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Re-run' })).toHaveCount(0)
  })

  const FULL =
    'Stopped after three CI-fix attempts without progress: the unit suite still fails in tests/billing.\n\nSee the run log for the failing assertions; nothing was pushed.'
  const SHORT = 'Stopped after three CI-fix attempts without…'

  /** Adds a job whose detail carries exactly these attempt outcomes, oldest first. */
  function outcomeJob(mock: MockApi, id: string, note: unknown, outcomes: unknown[], state = 'failed'): string {
    mock.jobs.push({ ...mock.jobs.find((j) => j.id === 'j-human'), id, state, note })
    mock.details[id] = { attempts: outcomes.map((o, i) => mock.attempt(i + 1, o, state)) }
    return id
  }

  // Raw text content: the Status note is literal, so its newlines are under test.
  const rawTexts = (page: Page, testId: string) =>
    page.getByRole('region', { name: 'Outcome' }).getByTestId(testId).evaluateAll((els) => els.map((el) => el.textContent))

  /** The explanations are rendered Markdown, so each `outcome-text` block is
   * compared with whitespace normalised; the Status note stays literal. */
  async function expectOutcome(page: Page, id: string, texts: string[], note: string | null) {
    await page.goto(`/jobs/${id}`)
    const outcome = page.getByRole('region', { name: 'Outcome' })
    await expect(outcome.getByTestId('outcome-state')).toBeVisible()
    await expect(outcome.getByTestId('outcome-text')).toHaveCount(texts.length)
    await expect(outcome.getByTestId('outcome-text')).toHaveText(texts)
    expect(await rawTexts(page, 'outcome-note')).toEqual(note === null ? [] : [note])
  }

  const detailFetches = (mock: MockApi, id: string) =>
    mock.requests.filter((r) => r.method === 'GET' && r.url.pathname.endsWith(`/jobs/${id}`)).length

  const logTexts = (page: Page) => page.getByTestId('job-log').locator('.log__text').allTextContents()

  // S7: this test and the next are the explanation-selection matrix; with
  // Markdown rendering they produce the same blocks, in the same order.
  test('outcome shows complete top-level and nested explanation despite short note', async ({ page }) => {
    const mock = await mockApi(page)
    // Each known field alone carries the whole explanation; the shortened job
    // note must neither replace nor repeat it.
    for (const field of ['reason', 'note', 'error', 'headline', 'result']) {
      const id = outcomeJob(mock, `j-top-${field}`, SHORT, [{ ok: false, [field]: FULL }])
      await expectOutcome(page, id, [FULL], null)
    }
    for (const field of ['headline', 'result']) {
      const id = outcomeJob(mock, `j-run-${field}`, SHORT, [{ ok: false, run: { [field]: FULL } }])
      await expectOutcome(page, id, [FULL], null)
    }
    // A brief headline never masks the fuller result, top-level or nested.
    await expectOutcome(
      page,
      outcomeJob(mock, 'j-brief', 'Run failed', [{ headline: 'Run failed', run: { headline: 'Run failed', result: FULL } }]),
      ['Run failed', FULL],
      null,
    )
    // Every distinct field stays readable, in the contract's order.
    await expectOutcome(
      page,
      outcomeJob(mock, 'j-all', SHORT, [
        {
          result: 'top result',
          headline: 'top headline',
          error: 'top error',
          note: 'attempt note',
          reason: FULL,
          run: { result: 'run result', headline: 'run headline' },
        },
      ]),
      [FULL, 'attempt note', 'top error', 'top headline', 'top result', 'run headline', 'run result'],
      null,
    )
    // Only the latest attempt explains the outcome.
    await expectOutcome(
      page,
      outcomeJob(mock, 'j-latest', SHORT, [{ reason: 'STALE first attempt', run: { result: 'STALE run' } }, { result: FULL }]),
      [FULL],
      null,
    )
    await expect(page.getByRole('region', { name: 'Outcome' })).not.toContainText('STALE')
    // The attempts table still exposes the older raw outcome.
    await expect(page.getByRole('region', { name: 'Attempts' })).toContainText('STALE first attempt')
  })

  test('outcome retains distinct plane context and legacy fallbacks', async ({ page }) => {
    const mock = await mockApi(page)
    // Identical and prefix-abbreviated notes are not repeated.
    await expectOutcome(page, outcomeJob(mock, 'j-same', 'Review posted', [{ headline: 'Review posted' }]), ['Review posted'], null)
    await expectOutcome(page, outcomeJob(mock, 'j-dots', 'Stopped after three CI-fix...', [{ reason: FULL }]), [FULL], null)
    await expectOutcome(page, outcomeJob(mock, 'j-prefix', 'Stopped after three', [{ run: { result: FULL } }]), [FULL], null)
    // A note abbreviating only an older attempt's text is distinct context now.
    await expectOutcome(
      page,
      outcomeJob(mock, 'j-flat', 'tests/billing. See the run…', [{ reason: 'tests/billing. See the run log' }, { reason: FULL }]),
      [FULL],
      'tests/billing. See the run…',
    )
    // A one-line note cut from a multi-paragraph explanation is still its prefix.
    await expectOutcome(
      page,
      outcomeJob(mock, 'j-oneline', FULL.replace(/\s+/g, ' ').slice(0, 110), [{ reason: FULL }]),
      [FULL],
      null,
    )
    // A note with nothing before its ellipsis abbreviates nothing.
    await expectOutcome(page, outcomeJob(mock, 'j-ellipsis', '…', [{ reason: FULL }]), [FULL], '…')
    // Distinct plane context stays, labelled, next to the explanation.
    const cap = 'ci-fix-attempt-cap: 3 attempts without progress'
    await expectOutcome(page, outcomeJob(mock, 'j-distinct', cap, [{ reason: FULL }]), [FULL], cap)
    await expect(page.getByRole('region', { name: 'Outcome' })).toContainText('Status note')
    // Blank, non-string and malformed fields are ignored; the note remains.
    const junk = { reason: '   ', note: 42, error: null, headline: ['list headline'], result: { text: 'object result' } }
    await expectOutcome(page, outcomeJob(mock, 'j-junk', cap, [{ ...junk, run: { headline: '', result: 7 } }]), [cap], null)
    await expectOutcome(page, outcomeJob(mock, 'j-run-list', cap, [{ run: [{ headline: 'list run' }] }]), [cap], null)
    await expectOutcome(page, outcomeJob(mock, 'j-run-text', cap, [{ run: 'scalar run' }]), [cap], null)
    await expectOutcome(page, outcomeJob(mock, 'j-run-null', null, [{ run: null, result: FULL }]), [FULL], null)
    // Note-only and no-explanation jobs keep their note and state.
    await expectOutcome(page, outcomeJob(mock, 'j-note-only', cap, [null]), [cap], null)
    await expectOutcome(page, outcomeJob(mock, 'j-bare', null, [{ ok: false }], 'exhausted'), [], null)
    await expect(page.getByRole('region', { name: 'Outcome' }).getByTestId('outcome-state')).toHaveText('exhausted')
    // An older attempt never supplies stale text, even when the latest has none.
    await expectOutcome(page, outcomeJob(mock, 'j-older', null, [{ reason: 'STALE reason' }, null]), [], null)
    await expectOutcome(page, outcomeJob(mock, 'j-older-note', cap, [{ reason: 'STALE reason' }, {}]), [cap], null)
    await expectOutcome(page, 'j-queued', [], null)
    // Only GitHub pull-request links are linked.
    await expectOutcome(page, outcomeJob(mock, 'j-bad-pr', null, [{ result: 'done', pr: 'javascript:alert(1)' }]), ['done'], null)
    await expect(page.getByRole('region', { name: 'Outcome' }).getByRole('link')).toHaveCount(0)

    // State, pull request, plane actions, re-run and cancel behave as before.
    await expectOutcome(page, 'j-review', ['Review posted: APPROVE'], 'Approved at 3f2c1ab')
    const outcome = page.getByRole('region', { name: 'Outcome' })
    await expect(outcome.getByTestId('outcome-state')).toHaveText('succeeded')
    await expect(outcome.getByRole('link', { name: /Pull request/ })).toHaveAttribute(
      'href',
      'https://github.com/acme/api/pull/57',
    )
    await expect(page.getByRole('region', { name: 'GitHub actions by Autop' })).toContainText('label #57')
    await expect(page.getByRole('button', { name: 'Cancel' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Re-run' }).click()
    await page.getByRole('button', { name: 'Start again' }).click()
    await expect(page).toHaveURL(/\/jobs\/j-rerun$/)
    await page.goto('/jobs/j-queued')
    await expect(page.getByRole('button', { name: 'Re-run' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('button', { name: 'Cancel job' }).click()
    await expect(page.getByRole('region', { name: 'Outcome' })).toContainText('queued cancellation requested')
  })

  test('full outcome renders Markdown, keeps line breaks and wraps on mobile', async ({ page }) => {
    const violations: string[] = []
    page.on('console', (m) => {
      if (/Content Security Policy|Refused to/.test(m.text())) violations.push(m.text())
    })
    const mock = await mockApi(page)
    const id = addLongOutcomeJob(mock)
    expect(LONG_EXPLANATION).toContain('\n\n')
    expect(LONG_EXPLANATION).toContain(LONG_WORD)
    for (const size of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      await page.goto(`/jobs/${id}`)
      const outcome = page.getByRole('region', { name: 'Outcome' })
      const texts = outcome.getByTestId('outcome-text')
      await expect(texts).toHaveCount(4)
      await expect(texts.nth(1)).toHaveText('CI fix failed')
      await expect(texts.nth(2)).toHaveText('claude exited 1')
      await expect(texts.nth(3)).toHaveText('I could not make the billing suite pass. The fixture is missing.')
      expect(await rawTexts(page, 'outcome-note')).toEqual([LONG_NOTE])
      await expect(outcome).not.toContainText('stale')
      // Paragraphs, the demoted heading, the list, code and the one https: link.
      const first = texts.first()
      expect(await first.locator('p').count()).toBeGreaterThanOrEqual(4)
      await expect(first.locator('.markdown__heading strong')).toHaveText('CI fix stopped')
      await expect(first.locator('ol > li')).toHaveCount(2)
      await expect(first).toContainText(LONG_WORD)
      await expect(first.locator('pre code')).toContainText('pytest tests/billing -x')
      await expect(first.locator('strong').filter({ hasText: 'the same two suites' })).toHaveCount(1)
      await expect(first.locator('code').filter({ hasText: 'tests/billing/test_invoices.py' })).toHaveCount(1)
      const link = first.locator('a')
      await expect(link).toHaveCount(1)
      await expect(link).toHaveAttribute('href', 'https://ci.example.com/run/9')
      await expect(link).toHaveAttribute('target', '_blank')
      await expect(link).toHaveAttribute('rel', /noopener/)
      await expect(link).toHaveAttribute('rel', /noreferrer/)
      await expect(first).toContainText('bad links stay text')
      await expect(first.locator('h1, h2, h3, h4, h5, h6')).toHaveCount(0)
      // A single line break inside a paragraph stays a line break.
      await expect(texts.nth(3).locator('br')).toHaveCount(1)
      // Markup is literal text: nothing executable or formatted was created.
      await expect(outcome.locator('img, b, script, details, button')).toHaveCount(0)
      await expect(first).toContainText('<img src=x onerror="window.__pwned=1">')
      await expect(first).toContainText('<b>not bold</b>')
      await expect(first).toContainText('<script>window.__pwned=1</script>')
      await expect(first).not.toContainText('\u001b')
      expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
      // No clamp, cap or clipped box: every line is laid out and selectable.
      const boxes = await texts.evaluateAll((els) =>
        els.map((el) => {
          const style = getComputedStyle(el)
          const rect = el.getBoundingClientRect()
          return {
            clamp: style.webkitLineClamp,
            overflow: `${style.overflowX} ${style.overflowY}`,
            textOverflow: style.textOverflow,
            maxHeight: style.maxHeight,
            userSelect: style.userSelect,
            clipped: el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth,
            inside: rect.left >= 0 && rect.right <= window.innerWidth,
            lines: Math.round(rect.height / parseFloat(style.lineHeight)),
          }
        }),
      )
      for (const box of boxes) {
        expect(box).toMatchObject({
          clamp: 'none',
          overflow: 'visible visible',
          textOverflow: 'clip',
          maxHeight: 'none',
          clipped: false,
          inside: true,
        })
        expect(box.userSelect).not.toBe('none')
      }
      expect(boxes[3].lines).toBeGreaterThanOrEqual(2)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
      // The fixture's counters stay out of its log too.
      await expect(page.getByText('Job finished')).toBeVisible()
      expect(await logTexts(page)).toEqual([
        '{"runner":"macmini-1"}',
        'claude: running the billing suite',
        'unit: 14 failed; giving up after attempt 3',
      ])
    }
    // S4: the HTML, script and control-sequence payloads cause no CSP violation.
    expect(violations).toEqual([])
  })

  test('outcome renders Markdown links, images and headings safely', async ({ page }) => {
    const violations: string[] = []
    page.on('console', (m) => {
      if (/Content Security Policy|Refused to/.test(m.text())) violations.push(m.text())
    })
    const mock = await mockApi(page)
    const id = outcomeJob(mock, 'j-markdown', MARKDOWN_NOTE, [
      { reason: 'STALE **older** `attempt`' },
      { result: MARKDOWN_EXPLANATION },
    ])
    await page.goto(`/jobs/${id}`)
    const outcome = page.getByRole('region', { name: 'Outcome' })
    const block = outcome.getByTestId('outcome-text')
    await expect(block).toHaveCount(1)
    // S1: every construct is its element and no marker stays visible.
    for (const selector of ['strong', 'em', 'code', 'pre > code', 'ul > li', 'ol > li', 'blockquote']) {
      expect(await block.locator(selector).count(), selector).toBeGreaterThan(0)
    }
    await expect(block.locator('ul > li')).toHaveText(['src/api/client.ts', 'src/lib/format.ts'])
    await expect(block.locator('ol > li')).toHaveText(['rebase on main', 'push again'])
    await expect(block.locator('blockquote')).toHaveText('the reviewer asked for one more test')
    const rendered = (await block.textContent()) ?? ''
    for (const marker of ['##', '**', '`', '_']) expect(rendered).not.toContain(marker)
    expect(rendered).not.toMatch(/^\s*(- |1\. )/m)
    await expect(block.locator('h1, h2, h3, h4, h5, h6')).toHaveCount(0)
    await expect(block.locator('.markdown__heading strong')).toHaveText('Review summary')
    // S2 and S3: only https: destinations become anchors, opened safely.
    const links = block.locator('a')
    expect(await links.evaluateAll((els) => els.map((el) => el.getAttribute('href')))).toEqual([
      'https://github.com/acme/api/pull/57',
      'https://ci.example.com/run/9',
      'https://example.com/d.png',
      'https://example.com/e.png',
    ])
    for (const link of await links.all()) {
      await expect(link).toHaveAttribute('target', '_blank')
      await expect(link).toHaveAttribute('rel', /noopener/)
      await expect(link).toHaveAttribute('rel', /noreferrer/)
    }
    await expect(links.nth(0)).toHaveText('the pull request (opens GitHub)')
    for (const label of ['plain http', 'script link', 'https://example.com/bare', 'pixel']) {
      await expect(block).toContainText(label)
      await expect(links.filter({ hasText: label })).toHaveCount(0)
    }
    await expect(block.locator('img')).toHaveCount(0)
    await expect(outcome.locator('img')).toHaveCount(0)
    await expect(links.nth(2)).toHaveText('diagram (opens in a new tab)')
    await expect(links.nth(3)).toHaveText('https://example.com/e.png (opens in a new tab)')
    // S5: a single line break inside a paragraph is a visible break.
    await expect(block.locator('p').filter({ hasText: 'first line' }).locator('br')).toHaveCount(1)
    expect(violations).toEqual([])
  })

  test('outcome keeps the note and attempts table literal', async ({ page }) => {
    const mock = await mockApi(page)
    const id = outcomeJob(mock, 'j-literal', MARKDOWN_NOTE, [
      { reason: 'STALE **older** `attempt`' },
      { result: MARKDOWN_EXPLANATION },
    ])
    await page.goto(`/jobs/${id}`)
    const outcome = page.getByRole('region', { name: 'Outcome' })
    await expect(outcome.getByTestId('outcome-text')).toHaveCount(1)
    // S6: the Status note and the attempts table show their markers literally.
    expect(await rawTexts(page, 'outcome-note')).toEqual([MARKDOWN_NOTE])
    await expect(outcome.getByTestId('outcome-note').locator('strong, code')).toHaveCount(0)
    const older = page.getByRole('region', { name: 'Attempts' }).getByRole('cell').filter({ hasText: 'STALE' })
    await expect(older).toHaveCount(1)
    await expect(older).toContainText('STALE **older** `attempt`')
    await expect(older.locator('strong')).toHaveCount(0)
    // The outcome-text blocks are the only Markdown-rendered text on the page.
    expect(
      await page.locator('.markdown').evaluateAll((els) => els.map((el) => el.getAttribute('data-testid'))),
    ).toEqual(['outcome-text'])
  })

  test('log hides only valid run-telemetry detail rows', async ({ page }) => {
    const mock = await mockApi(page)
    const hidden: Record<string, unknown>[] = [
      { ...USAGE_COUNTERS },
      { num_turns: 3 },
      { usage_reported: false },
      {
        num_turns: 0,
        input_tokens: 0,
        output_tokens: 0,
        cache_read_tokens: 0,
        cache_creation_tokens: 0,
        usage_reported: false,
        duration_ms: 0,
        cost_usd: 0,
      },
      { ...USAGE_COUNTERS, duration_ms: 812345.5, cost_usd: 4.3175 },
      { num_turns: 4, model: 'opus' },
      {
        model: 'gpt-6-astra',
        num_turns: 0,
        session_id: '01a1c42d-07dd-7241-abd9-26fa032b6117',
        duration_ms: 0,
        input_tokens: 0,
        output_tokens: 0,
        cache_read_tokens: 0,
      },
      { model: 'opus', session_id: 's9' },
      { model: '' },
      { session_id: 't-1' },
    ]
    const visible: [kind: string, detail: unknown, text: string][] = [
      ['claimed', {}, ''],
      ['log', { line: 'before the counters' }, 'before the counters'],
      ['detail', { ...USAGE_COUNTERS, message: 'compacting context' }, 'compacting context'],
      ['detail', { model: 7 }, '{"model":7}'],
      ['detail', { session_id: null }, '{"session_id":null}'],
      ['detail', { model: 'opus', message: 'compacting context' }, 'compacting context'],
      [
        'detail',
        { session_id: 's9', last_action: 'reviewing via claude' },
        '{"session_id":"s9","last_action":"reviewing via claude"}',
      ],
      [
        'detail',
        { provider_attempts: [], model: 'gpt-6-astra', model_tier: 'full', last_action: 'implement via full' },
        '{"provider_attempts":[],"model":"gpt-6-astra","model_tier":"full","last_action":"implement via full"}',
      ],
      ['detail', { num_turns: -1 }, '{"num_turns":-1}'],
      ['detail', { num_turns: 1.5 }, '{"num_turns":1.5}'],
      ['detail', { input_tokens: '194' }, '{"input_tokens":"194"}'],
      ['detail', { output_tokens: null }, '{"output_tokens":null}'],
      ['detail', { cache_read_tokens: true }, '{"cache_read_tokens":true}'],
      ['detail', { usage_reported: 'true' }, '{"usage_reported":"true"}'],
      ['detail', { usage_reported: 1 }, '{"usage_reported":1}'],
      ['detail', { duration_ms: -5 }, '{"duration_ms":-5}'],
      ['detail', { cost_usd: '4.31' }, '{"cost_usd":"4.31"}'],
      ['detail', { cost_usd: [4] }, '{"cost_usd":[4]}'],
      ['detail', { num_turns: { n: 1 } }, '{"num_turns":{"n":1}}'],
      ['detail', {}, ''],
      ['detail', [1, 2], '[1,2]'],
      ['usage', { ...USAGE_COUNTERS }, JSON.stringify(USAGE_COUNTERS)],
      ['progress', { num_turns: 3 }, '{"num_turns":3}'],
      ['progress', { model: 'opus' }, '{"model":"opus"}'],
      ['detail', { line: '<b>bold?</b> \u001b[31m<img src=x onerror="window.__pwned=1">\u001b[0m' }, '<b>bold?</b> <img src=x onerror="window.__pwned=1">'],
      ['log', { line: 'after the counters' }, 'after the counters'],
    ]
    // Counters sit between every pair of useful rows, and at both ends.
    const events = visible.flatMap(([kind, detail], i) => [
      { kind, detail },
      { kind: 'detail', detail: hidden[i % hidden.length] },
    ])
    events.unshift({ kind: 'detail', detail: hidden[0] })
    mock.events['j-review'] = events.map((e, i) => mock.ev(1, i, e.kind, e.detail as Record<string, unknown>))
    await page.goto('/jobs/j-review')
    await expect(page.getByText('Job finished')).toBeVisible()
    const log = page.getByTestId('job-log')
    await expect(log.getByRole('listitem')).toHaveCount(visible.length)
    expect(await logTexts(page)).toEqual(visible.map(([, , text]) => text))
    expect(await log.locator('.log__kind').allTextContents()).toEqual(visible.map(([kind]) => kind))
    await expect(log.locator('img, b')).toHaveCount(0)
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  })

  test('hidden telemetry advances cursor across reconnect replay and pause', async ({ page }) => {
    const mock = await mockApi(page)
    const counters = (attempt: number, sequence: number) => mock.ev(attempt, sequence, 'detail', { ...USAGE_COUNTERS, num_turns: sequence })
    // Reconnect: the first window (3 events) ends on hidden run telemetry, and the
    // resumed stream replays two events the console already has.
    mock.events['j-live'] = [
      mock.ev(1, 0, 'log', { line: 'one' }),
      mock.ev(1, 1, 'log', { line: 'two' }),
      mock.ev(1, 2, 'detail', { model: 'gpt-6-astra', session_id: 't-1' }),
      counters(1, 3),
      counters(1, 4),
      mock.ev(1, 5, 'log', { line: 'three' }),
      counters(1, 6),
    ]
    mock.replay = 2
    await page.goto('/jobs/j-live')
    await expect(page.getByText('Job finished')).toBeVisible()
    expect(mock.streamCalls.map((c) => c.url.searchParams.get('after'))).toEqual([null, '1:2'])
    expect(await logTexts(page)).toEqual(['one', 'two', 'three'])
    // The end event refreshed the job detail.
    await expect.poll(() => detailFetches(mock, 'j-live')).toBe(2)

    // Pause/resume: the newest received events are hidden counters.
    mock.replay = 0
    mock.holdStream = true
    mock.events['j-review'] = [mock.ev(1, 0, 'log', { line: 'alpha' }), counters(1, 1), counters(1, 2)]
    await page.goto('/jobs/j-review')
    await expect(page.getByTestId('job-log').getByRole('listitem')).toHaveCount(1)
    const follow = page.getByRole('checkbox', { name: 'Follow' })
    await expect(follow).toBeChecked()
    // A live stream re-opens from the hidden tail, not from the last row.
    await expect.poll(() => mock.streamCalls.at(-1)?.url.searchParams.get('after')).toBe('1:2')
    await page.getByRole('button', { name: 'Pause' }).click()
    await expect(page.getByText('Paused', { exact: true })).toBeVisible()
    mock.events['j-review'].push(counters(1, 3), mock.ev(1, 4, 'log', { line: 'beta' }), counters(2, 0))
    mock.details['j-review'] = { attempts: [mock.attempt(1, { headline: 'Refreshed after the end event' })] }
    mock.replay = 3
    mock.holdStream = false
    const before = mock.streamCalls.length
    await page.getByRole('button', { name: 'Resume' }).click()
    await expect(page.getByText('Job finished')).toBeVisible()
    expect(mock.streamCalls.slice(before).map((c) => c.url.searchParams.get('after'))).toEqual(['1:2'])
    expect(await logTexts(page)).toEqual(['alpha', 'beta'])
    await expect(page.getByRole('region', { name: 'Outcome' })).toContainText('Refreshed after the end event')
    await expect(follow).toBeChecked()
    await follow.uncheck()
    await expect(follow).not.toBeChecked()
    await expect(page.getByRole('button', { name: /Pause|Resume/ })).toHaveCount(0)
  })

  test('hidden counters do not evict visible log rows', async ({ page }) => {
    test.slow()
    const mock = await mockApi(page)
    const events = [mock.ev(1, 0, 'log', { line: 'first useful' }), mock.ev(1, 1, 'progress', { message: 'second useful' })]
    for (let i = 2; i < 5010; i++) events.push(mock.ev(1, i, 'detail', { ...USAGE_COUNTERS, num_turns: i }))
    events.push(mock.ev(1, 5010, 'log', { line: 'last useful' }))
    mock.events['j-review'] = events
    await page.goto('/jobs/j-review')
    await expect(page.getByText('Job finished')).toBeVisible({ timeout: 30_000 })
    expect(await logTexts(page)).toEqual(['first useful', 'second useful', 'last useful'])
    await expect(page.getByText(/earlier lines are not shown/)).toHaveCount(0)

    // Useful rows still overflow at 5000, and only they are counted.
    const many = []
    for (let i = 0; i < 5003; i++) {
      many.push(mock.ev(2, many.length, 'log', { line: `line ${i}` }))
      if (i % 250 === 0) many.push(mock.ev(2, many.length, 'detail', { ...USAGE_COUNTERS }))
    }
    mock.events['j-human'] = many
    await page.goto('/jobs/j-human')
    await expect(page.getByText('Job finished')).toBeVisible({ timeout: 60_000 })
    await expect(page.getByText('3 earlier lines are not shown.')).toBeVisible()
    const log = page.getByTestId('job-log')
    await expect(log.getByRole('listitem')).toHaveCount(5000)
    await expect(log.getByRole('listitem').first()).toContainText('line 3')
    await expect(log.getByRole('listitem').last()).toContainText('line 5002')
    // Follow keeps the newest row in view.
    await expect.poll(() => log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(2)
  })

  test('hidden-only log retains empty and completion states', async ({ page }) => {
    const mock = await mockApi(page)
    for (const [id, events] of [
      ['j-review', [0, 1, 2].map((i) => mock.ev(1, i, 'detail', { ...USAGE_COUNTERS, num_turns: i }))],
      ['j-human', []],
    ] as const) {
      mock.events[id] = [...events]
      mock.holdStream = true
      await page.goto(`/jobs/${id}`)
      // Active: nothing to show yet, but the stream is live and pausable.
      await expect(page.getByText('No output yet.')).toBeVisible()
      await expect(page.getByTestId('job-log')).toHaveCount(0)
      if (events.length) {
        await expect.poll(() => mock.streamCalls.at(-1)?.url.searchParams.get('after')).toBe('1:2')
      }
      await page.getByRole('button', { name: 'Pause' }).click()
      await expect(page.getByText('Paused', { exact: true })).toBeVisible()
      await expect(page.getByText('No output yet.')).toBeVisible()
      const fetched = detailFetches(mock, id)
      mock.holdStream = false
      await page.getByRole('button', { name: 'Resume' }).click()
      // Ended: the existing finished-and-empty state, with the detail refreshed.
      await expect(page.getByText('Job finished')).toBeVisible()
      await expect(page.getByText('This job logged nothing.')).toBeVisible()
      await expect(page.getByTestId('job-log')).toHaveCount(0)
      await expect(page.getByRole('button', { name: /Pause|Resume/ })).toHaveCount(0)
      await expect.poll(() => detailFetches(mock, id)).toBe(fetched + 1)
    }
  })

  test('a GitHub outage shows a banner', async ({ page }) => {
    await mockApi(page, {
      failures: { [`GET /api/v1/workspaces/${WS}/projects/p-alpha`]: { status: 502, detail: 'GitHub is unavailable' } },
    })
    await page.goto('/projects/p-alpha')
    await expect(page.getByRole('alert').filter({ hasText: 'GitHub is not answering' })).toBeVisible()
  })

  // A plane outage (the proxy's or the state store's 503, every route alike)
  // ends by itself: the jobs page polls every 5 s and the first answer that
  // gets through clears the shell banner. A GitHub banner stays (one route's
  // news; the next successful poll says nothing about GitHub).
  test('a plane outage banner clears once the API answers again', async ({ page }) => {
    const listing = `GET /api/v1/workspaces/${WS}/jobs`
    const mock = await mockApi(page, {
      failures: { [listing]: { status: 503, detail: 'Autop is temporarily unavailable' } },
    })
    await page.goto('/jobs')
    const banner = page.locator('.banner--unavailable')
    await expect(banner).toContainText('Autop is temporarily unavailable')
    delete mock.failures[listing]
    await expect(banner).toHaveCount(0, { timeout: 15_000 })
    await expect(page.getByRole('table', { name: 'Jobs' })).toBeVisible()
  })

  test('a GitHub banner survives later successful requests', async ({ page }) => {
    const board = `GET /api/v1/workspaces/${WS}/projects/p-alpha`
    const mock = await mockApi(page, { failures: { [board]: { status: 502, detail: 'GitHub is unavailable' } } })
    await page.goto('/projects/p-alpha')
    const banner = page.locator('.banner--github')
    await expect(banner).toBeVisible()
    delete mock.failures[board]
    await page.getByRole('link', { name: 'Jobs', exact: true }).first().click()
    await expect(page.getByRole('table', { name: 'Jobs' })).toBeVisible()
    await expect(banner).toBeVisible()
  })
})

// Spec 024 US3: project, repository and runner context in the job table.
test.describe('job context', () => {
  // Scoped to the job table: project detail's queue also links to jobs.
  const row = (page: Page, id: string) =>
    page
      .getByRole('table', { name: 'Jobs' })
      .getByRole('row')
      .filter({ has: page.locator(`th a:is([href="/jobs/${id}"], [href^="/jobs/${id}?"])`) })
  // Project, Repository and Runner are the row's first three data cells.
  const cell = (page: Page, id: string, column: 'project' | 'repository' | 'runner') =>
    row(page, id).getByRole('cell').nth(['project', 'repository', 'runner'].indexOf(column))

  test('job_context_columns_and_links', async ({ page }) => {
    const mock = await mockApi(page)
    addJobContext(mock)
    await page.goto('/jobs')
    const table = page.getByRole('table', { name: 'Jobs' })
    await expect(table.getByRole('columnheader')).toHaveText([
      'Job',
      'Project',
      'Repository',
      'Runner',
      'State',
      'Priority',
      'Updated',
    ])

    // Two projects, each named and linked to its console page.
    for (const [id, name, href] of [
      ['j-live', 'Alpha', '/projects/p-alpha'],
      ['j-gamma', CONTEXT_PROJECT, '/projects/p-gamma'],
    ]) {
      const link = cell(page, id, 'project').getByRole('link')
      await expect(link).toHaveText(name)
      await expect(link).toHaveAttribute('href', href)
    }
    // owner/repo and the exact #number, linked through the safe target URL.
    for (const [id, target, href] of [
      ['j-live', 'acme/api#42', 'https://github.com/acme/api/issues/42'],
      ['j-gamma', 'acme/web#91', 'https://github.com/acme/web/issues/91'],
      ['j-review', 'acme/api#57', 'https://github.com/acme/api/issues/57'],
    ]) {
      const link = cell(page, id, 'repository').getByRole('link', { name: `${target} (opens GitHub)` })
      await expect(link).toHaveAttribute('href', href)
      await expect(link).toHaveAttribute('target', '_blank')
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    }
    // A current runner is its name alone.
    await expect(cell(page, 'j-live', 'runner')).toHaveText('macmini-1')
    await expect(cell(page, 'j-gamma', 'runner')).toHaveText(CONTEXT_RUNNER)

    await cell(page, 'j-gamma', 'project').getByRole('link').click()
    await expect(page).toHaveURL(/\/projects\/p-gamma$/)
  })

  test('job_runner_and_project_fallbacks', async ({ page }) => {
    const mock = await mockApi(page)
    addJobContext(mock)
    await page.goto('/jobs')
    // Historical attribution says so; no attempt, a deleted runner and an
    // older plane without the field each say what is known.
    await expect(cell(page, 'j-review', 'runner')).toHaveText('laptop last attempt')
    await expect(cell(page, 'j-retro', 'runner')).toHaveText('macmini-1 last attempt')
    await expect(cell(page, 'j-review', 'runner').getByText('last attempt')).toBeVisible()
    await expect(cell(page, 'j-queued', 'runner')).toHaveText('Unassigned')
    await expect(cell(page, 'j-human', 'runner')).toHaveText('Unavailable')
    await expect(cell(page, 'j-noop', 'runner')).toHaveText('Unavailable')
    expect(mock.jobs.find((j) => j.id === 'j-noop')).not.toHaveProperty('runner')
    // A current runner is never labelled historical.
    await expect(cell(page, 'j-live', 'runner')).not.toContainText('last attempt')

    // An unknown project shows its identifier as text, never a name or link.
    await expect(cell(page, 'j-orphan', 'project')).toHaveText('p-missing')
    await expect(cell(page, 'j-orphan', 'project').getByRole('link')).toHaveCount(0)

    // Project detail knows only its own project, by name.
    await page.goto('/projects/p-alpha/jobs')
    await expect(cell(page, 'j-review', 'project').getByRole('link')).toHaveText('Alpha')
    await expect(cell(page, 'j-review', 'runner')).toHaveText('laptop last attempt')
    await expect(cell(page, 'j-queued', 'runner')).toHaveText('Unassigned')
  })

  test('job_non_issue_targets_are_safe', async ({ page }) => {
    const mock = await mockApi(page)
    addJobContext(mock)
    await page.goto('/jobs')
    // A bare repository links to the validated repository page.
    const repoLink = cell(page, 'j-repo', 'repository').getByRole('link')
    await expect(repoLink).toHaveAttribute('href', 'https://github.com/acme/docs')
    await expect(repoLink).toHaveText('acme/docs (opens GitHub)')
    // Everything else stays readable text with no link.
    for (const [id, target] of [
      ['j-retro', CONTEXT_TARGETS.retro],
      ['j-noop', CONTEXT_TARGETS.noop],
      ['j-malformed', CONTEXT_TARGETS.malformed],
      ['j-offsite', CONTEXT_TARGETS.offsite],
      ['j-unsafe', CONTEXT_TARGETS.unsafe],
      ['j-dotted', CONTEXT_TARGETS.dots],
    ]) {
      await expect(cell(page, id, 'repository')).toHaveText(target)
      await expect(cell(page, id, 'repository').locator('a')).toHaveCount(0)
    }
    // No link anywhere in the table leaves the console or GitHub, and none
    // invents an issue number for a target that has none.
    const hrefs = await page
      .getByRole('table', { name: 'Jobs' })
      .locator('a')
      .evaluateAll((els) => els.map((a) => a.getAttribute('href')!))
    for (const href of hrefs) {
      expect(href).toMatch(/^(\/(jobs\/[a-z-]+(?:\?return_to=[^#]+)?|projects\/[a-z-]+)|https:\/\/github\.com\/acme\/[a-z]+(\/issues\/\d+)?)$/)
    }
    expect(hrefs.filter((h) => h.includes('/issues/')).sort()).toEqual(
      [
        'https://github.com/acme/api/issues/42',
        'https://github.com/acme/api/issues/57',
        'https://github.com/acme/api/issues/77',
        'https://github.com/acme/web/issues/61',
        'https://github.com/acme/web/issues/63',
        'https://github.com/acme/web/issues/91',
      ].sort(),
    )
  })
})

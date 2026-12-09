import { expect, test, type Page } from '@playwright/test'

import {
  addBoardGaps,
  addCustomIdentityProject,
  addSharedWorkspace,
  addWaitingProject,
  API,
  CSRF,
  SHARED_WS,
  type MockApi,
  mockApi,
  WS,
} from './support/mockApi'
import { selectWorkspace } from './support/shell'

async function settingsTab(page: Page, name: 'Settings' | 'Advanced') {
  const tab = page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name, exact: true })
  if (await tab.getAttribute('aria-current') !== 'page') await tab.click()
}

const PROJECT_STEP_NAMES = ['Organisation', 'Identity', 'Control', 'Repositories', 'Board', 'Review']

function addProjectSummaryFixture(mock: MockApi): void {
  addWaitingProject(mock)
  Object.assign(mock.projects.find((project) => project.id === 'p-waiting')!, {
    repo_ids: [8001],
    updated_at: '2026-10-15T12:00:00.000Z',
  })
}

async function editBothConfigurationDrafts(page: Page, email = 'release-bot@acme.example') {
  const identity = page.getByRole('form', { name: 'Commit identity and automation', includeHidden: true })
  await settingsTab(page, 'Settings')
  await identity.getByRole('radio', { name: 'Custom', exact: true, includeHidden: true }).check()
  await settingsTab(page, 'Settings')
  await identity.getByLabel('Name').fill('Release Bot')
  await settingsTab(page, 'Settings')
  await identity.getByLabel('Email').fill(email)
  const editor = page.getByLabel('Configuration (JSON)')
  const config = JSON.parse(await editor.inputValue()) as Record<string, unknown>
  await settingsTab(page, 'Advanced')
  await editor.fill(JSON.stringify({ ...config, automerge: { enabled: false } }, null, 2))
  await settingsTab(page, 'Settings')
  return { identity, editor }
}

async function prepareExistingBoardProject(page: Page, name: string): Promise<void> {
  await page.goto('/projects/new')
  await page.getByRole('radio', { name: 'acme', exact: true }).check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Project name').fill(name)
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Control repository').selectOption('8002')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('checkbox', { name: 'acme/api' }).check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('radio', { name: 'Use an existing board number' }).check()
}

async function openProjectReview(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Review', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Review project' })).toBeFocused()
}

test.describe('projects', () => {
  test('advanced configuration help lists limits and read repositories', async ({ page }) => {
    await mockApi(page)
    await page.goto('/projects/p-alpha/advanced')

    const help = page.locator('#config-json-help')
    await expect(help.locator('code', { hasText: /^limits$/ })).toBeVisible()
    await expect(help.locator('code', { hasText: /^read_repos$/ })).toBeVisible()
  })

  test('issue_assignees is kept as a plane key', async ({ page }) => {
    const mock = await mockApi(page)
    const issueAssignees = ['alice', 'carol']
    mock.projects.find((project) => project.id === 'p-alpha')!.config = { issue_assignees: issueAssignees }
    await page.goto('/projects/p-alpha/advanced')

    const config = page.getByRole('form', { name: 'Advanced configuration' })
    await expect(config.locator('code', { hasText: /^issue_assignees$/ })).toBeVisible()
    await expect(config.getByLabel('Configuration (JSON)')).toHaveValue(/"issue_assignees": \[/)
    await config.getByRole('button', { name: 'Save configuration' }).click()

    const patches = mock.mutations().filter((request) => request.method === 'PATCH')
    expect(patches).toHaveLength(1)
    expect(patches[0].body).toEqual({ config: { issue_assignees: issueAssignees } })
  })

  test('saves runner_requires and shows a validation error', async ({ page }) => {
    const mock = await mockApi(page)
    const projectPath = `/api/v1/workspaces/${WS}/projects/p-alpha`
    const runnerRequires = { 'acme/api': ['mobile-ios', 'mobile-android'] }
    await page.goto('/projects/p-alpha/advanced')

    const config = page.getByRole('form', { name: 'Advanced configuration' })
    const editor = config.getByLabel('Configuration (JSON)')
    await expect(config.locator('code', { hasText: /^runner_requires$/ })).toBeVisible()
    await editor.fill(JSON.stringify({ runner_requires: runnerRequires }, null, 2))
    await config.getByRole('button', { name: 'Save configuration' }).click()
    await expect(config.getByRole('status')).toContainText('Saved as version')

    const patches = mock.mutations().filter((request) => request.method === 'PATCH')
    expect(patches).toHaveLength(1)
    expect(patches[0].body).toEqual({ config: { runner_requires: runnerRequires } })

    mock.failures[`PATCH ${projectPath}`] = {
      status: 422,
      detail: 'invalid project config: config:runner_requires.acme/api: unknown capability mobile-windows',
    }
    await editor.fill(JSON.stringify({ runner_requires: { 'acme/api': ['mobile-windows'] } }, null, 2))
    await config.getByRole('button', { name: 'Save configuration' }).click()
    await expect(page.getByLabel('Configuration errors')).toContainText('unknown capability mobile-windows')
  })

  test('project_pages_return_to_projects', async ({ page }) => {
    await mockApi(page)
    const nav = page.getByRole('navigation', { name: 'Main' })
    const projects = nav.getByRole('link', { name: 'Projects' })
    const organisations = nav.getByRole('link', { name: 'Organisations' })
    for (const [path, expected] of [
      ['/projects/p-alpha', '/projects/p-alpha'],
      ['/projects/p-alpha/work', '/projects/p-alpha/jobs'],
      ['/projects/p-alpha/pulls', '/projects/p-alpha/pulls'],
      ['/projects/p-alpha/jobs', '/projects/p-alpha/jobs'],
      ['/projects/p-alpha/about', '/projects/p-alpha/settings'],
      ['/projects/p-alpha/runners', '/projects/p-alpha/runners'],
      ['/projects/p-alpha/members', '/projects/p-alpha/members'],
      ['/projects/p-alpha/advanced', '/projects/p-alpha/advanced'],
      ['/projects/p-alpha/settings', '/projects/p-alpha/settings'],
    ] as const) {
      await page.goto(path)
      await expect(page).toHaveURL(expected)
      await expect(page.locator('a.back-link')).toHaveText('← Projects')
      await expect(page.locator('a.back-link')).toHaveAttribute('href', '/projects')
      await expect(projects).toHaveAttribute('aria-current', 'page')
      await expect(organisations).not.toHaveAttribute('aria-current', 'page')
    }

    await page.goto('/projects/new')
    await expect(page).toHaveURL('/projects/new')
    await expect(projects).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('a.back-link')).toHaveAttribute('href', '/projects')

    // Conversations belong to Chat: the list returns to the project list, a
    // conversation to Chat.
    const chat = nav.getByRole('link', { name: 'Chat' })
    for (const [path, back, label] of [
      ['/projects/p-alpha/authoring', '/projects', '← Projects'],
      ['/projects/p-alpha/authoring/as-open', '/chat', '← Chat'],
    ]) {
      await page.goto(path)
      await expect(page).toHaveURL(path)
      await expect(page.locator('a.back-link')).toHaveText(label)
      await expect(page.locator('a.back-link')).toHaveAttribute('href', back)
      const active = path.endsWith('/authoring') ? projects : chat
      const inactive = path.endsWith('/authoring') ? chat : projects
      await expect(active).toHaveAttribute('aria-current', 'page')
      await expect(inactive).not.toHaveAttribute('aria-current', 'page')
      await expect(organisations).not.toHaveAttribute('aria-current', 'page')
      await page.locator('a.back-link').click()
      await expect(page).toHaveURL(back)
    }
  })

  test('project_creation_opens_new_project', async ({ page }) => {
    await mockApi(page)
    await prepareExistingBoardProject(page, 'US3 created project')
    await page.getByLabel('Organisation board number').fill('1')
    await openProjectReview(page)
    await page.getByRole('button', { name: 'Create project' }).click()
    await expect(page).toHaveURL(/\/projects\/p-us3-created-project$/)
    await expect(page.getByRole('heading', { level: 1, name: 'US3 created project' })).toBeVisible()
  })

  test('project_details_retained', async ({ page }) => {
    const mock = await mockApi(page)
    addProjectSummaryFixture(mock)
    await page.goto('/projects/p-waiting/about')
    await expect(page).toHaveURL('/projects/p-waiting/settings')

    await expect(page.getByRole('heading', { level: 1, name: 'Beta' })).toBeVisible()
    await expect(page.locator('.page-header__text > p')).toContainText(
      'waiting for App access to the control repository',
    )
    await expect(page.locator('main').getByRole('link', { name: 'Projects' })).toHaveAttribute('href', '/projects')
    await expect(page.locator('.page-header').getByRole('link', { name: 'GitHub board (opens GitHub)' })).toHaveAttribute(
      'href',
      'https://github.com/orgs/acme/projects/1',
    )
    await expect(page.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/projects/p-waiting/settings',
    )

    const summary = page.getByRole('region', { name: 'Summary', exact: true })
    await expect(summary.getByRole('link', { name: /acme board #1/ })).toHaveAttribute(
      'href',
      'https://github.com/orgs/acme/projects/1',
    )
    await expect(summary).toContainText('Control repository')
    await expect(summary).toContainText('Repositories')
    await expect(summary).toContainText('Created')
    await expect(summary).toContainText('Updated')
    await expect(summary.locator('dt:has-text("Updated") + dd time')).toHaveAttribute(
      'datetime',
      '2026-10-15T12:00:00.000Z',
    )
    await expect(page.getByRole('heading', { name: 'Flows' })).toBeVisible()
    await expect(page.locator('dt:has-text("ci fix") + dd')).toHaveText('codex · gpt-5 → claude · opus')
    await expect(page.locator('dt:has-text("implement") + dd')).toHaveText(
      'claude · opus → codex → gemini · g-2',
    )
    await expect(page.locator('dt:has-text("pr review") + dd')).toHaveText('claude · sonnet')
    await expect(page.locator('dt:has-text("pre review") + dd')).toHaveText(
      'pre-review disabled (not configured for this project)',
    )
    await expect(page.getByRole('button', { name: 'Delete project' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Resume' })).toHaveCount(0)
    await page.getByRole('navigation', { name: 'Project sections' })
      .getByRole('link', { name: 'Jobs', exact: true }).click()
    await expect(page).toHaveURL('/projects/p-waiting/jobs')
    await expect(page.getByRole('heading', { name: /^Queue/ })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Resume' })).toHaveCount(0)
    await expect(page.locator('.page-header').getByRole('button', { name: 'Sweep now' })).toBeDisabled()
    await expect(page.locator('.page-header').getByRole('button', { name: 'Implement issue' })).toBeDisabled()
    expect(mock.mutations()).toHaveLength(0)
  })

  test('project_detail_recovery', async ({ page }) => {
    const mock = await mockApi(page)
    const listPath = `/api/v1/workspaces/${WS}/projects`
    const detailPath = `${listPath}/p-alpha`

    const releaseDetail = mock.hold(`GET ${detailPath}`)
    await page.goto('/projects/p-alpha/work')
    await expect(page.getByRole('status').filter({ hasText: 'Loading Project…' }).first()).toBeVisible()
    releaseDetail()
    await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()
    mock.failures[`GET ${detailPath}`] = { status: 500, detail: 'project detail unavailable' }
    await page.reload()
    await expect(page.getByRole('alert')).toContainText('project detail unavailable')
    delete mock.failures[`GET ${detailPath}`]
    await page.getByRole('button', { name: 'Retry Project' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()

  })

  test('ux052_us8_s1', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' })
    await page.setViewportSize({ width: 640, height: 450 })
    const reposPath = `/api/v1/workspaces/${WS}/orgs/800/repos`
    const mock = await mockApi(page, {
      failures: { [`GET ${reposPath}`]: { status: 503, detail: 'repository source unavailable' } },
    })
    mock.projects[0].repo_ids = [8001]

    await page.goto('/projects/p-alpha/work')
    await page.getByRole('button', { name: 'Implement issue' }).click()
    const implement = page.getByRole('dialog', { name: 'Implement an issue' })
    const repositoryError = implement.getByRole('alert')
    await expect(repositoryError).toContainText('Autop is temporarily unavailable')
    await expect(implement.getByText('Loading repositories…')).toHaveCount(0)
    await expect(implement.getByRole('button', { name: 'Implement', exact: true })).toBeDisabled()
    const retry = implement.getByRole('button', { name: 'Retry repositories' })
    await retry.focus()
    await expect(retry).toBeFocused()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(mock.mutations()).toEqual([])

    delete mock.failures[`GET ${reposPath}`]
    await retry.click()
    await expect(implement.getByRole('form', { name: 'Implement an issue' })).toBeVisible()
    await expect(implement.getByLabel('Repository')).toHaveValue('8001')
    await implement.getByLabel('Issue number').fill('167')
    await expect(implement.getByRole('button', { name: 'Implement', exact: true })).toBeEnabled()
  })

  // Spec 066 US1 S1.4 supersedes the old background-refresh and FR-021
  // unavailable-selection loops: the modal owns one repository read per open.

  test('ux052_us8_s3', async ({ page }) => {
    const reposPath = `/api/v1/workspaces/${WS}/orgs/800/repos`
    const mock = await mockApi(page, {
      failures: { [`GET ${reposPath}`]: { status: 503, detail: 'repository coverage unavailable' } },
    })
    addWaitingProject(mock)
    const waiting = mock.projects.find((project) => project.id === 'p-waiting')!
    await page.goto('/projects/p-waiting/about')
    await expect(page).toHaveURL('/projects/p-waiting/settings')

    await expect(page.getByText('Repositories could not be loaded.')).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Retry repositories' })).toHaveCount(1)
    const summary = page.getByRole('region', { name: 'Summary' })
    await expect(summary).toBeVisible()
    for (const repoId of new Set([Number(waiting.control_repo_id), ...(waiting.repo_ids as number[])])) {
      await expect(summary).toContainText(`repository ${repoId}`)
    }
    await expect(page.getByRole('heading', { name: 'Flows' })).toBeVisible()
    await expect.poll(() => mock.requests.some((request) =>
      request.method === 'GET' &&
      request.url.pathname === `/api/v1/workspaces/${WS}/projects/p-waiting/routing`,
    )).toBe(true)
    await expect.poll(() => mock.requests.some((request) =>
      request.method === 'GET' &&
      request.url.pathname === `/api/v1/workspaces/${WS}/sweeps` &&
      request.url.searchParams.get('project_id') === 'p-waiting',
    )).toBe(true)
    await expect.poll(() => mock.requests.some((request) =>
      request.method === 'GET' &&
      request.url.pathname === `/api/v1/workspaces/${WS}/jobs` &&
      request.url.searchParams.get('project_id') === 'p-waiting' &&
      request.url.searchParams.get('kind') === 'reap_worktrees',
    )).toBe(true)

    delete mock.failures[`GET ${reposPath}`]
    await page.getByRole('button', { name: 'Retry repositories' }).click()
    await expect(page.getByRole('region', { name: /Waiting for App access/ })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Summary' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Flows' })).toBeVisible()
    await page.getByRole('navigation', { name: 'Project sections' })
      .getByRole('link', { name: 'Jobs', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Implement issue' })).toBeDisabled()
    await expect(page.getByRole('heading', { name: 'Queue' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Jobs', exact: true })).toBeVisible()

    addSharedWorkspace(mock)
    await page.goto('/')
    await selectWorkspace(page, SHARED_WS)
    await expect(page.locator('#workspace-select option:checked')).toContainText('(viewer)')
    await page.evaluate(() => {
      history.pushState(null, '', '/projects/p-waiting/about')
      dispatchEvent(new PopStateEvent('popstate'))
    })
    await expect(page).toHaveURL('/projects/p-waiting/jobs')
    const viewerCoverage = page.getByRole('region', { name: /Waiting for App access/ })
    await expect(viewerCoverage).toBeVisible()

    const viewerReposPath = `/api/v1/workspaces/${SHARED_WS}/orgs/800/repos`
    mock.failures[`GET ${viewerReposPath}`] = { status: 503, detail: 'viewer repository refresh unavailable' }
    await viewerCoverage.getByRole('button', { name: 'Refresh' }).click()

    await expect(page.getByText('Repository choices are stale.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Retry repositories' })).toHaveCount(1)
    for (const name of ['Pause', 'Resume', 'Sweep now', 'Settings', 'Implement']) {
      await expect(
        page.getByRole('button', { name, exact: true }).or(page.getByRole('link', { name, exact: true })),
      ).toHaveCount(0)
    }
    await expect(page.getByRole('heading', { name: 'Plan work' })).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Summary' })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Flows' })).toHaveCount(0)
    expect(mock.mutations()).toEqual([])
  })

  test('ux052_us15_s1 traverses five focused reversible steps without an early project request', async ({ page }) => {
    const mock = await mockApi(page)
    const projectsPath = `/api/v1/workspaces/${WS}/projects`
    await page.goto('/projects/new')

    const progress = page.getByRole('navigation', { name: 'Project creation progress' })
    await expect(progress.getByRole('listitem')).toHaveText(PROJECT_STEP_NAMES)
    await expect(progress).toContainText('Step 1 of 5: Organisation')
    await expect(page.locator('fieldset:visible')).toBeFocused()
    await page.getByRole('radio', { name: 'acme', exact: true }).check()
    await page.getByRole('button', { name: 'Continue' }).focus()
    await page.keyboard.press('Enter')

    await expect(progress).toContainText('Step 2 of 5: Identity')
    await expect(page.locator('fieldset:visible')).toBeFocused()
    await page.getByLabel('Project name').fill('Progressive project')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(progress).toContainText('Step 3 of 5: Control')
    await expect(page.locator('fieldset:visible')).toBeFocused()
    await page.getByRole('button', { name: 'Back' }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByLabel('Project name')).toHaveValue('Progressive project')
    await page.getByRole('button', { name: 'Continue' }).click()

    await page.getByLabel('Control repository').selectOption('8002')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.locator('fieldset:visible')).toBeFocused()
    await page.getByRole('checkbox', { name: 'acme/api' }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(progress).toContainText('Step 5 of 5: Board')
    await expect(page.locator('fieldset:visible')).toBeFocused()
    expect(mock.mutations().filter((request) => request.url.pathname === projectsPath)).toHaveLength(0)

    await page.getByRole('button', { name: 'Back' }).click()
    await expect(page.getByRole('checkbox', { name: 'acme/api' })).toBeChecked()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('radio', { name: 'Use an existing board number' }).check()
    await page.getByLabel('Organisation board number').fill('7')
    await openProjectReview(page)
    await page.getByRole('button', { name: 'Create project' }).click()
    await expect(page).toHaveURL(/\/projects\/p-progressive-project$/)
    expect(mock.mutations().filter((request) => request.url.pathname === projectsPath)).toHaveLength(1)
  })

  test('ux052_us15_s2 keeps invalid choices on their step with authoritative recovery', async ({ page }) => {
    const mock = await mockApi(page)
    addWaitingProject(mock)
    mock.orgs.push({ ...mock.orgs[0], id: 802, login: 'acme-second' })
    await page.goto('/projects/new')

    await expect(page.getByRole('radio', { name: /acme-labs/ })).toBeDisabled()
    await expect(page.getByText('missing Autop Reviewer')).toBeVisible()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('alert')).toContainText('Choose an organisation you own with all three Apps installed')
    await expect(page.getByText('Step 1 of 5: Organisation')).toBeVisible()
    await page.getByRole('radio', { name: 'acme', exact: true }).check()
    await page.getByRole('button', { name: 'Continue' }).click()

    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('alert')).toContainText('Enter a project name and a valid short name')
    await expect(page.getByText('Step 2 of 5: Identity')).toBeVisible()
    await page.getByLabel('Project name').fill('Invalid choices')
    await page.getByLabel('Short name').fill('Not Valid')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('alert')).toContainText('valid short name')
    await page.getByLabel('Short name').fill('invalid-choices')
    await page.getByRole('button', { name: 'Continue' }).click()

    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('alert')).toContainText('Choose a control repository')
    await page.getByLabel('Control repository').selectOption('8005')
    await expect(page.getByRole('status').filter({ hasText: 'will start paused' })).toContainText(
      'not yet reachable by Autop Coder',
    )
    await page.getByRole('button', { name: 'Continue' }).click()

    await expect(page.getByRole('checkbox', { name: /acme\/docs/ })).toBeDisabled()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('alert')).toContainText('covered by all three Apps')
    await page.getByRole('checkbox', { name: 'acme/api' }).check()
    await page.getByRole('button', { name: 'Continue' }).click()

    await expect(page.getByRole('button', { name: 'Review', exact: true })).toBeDisabled()
    await page.getByRole('radio', { name: 'Use an existing board number' }).check()
    const board = page.getByLabel('Organisation board number')
    await board.fill('0')
    await expect(board).toHaveAttribute('aria-invalid', 'true')
    await expect(page.locator('#board-number-error')).toContainText('positive whole number')
    await expect(page.getByRole('button', { name: 'Review', exact: true })).toBeDisabled()
  })

  test('ux052_us15_s3 preserves the draft and locks navigation around retries and side effects', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
    const reposPath = `/api/v1/workspaces/${WS}/orgs/800/repos`
    const controlPath = `/api/v1/workspaces/${WS}/orgs/800/control-repo`
    const boardPath = `/api/v1/workspaces/${WS}/orgs/800/boards`
    const mock = await mockApi(page)
    await page.goto('/projects/new')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Project name').fill('Gamma')
    await page.getByRole('button', { name: 'Continue' }).click()

    await page.getByLabel('Control repository').selectOption('8002')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('checkbox', { name: 'acme/api' }).check()
    await page.getByRole('button', { name: 'Back' }).click()

    mock.failures[`GET ${reposPath}`] = { status: 503, detail: 'GitHub repositories unavailable' }
    await page.getByRole('button', { name: 'Refresh repositories' }).click()

    const controlStep = page.getByRole('group', { name: 'Control repository' })
    await expect(controlStep.getByRole('alert')).toContainText('Autop is temporarily unavailable')
    await expect(controlStep.getByRole('button', { name: 'Try again' })).toBeVisible()
    await expect(page.getByLabel('Control repository')).toHaveValue('8002')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByText('Step 5 of 5: Board')).toBeVisible()
    await page.getByRole('button', { name: 'Back' }).click()

    delete mock.failures[`GET ${reposPath}`]
    const repositoriesStep = page.getByRole('group', { name: 'Repositories' })
    await repositoriesStep.getByRole('button', { name: 'Try again' }).click()
    await expect(repositoriesStep.getByRole('alert')).toHaveCount(0)
    await expect(page.getByRole('checkbox', { name: 'acme/api' })).toBeChecked()
    await page.getByRole('button', { name: 'Back' }).click()
    await expect(page.getByLabel('Control repository')).toHaveValue('8002')
    await page.getByRole('button', { name: 'Back' }).click()
    await expect(page.getByLabel('Project name')).toHaveValue('Gamma')
    await page.getByRole('button', { name: 'Continue' }).click()

    const releaseControl = mock.hold(`POST ${controlPath}`)
    await page.getByRole('button', { name: 'Create gamma-autopilot for me' }).click()
    await expect(page.getByRole('button', { name: 'Back' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
    expect(mock.mutations().filter((request) => request.url.pathname === controlPath)).toHaveLength(1)
    releaseControl()
    await expect(page.getByLabel('Control repository')).toHaveValue('9004')

    await page.getByRole('button', { name: 'Back' }).click()
    await expect(page.getByLabel('Project name')).toHaveValue('Gamma')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('checkbox', { name: 'acme/api' }).check()
    await page.getByRole('button', { name: 'Continue' }).click()

    const releaseBoard = mock.hold(`POST ${boardPath}`)
    await page.getByRole('button', { name: 'Create board' }).click()
    await expect(page.getByRole('button', { name: 'Back' })).toBeDisabled()
    expect(mock.mutations().filter((request) => request.url.pathname === boardPath)).toHaveLength(1)
    releaseBoard()
    await expect(page.getByRole('status').filter({ hasText: 'board #7' })).toBeVisible()

    for (const button of await page.locator('.project-wizard__actions .btn').all()) {
      const box = await button.boundingBox()
      expect(box!.width).toBeGreaterThanOrEqual(44)
      expect(box!.height).toBeGreaterThanOrEqual(44)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)
    expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
    await page.setViewportSize({ width: 640, height: 450 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  })

  test('ux052_us16_s1 reviews every submitted value and returns to the retained draft', async ({ page }) => {
    const mock = await mockApi(page)
    addWaitingProject(mock)
    await page.goto('/projects/new')
    await page.getByRole('radio', { name: 'acme', exact: true }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Project name').fill('Review release')
    await page.getByLabel('Short name').fill('beta')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Control repository').selectOption('8005')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('checkbox', { name: 'acme/api' }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Create board' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'board #7' })).toBeVisible()
    await page.getByRole('radio', { name: 'Use an existing board number' }).check()
    await page.getByLabel('Organisation board number').fill('12')
    await openProjectReview(page)

    const review = page.getByRole('group', { name: 'Review project' })
    for (const value of ['acme', 'Review release', 'beta', 'acme/beta-autopilot', 'acme/api', 'Existing board #12']) {
      await expect(review).toContainText(value)
    }
    await expect(review.getByRole('status')).toContainText(
      'start paused until every Autop App can reach acme/beta-autopilot',
    )
    expect(mock.mutations().filter((request) => request.url.pathname.endsWith('/projects'))).toHaveLength(0)

    await page.getByRole('button', { name: 'Back' }).click()
    await expect(page.getByLabel('Organisation board number')).toHaveValue('12')
    await page.getByRole('button', { name: 'Back' }).click()
    await expect(page.getByRole('checkbox', { name: 'acme/api' })).toBeChecked()
    expect(mock.mutations().filter((request) => request.url.pathname.endsWith('/projects'))).toHaveLength(0)
  })

  test('ux052_us16_s2 sends one project request and locks review navigation while pending', async ({ page }) => {
    const mock = await mockApi(page)
    const projectsPath = `/api/v1/workspaces/${WS}/projects`
    const release = mock.hold(`POST ${projectsPath}`)
    await prepareExistingBoardProject(page, 'Single flight')
    await page.getByLabel('Organisation board number').fill('14')
    await openProjectReview(page)

    const create = page.getByRole('button', { name: 'Create project' })
    await page.getByRole('button', { name: 'Cancel' }).click()
    const warning = page.getByRole('alert').filter({ hasText: 'Discard new project draft?' })
    await expect(create).toBeDisabled()

    // Exercise the handler guards against a stale activation racing the pending render.
    await create.evaluate((button) => {
      const submit = button as HTMLButtonElement
      submit.disabled = false
      submit.click()
      submit.click()
      submit.click()
      submit.disabled = true
    })
    await expect(page.getByRole('button', { name: 'Creating…' })).toBeDisabled()
    await expect(warning.getByRole('button', { name: 'Stay' })).toBeDisabled()
    const discard = warning.getByRole('button', { name: 'Discard and leave' })
    await expect(discard).toBeDisabled()
    await discard.evaluate((button) => {
      const staleDiscard = button as HTMLButtonElement
      staleDiscard.disabled = false
      staleDiscard.click()
    })
    await expect(page).toHaveURL(/\/projects\/new$/)
    await expect(page.getByRole('button', { name: 'Back' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    await page.locator('a.back-link').click()
    await expect(page).toHaveURL(/\/projects\/new$/)
    await expect(page.getByRole('status').filter({ hasText: 'still running' })).toBeVisible()
    await expect.poll(() => mock.mutations().filter((request) => request.url.pathname === projectsPath)).toHaveLength(1)

    release()
    await expect(page).toHaveURL(/\/projects\/p-single-flight$/)
    expect(mock.mutations().filter((request) => request.url.pathname === projectsPath)).toHaveLength(1)
  })

  test('ux052_us16_s3 protects cancellation and refusal drafts but clears session-bound drafts', async ({ page }) => {
    const projectsPath = `POST /api/v1/workspaces/${WS}/projects`
    const mock = await mockApi(page, {
      failures: { [projectsPath]: { status: 422, detail: 'board #19 is unavailable to Autop ATC' } },
    })
    addSharedWorkspace(mock, 'owner')
    const originalWorkspaces = [...mock.workspaces]

    await prepareExistingBoardProject(page, 'Keep this draft')
    await page.getByLabel('Organisation board number').fill('19')
    await page.getByRole('button', { name: 'Cancel' }).click()
    const warning = page.getByRole('alert').filter({ hasText: 'Discard new project draft?' })
    await expect(warning.getByRole('button', { name: 'Stay' })).toBeFocused()
    await warning.getByRole('button', { name: 'Stay' }).click()
    await expect(page.getByLabel('Organisation board number')).toHaveValue('19')
    await page.getByRole('button', { name: 'Cancel' }).click()
    await warning.getByRole('button', { name: 'Discard and leave' }).click()
    await expect(page).toHaveURL(/\/projects$/)

    await page.goto('/projects/new')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Project name').fill('Old workspace draft')
    await selectWorkspace(page, SHARED_WS)
    await expect(page).toHaveURL(/\/$/)
    await selectWorkspace(page, WS)
    await page.goto('/projects/new')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByLabel('Project name')).toHaveValue('')

    await page.getByLabel('Project name').fill('Revoked access draft')
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    mock.workspaces = mock.workspaces.filter((workspace) => workspace.id !== WS)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByText('Revoked access draft')).toHaveCount(0)
    await expect(page.getByRole('alert').filter({ hasText: 'Discard new project draft?' })).toHaveCount(0)

    mock.workspaces = originalWorkspaces
    await page.reload()
    await prepareExistingBoardProject(page, 'Refused project')
    await page.getByLabel('Organisation board number').fill('19')
    await openProjectReview(page)
    await page.getByRole('button', { name: 'Create project' }).click()
    await expect(page.getByRole('alert')).toContainText('board #19 is unavailable to Autop ATC')
    await expect(page.getByRole('group', { name: 'Review project' })).toContainText('Refused project')

    delete mock.failures[projectsPath]
    await page.getByRole('button', { name: 'Create project' }).click()
    await expect(page).toHaveURL(/\/projects\/p-refused-project$/)
  })

  test('wizard enforces one owned org, covered repos and the D41 control repo', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/projects/new')
    // acme-labs lacks the Reviewer App: it cannot be chosen.
    await expect(page.getByRole('radio', { name: /acme-labs/ })).toBeDisabled()
    await expect(page.getByText('missing Autop Reviewer')).toBeVisible()
    await page.getByRole('radio', { name: 'acme', exact: true }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Project name').fill('Alpha Two')
    await expect(page.getByLabel('Short name')).toHaveValue('alpha-two')
    await page.getByLabel('Short name').fill('alpha')
    await page.getByRole('button', { name: 'Continue' }).click()

    const create = page.getByRole('link', { name: /Create alpha-autopilot on GitHub/ })
    const href = new URL((await create.getAttribute('href'))!)
    expect(href.origin + href.pathname).toBe('https://github.com/new')
    expect(href.searchParams.get('owner')).toBe('acme')
    expect(href.searchParams.get('name')).toBe('alpha-autopilot')
    expect(href.searchParams.get('visibility')).toBe('private')
    // The covered control repo is found and preselected.
    await expect(page.getByText('found and covered')).toBeVisible()
    await expect(page.getByLabel('Control repository')).toHaveValue('8003')
    await page.getByRole('button', { name: 'Continue' }).click()

    await expect(page.getByRole('checkbox', { name: /acme\/docs/ })).toBeDisabled()
    await page.getByRole('checkbox', { name: 'acme/api' }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    const review = page.getByRole('button', { name: 'Review', exact: true })
    await expect(review).toBeDisabled()
    await page.getByRole('radio', { name: 'Use an existing board number' }).check()
    await page.getByLabel('Organisation board number').fill('1')
    await openProjectReview(page)
    const submit = page.getByRole('button', { name: 'Create project' })
    await submit.click()
    await expect(page).toHaveURL(/\/projects\/p-alpha$/)
    const post = mock.mutations().find((r) => r.url.pathname === `/api/v1/workspaces/${WS}/projects`)
    expect(post?.body).toEqual({
      name: 'Alpha Two',
      slug: 'alpha',
      org_id: 800,
      board_number: 1,
      control_repo_id: 8003,
      repo_ids: [8001],
      config: {},
    })
  })

  test('create it for me posts the slug with the CSRF token and preselects the repository', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/projects/new')
    await page.getByRole('radio', { name: 'acme', exact: true }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Project name').fill('Gamma')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByText('Not found yet.')).toBeVisible()
    await expect(page.getByRole('link', { name: /create it on GitHub yourself/ })).toBeVisible()
    await expect(page.getByText(/accepts Autop ATC's updated permissions/)).toHaveCount(0)

    const createUrl = `/api/v1/workspaces/${WS}/orgs/800/control-repo`
    const release = mock.hold(`POST ${createUrl}`)
    const create = page.getByRole('button', { name: 'Create gamma-autopilot for me' })
    await create.click()
    // Busy while the plane works: a second click cannot post again.
    await expect(page.getByRole('button', { name: 'Creating…' })).toBeDisabled()
    release()

    const control = page.getByLabel('Control repository')
    await expect(control).toHaveValue('9004')
    await expect(control.locator('option:checked')).toHaveText(
      'acme/gamma-autopilot — not yet covered by Autop Coder, Autop Reviewer',
    )
    await expect(page.getByText('Found, not yet covered by Autop Coder, Autop Reviewer.')).toBeVisible()
    await expect(page.getByRole('button', { name: /for me/ })).toHaveCount(0)
    const notice = page.getByRole('status').filter({ hasText: 'will start paused' })
    await expect(notice.getByRole('link', { name: 'Autop Coder' })).toHaveAttribute(
      'href',
      'https://github.com/organizations/acme/settings/installations/2',
    )
    await expect(notice.getByRole('link', { name: 'Autop Reviewer' })).toHaveAttribute(
      'href',
      'https://github.com/organizations/acme/settings/installations/3',
    )
    const posts = mock.mutations().filter((r) => r.url.pathname === createUrl)
    expect(posts).toHaveLength(1)
    expect(posts[0].body).toEqual({ slug: 'gamma' })
    expect(posts[0].headers['x-csrf-token']).toBe(CSRF)
  })

  test('the project cannot be submitted while its control repository is being created', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/projects/new')
    await page.getByRole('radio', { name: 'acme', exact: true }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Project name').fill('Gamma')
    await page.getByRole('button', { name: 'Continue' }).click()
    // Another control repository is chosen first, so the form is otherwise complete.
    await page.getByLabel('Control repository').selectOption('8003')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('checkbox', { name: 'acme/api' }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('radio', { name: 'Use an existing board number' }).check()
    await page.getByLabel('Organisation board number').fill('1')
    await page.getByRole('button', { name: 'Back' }).click()
    await page.getByRole('button', { name: 'Back' }).click()

    const release = mock.hold(`POST /api/v1/workspaces/${WS}/orgs/800/control-repo`)
    await page.getByRole('button', { name: 'Create gamma-autopilot for me' }).click()
    await expect(page.getByRole('button', { name: 'Creating…' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Back' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
    const projectsUrl = `/api/v1/workspaces/${WS}/projects`
    expect(mock.mutations().filter((r) => r.url.pathname === projectsUrl)).toHaveLength(0)
    await expect(page).toHaveURL(/\/projects\/new$/)
    release()

    // The created repository replaces the earlier choice and is what gets bound.
    await expect(page.getByLabel('Control repository')).toHaveValue('9004')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await openProjectReview(page)
    await page.getByRole('button', { name: 'Create project' }).click()
    await expect(page).toHaveURL(/\/projects\/p-gamma$/)
    const posts = mock.mutations().filter((r) => r.url.pathname === projectsUrl)
    expect(posts).toHaveLength(1)
    expect(posts[0].body).toMatchObject({ slug: 'gamma', control_repo_id: 9004 })
  })

  test('an organisation without the permission shows the acceptance hint instead of the action', async ({ page }) => {
    const mock = await mockApi(page)
    mock.orgs[0].can_create_control_repo = false
    await page.goto('/projects/new')
    await page.getByRole('radio', { name: 'acme', exact: true }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Project name').fill('Gamma')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('link', { name: /Create gamma-autopilot on GitHub/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /for me/ })).toHaveCount(0)
    await expect(page.getByText(/Autop can create it for you once acme/)).toBeVisible()
    await expect(page.getByRole('link', { name: /accepts Autop ATC's updated permissions/ })).toHaveAttribute(
      'href',
      'https://github.com/organizations/acme/settings/installations/1',
    )
    expect(mock.mutations()).toHaveLength(0)
  })

  test('an uncovered control repository can be submitted and the form says the project starts paused', async ({
    page,
  }) => {
    const mock = await mockApi(page)
    addWaitingProject(mock)
    await page.goto('/projects/new')
    await page.getByRole('radio', { name: 'acme', exact: true }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Project name').fill('Beta Two')
    await page.getByLabel('Short name').fill('beta')
    await page.getByRole('button', { name: 'Continue' }).click()
    // Found: the offer gives way to the existing repository, preselected.
    await expect(page.getByRole('button', { name: /for me/ })).toHaveCount(0)
    await expect(page.getByLabel('Control repository')).toHaveValue('8005')
    const notice = page.getByRole('status').filter({ hasText: 'The project will start paused until they cover it.' })
    await expect(notice).toContainText('acme/beta-autopilot is not yet reachable by Autop Coder')
    await expect(notice.getByRole('link')).toHaveText([/Autop Coder/, /Autop Reviewer/])
    await page.getByRole('button', { name: 'Continue' }).click()
    // Product repositories still need all three Apps.
    await expect(page.getByRole('checkbox', { name: /acme\/beta-autopilot/ })).toBeDisabled()
    await page.getByRole('checkbox', { name: 'acme/api' }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('radio', { name: 'Use an existing board number' }).check()
    await page.getByLabel('Organisation board number').fill('1')
    await openProjectReview(page)
    await page.getByRole('button', { name: 'Create project' }).click()
    await expect(page).toHaveURL(/\/projects\/p-beta$/)
    const post = mock.mutations().find((r) => r.url.pathname === `/api/v1/workspaces/${WS}/projects`)
    expect(post?.body).toMatchObject({ slug: 'beta', control_repo_id: 8005, repo_ids: [8001] })
    // The new project opens on Jobs, paused, with the coverage gap visible there.
    await expect(page.locator('.page-header__text > p')).toContainText(
      'waiting for App access to the control repository',
    )
    await expect(page).toHaveURL(/\/projects\/p-beta$/)
    await expect(page.getByRole('heading', { name: 'Waiting for App access to acme/beta-autopilot' })).toBeVisible()
  })

  test('a project waiting for coverage shows the gap, links, Refresh and no Resume', async ({ page }) => {
    const mock = await mockApi(page)
    addWaitingProject(mock)
    await page.goto('/projects')
    const row = page.getByRole('list', { name: 'Projects', exact: true }).getByRole('listitem').filter({ hasText: 'Beta' })
    await expect(row).toContainText('paused')
    await expect(row).toContainText('2 repositories')
    await expect(page.getByText('Paused: waiting for App access to the control repository')).toHaveCount(0)

    await page.goto('/projects/p-waiting')
    await expect(page.getByText('· waiting for App access to the control repository')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Resume' })).toHaveCount(0)
    const panel = page.getByRole('region', { name: 'Waiting for App access to acme/beta-autopilot' })
    await expect(panel.getByRole('listitem')).toHaveCount(3)
    await expect(panel.getByRole('listitem').filter({ hasText: 'Autop ATC' })).toContainText('✓')
    await expect(panel.getByRole('link', { name: /Add acme\/beta-autopilot to Autop Coder/ })).toHaveAttribute(
      'href',
      'https://github.com/organizations/acme/settings/installations/2',
    )
    await expect(panel.getByRole('link', { name: /Add acme\/beta-autopilot to Autop Reviewer/ })).toHaveAttribute(
      'href',
      'https://github.com/organizations/acme/settings/installations/3',
    )
    await expect(page.getByRole('button', { name: 'Resume' })).toHaveCount(0)

    // The plane activates the project once every App covers the repository.
    const control = mock.repos[800].find((r) => r.id === 8005)!
    Object.assign(control, { coverage: { atc: true, coder: true, reviewer: true }, covered: true })
    Object.assign(mock.projects.find((p) => p.id === 'p-waiting')!, { status: 'active', paused_reason: null })
    await panel.getByRole('button', { name: 'Refresh' }).click()
    await expect(panel).toHaveCount(0)
    await expect(page.locator('.page-header__text .badge')).toHaveText('active')
    await expect(page.getByText('· waiting for App access to the control repository')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Resume' })).toHaveCount(0)
    expect(mock.mutations()).toHaveLength(0)
  })

  test('shows a server refusal on create', async ({ page }) => {
    await mockApi(page, {
      failures: {
        [`POST /api/v1/workspaces/${WS}/projects`]: {
          status: 422,
          detail: 'board #9 is not a Projects board of acme that Autop ATC can access',
        },
      },
    })
    await page.goto('/projects/new')
    await page.getByRole('radio', { name: 'acme', exact: true }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Project name').fill('Beta')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Control repository').selectOption('8002')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('checkbox', { name: 'acme/api' }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('radio', { name: 'Use an existing board number' }).check()
    await page.getByLabel('Organisation board number').fill('9')
    await openProjectReview(page)
    await page.getByRole('button', { name: 'Create project' }).click()
    await expect(page.getByRole('alert')).toContainText('board #9 is not a Projects board of acme')
  })

  test('wizard: create a board for me fills the number and links the board', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/projects/new')
    await page.getByRole('radio', { name: 'acme', exact: true }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Project name').fill('Gamma')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Control repository').selectOption('8002')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('checkbox', { name: 'acme/api' }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('radio', { name: 'Create a board for me (recommended)' })).toBeChecked()
    await expect(
      page.locator('p', { hasText: "A board named Gamma with Autop's Status and Priority fields will be created on acme." }),
    ).toBeVisible()
    const review = page.getByRole('button', { name: 'Review', exact: true })
    await expect(review).toBeDisabled()

    // While the create runs, the organisation and the mode stay as they are.
    const release = mock.hold(`POST /api/v1/workspaces/${WS}/orgs/800/boards`)
    await page.getByRole('button', { name: 'Create board' }).click()
    await expect(page.getByRole('button', { name: 'Creating board…' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Back' })).toBeDisabled()
    await expect(page.getByRole('radio', { name: 'Use an existing board number' })).toBeDisabled()
    release()
    const createBoard = page.getByRole('button', { name: 'Create board' })
    await expect(page.getByRole('status').filter({ hasText: 'board #7' })).toBeVisible()
    await expect(page.getByText('A board named Gamma')).toHaveCount(0)
    await expect(page.getByRole('link', { name: /^Gamma/ })).toHaveAttribute(
      'href',
      'https://github.com/orgs/acme/projects/7',
    )
    await expect(createBoard).toBeDisabled()
    const creates = mock.mutations().filter((r) => r.url.pathname === `/api/v1/workspaces/${WS}/orgs/800/boards`)
    expect(creates.map((r) => r.body)).toEqual([{ title: 'Gamma' }])
    // The number field holds the created board's number in either mode.
    await page.getByRole('radio', { name: 'Use an existing board number' }).check()
    await expect(page.getByLabel('Organisation board number')).toHaveValue('7')
    await page.getByRole('radio', { name: 'Create a board for me (recommended)' }).check()

    await openProjectReview(page)
    const submit = page.getByRole('button', { name: 'Create project' })
    await submit.click()
    await expect(page).toHaveURL(/\/projects\/p-gamma$/)
    const post = mock.mutations().find((r) => r.url.pathname === `/api/v1/workspaces/${WS}/projects`)
    expect(post?.body).toMatchObject({ name: 'Gamma', org_id: 800, board_number: 7 })
  })

  test('wizard: a refused board creation shows the message and leaves the number empty', async ({ page }) => {
    const boards = `POST /api/v1/workspaces/${WS}/orgs/800/boards`
    const mock = await mockApi(page, {
      failures: { [boards]: { status: 422, detail: 'Autop ATC cannot create boards on acme' } },
    })
    await page.goto('/projects/new')
    await page.getByRole('radio', { name: 'acme', exact: true }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Project name').fill('Delta')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Control repository').selectOption('8002')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('checkbox', { name: 'acme/api' }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    const createBoard = page.getByRole('button', { name: 'Create board' })
    await createBoard.click()
    await expect(page.getByRole('alert')).toContainText('Autop ATC cannot create boards on acme')
    await expect(page.getByRole('status').filter({ hasText: 'board #' })).toHaveCount(0)
    await expect(createBoard).toBeEnabled()
    await expect(page.getByRole('button', { name: 'Review', exact: true })).toBeDisabled()
    await page.getByRole('radio', { name: 'Use an existing board number' }).check()
    await expect(page.getByLabel('Organisation board number')).toHaveValue('')

    // A retry once the plane accepts creates the board.
    delete mock.failures[boards]
    await page.getByRole('radio', { name: 'Create a board for me (recommended)' }).check()
    await createBoard.click()
    await expect(page.getByRole('status').filter({ hasText: 'board #7' })).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Review', exact: true })).toBeEnabled()
  })

  test('wizard: a created board survives a refused project create', async ({ page }) => {
    const projects = `POST /api/v1/workspaces/${WS}/projects`
    const mock = await mockApi(page, {
      failures: { [projects]: { status: 422, detail: 'control repository acme/web is not covered' } },
    })
    // A partial board and an untrusted URL: the note shows, the link is built here.
    mock.boardCreate = { url: 'https://evil.example/board', error: 'Priority: the field could not be created' }
    await page.goto('/projects/new')
    await page.getByRole('radio', { name: 'acme', exact: true }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Project name').fill('Epsilon')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Control repository').selectOption('8002')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('checkbox', { name: 'acme/api' }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Create board' }).click()
    await expect(page.getByText('Priority: the field could not be created')).toBeVisible()
    await expect(page.getByRole('link', { name: /^Epsilon/ })).toHaveAttribute(
      'href',
      'https://github.com/orgs/acme/projects/7',
    )

    await openProjectReview(page)
    const submit = page.getByRole('button', { name: 'Create project' })
    await submit.click()
    await expect(page.getByRole('alert')).toContainText('control repository acme/web is not covered')
    await expect(page.getByRole('group', { name: 'Review project' })).toContainText('Epsilon (#7)')
    await page.getByRole('button', { name: 'Back' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'board #7' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Create board' })).toBeDisabled()
    await openProjectReview(page)

    delete mock.failures[projects]
    await submit.click()
    await expect(page).toHaveURL(/\/projects\/p-epsilon$/)
    const boardPosts = mock.mutations().filter((r) => r.url.pathname === `/api/v1/workspaces/${WS}/orgs/800/boards`)
    expect(boardPosts).toHaveLength(1)
    const posts = mock.mutations().filter((r) => r.url.pathname === `/api/v1/workspaces/${WS}/projects`)
    expect(posts.map((r) => (r.body as { board_number: number }).board_number)).toEqual([7, 7])
  })

  test('detail: pause, resume, sweep now and trigger implement', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/projects/p-alpha/about')
    await expect(page).toHaveURL('/projects/p-alpha/settings')
    await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()
    await expect(page.getByText('acme/alpha-autopilot')).toBeVisible()
    await expect(page.getByText('pre-review disabled')).toBeVisible()
    // Escalations are on Overview only (spec 010): no block here.
    await expect(page.getByRole('region', { name: 'Summary', exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Needs a human' })).toHaveCount(0)
    // Pausing is a Settings task; Sweep now is a persistent heading action.
    await expect(page.getByRole('button', { name: 'Pause' })).toHaveCount(0)
    await expect(page.locator('.page-header').getByRole('button', { name: 'Sweep now' })).toBeVisible()

    await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Settings', exact: true }).click()
    const dispatch = page.getByRole('region', { name: 'Dispatch' })
    await dispatch.getByRole('button', { name: 'Pause project' }).click()
    await page.getByRole('button', { name: 'Pause project' }).click()
    await expect(dispatch.getByRole('status').filter({ hasText: 'Project paused' })).toBeVisible()
    // Focus lands on the way back out.
    const resume = dispatch.getByRole('button', { name: 'Resume project' })
    await expect(resume).toBeFocused()
    await expect(dispatch.getByRole('button', { name: 'Pause project' })).toHaveCount(0)
    await resume.click()
    await expect(dispatch.getByRole('status').filter({ hasText: 'Project resumed' })).toBeVisible()
    await expect(dispatch.getByRole('button', { name: 'Pause project' })).toBeVisible()
    const patches = mock.mutations().filter((r) => r.method === 'PATCH').map((r) => r.body)
    expect(patches).toEqual([
      { status: 'paused', paused_reason: 'paused from the console' },
      { status: 'active', paused_reason: null },
    ])

    // Sweep now remains available in the heading on every project tab.
    await page.locator('.page-header').getByRole('button', { name: 'Sweep now' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Sweep requested' })).toBeVisible()

    await page.getByRole('button', { name: 'Implement issue' }).click()
    await page.getByLabel('Issue number').fill('64')
    await page.getByRole('button', { name: 'Implement', exact: true }).click()
    await expect(page).toHaveURL(/\/jobs\/j-new$/)
    const job = mock.mutations().find((r) => r.url.pathname.endsWith('/projects/p-alpha/jobs'))
    expect(job?.body).toEqual({ kind: 'implement', repo_id: 8001, issue: 64 })
  })

  test('ux052_us2_s1 accepts complete safe positive integers without truncation', async ({ page }) => {
    const mock = await mockApi(page)
    const safe = '9007199254740991'

    await page.goto('/projects/p-alpha/work')
    await page.getByRole('button', { name: 'Implement issue' }).click()
    await page.getByLabel('Issue number').fill(`  ${safe}  `)
    await page.getByRole('button', { name: 'Implement', exact: true }).click()
    await expect.poll(() => mock.mutations().find((r) => r.url.pathname.endsWith('/projects/p-alpha/jobs'))?.body).toMatchObject({
      issue: Number.MAX_SAFE_INTEGER,
    })

    await page.goto('/projects/p-alpha/settings')
    await page.getByLabel('Board number').fill(` ${safe} `)
    await page.getByRole('button', { name: 'Save details' }).click()
    await expect.poll(() => mock.mutations().find((r) => r.method === 'PATCH')?.body).toEqual({ board_number: Number.MAX_SAFE_INTEGER })

    await prepareExistingBoardProject(page, 'Safe integer')
    await page.getByLabel('Organisation board number').fill(`  ${safe}  `)
    await openProjectReview(page)
    await page.getByRole('button', { name: 'Create project' }).click()
    await expect.poll(() => mock.mutations().find((r) => r.url.pathname === `/api/v1/workspaces/${WS}/projects`)?.body)
      .toMatchObject({ board_number: Number.MAX_SAFE_INTEGER })
  })

  test('ux052_us2_s2 rejects every malformed positive integer with an associated error', async ({ page }) => {
    const mock = await mockApi(page)
    const invalid = ['0', '-1', '01', '1.5', '1e2', '1abc', '', '9007199254740992']

    await page.goto('/projects/p-alpha/work')
    await page.getByRole('button', { name: 'Implement issue' }).click()
    const issue = page.getByLabel('Issue number')
    for (const value of invalid) {
      await issue.fill(value === '' ? '1' : value)
      if (value === '') await issue.fill('')
      await expect(issue).toHaveAttribute('aria-describedby', 'impl-issue-error')
      await expect(page.locator('#impl-issue-error')).toContainText('positive whole number')
      await issue.press('Enter')
    }
    expect(mock.mutations().filter((r) => r.url.pathname.endsWith('/projects/p-alpha/jobs'))).toHaveLength(0)

    await page.goto('/projects/p-alpha/settings')
    const settingsBoard = page.getByLabel('Board number')
    for (const value of invalid) {
      await settingsBoard.fill(value)
      await expect(settingsBoard).toHaveAttribute('aria-describedby', 's-board-help s-board-error')
      await expect(page.locator('#s-board-error')).toContainText('without leading zeros')
      await settingsBoard.press('Enter')
    }
    expect(mock.mutations().filter((r) => r.method === 'PATCH')).toHaveLength(0)

    await prepareExistingBoardProject(page, 'Invalid integer')
    const newBoard = page.getByLabel('Organisation board number')
    for (const value of invalid) {
      await newBoard.fill(value === '' ? '1' : value)
      if (value === '') await newBoard.fill('')
      await expect(newBoard).toHaveAttribute('aria-describedby', /board-number-error/)
      await expect(page.locator('#board-number-error')).toContainText('9,007,199,254,740,991')
      await newBoard.press('Enter')
    }
    expect(mock.mutations().filter((r) => r.url.pathname === `/api/v1/workspaces/${WS}/projects`)).toHaveLength(0)

    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
    await newBoard.focus()
    await expect(newBoard).toBeFocused()
    for (const viewport of [{ width: 640, height: 450 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport)
      await expect(page.locator('#board-number-error')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    }
  })

  test('ux052_us2_s3 keeps all server problems and valid entered values visible', async ({ page }) => {
    const problems = [
      { loc: ['body', 'value'], msg: 'first server problem' },
      { loc: ['body', 'other'], msg: 'second server problem' },
    ]
    const jobPath = `POST /api/v1/workspaces/${WS}/projects/p-alpha/jobs`
    const patchPath = `PATCH /api/v1/workspaces/${WS}/projects/p-alpha`
    const createPath = `POST /api/v1/workspaces/${WS}/projects`
    const mock = await mockApi(page, { failures: { [jobPath]: { status: 422, detail: problems } } })

    await page.goto('/projects/p-alpha/work')
    await page.getByRole('button', { name: 'Implement issue' }).click()
    await page.getByLabel('Issue number').fill(' 42 ')
    await page.getByRole('button', { name: 'Implement', exact: true }).click()
    await expect(page.getByRole('alert').getByRole('listitem')).toHaveText([
      'value: first server problem',
      'other: second server problem',
    ])
    await expect(page.getByLabel('Issue number')).toHaveValue(' 42 ')

    delete mock.failures[jobPath]
    mock.failures[patchPath] = { status: 422, detail: problems }
    await page.goto('/projects/p-alpha/settings')
    await page.getByLabel('Board number').fill(' 42 ')
    await page.getByRole('button', { name: 'Save details' }).click()
    await expect(page.getByRole('alert').getByRole('listitem')).toHaveCount(2)
    await expect(page.getByLabel('Board number')).toHaveValue(' 42 ')

    delete mock.failures[patchPath]
    mock.failures[createPath] = { status: 422, detail: problems }
    await prepareExistingBoardProject(page, 'Refused integer')
    await page.getByLabel('Organisation board number').fill(' 42 ')
    await openProjectReview(page)
    await page.getByRole('button', { name: 'Create project' }).click()
    await expect(page.getByRole('alert').getByRole('listitem')).toHaveText([
      'value: first server problem',
      'other: second server problem',
    ])
    await page.getByRole('button', { name: 'Back' }).click()
    await expect(page.getByLabel('Organisation board number')).toHaveValue(' 42 ')
  })

  test('config editor shows every server validation problem', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/projects/p-alpha/settings')
    const editor = page.getByLabel('Configuration (JSON)')
    await expect(editor).toHaveValue(/pr_review/)
    await settingsTab(page, 'Advanced')
    await editor.fill('{"scheduler": ')
    await settingsTab(page, 'Advanced')
    await page.getByRole('button', { name: 'Save configuration' }).click()
    await expect(page.getByText(/Not valid JSON/)).toBeVisible()
    expect(mock.mutations()).toHaveLength(0)

    await settingsTab(page, 'Advanced')
    await editor.fill('{"scheduler": {"engine": "llm"}}')
    await settingsTab(page, 'Advanced')
    await page.getByRole('button', { name: 'Save configuration' }).click()
    const alert = page.getByRole('alert').filter({ hasText: 'The project config was refused' })
    await expect(alert.getByRole('listitem')).toHaveCount(2)
    await expect(alert).toContainText("unknown flow 'review'")

    await settingsTab(page, 'Advanced')
    await editor.fill('{"scheduler": {"poll_minutes": 15}}')
    await settingsTab(page, 'Advanced')
    await page.getByRole('button', { name: 'Save configuration' }).click()
    await expect(page.getByText('Saved as version 4.')).toBeVisible()
  })

  test('ux052_us12_s1 groups owner settings with project facts first', async ({ page }) => {
    await mockApi(page)
    await page.goto('/projects/p-alpha/settings')
    const panel = page.getByRole('region', { name: 'Board connection' })
    await expect(panel.getByText('Ready: every field Autop needs is present.')).toBeVisible()
    await expect(panel.getByRole('link', { name: /acme board #1/ })).toHaveAttribute(
      'href',
      'https://github.com/orgs/acme/projects/1',
    )
    await expect(panel.getByRole('button', { name: 'Repair board' })).toHaveCount(0)
    // Read-only facts lead the existing task groups; deletion lives on Advanced.
    await expect(page.locator('main h2:visible')).toHaveText([
      'Summary',
      'Flows',
      'General',
      'Project audit',
      'Board connection',
      'Commit identity and automation',
      'Dispatch',
    ])
    await expect(page.getByRole('region', { name: 'Danger zone' })).toBeHidden()
    await expect(page.getByRole('button', { name: 'Delete project' })).toBeHidden()
  })

  test('ux052_us12_s2 keeps Overview, Jobs and viewer management read-only', async ({ page }) => {
    const mock = await mockApi(page)
    mock.workspaces[0].role = 'viewer'

    for (const path of ['/projects/p-alpha', '/projects/p-alpha/work']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Delete project' })).toHaveCount(0)
      await expect(page.getByLabel('Project short name')).toHaveCount(0)
      await expect(page.getByRole('link', { name: 'Settings', exact: true })).toHaveCount(0)
    }
    await expect(page.getByRole('button', { name: 'Implement' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Implement issue' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Pause' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Sweep now' })).toHaveCount(0)

    for (const path of ['/projects/p-alpha/settings', '/projects/new', '/projects/p-alpha/authoring']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1, name: 'Read-only workspace' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Delete project' })).toHaveCount(0)
      await expect(page.locator('main form')).toHaveCount(0)
    }
    expect(mock.mutations()).toHaveLength(0)
  })

  test('settings: missing fields are listed with a repair button', async ({ page }) => {
    const mock = await mockApi(page)
    addBoardGaps(mock)
    await page.goto('/projects/p-alpha/settings')
    const panel = page.getByRole('region', { name: 'Board connection' })
    await expect(panel.getByRole('listitem')).toHaveText([
      'Status: missing Ready for Review, Blocked',
      'Priority: field missing (P0, P1, P2, P3)',
    ])
    await expect(panel.getByRole('button', { name: 'Repair board' })).toBeVisible()
    await expect(panel.getByText(/^Ready:/)).toHaveCount(0)
  })

  test('settings: a closed board with gaps keeps the gap list beside the warning', async ({ page }) => {
    const mock = await mockApi(page)
    addBoardGaps(mock)
    mock.boardClosed.add('p-alpha')
    await page.goto('/projects/p-alpha/settings')
    const panel = page.getByRole('region', { name: 'Board connection' })
    await expect(panel.getByText('The board is closed on GitHub; reopen it so Autop can use it.')).toBeVisible()
    await expect(panel.getByRole('listitem')).toHaveText([
      'Status: missing Ready for Review, Blocked',
      'Priority: field missing (P0, P1, P2, P3)',
    ])
    await expect(panel.getByText(/^Ready:/)).toHaveCount(0)
    // The API refuses to repair a closed board, so no button invites it.
    await expect(panel.getByRole('button', { name: 'Repair board' })).toHaveCount(0)
  })

  test('settings: a closed board without gaps shows only the warning', async ({ page }) => {
    const mock = await mockApi(page)
    mock.boardClosed.add('p-alpha')
    await page.goto('/projects/p-alpha/settings')
    const panel = page.getByRole('region', { name: 'Board connection' })
    await expect(panel.getByText('The board is closed on GitHub; reopen it so Autop can use it.')).toBeVisible()
    await expect(panel.getByRole('listitem')).toHaveCount(0)
    await expect(panel.getByText(/^Ready:/)).toHaveCount(0)
    await expect(panel.getByRole('button', { name: 'Repair board' })).toHaveCount(0)
  })

  test('settings: repair reports what was added and re-reads health', async ({ page }) => {
    const mock = await mockApi(page)
    addBoardGaps(mock)
    const health = `/api/v1/workspaces/${WS}/projects/p-alpha/board/health`
    await page.goto('/projects/p-alpha/settings')
    const panel = page.getByRole('region', { name: 'Board connection' })
    await panel.getByRole('button', { name: 'Repair board' }).click()
    await expect(panel.getByRole('status')).toHaveText(
      'Added: Status: +Ready for Review, +Blocked; Priority: created P0, P1, P2, P3',
    )
    await expect(panel.getByText('Ready: every field Autop needs is present.')).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Repair board' })).toHaveCount(0)
    const repairs = mock.mutations().filter((r) => r.url.pathname.endsWith('/projects/p-alpha/board/repair'))
    expect(repairs).toHaveLength(1)
    expect(repairs[0].headers['x-csrf-token']).toBeTruthy()
    expect(mock.requests.filter((r) => r.method === 'GET' && r.url.pathname === health)).toHaveLength(2)
  })

  test('settings: a refused repair shows the message inside the panel', async ({ page }) => {
    const mock = await mockApi(page)
    addBoardGaps(mock)
    const health = `GET /api/v1/workspaces/${WS}/projects/p-alpha/board/health`
    mock.failures[health] = { status: 422, detail: 'board #1 is not a Projects board of acme that Autop ATC can access' }
    await page.goto('/projects/p-alpha/settings')
    const panel = page.getByRole('region', { name: 'Board connection' })
    await expect(panel.getByRole('alert')).toContainText('board #1 is not a Projects board of acme')
    await expect(page.getByRole('alert')).toHaveCount(1)
    await expect(page.getByLabel('Board number')).toHaveValue('1')
    await expect(page.getByLabel('Configuration (JSON)')).toHaveValue(/pr_review/)

    delete mock.failures[health]
    await panel.getByRole('button', { name: 'Try again' }).click()
    await expect(panel.getByRole('button', { name: 'Repair board' })).toBeVisible()

    mock.failures[`POST /api/v1/workspaces/${WS}/projects/p-alpha/board/repair`] = {
      status: 422,
      detail: 'board #1 is closed',
    }
    await panel.getByRole('button', { name: 'Repair board' }).click()
    await expect(panel.getByRole('alert')).toContainText('board #1 is closed')
    await expect(page.getByRole('alert')).toHaveCount(1)
    await expect(panel.getByRole('listitem')).toHaveCount(2)
    await expect(panel.getByRole('button', { name: 'Repair board' })).toBeEnabled()
    await expect(page.getByText('Saved')).toHaveCount(0)
  })

  test('settings: 404, 502 and 503 refusals stay inside the panel', async ({ page }) => {
    const mock = await mockApi(page)
    addBoardGaps(mock)
    const health = `GET /api/v1/workspaces/${WS}/projects/p-alpha/board/health`
    const repair = `POST /api/v1/workspaces/${WS}/projects/p-alpha/board/repair`
    mock.failures[health] = { status: 404, detail: 'board #1 was not found in acme' }
    await page.goto('/projects/p-alpha/settings')
    const panel = page.getByRole('region', { name: 'Board connection' })
    await expect(panel.getByRole('alert')).toHaveText(/board #1 was not found in acme/)
    await expect(page.getByRole('alert')).toHaveCount(1)
    await expect(page.getByRole('heading', { name: 'Not found' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Back to overview' })).toHaveCount(0)
    await expect(page.getByLabel('Board number')).toHaveValue('1')
    await expect(page.getByLabel('Configuration (JSON)')).toHaveValue(/pr_review/)

    mock.failures[health] = { status: 502, detail: 'GitHub GraphQL timed out reading board #1' }
    await panel.getByRole('button', { name: 'Try again' }).click()
    await expect(panel.getByRole('alert')).toHaveText(/GitHub GraphQL timed out reading board #1/)
    await expect(page.getByRole('alert')).toHaveCount(1)
    await expect(page.locator('.banner')).toHaveCount(0)

    delete mock.failures[health]
    await panel.getByRole('button', { name: 'Try again' }).click()
    await expect(panel.getByRole('button', { name: 'Repair board' })).toBeVisible()

    mock.failures[repair] = { status: 503, detail: 'state store unavailable; repair not attempted' }
    await panel.getByRole('button', { name: 'Repair board' }).click()
    await expect(panel.getByRole('alert')).toHaveText(/state store unavailable; repair not attempted/)
    await expect(page.getByRole('alert')).toHaveCount(1)
    await expect(page.locator('.banner')).toHaveCount(0)
    await expect(panel.getByRole('listitem')).toHaveCount(2)

    mock.failures[repair] = { status: 404, detail: 'board #1 was not found in acme' }
    await panel.getByRole('button', { name: 'Repair board' }).click()
    await expect(panel.getByRole('alert')).toHaveText(/board #1 was not found in acme/)
    await expect(page.getByRole('alert')).toHaveCount(1)
    await expect(page.getByRole('heading', { name: 'Not found' })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'General' })).toBeVisible()
  })

  test('settings: saving a new board number re-reads health', async ({ page }) => {
    const mock = await mockApi(page)
    const health = `/api/v1/workspaces/${WS}/projects/p-alpha/board/health`
    await page.goto('/projects/p-alpha/settings')
    const panel = page.getByRole('region', { name: 'Board connection' })
    await expect(panel.getByText('Ready: every field Autop needs is present.')).toBeVisible()
    // Board #5 is a hand-made board missing Autop's options.
    addBoardGaps(mock)
    await page.getByLabel('Board number').fill('5')
    await page.getByRole('button', { name: 'Save details' }).click()
    await expect(page.getByText('Saved.')).toBeVisible()
    await expect(panel.getByRole('link', { name: /acme board #5/ })).toHaveAttribute(
      'href',
      'https://github.com/orgs/acme/projects/5',
    )
    await expect(panel.getByRole('listitem')).toHaveCount(2)
    const patch = mock.mutations().find((r) => r.method === 'PATCH')
    expect(patch?.body).toEqual({ board_number: 5 })
    expect(mock.requests.filter((r) => r.method === 'GET' && r.url.pathname === health)).toHaveLength(2)
  })

  for (const outcome of ['success', 'refusal'] as const) {
    test(`settings: delayed General save locks every field through ${outcome}`, async ({ page }) => {
      const mock = await mockApi(page)
      const patchKey = `PATCH /api/v1/workspaces/${WS}/projects/p-alpha`
      const release = mock.hold(patchKey)
      if (outcome === 'refusal') {
        mock.failures[patchKey] = { status: 422, detail: 'Project details refused.' }
      }
      await page.goto('/projects/p-alpha/settings')
      const general = page.getByRole('form', { name: 'General' })
      const name = general.getByLabel('Project name')
      await name.fill('Saved Alpha')
      await general.getByLabel('Board number').fill('5')
      await general.getByRole('button', { name: 'Save details' }).click()

      const fields = general.locator('input, select')
      for (const field of await fields.all()) await expect(field).toBeDisabled()
      await expect(general.getByRole('button', { name: 'Saving details…' })).toBeDisabled()
      await expect.poll(() => mock.mutations().filter((request) => request.method === 'PATCH')).toHaveLength(1)
      expect(mock.mutations().find((request) => request.method === 'PATCH')?.body).toEqual({
        name: 'Saved Alpha', board_number: 5,
      })

      release()
      if (outcome === 'success') await expect(general.getByRole('status')).toHaveText('Saved.')
      else await expect(general.getByRole('alert')).toContainText('Project details refused.')
      for (const field of await fields.all()) await expect(field).toBeEnabled()
      await expect(name).toHaveValue('Saved Alpha')
      await expect(general.getByLabel('Board number')).toHaveValue('5')
      await name.fill('Next Alpha draft')
      await page.getByRole('navigation', { name: 'Project sections' })
        .getByRole('link', { name: 'Jobs', exact: true }).click()
      await expect(page.getByRole('alert').filter({ hasText: 'Discard unsaved settings?' })).toBeVisible()
      await page.getByRole('button', { name: 'Stay', exact: true }).click()
      await expect(name).toHaveValue('Next Alpha draft')
    })
  }

  test('settings: commit identity defaults to Autop Coder with hidden inputs', async ({ page }) => {
    await mockApi(page)
    await page.goto('/projects/p-alpha/settings')
    const panel = page.getByRole('form', { name: 'Commit identity and automation', includeHidden: true })
    await expect(panel.getByRole('radio', { name: /Autop Coder \(default\)/ })).toBeChecked()
    await expect(panel.getByRole('radio', { name: 'Custom', exact: true })).not.toBeChecked()
    await expect(panel.locator('p.muted')).toContainText(
      'Every commit Autop makes for this project is authored and committed as the identity chosen here',
    )
    const bot = panel.locator('p.muted').getByRole('link', { name: 'autop-coder[bot]' })
    await expect(bot).toHaveAttribute('href', 'https://github.com/apps/autop-coder')
    await expect(page.locator('#identity-name')).toHaveCount(0)
    await expect(page.locator('#identity-email')).toHaveCount(0)

    await panel.getByRole('radio', { name: 'Custom', exact: true }).check()
    const save = panel.getByRole('button', { name: 'Save commit identity' })
    await expect(save).toBeDisabled()
    await panel.getByLabel('Name').fill('Release Bot')
    await expect(save).toBeDisabled()
    await panel.getByLabel('Email').fill('release-bot@acme.example')
    await expect(save).toBeEnabled()
  })

  test('settings: a custom identity is saved and shown in the JSON editor', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/projects/p-alpha/settings')
    const panel = page.getByRole('form', { name: 'Commit identity and automation', includeHidden: true })
    await panel.getByRole('radio', { name: 'Custom', exact: true }).check()
    await panel.getByLabel('Name').fill('Release Bot')
    await panel.getByLabel('Email').fill('release-bot@acme.example')
    await panel.getByRole('button', { name: 'Save commit identity' }).click()
    await expect(panel.getByRole('status')).toHaveText('Saved.')
    await expect(panel.getByRole('radio', { name: 'Custom', exact: true })).toBeChecked()
    await expect(panel.getByLabel('Name')).toHaveValue('Release Bot')

    const identity = { name: 'Release Bot', email: 'release-bot@acme.example' }
    const patch = mock.mutations().at(-1)!
    expect(patch.method).toBe('PATCH')
    // The rest of the configuration goes back untouched.
    expect(patch.body).toEqual({
      config: { agents: { flows: { pr_review: { runtime: 'claude' } } }, git_identity: identity },
    })
    const editor = page.getByLabel('Configuration (JSON)')
    expect(JSON.parse(await editor.inputValue()).git_identity).toEqual(identity)

    await page.reload()
    await expect(panel.getByRole('radio', { name: 'Custom', exact: true })).toBeChecked()
    await expect(panel.getByLabel('Name')).toHaveValue('Release Bot')
    await expect(panel.getByLabel('Email')).toHaveValue('release-bot@acme.example')
    expect(JSON.parse(await editor.inputValue()).git_identity).toEqual(identity)

    // A JSON-editor save remounts the panel from the saved configuration.
    await settingsTab(page, 'Advanced')
    await editor.fill('{"git_identity": {"name": "Ops", "email": "ops@acme.example"}}')
    await settingsTab(page, 'Advanced')
    await page.getByRole('button', { name: 'Save configuration' }).click()
    await expect(page.getByText('Saved as version 5.')).toBeVisible()
    await settingsTab(page, 'Settings')
    await expect(panel.getByLabel('Name')).toHaveValue('Ops')
  })

  test('settings: choosing the default removes the key', async ({ page }) => {
    const mock = await mockApi(page)
    const id = addCustomIdentityProject(mock)
    await page.goto(`/projects/${id}/settings`)
    const panel = page.getByRole('form', { name: 'Commit identity and automation', includeHidden: true })
    await expect(panel.getByRole('radio', { name: 'Custom', exact: true })).toBeChecked()
    await expect(panel.getByLabel('Name')).toHaveValue('Release Bot')

    await panel.getByRole('radio', { name: /Autop Coder \(default\)/ }).check()
    await expect(page.locator('#identity-name')).toHaveCount(0)
    await panel.getByRole('button', { name: 'Save commit identity' }).click()
    await expect(panel.getByRole('status')).toHaveText('Saved.')

    expect(mock.mutations().at(-1)?.body).toEqual({ config: { automerge: { enabled: false } } })
    const stored = mock.projects.find((p) => p.id === id)!.config as Record<string, unknown>
    expect(stored).not.toHaveProperty('git_identity')
    const editor = page.getByLabel('Configuration (JSON)')
    expect(JSON.parse(await editor.inputValue())).toEqual({ automerge: { enabled: false } })
  })

  test('settings: a refused identity shows the server message and keeps the inputs', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/projects/p-alpha/settings')
    const panel = page.getByRole('form', { name: 'Commit identity and automation', includeHidden: true })
    await panel.getByRole('radio', { name: 'Custom', exact: true }).check()
    await panel.getByLabel('Name').fill('Release Bot')
    await panel.getByLabel('Email').fill('release@bot@acme.example')
    await panel.getByRole('button', { name: 'Save commit identity' }).click()

    const alert = panel.getByRole('alert')
    await expect(alert).toContainText('The project config was refused')
    await expect(alert).toContainText("config:git_identity.email must contain exactly one '@'")
    await expect(panel.getByLabel('Name')).toHaveValue('Release Bot')
    await expect(panel.getByLabel('Email')).toHaveValue('release@bot@acme.example')
    await expect(panel.getByRole('radio', { name: 'Custom', exact: true })).toBeChecked()
    await expect(panel.getByRole('status')).toHaveCount(0)
    const stored = mock.projects.find((p) => p.id === 'p-alpha')!.config as Record<string, unknown>
    expect(stored).not.toHaveProperty('git_identity')
  })

  test('ux052_us3_s1', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/projects/p-alpha/settings')
    const { identity, editor } = await editBothConfigurationDrafts(page)

    await settingsTab(page, 'Settings')
    await identity.getByRole('button', { name: 'Save commit identity', includeHidden: true }).click()
    const warning = page.getByRole('alert').filter({ hasText: 'Configuration has unsaved edits' })
    await expect(warning).toContainText('Saving commit identity would replace those edits')
    await warning.getByRole('button', { name: 'Stay' }).click()

    expect(mock.mutations()).toHaveLength(0)
    await expect(identity.getByLabel('Name')).toHaveValue('Release Bot')
    await expect(identity.getByLabel('Email')).toHaveValue('release-bot@acme.example')
    await expect(editor).toHaveValue(/"automerge"/)

    await settingsTab(page, 'Advanced')
    await page.getByRole('button', { name: 'Save configuration' }).click()
    const reverseWarning = page.getByRole('alert').filter({ hasText: 'Commit identity has unsaved edits' })
    await expect(reverseWarning).toContainText('Saving Configuration would replace those edits')
    await reverseWarning.getByRole('button', { name: 'Stay' }).click()
    expect(mock.mutations()).toHaveLength(0)
  })

  test('ux052_us3_s2', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/projects/p-alpha/settings')
    const { identity, editor } = await editBothConfigurationDrafts(page)

    await settingsTab(page, 'Settings')
    await identity.getByRole('button', { name: 'Save commit identity', includeHidden: true }).click()
    const warning = page.getByRole('alert').filter({ hasText: 'Configuration has unsaved edits' })
    await warning.getByRole('button', { name: 'Discard Configuration edits and save' }).click()

    await expect(identity.getByRole('status', { includeHidden: true })).toContainText('Discarded unsaved Configuration edits. Saved.')
    const patches = mock.mutations().filter((request) => request.method === 'PATCH')
    expect(patches).toHaveLength(1)
    expect(patches[0].body).toEqual({
      config: {
        agents: { flows: { pr_review: { runtime: 'claude' } } },
        git_identity: { name: 'Release Bot', email: 'release-bot@acme.example' },
      },
    })
    expect(JSON.parse(await editor.inputValue())).toEqual((mock.projects[0].config as Record<string, unknown>))
    await expect(editor).not.toHaveValue(/"automerge"/)
  })

  test('settings: editing the initiating draft invalidates its queued save', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/projects/p-alpha/settings')
    const { identity } = await editBothConfigurationDrafts(page)

    await settingsTab(page, 'Settings')
    await identity.getByRole('button', { name: 'Save commit identity', includeHidden: true }).click()
    const warning = page.getByRole('alert').filter({ hasText: 'Configuration has unsaved edits' })
    await expect(warning).toBeVisible()
    await settingsTab(page, 'Settings')
    await identity.getByLabel('Email').fill('new-release-bot@acme.example')

    await expect(warning).toHaveCount(0)
    expect(mock.mutations()).toHaveLength(0)
    await settingsTab(page, 'Settings')
    await identity.getByRole('button', { name: 'Save commit identity', includeHidden: true }).click()
    await page.getByRole('button', { name: 'Discard Configuration edits and save' }).click()
    await expect(identity.getByRole('status', { includeHidden: true })).toContainText('Saved.')
    expect(mock.mutations()).toHaveLength(1)
    expect(mock.mutations()[0].body).toMatchObject({
      config: { git_identity: { name: 'Release Bot', email: 'new-release-bot@acme.example' } },
    })
  })

  test('settings: a direct save clears an obsolete sibling confirmation', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/projects/p-alpha/settings')
    const { identity } = await editBothConfigurationDrafts(page)
    const config = page.getByRole('form', { name: 'Advanced configuration', includeHidden: true })

    await settingsTab(page, 'Settings')
    await identity.getByRole('button', { name: 'Save commit identity', includeHidden: true }).click()
    const warning = page.getByRole('alert').filter({ hasText: 'Configuration has unsaved edits' })
    await expect(warning).toBeVisible()
    await settingsTab(page, 'Advanced')
    await config.getByRole('button', { name: 'Revert', includeHidden: true }).click()
    await settingsTab(page, 'Settings')
    await identity.getByLabel('Email').fill('current-release-bot@acme.example')
    await settingsTab(page, 'Settings')
    await identity.getByRole('button', { name: 'Save commit identity', includeHidden: true }).click()

    await expect(identity.getByRole('status', { includeHidden: true })).toHaveText('Saved.')
    await expect(warning).toHaveCount(0)
    expect(mock.mutations()).toHaveLength(1)
    expect(mock.mutations()[0].body).toMatchObject({
      config: { git_identity: { name: 'Release Bot', email: 'current-release-bot@acme.example' } },
    })
  })

  test('ux052_us3_s3', async ({ page }) => {
    const mock = await mockApi(page)
    const patchPath = `/api/v1/workspaces/${WS}/projects/p-alpha`
    const release = mock.hold(`PATCH ${patchPath}`)
    await page.goto('/projects/p-alpha/settings')
    const { identity, editor } = await editBothConfigurationDrafts(page, 'release@bot@acme.example')
    const config = page.getByRole('form', { name: 'Advanced configuration', includeHidden: true })

    await settingsTab(page, 'Settings')
    await identity.getByRole('button', { name: 'Save commit identity', includeHidden: true }).click()
    await page.getByRole('button', { name: 'Discard Configuration edits and save' }).click()
    await expect.poll(() => mock.requests.filter((request) => request.method === 'PATCH')).toHaveLength(1)
    await expect(config.getByRole('button', { name: 'Save configuration', includeHidden: true })).toBeDisabled()
    await config.evaluate((form: HTMLFormElement) => form.requestSubmit())
    await expect.poll(() => mock.requests.filter((request) => request.method === 'PATCH')).toHaveLength(1)
    release()

    const refusal = identity.getByRole('alert')
    await expect(refusal).toContainText("config:git_identity.email must contain exactly one '@'")
    await expect(refusal).toContainText('ignored')
    await expect(refusal.getByRole('listitem')).toHaveCount(2)
    await expect(identity.getByLabel('Name')).toHaveValue('Release Bot')
    await expect(identity.getByLabel('Email')).toHaveValue('release@bot@acme.example')
    await expect(editor).toHaveValue(/"automerge"/)
    expect(mock.projects[0].config).not.toHaveProperty('git_identity')
  })

  test('settings: configuration drafts cannot change while a successful save is pending', async ({ page }) => {
    const mock = await mockApi(page)
    const patchPath = `/api/v1/workspaces/${WS}/projects/p-alpha`
    const release = mock.hold(`PATCH ${patchPath}`)
    await page.goto('/projects/p-alpha/settings')
    const { identity, editor } = await editBothConfigurationDrafts(page)
    const config = page.getByRole('form', { name: 'Advanced configuration', includeHidden: true })

    await settingsTab(page, 'Settings')
    await identity.getByRole('button', { name: 'Save commit identity', includeHidden: true }).click()
    await page.getByRole('button', { name: 'Discard Configuration edits and save' }).click()
    await expect.poll(() => mock.requests.filter((request) => request.method === 'PATCH')).toHaveLength(1)

    await expect(identity.getByRole('radio', { name: 'Custom', exact: true, includeHidden: true })).toBeDisabled()
    await expect(identity.getByLabel('Name')).toBeDisabled()
    await expect(identity.getByLabel('Email')).toBeDisabled()
    await expect(editor).toBeDisabled()
    await expect(config.getByRole('button', { name: 'Format', includeHidden: true })).toBeDisabled()
    await expect(config.getByRole('button', { name: 'Revert', includeHidden: true })).toBeDisabled()

    release()
    await expect(identity.getByRole('status', { includeHidden: true })).toContainText('Discarded unsaved Configuration edits. Saved.')
    await expect(identity.getByLabel('Name')).toHaveValue('Release Bot')
    await expect(identity.getByLabel('Email')).toHaveValue('release-bot@acme.example')
    await expect(identity.getByLabel('Name')).toBeEnabled()
    await expect(editor).toBeEnabled()
  })

  test('ux052_us3_s4', async ({ page }) => {
    const mock = await mockApi(page)
    const projectPath = `/api/v1/workspaces/${WS}/projects/p-alpha`
    const jobPath = `${projectPath}/jobs`
    mock.failures[`POST ${jobPath}`] = { status: 409, detail: 'an audit is already running' }
    await page.goto('/projects/p-alpha/settings')
    const { identity, editor } = await editBothConfigurationDrafts(page)
    const localJson = await editor.inputValue()
    Object.assign(mock.projects[0], {
      config_version: 4,
      config: {
        agents: { flows: { pr_review: { runtime: 'claude' } } },
        scheduler: { poll_minutes: 30 },
        git_identity: { name: 'Server Bot', email: 'server-bot@acme.example' },
      },
    })

    await page.getByRole('button', { name: 'Run audit' }).click()
    const conflict = page.getByRole('alert').filter({ hasText: 'Configuration changed on the server' })
    await expect(conflict).toContainText('Version 4 is available')
    await expect(identity.getByRole('button', { name: 'Save commit identity', includeHidden: true })).toBeDisabled()
    await page.getByRole('form', { name: 'Advanced configuration', includeHidden: true }).evaluate((form: HTMLFormElement) => form.requestSubmit())
    expect(mock.requests.filter((request) => request.method === 'PATCH')).toHaveLength(0)

    await conflict.getByRole('button', { name: 'Stay' }).click()
    await expect(identity.getByLabel('Name')).toHaveValue('Release Bot')
    await expect(editor).toHaveValue(localJson)
    await conflict.getByRole('button', { name: 'Reload current settings' }).click()
    await expect(conflict).toContainText('Discard both local drafts and refetch the current project?')
    await conflict.getByRole('button', { name: 'Stay' }).click()
    await expect(editor).toHaveValue(localJson)

    const readsBeforeReload = mock.requests.filter(
      (request) => request.method === 'GET' && request.url.pathname === projectPath,
    ).length
    const releaseReload = mock.hold(`GET ${projectPath}`)
    await conflict.getByRole('button', { name: 'Reload current settings' }).click()
    await conflict.getByRole('button', { name: 'Discard drafts and reload' }).click()
    await expect
      .poll(
        () =>
          mock.requests.filter((request) => request.method === 'GET' && request.url.pathname === projectPath),
      )
      .toHaveLength(readsBeforeReload + 1)
    await expect(identity.getByRole('radio', { name: 'Custom', exact: true, includeHidden: true })).toBeDisabled()
    await expect(identity.getByLabel('Name')).toBeDisabled()
    await expect(identity.getByLabel('Email')).toBeDisabled()
    await expect(editor).toBeDisabled()
    const config = page.getByRole('form', { name: 'Advanced configuration', includeHidden: true })
    await expect(config.getByRole('button', { name: 'Format', includeHidden: true })).toBeDisabled()
    await expect(config.getByRole('button', { name: 'Revert', includeHidden: true })).toBeDisabled()
    releaseReload()
    await expect(conflict).toHaveCount(0)
    expect(
      mock.requests.filter((request) => request.method === 'GET' && request.url.pathname === projectPath),
    ).toHaveLength(readsBeforeReload + 1)
    await expect(identity.getByLabel('Name')).toHaveValue('Server Bot')
    await expect(identity.getByLabel('Email')).toHaveValue('server-bot@acme.example')
    expect(JSON.parse(await editor.inputValue())).toEqual(mock.projects[0].config)
    await settingsTab(page, 'Advanced')
    await expect(page.getByRole('status')).toContainText(
      'Discarded unsaved configuration drafts and loaded current settings.',
    )
  })

  test('settings: an older confirmed reload cannot discard drafts or report success', async ({ page }) => {
    const mock = await mockApi(page)
    const projectPath = `/api/v1/workspaces/${WS}/projects/p-alpha`
    const jobPath = `${projectPath}/jobs`
    mock.failures[`POST ${jobPath}`] = { status: 409, detail: 'an audit is already running' }
    await page.goto('/projects/p-alpha/settings')
    const { identity, editor } = await editBothConfigurationDrafts(page)
    const localJson = await editor.inputValue()
    Object.assign(mock.projects[0], {
      config_version: 4,
      config: {
        agents: { flows: { pr_review: { runtime: 'claude' } } },
        scheduler: { poll_minutes: 30 },
      },
    })

    await page.getByRole('button', { name: 'Run audit' }).click()
    const conflict = page.getByRole('alert').filter({ hasText: 'Configuration changed on the server' })
    await expect(conflict).toContainText('Version 4 is available')

    const staleReload = structuredClone(mock.projects[0])
    let startReload!: () => void
    let releaseReload!: () => void
    let finishReload!: () => void
    const reloadStarted = new Promise<void>((resolve) => (startReload = resolve))
    const reloadHeld = new Promise<void>((resolve) => (releaseReload = resolve))
    const reloadFinished = new Promise<void>((resolve) => (finishReload = resolve))
    let projectReads = 0
    await page.route(`${API}${projectPath}`, async (route, request) => {
      if (request.method() !== 'GET' || projectReads++ > 0) return route.fallback()
      startReload()
      await reloadHeld
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(staleReload),
      })
      finishReload()
    })

    await conflict.getByRole('button', { name: 'Reload current settings' }).click()
    await conflict.getByRole('button', { name: 'Discard drafts and reload' }).click()
    await reloadStarted
    Object.assign(mock.projects[0], {
      config_version: 5,
      config: {
        agents: { flows: { pr_review: { runtime: 'claude' } } },
        scheduler: { poll_minutes: 15 },
      },
    })
    await page.getByRole('button', { name: 'Run audit' }).click()
    await expect(conflict).toContainText('Version 5 is available')

    releaseReload()
    await reloadFinished
    await expect(identity.getByLabel('Name')).toBeEnabled()
    await expect(identity.getByLabel('Name')).toHaveValue('Release Bot')
    await expect(identity.getByLabel('Email')).toHaveValue('release-bot@acme.example')
    await expect(editor).toHaveValue(localJson)
    await expect(conflict).toContainText('Version 5 is available')
    await expect(
      page.getByText('Discarded unsaved configuration drafts and loaded current settings.'),
    ).toHaveCount(0)
  })

  test('settings: a stale PATCH response cannot replace a completed version reload', async ({ page }) => {
    const mock = await mockApi(page)
    const projectPath = `/api/v1/workspaces/${WS}/projects/p-alpha`
    const jobPath = `${projectPath}/jobs`
    mock.failures[`POST ${jobPath}`] = { status: 409, detail: 'an audit is already running' }
    let releasePatch!: () => void
    let patchStarted!: () => void
    const heldPatch = new Promise<void>((resolve) => (releasePatch = resolve))
    const started = new Promise<void>((resolve) => (patchStarted = resolve))
    await page.route(`${API}${projectPath}`, async (route, request) => {
      if (request.method() !== 'PATCH') return route.fallback()
      const original = structuredClone(mock.projects[0])
      const body = request.postDataJSON() as { config: Record<string, unknown> }
      patchStarted()
      await heldPatch
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...original, config: body.config, config_version: 4 }),
      })
    })
    await page.goto('/projects/p-alpha/settings')
    const identity = page.getByRole('form', { name: 'Commit identity and automation', includeHidden: true })
    await settingsTab(page, 'Settings')
    await identity.getByRole('radio', { name: 'Custom', exact: true, includeHidden: true }).check()
    await settingsTab(page, 'Settings')
    await identity.getByLabel('Name').fill('Release Bot')
    await settingsTab(page, 'Settings')
    await identity.getByLabel('Email').fill('release-bot@acme.example')
    await settingsTab(page, 'Settings')
    await identity.getByRole('button', { name: 'Save commit identity', includeHidden: true }).click()
    await started

    Object.assign(mock.projects[0], {
      config_version: 5,
      config: {
        agents: { flows: { pr_review: { runtime: 'claude' } } },
        scheduler: { poll_minutes: 15 },
      },
    })
    await page.getByRole('button', { name: 'Run audit' }).click()
    const conflict = page.getByRole('alert').filter({ hasText: 'Configuration changed on the server' })
    await expect(conflict).toContainText('Version 5 is available')

    await conflict.getByRole('button', { name: 'Reload current settings' }).click()
    await conflict.getByRole('button', { name: 'Discard drafts and reload' }).click()
    await expect(conflict).toHaveCount(0)
    const config = page.getByRole('form', { name: 'Advanced configuration', includeHidden: true })
    const editor = config.getByLabel('Configuration (JSON)')
    await expect(config).toContainText('Version 5')
    expect(JSON.parse(await editor.inputValue())).toEqual(mock.projects[0].config)
    await expect(editor).toBeDisabled()

    const response = page.waitForResponse(
      (candidate) => candidate.request().method() === 'PATCH' && candidate.url().endsWith(projectPath),
    )
    releasePatch()
    await response

    await expect(config).toContainText('Version 5')
    expect(JSON.parse(await editor.inputValue())).toEqual(mock.projects[0].config)
    await expect(editor).toBeEnabled()
    await expect(config.getByRole('status', { includeHidden: true })).toHaveText(
      'Discarded unsaved configuration drafts and loaded current settings.',
    )
    await expect(identity.getByRole('radio', { name: /Autop Coder \(default\)/, includeHidden: true })).toBeChecked()
  })

  test('ux052_us3_accessibility', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' })
    const mock = await mockApi(page)
    await page.goto('/projects/p-alpha/settings')
    const { identity, editor } = await editBothConfigurationDrafts(page)
    const save = identity.getByRole('button', { name: 'Save commit identity', includeHidden: true })
    await save.focus()
    await page.keyboard.press('Enter')

    const warning = page.getByRole('alert').filter({ hasText: 'Configuration has unsaved edits' })
    const stay = warning.getByRole('button', { name: 'Stay' })
    await expect(stay).toBeFocused()
    const discardBox = await warning.getByRole('button', { name: 'Discard Configuration edits and save' }).boundingBox()
    expect(discardBox?.height).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    await page.setViewportSize({ width: 640, height: 450 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    await page.keyboard.press('Enter')
    await expect(identity.getByLabel('Name')).toHaveValue('Release Bot')
    await expect(editor).toHaveValue(/"automerge"/)
    expect(mock.mutations()).toHaveLength(0)
  })

  test('ux052_us29_s1', async ({ page }) => {
    const patchPath = `PATCH /api/v1/workspaces/${WS}/projects/p-alpha`
    const mock = await mockApi(page, {
      failures: {
        [patchPath]: {
          status: 422,
          detail: [
            { loc: ['body', 'config', 'scheduler'], msg: 'scheduler is not supported' },
            { loc: ['body', 'config', 'agents'], msg: 'agents configuration is incomplete' },
          ],
        },
      },
    })
    await page.goto('/projects/p-alpha/settings')

    const config = page.getByRole('form', { name: 'Advanced configuration', includeHidden: true })
    const editor = config.getByLabel('Configuration (JSON)')
    await expect(editor).toHaveAttribute('aria-describedby', 'config-json-help')
    await settingsTab(page, 'Advanced')
    await editor.fill('{"scheduler":{"engine":"llm"}}')
    await config.getByRole('button', { name: 'Save configuration', includeHidden: true }).click()
    const summary = page.getByLabel('Configuration errors')
    await expect(summary).toBeFocused()
    await expect(summary).toContainText('scheduler is not supported')
    await expect(summary).toContainText('agents configuration is incomplete')
    await expect(config.locator('.form__actions').getByRole('button')).toHaveText([
      'Format',
      'Revert',
      'Save configuration',
    ])
    await expect(config.locator('.form__actions .ant-btn')).toHaveCount(3)
    await settingsTab(page, 'Advanced')
    await config.getByRole('button', { name: 'Revert', includeHidden: true }).click()

    await page.goto('/projects/new')
    await page.getByRole('radio', { name: 'acme', exact: true }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Project name').fill('Validation summary')
    const slug = page.getByLabel('Short name')
    await slug.fill('Not valid')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.locator('#project-step-error')).toBeFocused()
    await expect(slug).toHaveAttribute('aria-invalid', 'true')
    await expect(slug).toHaveAttribute('aria-describedby', 'slug-help project-step-error')
    await expect(page.locator('.project-wizard__actions').getByRole('button')).toHaveText([
      'Back',
      'Cancel',
      'Continue',
    ])
    await expect(page.locator('.project-wizard__actions .ant-btn')).toHaveCount(3)
    expect(mock.mutations().filter((request) => request.method === 'POST')).toHaveLength(0)
  })

  test('ux052_us29_s2', async ({ page }) => {
    const mock = await mockApi(page)
    const projectPath = `/api/v1/workspaces/${WS}/projects/p-alpha`
    await page.goto('/projects/p-alpha/settings')
    const { identity, editor } = await editBothConfigurationDrafts(page)
    const validDraft = await editor.inputValue()
    const config = page.getByRole('form', { name: 'Advanced configuration', includeHidden: true })

    await settingsTab(page, 'Advanced')
    await editor.fill('{')
    const saveConfiguration = config.getByRole('button', { name: 'Save configuration', includeHidden: true })
    const parseError = page.locator('#config-parse-error')
    await saveConfiguration.click()
    await expect(parseError).toBeFocused()
    await saveConfiguration.click()
    await expect(parseError).toBeFocused()
    await expect(editor).toHaveValue('{')
    expect(mock.mutations()).toHaveLength(0)
    await settingsTab(page, 'Advanced')
    await editor.fill(validDraft)

    await settingsTab(page, 'Settings')
    await identity.getByRole('button', { name: 'Save commit identity', includeHidden: true }).click()
    const warning = page.getByRole('alert').filter({ hasText: 'Configuration has unsaved edits' })
    await expect(warning.getByRole('button', { name: 'Stay' })).toBeFocused()
    await warning.getByRole('button', { name: 'Stay' }).click()
    await expect(identity.getByLabel('Name')).toHaveValue('Release Bot')
    await expect(editor).toHaveValue(validDraft)
    expect(mock.mutations()).toHaveLength(0)

    mock.failures[`PATCH ${projectPath}`] = {
      status: 422,
      detail: [
        { loc: ['body', 'config', 'git_identity', 'email'], msg: 'email was refused' },
        { loc: ['body', 'config'], msg: 'configuration remains unchanged' },
      ],
    }
    const release = mock.hold(`PATCH ${projectPath}`)
    await settingsTab(page, 'Settings')
    await identity.getByRole('button', { name: 'Save commit identity', includeHidden: true }).click()
    await warning.getByRole('button', { name: 'Discard Configuration edits and save' }).click()
    await expect.poll(() => mock.requests.filter((request) => request.method === 'PATCH')).toHaveLength(1)
    await config.evaluate((form: HTMLFormElement) => form.requestSubmit())
    await expect.poll(() => mock.requests.filter((request) => request.method === 'PATCH')).toHaveLength(1)
    release()
    await expect(page.getByLabel('Commit identity errors')).toBeFocused()
    await expect(identity.getByLabel('Name')).toHaveValue('Release Bot')
    await expect(editor).toHaveValue(validDraft)

    mock.failures[`POST ${projectPath}/jobs`] = { status: 409, detail: 'an audit is already running' }
    Object.assign(mock.projects[0], { config_version: 4 })
    await page.getByRole('button', { name: 'Run audit' }).click()
    const conflict = page.getByRole('alert').filter({ hasText: 'Configuration changed on the server' })
    await expect(conflict.getByRole('button')).toHaveText(['Stay', 'Reload current settings'])
    await expect(identity.getByLabel('Name')).toHaveValue('Release Bot')
    await expect(editor).toHaveValue(validDraft)
  })

  test('ux052_us29_s3', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' })
    const mock = await mockApi(page)
    addSharedWorkspace(mock)
    await page.goto('/projects/new')

    await expect(page.getByRole('radio', { name: /acme-labs/ })).toBeDisabled()
    await page.getByRole('radio', { name: 'acme', exact: true }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Project name').fill('Memory only project')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Control repository').selectOption('8002')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('checkbox', { name: /acme\/docs/ })).toBeDisabled()
    await page.getByRole('checkbox', { name: 'acme/api' }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('radio', { name: 'Use an existing board number' }).check()
    const board = page.getByLabel('Organisation board number')
    await board.fill('1abc')
    await expect(board).toHaveAttribute('aria-invalid', 'true')
    await expect(board).toHaveAttribute('aria-describedby', 'board-help board-number-error')
    const review = page.getByRole('button', { name: 'Review', exact: true })
    await expect(review).toBeDisabled()
    expect((await review.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

    await board.fill('7')
    await openProjectReview(page)
    const create = page.getByRole('button', { name: 'Create project' })
    expect((await create.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage) }))).toEqual({
      local: [],
      session: [],
    })

    for (const viewport of [{ width: 390, height: 844 }, { width: 640, height: 450 }]) {
      await page.setViewportSize(viewport)
      await page.goto('/projects/p-alpha/settings')
      await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()
      await expect(page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Settings' }))
        .toHaveAttribute('aria-current', 'page')

      const details = page.getByRole('form', { name: 'General' })
      const boardNumber = details.getByLabel('Board number')
      await expect(boardNumber).toBeEditable()
      await boardNumber.fill('2')
      await expect(boardNumber).toHaveValue('2')
      await boardNumber.fill('1')

      for (const action of [
        details.getByRole('button', { name: 'Save details' }),
        page.getByRole('button', { name: 'Save commit identity' }),
      ]) {
        await expect(action).toBeEnabled()
        await action.scrollIntoViewIfNeeded()
        const box = await action.boundingBox()
        expect(box).not.toBeNull()
        expect(box!.x).toBeGreaterThanOrEqual(0)
        expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width)
      }
      await settingsTab(page, 'Advanced')
      await expect(page.getByRole('button', { name: 'Save configuration' })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    }

    await page.getByLabel('Workspace').selectOption(SHARED_WS, { force: true })
    await expect(page).toHaveURL(/\/$/)
    await expect(page.locator('#workspace-select option:checked')).toContainText('(viewer)')
    for (const path of ['/projects/new', '/projects/p-alpha/settings', '/projects/p-alpha/advanced']) {
      await page.evaluate((nextPath) => {
        history.pushState(null, '', nextPath)
        dispatchEvent(new PopStateEvent('popstate'))
      }, path)
      await expect(page.getByRole('heading', { level: 1, name: 'Read-only workspace' })).toBeVisible()
      await expect(page.locator('main form')).toHaveCount(0)
    }
    expect(mock.mutations()).toHaveLength(0)
  })

  test('overview_paused_link_and_delete_landing: fences project deletion', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 450 })
    await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' })
    const mock = await mockApi(page)
    const deletePath = `/api/v1/workspaces/${WS}/projects/p-alpha`
    const githubArtifacts = [...mock.githubArtifacts]
    await page.goto('/projects/p-alpha/settings')
    const danger = page.getByRole('region', { name: 'Danger zone' })
    const confirm = danger.getByLabel('Project short name')
    const del = danger.getByRole('button', { name: 'Delete project' })

    await page.getByLabel('Project name').fill('Unsaved project name')
    await settingsTab(page, 'Advanced')
    await page.getByLabel('Configuration (JSON)').fill('{ "_draft": "unsaved" }')

    await expect(page.getByRole('region', { name: 'Danger zone' })).toBeVisible()
    const separation = await danger.evaluate((element) => {
      const style = getComputedStyle(element)
      return { border: style.borderTopWidth, padding: style.paddingTop }
    })
    expect(Number.parseFloat(separation.border)).toBeGreaterThan(0)
    expect(Number.parseFloat(separation.padding)).toBeGreaterThan(0)
    await expect(del).toBeDisabled()
    await confirm.fill('not-alpha')
    await confirm.press('Enter')
    expect(mock.mutations().filter((request) => request.method === 'DELETE')).toHaveLength(0)

    mock.failures[`DELETE ${deletePath}`] = {
      status: 409,
      detail: 'project deletion refused; <img src=x onerror="window.__pwned=1">',
    }
    await confirm.fill('alpha')
    await del.focus()
    await expect(del).toBeFocused()
    await del.click()
    await expect(danger.getByRole('alert')).toContainText('project deletion refused')
    await expect(danger.locator('img')).toHaveCount(0)
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    await expect(confirm).toHaveValue('alpha')
    await expect(page).toHaveURL(/\/projects\/p-alpha\/advanced$/)
    await expect(page.getByLabel('Project name')).toHaveValue('Unsaved project name')
    await expect(page.getByLabel('Configuration (JSON)')).toHaveValue('{ "_draft": "unsaved" }')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    await page.setViewportSize({ width: 390, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    delete mock.failures[`DELETE ${deletePath}`]
    const release = mock.hold(`DELETE ${deletePath}`)
    await del.click()
    const pending = danger.locator('button.btn--danger')
    await expect(pending).toHaveText('Deleting project…')
    await expect(pending).toBeDisabled()
    await pending.evaluate((button: HTMLButtonElement) => button.click())
    await expect.poll(() => mock.mutations().filter((request) => request.method === 'DELETE')).toHaveLength(2)
    expect(mock.mutations().filter((request) => request.method === 'DELETE').at(-1)?.headers['x-csrf-token']).toBe(CSRF)
    expect([...mock.githubArtifacts]).toEqual(githubArtifacts)
    expect((await pending.boundingBox())?.height).toBeGreaterThanOrEqual(44)

    release()
    await expect(page).toHaveURL(/\/orgs$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Organisations' })).toBeVisible()
    await expect(page.getByRole('alert').filter({ hasText: 'Discard unsaved settings?' })).toHaveCount(0)
    expect([...mock.githubArtifacts]).toEqual(githubArtifacts)
  })

  test('project_unavailable_detail', async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto('/projects/nope')
    await expect(page.getByRole('heading', { level: 1, name: 'Project unavailable' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Alpha' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Delete project' })).toHaveCount(0)

    mock.projects = []
    await page.goto('/projects/p-alpha')
    await expect(page.getByRole('heading', { level: 1, name: 'Project unavailable' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Alpha' })).toHaveCount(0)
  })
})

test('project board bookmarks return to Jobs with an external board link', async ({ page }) => {
 const mock = await mockApi(page)
 await page.goto('/projects/p-alpha/board')
 await expect(page).toHaveURL('/projects/p-alpha')
 await expect(page.locator('.page-header').getByRole('link', { name: 'GitHub board (opens GitHub)' })).toHaveAttribute('href', 'https://github.com/orgs/acme/projects/1')
 await expect(page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Board', exact: true })).toHaveCount(0)
 expect(mock.requests.filter(r => r.url.pathname.endsWith('/board'))).toHaveLength(0)
})

test('queue panel: start order, waiting-on reasons and holds', async ({ page }) => {
  const mock = await mockApi(page)
  await page.goto('/projects/p-alpha/work')
  const panel = page.getByRole('region', { name: /^Queue/ })
  await expect(panel.getByRole('heading', { name: 'Queue (4)' })).toBeVisible()
  await expect(panel).toContainText('Agents 1 of 1 in use')
  await expect(panel.getByRole('status')).toContainText('credential hold')
  const rows = panel.getByRole('row')
  // Header + four items, in the plane's start order.
  await expect(rows).toHaveCount(5)
  await expect(rows.nth(1)).toContainText('acme/api#42')
  await expect(rows.nth(1)).toContainText('an agent slot (1 of 1 in use)')
  await expect(rows.nth(2)).toContainText('acme/api#64')
  await expect(rows.nth(2)).toContainText('epic acme/api#60')
  await expect(rows.nth(4)).toContainText('reviewer runtime claude to recover')
  // A queued job links to its job page; a board card has no job yet.
  await expect(rows.nth(1).getByRole('link', { name: 'implement' })).toHaveAttribute('href', '/jobs/j-queued')
  await expect(rows.nth(2).getByRole('link', { name: 'implement' })).toHaveCount(0)
  await expect(rows.nth(2).getByRole('link', { name: 'acme/api#64' })).toHaveAttribute(
    'href',
    'https://github.com/acme/api/issues/64',
  )
  // Plane text is data: markup in it stays text.
  await expect(rows.nth(3)).toContainText('<b>a runner</b> with acme/web ready')
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  expect(mock.requests.some((r) => r.url.pathname.endsWith('/projects/p-alpha/queue'))).toBe(true)

  mock.queue = { ...mock.queue, holds: [], items: [] }
  await page.reload()
  await expect(page.getByRole('region', { name: /^Queue/ })).toContainText('Nothing is waiting to start.')
})

test('project Advanced tab keeps drafts across Settings and browser history', async ({ page }) => {
  const mock = await mockApi(page)
  await page.goto('/projects/p-alpha/advanced')
  const editor = page.getByLabel('Configuration (JSON)')
  await expect(editor).toBeVisible()
  await expect(page.getByRole('form', { name: 'General' })).toBeHidden()
  await expect(page.getByRole('region', { name: 'Danger zone' })).toBeVisible()
  await editor.fill('{"_draft":"keep across tabs"}')
  await settingsTab(page, 'Settings')
  await expect(editor).toBeHidden()
  await expect(page.getByRole('region', { name: 'Danger zone' })).toBeHidden()
  await expect(page.getByRole('form', { name: 'General' })).toBeVisible()
  await page.getByLabel('Project name').fill('Local project name')
  await page.goBack()
  await expect(editor).toBeVisible()
  await expect(editor).toHaveValue('{"_draft":"keep across tabs"}')
  await page.goForward()
  await expect(page.getByLabel('Project name')).toHaveValue('Local project name')
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(mock.mutations()).toHaveLength(0)
})

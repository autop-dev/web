import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

import { contentSecurityPolicy } from '../vite.config'
import {
  API,
  addAttentionMix,
  addLongLabels,
  addLongProjectWork,
  addSharedWorkspace,
  addWaitingProject,
  AUTHORING_CHOICES,
  mockApi,
  SHARED_WS,
  WS,
} from './support/mockApi'
import { accountToggle, closeAccountMenu, openAccountMenu, selectWorkspace, workspacePicker } from './support/shell'

async function installPolicyAudit(page: Page): Promise<string[]> {
  const consoleViolations: string[] = []
  page.on('console', (message) => {
    if (/Content Security Policy|Refused to apply inline style/i.test(message.text())) {
      consoleViolations.push(message.text())
    }
  })
  await page.addInitScript(() => {
    const state = window as typeof window & { __ux052Csp?: string[]; __pwned?: number }
    state.__ux052Csp = []
    addEventListener('securitypolicyviolation', (event) => state.__ux052Csp!.push(event.violatedDirective))
  })
  return consoleViolations
}

test('ux052_us19_s1 shared headers badges and anchors retain semantic hierarchy', async ({ page }) => {
  await mockApi(page)
  await page.goto('/projects/p-alpha')

  const headings = page.getByRole('heading', { level: 1 })
  await expect(headings).toHaveCount(1)
  await expect(headings).toHaveText('Alpha')
  await expect(headings).toHaveAttribute('tabindex', '-1')

  const status = page.locator('.ant-tag.badge', { hasText: 'active' })
  await expect(status).toBeVisible()
  await expect(status).toHaveText('active')
  await expect(page.locator('.page-header .back-link')).toHaveAttribute('href', '/projects')
  await expect(page.locator('.page-header .back-link')).toHaveText('← Projects')
  await expect(page.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/projects/p-alpha/settings')

  const hierarchy = await page.evaluate(() => ({
    canvas: getComputedStyle(document.body).backgroundColor,
    heading: getComputedStyle(document.querySelector('main h1')!).color,
    brand: getComputedStyle(document.documentElement).getPropertyValue('--brand').trim(),
    badge: getComputedStyle(document.querySelector('.badge')!).backgroundColor,
  }))
  expect(hierarchy).toEqual({
    canvas: 'rgb(245, 245, 239)',
    heading: 'rgb(32, 36, 31)',
    brand: '#ebc077',
    badge: 'rgb(237, 244, 223)',
  })
})

test('ux052_us19_s2 action hierarchy preserves keyboard pending and destructive order', async ({ page, browser }) => {
  const mock = await mockApi(page)
  const cancelPath = `/api/v1/workspaces/${WS}/jobs/j-live/cancel`
  const release = mock.hold(`POST ${cancelPath}`)
  await page.goto('/jobs/j-live')

  const invoker = page.getByRole('button', { name: 'Cancel', exact: true })
  await expect(invoker).toHaveClass(/btn--danger-outline/)
  await invoker.focus()
  await page.keyboard.press('Enter')

  const dialog = page.getByRole('dialog', { name: 'Cancel confirmation' })
  const actions = dialog.getByRole('button')
  const keep = dialog.getByRole('button', { name: 'Keep' })
  const destructive = dialog.locator('button.btn--danger')
  await expect(destructive).toHaveAccessibleName('Cancel job')
  await expect(keep).toBeFocused()
  await expect(actions).toHaveText(['Keep', 'Cancel job'])
  await expect(dialog.locator('.ant-btn-primary')).toHaveCount(1)
  await expect(destructive).toHaveClass(/btn--danger/)
  await expect(destructive).not.toBeFocused()

  await destructive.click()
  await expect(destructive).toBeDisabled()
  await expect(destructive).toHaveText('Requesting cancellation…')
  await expect(destructive).toHaveAttribute('aria-busy', 'true')
  await expect(keep).toBeDisabled()
  await expect.poll(() => mock.mutations().filter((request) => request.url.pathname === cancelPath).length).toBe(1)
  release()
  await expect(page.getByText('cancellation requested')).toBeVisible()

  const context = await browser.newContext({ viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 })
  const modePage = await context.newPage()
  await modePage.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  await mockApi(modePage)
  await modePage.goto('/jobs/j-live')
  await modePage.getByRole('button', { name: 'Cancel', exact: true }).click()
  const modeKeep = modePage.getByRole('dialog').getByRole('button', { name: 'Keep' })
  await expect(modeKeep).toBeFocused()
  await modePage.keyboard.press('Shift+Tab')
  await modePage.keyboard.press('Tab')
  await expect(modeKeep).toBeFocused()
  expect(await modeKeep.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none')
  expect(await modePage.evaluate(() => document.getAnimations().length)).toBe(0)
  expect(await modePage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await context.close()
})

test('ux052_us19_s3 shared errors keep every unsafe server problem as policy-safe text', async ({ page }) => {
  const violations = await installPolicyAudit(page)
  const requestedOrigins = new Set<string>()
  page.on('request', (request) => requestedOrigins.add(new URL(request.url()).origin))
  const problems = [
    { loc: ['body', 'issue'], msg: '<img src=https://evil.example/pixel onerror="window.__pwned=1"> first' },
    { loc: ['body', 'repository'], msg: '<script>window.__pwned=1</script> second' },
  ]
  const jobPath = `POST /api/v1/workspaces/${WS}/projects/p-alpha/jobs`
  const mock = await mockApi(page, { failures: { [jobPath]: { status: 422, detail: problems } } })

  const response = await page.goto('/projects/p-alpha/work')
  expect(response?.headers()['content-security-policy']).toBe(contentSecurityPolicy(API))
  await page.getByRole('button', { name: 'Implement issue' }).click()
  await page.getByLabel('Issue number').fill('42')
  await page.getByRole('button', { name: 'Implement', exact: true }).click()

  const alert = page.getByRole('alert').filter({ has: page.locator('.ant-alert-message') })
  await expect(alert.getByRole('listitem')).toHaveText([
    'issue: <img src=https://evil.example/pixel onerror="window.__pwned=1"> first',
    'repository: <script>window.__pwned=1</script> second',
  ])

  const configMessage = 'invalid project config: config:scheduler.engine: deterministic only; config:agents.flows.review: unknown flow'
  mock.failures[`PATCH /api/v1/workspaces/${WS}/projects/p-alpha`] = {
    status: 422,
    detail: [
      { loc: ['body'], msg: configMessage },
      { loc: ['body', 'repository'], msg: '<img src=https://evil.example/extra onerror="window.__pwned=1"> additional' },
    ],
  }
  await page.goto('/projects/p-alpha/advanced')
  await page.getByLabel('Configuration (JSON)').fill('{"scheduler":{"poll_minutes":15}}')
  await page.getByRole('button', { name: 'Save configuration' }).click()

  const configAlert = page.getByRole('alert').filter({ hasText: 'The project config was refused' })
  await expect(configAlert.getByRole('listitem')).toHaveText([
    'config:scheduler.engine: deterministic only',
    'config:agents.flows.review: unknown flow',
    configMessage,
    'repository: <img src=https://evil.example/extra onerror="window.__pwned=1"> additional',
  ])
  await expect(page.locator('main img, main script, style, [style]')).toHaveCount(0)
  expect(await page.evaluate(() => (window as typeof window & { __pwned?: number }).__pwned)).toBeUndefined()
  expect(await page.evaluate(() => (window as typeof window & { __ux052Csp?: string[] }).__ux052Csp)).toEqual([])
  expect(violations).toEqual([])
  expect([...requestedOrigins].sort()).toEqual([new URL(API).origin, new URL(page.url()).origin].sort())
})

const CHAT_LIST = `/api/v1/workspaces/${WS}/projects/p-alpha/authoring`

async function expectNativeField(page: Page, id: string, name: string) {
  const select = page.locator(`#${id}`)
  await expect(select).toHaveAccessibleName(name)
  await expect(page.getByRole('combobox', { name, exact: true })).toHaveAttribute('id', id)
  await expect(page.locator(`label[for="${id}"]`)).toBeVisible()
  expect(await select.evaluate((element) => element.tagName)).toBe('SELECT')
  expect(await select.getAttribute('style')).toBeNull()
  expect(await select.evaluate((element) => getComputedStyle(element).position)).toBe('static')
}

test('ux052_us20_s1', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  mock.projects.push({ ...mock.projects[0], id: 'p-beta', name: 'Beta', slug: 'beta' })

  await page.goto('/chat')
  await expect(page.getByRole('heading', { name: 'What do you want to build?' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Main' }).locator('select')).toHaveCount(1)
  await expect(page.locator('.account-menu__panel #workspace-select')).toHaveCount(1)
  await expect(page.locator('#workspace-select')).toBeHidden()
  await openAccountMenu(page)
  await expectNativeField(page, 'workspace-select', 'Workspace')
  await expect(page.locator('#workspace-select option:checked')).toContainText('(owner)')
  await expect(page.locator('#workspace-select-status')).toHaveCount(0)
  await closeAccountMenu(page)
  await expect(accountToggle(page)).toBeFocused()
  await expect(page.locator('#workspace-select')).toBeHidden()
  await expectNativeField(page, 'chat-project', 'Project')
  await expectNativeField(page, 'chat-model', 'Chat model')
  await expect(page.locator('#chat-model-help')).toHaveCount(0)
  await expect(page.locator('#chat-model')).toHaveAttribute('title', 'The model for the first message in this conversation')
  expect(await page.locator('.composer__input select').evaluateAll((selects) => selects.map((s) => s.id))).toEqual([
    'chat-project', 'chat-model',
  ])

  const model = page.locator('#chat-model')
  await model.focus()
  expect(await model.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
  await page.keyboard.press('c')
  await expect(model).toHaveValue('claude-opus-high')

  await page.goto('/chat?project=missing-project')
  const recovery = page.locator('#chat-project-recovery')
  await expectNativeField(page, 'chat-project-recovery', 'Project')
  await expect(recovery).toHaveAttribute('aria-invalid', 'true')
  await expect(recovery).toHaveAttribute('aria-errormessage', 'chat-project-recovery-error')
  await expect(recovery).toHaveAttribute('aria-describedby', 'chat-project-recovery-error')
  await expect(page.locator('#chat-project-recovery-error')).toHaveText(
    'That project isn’t available in this workspace. Choose an available project to continue.',
  )

  await expect(page.locator('.native-select-field [style]')).toHaveCount(0)
  await expect(page.locator('.ant-select, .ant-select-dropdown, [data-native-select-portal]')).toHaveCount(0)
})

test('ux052_us20_s2', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  await page.goto('/')

  await selectWorkspace(page, SHARED_WS)
  await expect(page.locator('#workspace-select option:checked')).toContainText('(viewer)')
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Chat' })).toHaveCount(0)

  mock.workspaces = [{ id: SHARED_WS, name: 'Viewer workspace', is_default: true, role: 'viewer' }]
  await page.goto('/chat')
  await expect(page.getByRole('heading', { name: 'Read-only workspace' })).toBeVisible()
  await expect(page.locator('#chat-project, #chat-model')).toHaveCount(0)

  mock.workspaces = [{ id: WS, name: 'Unknown workspace', is_default: true, role: 'unexpected' }]
  const requestsBeforeUnknown = mock.requests.length
  await page.reload()
  await expect(page.locator('#workspace-select option:checked')).toContainText('(unknown role)')
  await expect(page.getByRole('heading', { name: 'Workspace access unavailable' })).toBeVisible()
  await expect(page.locator('#chat-project, #chat-model')).toHaveCount(0)
  expect(mock.requests.slice(requestsBeforeUnknown).filter((request) => request.url.pathname.includes('/authoring'))).toEqual([])

  mock.workspaces = [{ id: WS, name: 'Owner workspace', is_default: true, role: 'owner' }]
  mock.authoring['p-alpha'].route = { ok: false, provider: null, model: null, reason: 'Unsupported project default', choices: AUTHORING_CHOICES.slice(1) }
  await page.reload()
  await page.goto('/chat')
  await page.getByLabel('Chat model').selectOption('codex-astra-high')
  await page.getByLabel('Message', { exact: true }).fill('Use the explicit eligible model')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page).toHaveURL(/\/projects\/p-alpha\/authoring\/as-new-\d+$/)
  expect(mock.requests.find((request) =>
    request.method === 'POST' && request.url.pathname.endsWith('/messages'),
  )?.body).toEqual({ content: 'Use the explicit eligible model', model: 'codex-astra-high' })
})

test('ux052_us20_s3', async ({ browser }) => {
  for (const mode of [
    { name: 'phone', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
    { name: '200% zoom', viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 },
  ]) {
    const context = await browser.newContext({ viewport: mode.viewport, deviceScaleFactor: mode.deviceScaleFactor })
    const page = await context.newPage()
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
    const mock = await mockApi(page)
    addLongLabels(mock)
    mock.workspaces[0].name = `Owner workspace ${'with-a-long-name-'.repeat(8)}`
    const release = mode.name === 'phone' ? mock.hold(`POST ${CHAT_LIST}`) : undefined

    await page.goto('/chat')
    await expect(page.getByRole('heading', { name: 'What do you want to build?' })).toBeVisible()
    expect(await page.evaluate(() => devicePixelRatio)).toBe(mode.deviceScaleFactor)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)
    expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)

    await workspacePicker(page)
    const workspace = page.locator('#workspace-select')
    const workspaceBounds = await workspace.boundingBox()
    expect(workspaceBounds, `${mode.name}: #workspace-select`).not.toBeNull()
    expect(workspaceBounds!.x + workspaceBounds!.width, `${mode.name}: #workspace-select`).toBeLessThanOrEqual(mode.viewport.width)
    await workspace.focus()
    expect(await workspace.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
    await page.keyboard.press('Escape')
    await expect(workspace).toBeHidden()
    await expect(accountToggle(page)).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeFocused()

    for (const id of ['chat-model', 'chat-project']) {
      const select = page.locator(`#${id}`)
      const bounds = await select.boundingBox()
      expect(bounds, `${mode.name}: #${id}`).not.toBeNull()
      expect(bounds!.x + bounds!.width, `${mode.name}: #${id}`).toBeLessThanOrEqual(mode.viewport.width)
      await select.focus()
      expect(await select.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
    }

    if (release) {
      const message = page.getByLabel('Message', { exact: true })
      await page.getByLabel('Chat model').selectOption('codex-astra-high')
      await message.fill('This pending draft stays only in component memory')
      await page.getByRole('button', { name: 'Send message' }).click()
      await expect(page.getByLabel('Project', { exact: true })).toBeDisabled()
      await expect(page.getByLabel('Chat model')).toBeDisabled()
      await expect(page.getByRole('button', { name: 'Plan a new feature' })).toBeDisabled()
      await expect(page.locator('form.composer').getByRole('status')).toHaveText('Starting your conversation…')
      expect(await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }))).toEqual({
        local: {},
        session: {},
      })

      await page.getByRole('button', { name: 'Menu', exact: true }).click()
      await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Overview', exact: true }).click()
      await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
      release()
      await page.goto('/chat')
      await expect(page.getByLabel('Message', { exact: true })).toHaveValue('')
      await expect(page.getByLabel('Chat model')).toHaveValue('')
    }
    await context.close()
  }
})

test('ux052_us21_s1', async ({ page }) => {
  await mockApi(page)
  await page.goto('/jobs?project=p-alpha&state=active&kind=implement')

  await expectNativeField(page, 'f-project', 'Project')
  await expectNativeField(page, 'f-state', 'State')
  await expectNativeField(page, 'f-kind', 'Kind')
  await expect(page.locator('#f-project')).toHaveValue('p-alpha')
  await expect(page.locator('#f-state')).toHaveValue('active')
  await expect(page.locator('#f-kind')).toHaveValue('implement')
  expect(await page.locator('#f-state option').evaluateAll((options) =>
    options.map((option) => (option as HTMLOptionElement).value),
  )).toEqual(['', 'active', 'attention', 'succeeded', 'ended'])
  expect(await page.locator('#f-kind option').evaluateAll((options) =>
    options.map((option) => (option as HTMLOptionElement).value),
  )).toEqual([
    '', 'implement', 'pr_review', 'pre_review', 'review_arbitration', 'ci_fix', 'conflict_fix',
    'address_review', 'apply_suggestion', 'address_issue_comment', 'epic_finalize', 'retro', 'noop',
  ])
  await page.locator('#f-kind').focus()
  await page.keyboard.press('n')
  await expect(page.locator('#f-kind')).toHaveValue('noop')
  await expect(page).toHaveURL(/project=p-alpha.*state=active.*kind=noop/)

  await page.goto('/projects/p-alpha/settings')
  await expectNativeField(page, 's-control', 'Control repository')
  await expect(page.locator('#s-control')).toHaveValue('8003')
  expect(await page.locator('#s-control option').evaluateAll((options) =>
    options.map((option) => (option as HTMLOptionElement).value),
  )).toEqual(['8001', '8002', '8003'])

  await page.goto('/projects/new')
  await page.getByRole('radio', { name: 'acme', exact: true }).check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Project name').fill('Gamma')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expectNativeField(page, 'control-repo', 'Control repository')
  expect(await page.locator('#control-repo option').evaluateAll((options) =>
    options.map((option) => (option as HTMLOptionElement).value),
  )).toEqual(['', '8001', '8002', '8003', '8004'])
})

test('ux052_us21_s2', async ({ page }) => {
  const projectsPath = `/api/v1/workspaces/${WS}/projects`
  const mock = await mockApi(page, {
    failures: { [`GET ${projectsPath}`]: { status: 503, detail: 'project choices unavailable' } },
  })
  await page.goto('/jobs?project=missing-project&state=active&kind=implement')

  const project = page.locator('#f-project')
  const sourceError = page.locator('#projects-source-status')
  await expectNativeField(page, 'f-project', 'Project')
  await expect(project).toBeDisabled()
  await expect(project).toHaveValue('missing-project')
  await expect(project.locator('option:checked')).toHaveText('Selected project: missing-project')
  await expect(project).toHaveAttribute('aria-describedby', 'projects-source-status')
  await expect(sourceError).toContainText('Projects could not load; project choices are unavailable.')
  await expect(sourceError.getByRole('button', { name: 'Retry projects' })).toBeVisible()
  await expect(page.locator('.native-select-field #projects-source-status')).toHaveCount(0)
  await expect(page).toHaveURL(/project=missing-project.*state=active.*kind=implement/)

  delete mock.failures[`GET ${projectsPath}`]
  await sourceError.getByRole('button', { name: 'Retry projects' }).click()
  await expect(project).toBeEnabled()
  await expect(project).toHaveValue('missing-project')
  await expect(page).toHaveURL(/project=missing-project.*state=active.*kind=implement/)

  mock.projects[0].control_repo_id = 9999
  await page.goto('/projects/p-alpha/settings')
  const settingsControl = page.locator('#s-control')
  await expect(settingsControl).toHaveValue('9999')
  await expect(settingsControl.locator('option:checked')).toHaveText('repository 9999')

  await page.goto('/projects/new')
  await page.getByRole('radio', { name: 'acme', exact: true }).check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Project name').fill('Gamma')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Control repository').selectOption('8002')
  const release = mock.hold(`POST /api/v1/workspaces/${WS}/orgs/800/control-repo`)
  await page.getByRole('button', { name: 'Create gamma-autopilot for me' }).click()
  await expect(page.locator('#control-repo')).toBeDisabled()
  await expect(page.locator('#control-repo')).toHaveValue('8002')
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
  expect(mock.mutations().filter((request) => request.url.pathname.endsWith('/projects'))).toHaveLength(0)
  release()
  await expect(page.locator('#control-repo')).toHaveValue('9004')
})

test('ux052_us21_s3', async ({ browser }) => {
  for (const mode of [
    { name: 'phone', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
    { name: '200% zoom', viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 },
  ]) {
    await test.step(mode.name, async () => {
      const context = await browser.newContext({ viewport: mode.viewport, deviceScaleFactor: mode.deviceScaleFactor })
      const page = await context.newPage()
      await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
      const violations = await installPolicyAudit(page)
      await mockApi(page)
      await page.goto('/jobs?project=p-alpha&state=active&kind=implement')

      const disclosure = page.locator('.jobs-filters-disclosure')
      const summary = disclosure.locator('summary')
      await expect(page.locator('.jobs-filter-summary')).toContainText('3 active filters:')
      await expect(page.getByRole('button', { name: 'Clear all' })).toBeVisible()
      await summary.focus()
      await page.keyboard.press('Enter')
      await expect(disclosure).toHaveJSProperty('open', true)
      await expect(page.locator('#f-project')).toHaveValue('p-alpha')
      await page.locator('#f-state').selectOption('attention')
      await expect(page).toHaveURL(/project=p-alpha.*state=attention.*kind=implement/)
      await expect(page.locator('.jobs-filter-summary')).toContainText('State: Needs attention')

      await page.goto('/projects/p-alpha')
      const sections = page.getByRole('navigation', { name: 'Project sections' })
      await expect(page.locator('#project-section')).toHaveCount(0)
      await expect(sections.locator('select')).toHaveCount(0)
      await expect(sections.getByRole('link')).toHaveText(['Jobs', 'Pull requests', 'Chats', 'Runners', 'Members', 'Settings', 'Advanced'])
      await expect(sections.getByRole('link', { name: 'Jobs', exact: true })).toHaveAttribute('aria-current', 'page')
      const runners = sections.getByRole('link', { name: 'Runners', exact: true })
      await runners.focus()
      expect(await runners.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL('/projects/p-alpha/runners')
      await expect(sections.getByRole('link', { name: 'Runners', exact: true })).toHaveAttribute('aria-current', 'page')
      await expect(sections.getByRole('link', { name: 'Jobs', exact: true })).not.toHaveAttribute('aria-current', 'page')

      expect(await page.evaluate(() => devicePixelRatio)).toBe(mode.deviceScaleFactor)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
      expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)
      expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
      expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
      await expect(page.locator('.ant-select, .ant-select-dropdown, [data-native-select-portal], style, [style]')).toHaveCount(0)
      expect(await page.evaluate(() => (window as typeof window & { __ux052Csp?: string[] }).__ux052Csp)).toEqual([])
      expect(violations).toEqual([])
      await context.close()
    })
  }
})

test('ux052_us22_s1 resource templates distinguish loading empty initial error and explicit stale data', async ({ page }) => {
  await page.goto('/ant-candidate.html?resource=loading')
  await expect(page.getByRole('status')).toHaveText('Loading Projects…')
  await expect(page.getByText('No projects')).toHaveCount(0)
  await page.goto('/ant-candidate.html?resource=empty')
  await expect(page.getByRole('heading', { name: 'No projects yet' })).toHaveCount(1)
  await page.goto('/ant-candidate.html?resource=populated')
  await expect(page.getByText('Private retained resource')).toHaveCount(1)
  await page.goto('/ant-candidate.html?resource=initial-error')
  await expect(page.getByRole('heading', { level: 2, name: 'Projects unavailable' })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Retry Projects' })).toHaveCount(1)
  await expect(page.getByRole('link', { name: 'Organisations' })).toHaveAttribute('href', '/orgs')
  await page.goto('/ant-candidate.html?resource=blocked-stale')
  await expect(page.getByText('Private retained resource')).toHaveCount(0)
  await page.goto('/ant-candidate.html?resource=stale')
  await expect(page.getByText('Private retained resource')).toHaveCount(1)
  await expect(page.getByText('Projects may be out of date.')).toHaveCount(1)
  await expect(page.locator('time')).toHaveAttribute('datetime', '2026-10-18T12:00:00Z')
})

test('ux052_us22_s2 unavailable items conceal deleted and foreign identifiers with one safe return', async ({ page }) => {
  await page.goto('/ant-candidate.html?resource=unavailable&id=deleted-runner-secret')
  const deleted = await page.locator('main').innerText()
  await page.goto('/ant-candidate.html?resource=unavailable&id=foreign-runner-secret')
  expect(await page.locator('main').innerText()).toBe(deleted)
  await expect(page.getByText('This item may have been removed, or it is not available in this workspace.')).toHaveCount(1)
  await expect(page.getByRole('link', { name: 'Runners' })).toHaveAttribute('href', '/runners')
  await expect(page.getByText(/runner-secret/)).toHaveCount(0)
})

test('ux052_us22_s3 access and runner policies conceal private data without template authority', async ({ page }) => {
  for (const file of ['ResourceState.tsx', 'CollectionPage.tsx', 'ItemPage.tsx']) {
    const source = await readFile(new URL(`../src/components/${file}`, import.meta.url), 'utf8')
    expect(source).not.toMatch(/\b(?:fetch|localStorage|sessionStorage)\b/)
  }
  await page.goto('/ant-candidate.html?resource=checking')
  for (const privateText of ['Private project context', 'Private project action', 'Private project summary', 'Private retained resource']) {
    await expect(page.getByText(privateText, { exact: true })).toHaveCount(0)
  }

  const privateItemText = [
    'Private runner header',
    'Private runner context',
    'Revoke template access',
    'Private runner policies',
    'Private runner body',
  ]
  await page.goto('/ant-candidate.html?resource=revocable')
  for (const privateText of privateItemText) {
    await expect(page.getByText(privateText, { exact: true })).toHaveCount(1)
  }
  await page.getByRole('button', { name: 'Revoke template access' }).click()
  for (const privateText of privateItemText) {
    await expect(page.getByText(privateText, { exact: true })).toHaveCount(0)
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Runner unavailable' })).toHaveCount(1)
  await expect(page.getByRole('link', { name: 'Runners' })).toHaveAttribute('href', '/runners')

  await page.goto('/ant-candidate.html?resource=item-error')
  for (const privateText of privateItemText) {
    await expect(page.getByText(privateText, { exact: true })).toHaveCount(0)
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Runner unavailable' })).toHaveCount(1)
  await expect(page.getByRole('link', { name: 'Runners' })).toHaveAttribute('href', '/runners')
})

test('ux052_us24_s1 project collection overview and board keep identity role actions and links', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock)

  await page.goto('/projects')
  await expect(page.getByRole('heading', { level: 1, name: 'Projects', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'New project' })).toHaveCount(1)
  const projects = page.getByRole('list', { name: 'Projects', exact: true })
  const alpha = projects.getByRole('link', { name: /^Alpha/ })
  await expect(alpha).toHaveAttribute('href', '/projects/p-alpha')
  const row = alpha.locator('..')
  await expect(row).toContainText('active')
  await expect(row).toContainText('acme')

  await alpha.click()
  await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()
  await expect(page.locator('.page-header')).toContainText('active')
  await expect(page.locator('.page-header')).toContainText('acme')
  await expect(page.locator('.back-link')).toHaveAttribute('href', '/projects')
  await expect(page.getByRole('navigation', { name: 'Project sections' }).getByRole('link')).toHaveText([
    'Jobs', 'Pull requests', 'Chats', 'Runners', 'Members', 'Settings', 'Advanced',
  ])

  await expect(page.locator('.page-header').getByRole('link', { name: 'GitHub board (opens GitHub)' })).toHaveAttribute('href', 'https://github.com/orgs/acme/projects/1')

  await selectWorkspace(page, SHARED_WS)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Projects', exact: true }).click()
  await expect(page.getByRole('link', { name: /^Alpha/ })).toBeVisible()
  await expect(page.getByRole('link', { name: 'New project' })).toHaveCount(0)

  mock.workspaces[0].role = 'viewer'
  await page.goto('/projects/p-alpha')
  await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()
  await expect(page.locator('.page-header')).toContainText('active')
  await expect(page.locator('.page-header')).toContainText('acme')
  await expect(page.locator('.back-link')).toHaveAttribute('href', '/projects')
  await expect(page.getByRole('navigation', { name: 'Project sections' }).getByRole('link')).toHaveText([
    'Jobs', 'Pull requests',
  ])
  await expect(page.getByRole('link', { name: 'Settings', exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Chats', exact: true })).toHaveCount(0)

  await page.goto('/projects/p-alpha/about')
  await expect(page).toHaveURL('/projects/p-alpha/jobs')
  await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()
  await expect(page.locator('.page-header')).toContainText('active')
  await expect(page.locator('.page-header')).toContainText('acme')
  await expect(page.locator('.back-link')).toHaveAttribute('href', '/projects')
  await expect(page.getByRole('navigation', { name: 'Project sections' }).getByRole('link')).toHaveText([
    'Jobs', 'Pull requests',
  ])
  await expect(page.getByRole('link', { name: 'Settings', exact: true })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Summary' })).toHaveCount(0)
})

test('ux052_us24_s2 project templates name loading empty failure stale and unavailable recovery', async ({ page }) => {
  const mock = await mockApi(page)
  const alpha = structuredClone(mock.projects[0])
  await page.goto('/projects/foreign-project')
  await expect(page.getByRole('heading', { level: 1, name: 'Project unavailable' })).toBeVisible()
  await expect(page.getByText('This item may have been removed, or it is not available in this workspace.')).toBeVisible()
  await expect(page.locator('.back-link')).toHaveAttribute('href', '/projects')
  await expect(page.getByText('foreign-project')).toHaveCount(0)

  mock.projects = [alpha]
  addWaitingProject(mock)
  await page.goto('/projects/p-waiting/about')
  await expect(page).toHaveURL('/projects/p-waiting/settings')
  const coverage = page.getByRole('region', { name: /Waiting for App access/ })
  await expect(coverage).toBeVisible()
  const projectPath = `/api/v1/workspaces/${WS}/projects/p-waiting`
  mock.failures[`GET ${projectPath}`] = {
    status: 503,
    detail: 'project refresh unavailable',
  }
  await coverage.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByText('Project may be out of date.')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Beta' })).toBeVisible()
  await expect(page.locator('.page-header')).toContainText('paused')
  await expect(page.locator('.page-header')).toContainText('acme')
  delete mock.failures[`GET ${projectPath}`]
  await page.getByRole('button', { name: 'Retry Project' }).click()
  await expect(page.getByText('Project may be out of date.')).toHaveCount(0)
  await expect(coverage).toBeVisible()

})

test('ux052_us24_s3 board and work remain read only and reflow in accessibility modes', async ({ browser }) => {
  for (const mode of [
    { name: 'phone', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
    { name: '200% zoom', viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 },
  ]) {
    await test.step(mode.name, async () => {
      const context = await browser.newContext({ viewport: mode.viewport, deviceScaleFactor: mode.deviceScaleFactor })
      const page = await context.newPage()
      await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
      const violations = await installPolicyAudit(page)
      const mock = await mockApi(page)
      addLongProjectWork(mock)
      const queueBefore = JSON.stringify(mock.queue)
      const pullsBefore = JSON.stringify(mock.pulls)

      await page.goto('/projects/p-alpha/jobs')
      await expect(page.locator('.page-header')).toContainText('Alpha')
      await expect(page.locator('.page-header')).toContainText('active')
      await expect(page.locator('.page-header')).toContainText('acme')
      await expect(page.getByRole('button', { name: /move|hold|merge/i })).toHaveCount(0)
      await expect(page.locator('main form')).toHaveCount(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)

      const sections = page.getByRole('navigation', { name: 'Project sections' })
      await expect(sections.locator('select')).toHaveCount(0)
      const jobs = sections.getByRole('link', { name: 'Jobs', exact: true })
      await jobs.focus()
      expect(await jobs.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL('/projects/p-alpha/jobs')
      await expect(jobs).toHaveAttribute('aria-current', 'page')
      await expect(page.getByRole('heading', { name: /Queue \(/ })).toBeVisible()
      await expect(page.getByText(/artifact-0123456789abcdef/).first()).toBeVisible()
      await sections.getByRole('link', { name: 'Pull requests', exact: true }).click()
      await expect(page.getByRole('heading', { name: /Pull requests \(/ })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
      expect(mock.mutations()).toHaveLength(0)
      expect(JSON.stringify(mock.queue)).toBe(queueBefore)
      expect(JSON.stringify(mock.pulls)).toBe(pullsBefore)
      expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)
      expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
      expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
      expect(await page.evaluate(() => (window as typeof window & { __ux052Csp?: string[] }).__ux052Csp)).toEqual([])
      expect(violations).toEqual([])
      await context.close()
    })
  }
})

test('ux052_us23_s1 shell keyboard focus drawer and workspace announcement remain intact', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  mock.workspaces.find((workspace) => workspace.id === SHARED_WS)!.name = 'Shared release workspace'
  await page.goto('/orgs')

  const skip = page.getByRole('link', { name: 'Skip to content' })
  await skip.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/orgs#main$/)
  await expect(page.locator('main#main')).toBeVisible()

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Overview', exact: true }).click()
  const overviewHeading = page.getByRole('heading', { level: 1, name: 'Overview' })
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await expect(overviewHeading).toBeFocused()

  await page.setViewportSize({ width: 390, height: 844 })
  const menu = page.getByRole('button', { name: 'Menu', exact: true })
  await expect(menu).toHaveClass(/ant-btn/)
  await menu.focus()
  await page.keyboard.press('Enter')
  const drawer = page.getByRole('navigation', { name: 'Main' })
  const firstLink = drawer.getByRole('link', { name: 'Chat', exact: true })
  await expect(drawer.locator('select')).toHaveCount(1)
  await expect(firstLink).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(accountToggle(page)).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(firstLink).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()

  await menu.click()
  await drawer.getByRole('link', { name: 'Organisations', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Organisations' })).toBeFocused()
  await selectWorkspace(page, SHARED_WS)
  await expect(page).toHaveURL(/\/$/)
  await expect(overviewHeading).toBeFocused()
  await expect(page.locator('.workspace-announcement')).toHaveText(
    'Workspace changed to Shared release workspace. Overview is now open.',
  )
  await expect(page.locator('.workspace-announcement')).toHaveAttribute('aria-live', 'polite')
  await expect(page.locator('#workspace-select option:checked')).toContainText('(viewer)')
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
})

test('ux052_us23_s2 session transitions conceal prior workspace content', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  mock.projects[0].name = 'Last workspace private project'
  const releaseInitial = mock.hold('GET /api/v1/me')
  await page.goto('/projects')
  await expect(page.getByText('Signing in…')).toBeVisible()
  await expect(page.getByText('Last workspace private project')).toHaveCount(0)
  releaseInitial()
  await expect(page.getByRole('link', { name: /^Last workspace private project/ })).toBeVisible()

  const releaseSameWorkspace = mock.hold('GET /api/v1/me')
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(page.getByText('Checking workspace access…')).toHaveCount(0)
  await expect(page).toHaveURL(/\/projects$/)
  releaseSameWorkspace()
  await expect(page.getByRole('link', { name: /^Last workspace private project/ })).toBeVisible()
  await expect(page).toHaveURL(/\/projects$/)
  await expect(page.locator('.workspace-announcement')).toBeEmpty()

  await selectWorkspace(page, SHARED_WS)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Projects', exact: true }).click()
  await page.getByRole('link', { name: /^Last workspace private project/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: /^Last workspace private project/ })).toBeVisible()

  const selected = mock.workspaces.find((workspace) => workspace.id === SHARED_WS)!
  selected.role = 'unexpected'
  const releaseUnknown = mock.hold('GET /api/v1/me')
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(page.getByText('Checking workspace access…')).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1, name: 'Last workspace private project' })).toBeVisible()
  releaseUnknown()
  await expect(page.getByRole('heading', { level: 1, name: 'Workspace access unavailable' })).toBeVisible()
  await expect(page.getByText('Last workspace private project')).toHaveCount(0)
  await expect(page.locator('.workspace-content')).toHaveCount(0)

  selected.role = 'viewer'
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByLabel('Workspace')).toHaveValue(SHARED_WS)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Projects', exact: true }).click()
  await page.getByRole('link', { name: /^Last workspace private project/ }).click()

  mock.workspaces = mock.workspaces.filter((workspace) => workspace.id !== SHARED_WS)
  mock.projects[0].name = 'Current workspace project'
  const releaseRemoved = mock.hold('GET /api/v1/me')
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByText('Checking workspace access…')).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1, name: 'Last workspace private project' })).toBeVisible()
  releaseRemoved()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('alert')).toContainText('Access to the selected workspace was removed')
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
  await expect(page.getByText('Last workspace private project')).toHaveCount(0)
})

test('ux052_us23_s3 overview recovery roles persistence and accessibility modes', async ({ browser }) => {
  const modes = [
    { name: 'desktop', viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 },
    { name: 'phone', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
    { name: '200% zoom', viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 },
  ]

  for (const mode of modes) {
    await test.step(mode.name, async () => {
      const context = await browser.newContext({ viewport: mode.viewport, deviceScaleFactor: mode.deviceScaleFactor })
      const page = await context.newPage()
      await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
      const mock = await mockApi(page)
      addLongLabels(mock)
      addAttentionMix(mock)
      addSharedWorkspace(mock)
      mock.orgs = []
      const paused = mock.projects.find((project) => project.status === 'paused')!
      const pausedName = `Paused ${'release-readiness-'.repeat(7)}`
      paused.name = pausedName
      const runnersPath = `/api/v1/workspaces/${WS}/runners`
      mock.failures[`GET ${runnersPath}`] = { status: 503, detail: 'runner source unavailable' }

      await page.goto('/')
      const pausedGroup = page.getByRole('region', { name: 'Paused projects' })
      await expect(pausedGroup.getByRole('link', { name: pausedName })).toBeVisible()
      await expect(pausedGroup.locator('.attention__count .ant-tag')).toHaveText('1 paused')
      await expect(page.getByRole('region', { name: 'Open escalations' }).getByRole('link').first()).toBeVisible()
      const retry = page.getByRole('button', { name: 'Try again — runners', exact: true })
      await expect(retry).toBeVisible()
      await expect(retry).toHaveClass(/ant-btn/)
      await retry.focus()
      expect(await retry.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
      await expect(page.getByRole('region', { name: 'Getting started' })).toBeVisible()

      delete mock.failures[`GET ${runnersPath}`]
      await retry.click()
      await expect(page.getByRole('region', { name: 'Offline runners' }).getByRole('link').first()).toBeVisible()

      const collapse = page.getByRole('button', { name: 'Collapse menu' })
      if (await collapse.isVisible()) await collapse.click()
      await selectWorkspace(page, SHARED_WS)
      await expect(page.getByRole('region', { name: 'Getting started' })).toHaveCount(0)
      await expect(page.getByText('Unblock a needs-human PR from GitHub')).toHaveCount(0)

      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
      expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)
      expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
      expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
      expect(await page.evaluate(() => Object.keys(localStorage).sort())).toEqual(
        mode.name === 'desktop' ? ['autop.sidebar.collapsed.v1'] : [],
      )
      expect(await page.evaluate(() => Object.keys(sessionStorage))).toEqual([])
      await context.close()
    })
  }
})

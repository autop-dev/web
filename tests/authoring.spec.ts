// Spec 042 US7, US8 and US9: the project's Chats tab, the conversation page and its proposal card, against
// the stubbed API.

import { expect, type Page, test } from '@playwright/test'

import { addSharedWorkspace, CSRF, mockApi, SHARED_WS, WS } from './support/mockApi'
import { selectWorkspace } from './support/shell'

const LIST = `/api/v1/workspaces/${WS}/projects/p-alpha/authoring`
const REASON = 'issue authoring requires a native Claude or Codex route'

test('setup rollout keeps legacy conversations usable without duplicate rows', async ({ page }) => {
  const mock = await mockApi(page)
  const sessions = mock.authoring['p-alpha'].sessions
    .filter((session) => session.kind !== 'setup')
    .map(({ kind: _kind, ...session }) => session)
  await page.route(`**${LIST}?*`, (route) => route.fulfill({
    json: { sessions, route: mock.authoring['p-alpha'].route },
  }))
  await page.route(`**${LIST}/as-open`, (route) => route.fulfill({
    json: {
      ...sessions.find((session) => session.id === 'as-open'),
      messages: mock.transcripts['as-open'], live_turn: null, proposal: null,
      filing: null, spec: null, runner: null,
    },
  }))
  await page.goto('/projects/p-alpha/authoring')
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(sessions.length + 1)
  await expect(page.locator('.authoring-kind')).toHaveText(sessions.map(() => 'authoring'))
  await page.getByRole('link', { name: 'Let runners report disk pressure' }).click()
  await expect(page.getByLabel('Message', { exact: true })).toBeEnabled()
  await expect(page.getByRole('heading', { name: 'Setup checklist' })).toHaveCount(0)
})

test('setup rollout refuses a legacy create response instead of opening issue authoring', async ({ page }) => {
  const mock = await mockApi(page)
  let creates = 0
  await page.route(`**${LIST}`, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    creates++
    await route.fulfill({ status: 201, json: { id: 'legacy-empty', state: 'open' } })
  })
  await page.goto('/projects/p-alpha/authoring')
  await page.getByRole('button', { name: 'Set up', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Setup conversations need an API upgrade.')
  await expect(page).toHaveURL('/projects/p-alpha/authoring')
  expect(creates).toBe(1)
  expect(mock.requests.filter((request) => request.method === 'POST')).toEqual([])
})

test('S7.2 conversations_list_rows_labels_and_filed_link', async ({ page }) => {
  const mock = await mockApi(page)
  const store = mock.authoring['p-alpha']
  await page.clock.setFixedTime(new Date(Date.parse(String(store.sessions[0].updated_at)) + 2 * 60_000))
  store.sessions.splice(
    2,
    0,
    mock.authoringSession('as-queued', 'Queued <b>markup</b> stays text', 'turn_queued', 40),
    mock.authoringSession('as-filing', 'Filing now', 'filing', 50),
    mock.authoringSession('as-failed', 'A failed turn', 'failed', 55),
    mock.authoringSession('as-closed', 'Closed one', 'closed', 58),
  )
  await page.goto('/projects/p-alpha/authoring')
  // The list page is headed by the project, with Chats the active section.
  await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()
  await expect(page.getByRole('link', { name: '← Projects' })).toHaveAttribute('href', '/projects')
  await expect(
    page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Chats', exact: true }),
  ).toHaveAttribute('aria-current', 'page')

  const rows = page.getByRole('table').getByRole('row')
  // Header + eight rows, newest first as the plane returns them.
  await expect(rows).toHaveCount(9)
  const labels = ['open', 'proposal ready', 'waiting for a runner', 'filing', 'failed', 'closed', 'filed', 'open']
  for (const [n, label] of labels.entries()) {
    await expect(rows.nth(n + 1).getByRole('cell').first().locator('.badge')).toHaveText(label)
  }
  await expect(rows.nth(1).getByRole('rowheader').getByRole('link', { name: 'Let runners report disk pressure' })).toHaveAttribute(
    'href',
    '/projects/p-alpha/authoring/as-open',
  )
  await expect(rows.nth(1).getByRole('cell').nth(1)).toHaveText('octocat')
  await expect(rows.nth(2).getByRole('cell').nth(1)).toHaveText('bob')
  await expect(rows.nth(1).locator('time')).toHaveText('2m ago')
  await expect(rows.nth(3).getByRole('link', { name: 'Queued <b>markup</b> stays text' })).toBeVisible()

  // A filed row links to its epic on GitHub; only the filed row does.
  const filed = rows.nth(7)
  await expect(filed.getByRole('link', { name: /acme\/api#90/ })).toHaveAttribute('href', 'https://github.com/acme/api/issues/90')
  await expect(page.locator('.authoring-filed')).toHaveCount(1)
})

test('S7.2 conversations_list_survives_a_removed_starter', async ({ page }) => {
  const mock = await mockApi(page)
  // ATC sends `created_by: null` once the starter's account is gone.
  mock.authoring['p-alpha'].sessions.unshift({ ...mock.authoringSession('as-orphan', 'Orphaned plan', 'open', 1), created_by: null })
  await page.goto('/projects/p-alpha/authoring')
  const row = page.getByRole('table').getByRole('row').nth(1)
  await expect(row.getByRole('link', { name: 'Orphaned plan' })).toBeVisible()
  await expect(row.getByRole('cell').nth(1)).toHaveText('a removed account')
  await expect(row.getByRole('rowheader')).toContainText('started by a removed account')
})

test('S7.2 conversations_list_empty', async ({ page }) => {
  const mock = await mockApi(page)
  mock.authoring['p-alpha'].sessions = []
  await page.goto('/projects/p-alpha/authoring')
  await expect(page.getByRole('heading', { name: 'No conversations yet' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeVisible()
})

test('US7 S7.4 conversation lists fetch both kinds and preserve newest-first ordering', async ({ page }) => {
  const mock = await mockApi(page)
  mock.authoring['p-alpha'].sessions.unshift(
    mock.authoringSession('as-setup-new', 'Newest setup conversation', 'open', 1, { kind: 'setup' }),
  )
  await page.goto('/projects/p-alpha/authoring')

  const rows = page.getByRole('table').getByRole('row')
  await expect(rows.nth(1).getByRole('link', { name: 'Newest setup conversation' })).toBeVisible()
  await expect(rows.nth(2).getByRole('link', { name: 'Let runners report disk pressure' })).toBeVisible()
  const kinds = mock.requests
    .filter((request) => request.method === 'GET' && request.url.pathname === LIST)
    .map((request) => request.url.searchParams.get('kind'))
    .sort()
  expect(kinds).toEqual(['authoring', 'setup'])
})

for (const from of ['/projects/p-alpha/work', '/projects/p-alpha/authoring']) {
  test(`S7.3 new_conversation_creates_and_navigates (${from})`, async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto(from)
    if (from.endsWith('/work')) await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Chats', exact: true }).click()
    await page.getByRole('button', { name: 'New conversation' }).click()
    await expect(page).toHaveURL(/\/projects\/p-alpha\/authoring\/as-new-4$/)
    // The new conversation's page: the composer focused, the empty-state hint.
    await expect(page.getByRole('heading', { level: 1, name: 'Untitled conversation' })).toBeVisible()
    await expect(page.locator('.account').getByRole('link', { name: 'New Task' })).toHaveAttribute('href', '/chat?project=p-alpha')
    await expect(page.getByLabel('Message')).toBeFocused()
    await expect(page.getByLabel('Message')).toHaveAccessibleDescription(
      'Describe the problem, the outcome you want and which repositories it touches; Autop asks what it cannot infer.',
    )
    await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled()
    const posts = mock.requests.filter((r) => r.method === 'POST' && r.url.pathname === LIST)
    expect(posts).toHaveLength(1)
    expect(posts[0].headers['x-csrf-token']).toBe(CSRF)
    expect(posts[0].body).toEqual({ kind: 'authoring' })
    // No message is sent: creating a session queues no turn.
    expect(mock.requests.some((r) => r.method === 'POST' && r.url.pathname.startsWith(`${LIST}/`))).toBe(false)
    expect(mock.authoring['p-alpha'].sessions[0].state).toBe('open')
  })

  test(`S7.3 route_reason_replaces_new_conversation (${from})`, async ({ page }) => {
    const mock = await mockApi(page)
    mock.authoring['p-alpha'].route = { ok: false, provider: null, model: null, reason: REASON }
    await page.goto(from)
    if (from.endsWith('/work')) await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Chats', exact: true }).click()
    const notice = page.locator('.authoring-route')
    await expect(notice).toContainText(REASON)
    await expect(notice.getByRole('link', { name: 'Advanced configuration' })).toHaveAttribute('href', '/projects/p-alpha/advanced')
    await expect(page.getByRole('button', { name: 'New conversation' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Set up' })).toHaveCount(0)
    // The sessions stay listed.
    await expect(page.locator('main').getByText('Let runners report disk pressure')).toBeVisible()
  })
}

for (const from of ['/projects/p-alpha/work', '/projects/p-alpha/authoring']) {
  test(`US7 S7.1 setup_button_creates_and_navigates (${from})`, async ({ page }) => {
    const mock = await mockApi(page)
    await page.goto(from)
    if (from.endsWith('/work')) await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Chats', exact: true }).click()
    await page.getByRole('button', { name: 'Set up' }).click()
    await expect(page).toHaveURL(/\/projects\/p-alpha\/authoring\/as-new-4$/)
    expect(mock.requests.find((request) => request.method === 'POST' && request.url.pathname === LIST)?.body).toEqual({ kind: 'setup' })
    expect(mock.authoring['p-alpha'].sessions[0].kind).toBe('setup')
  })
}

test('project setup is reached from Projects and retains busy and error recovery', async ({ page }) => {
  const mock = await mockApi(page)
  const release = mock.hold(`POST ${LIST}`)
  await page.goto('/projects')
  await page.getByRole('list', { name: 'Projects', exact: true }).getByRole('link', { name: /^Alpha/ }).click()
  await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Chats', exact: true }).click()
  const setup = page.getByRole('button', { name: /^(Set up|Starting conversation…)$/ })
  await setup.click()
  await expect(setup).toBeDisabled()
  await expect.poll(() => mock.requests.filter((request) =>
    request.method === 'POST' && request.url.pathname === LIST).length).toBe(1)
  await setup.evaluate((button) => (button as HTMLButtonElement).click())
  expect(mock.requests.filter((request) => request.method === 'POST' && request.url.pathname === LIST)).toHaveLength(1)
  mock.failures[`POST ${LIST}`] = { status: 422, detail: 'setup is unavailable for Alpha' }
  release()
  await expect(page.getByRole('alert')).toContainText('setup is unavailable for Alpha')
  await expect(page).toHaveURL('/projects/p-alpha/authoring')
  delete mock.failures[`POST ${LIST}`]
  await setup.click()
  await expect(page).toHaveURL(/\/projects\/p-alpha\/authoring\/as-new-4$/)
  expect(mock.authoring['p-alpha'].sessions[0].kind).toBe('setup')
})

test('US7 S7.3 setup checklist renders ordered facts, marks and fixing links', async ({ page }) => {
  await mockApi(page)
  await page.goto('/projects/p-alpha/authoring/as-setup')
  const checklist = page.getByRole('region', { name: 'Setup checklist' })
  await expect(checklist.getByRole('listitem').locator('strong')).toHaveText([
    'Sign-in and workspace',
    'Autop ATC',
    'Autop Coder',
    'Autop Reviewer',
    'Board Status',
    'Board Priority',
    'Control repository: AGENTS.md',
    'Control repository: CLAUDE.md',
    'Control repository: specs/README.md',
    'Control repository: .specify/memory/constitution.md',
    'Control repository: .specify/scripts/bash/create-new-feature.sh',
    'acme/api: labels',
    'acme/web: labels',
    'acme/api: AGENTS.md',
    'acme/web: AGENTS.md',
    'Project: Alpha',
    'Route: implement',
    'Route: issue authoring',
    'Runner: macmini-1',
    'Runner: laptop',
    'acme/api: project profile',
    'acme/web: project profile',
    'Setup conversation smoke test',
  ])
  await expect(checklist.getByText('Autop Coder')).toBeVisible()
  await expect(checklist.getByLabel('missing').first()).toBeVisible()
  await expect(checklist.getByRole('link', { name: /Install/ })).toHaveAttribute('href', /autop-coder/)
  await expect(checklist.getByText('Missing Blocked')).toBeVisible()
  await expect(checklist.getByRole('link', { name: 'Board' }).first()).toHaveAttribute('href', 'https://github.com/orgs/acme/projects/1')
  await expect(checklist.getByRole('listitem').filter({ hasText: 'Route: issue authoring' }).getByRole('link', { name: 'Advanced' })).toHaveAttribute('href', '/projects/p-alpha/advanced')
  await expect(checklist.getByRole('listitem').filter({ hasText: 'Board Status' }).getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/projects/p-alpha/settings#board')
  await expect(checklist.getByText('Control repository: CLAUDE.md')).toBeVisible()
  await expect(checklist.getByRole('link', { name: 'Repository' }).first()).toHaveAttribute('href', 'https://github.com/acme/alpha-autopilot')
  await expect(checklist.getByText('Missing retro-proposal')).toBeVisible()
  await expect(checklist.getByText('acme/web: AGENTS.md')).toBeVisible()
  await expect(checklist.getByText('Runner: laptop')).toBeVisible()
  await expect(checklist.getByRole('link', { name: 'Runners' }).first()).toHaveAttribute('href', '/runners')
  await expect(checklist.getByText('Run autop-onboard-project')).toBeVisible()
  const missingProfile = checklist.getByRole('listitem').filter({ hasText: 'acme/web: project profile' })
  await expect(missingProfile.getByLabel('missing')).toBeVisible()
  await expect(missingProfile.getByRole('link', { name: 'Profile' })).toHaveAttribute('href', 'https://github.com/acme/alpha-autopilot')
  const existingProfile = checklist.getByRole('listitem').filter({ hasText: 'acme/api: project profile' })
  await expect(existingProfile.getByLabel('done')).toBeVisible()
  await expect(existingProfile.getByRole('link', { name: 'Profile' })).toHaveAttribute('href', 'https://github.com/acme/alpha-autopilot/blob/main/profile/api.md')
  await expect(checklist.getByRole('link', { name: 'Conversations' })).toHaveAttribute('href', '/projects/p-alpha/authoring')
})

test('US7 S7.3 configured route without a runner does not complete the smoke test', async ({ page }) => {
  const mock = await mockApi(page)
  const facts = mock.setupFacts['p-alpha'] as { runners: unknown[]; routes: Record<string, { ok: boolean }> }
  facts.runners = []
  facts.routes.issue_authoring.ok = true
  await page.goto('/projects/p-alpha/authoring/as-setup')
  const smoke = page.getByRole('listitem').filter({ hasText: 'Setup conversation smoke test' })
  await expect(smoke.getByLabel('missing')).toBeVisible()
})

test('US7 S7.3 readiness alone does not complete the smoke test', async ({ page }) => {
  const mock = await mockApi(page)
  const facts = mock.setupFacts['p-alpha'] as { routes: Record<string, { ok: boolean; provider: string | null }> }
  facts.routes.issue_authoring = { ok: true, provider: 'claude' }
  await page.goto('/projects/p-alpha/authoring/as-setup')
  const smoke = page.getByRole('listitem').filter({ hasText: 'Setup conversation smoke test' })
  await expect(smoke.getByLabel('missing')).toBeVisible()
  await expect(smoke).toContainText('Run the setup smoke test')
})

test('US7 S7.3 unchecked setup facts stay muted', async ({ page }) => {
  const mock = await mockApi(page)
  const facts = mock.setupFacts['p-alpha'] as { repos: Array<Record<string, unknown>> }
  Object.assign(facts.repos[1], { files: null, labels: { missing: null, unchecked: true }, error: 'unchecked' })
  await page.goto('/projects/p-alpha/authoring/as-setup')
  const row = page.getByRole('listitem').filter({ hasText: 'acme/web: labels' })
  await expect(row).toHaveClass(/muted/)
  await expect(row.getByLabel('unchecked')).toBeVisible()
})

test('US7 S7.3 setup facts refetch on state change, never on the live poll', async ({ page }) => {
  const mock = await mockApi(page)
  mock.authoring['p-alpha'].sessions.unshift(mock.authoringSession('as-setup-live', 'Set up Alpha', 'open', 0, { kind: 'setup' }))
  mock.liveTurn('as-setup-live', { state: 'running', runner: 'macmini-1' })
  await page.clock.install()
  await page.goto('/projects/p-alpha/authoring/as-setup-live')
  await expect(page.getByRole('heading', { name: 'Setup checklist' })).toBeVisible()
  const factsReads = () => mock.requests.filter((request) => request.method === 'GET' && request.url.pathname.endsWith('/projects/p-alpha/setup-facts')).length
  expect(factsReads()).toBe(1)
  await page.clock.runFor(3_100)
  expect(factsReads()).toBe(1)
  mock.settleTurn('as-setup-live', { reply: 'Ready for the next step.' })
  await page.clock.runFor(3_100)
  await expect.poll(factsReads).toBe(2)
})

test('US7 S7.4 setup kind badges and state labels', async ({ page }) => {
  const mock = await mockApi(page)
  const states = ['open', 'turn_queued', 'turn_running', 'proposed', 'filing', 'filed', 'failed', 'closed']
  mock.authoring['p-alpha'].sessions = states.map((state, index) => mock.authoringSession(`setup-${state}`, state, state, index, { kind: 'setup' }))
  await page.goto('/projects/p-alpha/authoring')
  const rows = page.getByRole('table').getByRole('row')
  const labels = ['open', 'waiting for a runner', 'thinking', 'plan ready', 'writing', 'done', 'failed', 'closed']
  for (const [index, label] of labels.entries()) {
    await expect(rows.nth(index + 1).locator('.authoring-kind')).toHaveText('setup')
    await expect(rows.nth(index + 1).getByRole('cell').first().locator('.badge')).toHaveText(label)
  }
  mock.liveTurns['setup-turn_queued'] = { state: 'queued', job_id: 'j-setup', runner: null, runner_available: true }
  await page.goto('/projects/p-alpha/authoring/setup-turn_queued')
  await expect(page.locator('.page-header .badge')).toHaveText('waiting for a runner')
})

test('S7.3 conversation_page_sends_the_first_message', async ({ page }) => {
  const mock = await mockApi(page)
  mock.authoring['p-alpha'].sessions.unshift(mock.authoringSession('as-blank', '', 'open', 0))
  await page.goto('/projects/p-alpha/authoring/as-blank')
  await expect(page.getByLabel('Message')).toBeFocused()
  await page.getByLabel('Message').fill('  Runners should report disk pressure  ')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('status')).toHaveText('Waiting for a runner. Runners')
  await expect(page.getByLabel('Message')).toBeDisabled()
  await expect(page.getByRole('heading', { level: 1, name: 'Runners should report disk pressure' })).toBeVisible()
  const posts = mock.requests.filter((r) => r.method === 'POST' && r.url.pathname === `${LIST}/as-blank/messages`)
  expect(posts).toHaveLength(1)
  expect(posts[0].headers['x-csrf-token']).toBe(CSRF)
  expect(posts[0].body).toEqual({ content: 'Runners should report disk pressure' })
})

test('saved model allows ongoing chat despite an unusable project default', async ({ page }) => {
  const mock = await mockApi(page)
  mock.findAuthoring('as-open').model = 'codex-astra-high'
  mock.authoring['p-alpha'].route = { ok: false, provider: null, model: null, reason: REASON }
  await page.goto('/projects/p-alpha/authoring/as-open')
  await expect(page.getByRole('heading', { level: 1, name: 'Let runners report disk pressure' })).toBeVisible()
  await expect(page.getByLabel('Message', { exact: true })).toBeEnabled()
  await expect(page.getByLabel('Chat model')).toHaveCount(0)
  await page.getByLabel('Message', { exact: true }).fill('Plan the change')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  expect(mock.requests.find((r) => r.method === 'POST' && r.url.pathname === `${SESSION}/messages`)?.body).toEqual({ content: 'Plan the change', model: 'codex-astra-high' })
})

test('S7.3 conversation_page_unknown_session', async ({ page }) => {
  await mockApi(page)
  await page.goto('/projects/p-alpha/authoring/as-missing')
  await expect(page.getByRole('heading', { name: 'Conversation not found' })).toBeVisible()
  await expect(page.getByLabel('Message')).toHaveCount(0)
})

test('S7.5 chat_is_the_primary_navigation_destination', async ({ page }) => {
  await mockApi(page)
  await page.goto('/projects/p-alpha/authoring')
  await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()
  const links = page.getByRole('navigation', { name: 'Main' }).locator('.nav__link')
  await expect(links).toHaveText(['Chat', 'Overview', 'Projects', 'Jobs', 'Runners', 'Organisations'])
  // The project Chats tab retains Projects; individual conversations use Chat.
  await expect(links.nth(2)).toHaveAttribute('aria-current', 'page')
})

for (const size of [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`S7.4 no_horizontal_scroll (${size.width}x${size.height})`, async ({ page }) => {
    const mock = await mockApi(page)
    mock.authoring['p-alpha'].sessions.unshift(
      mock.authoringSession('as-long', `A very long title ${'x'.repeat(80)}`, 'turn_queued', 1, {
        login: 'a-person-with-a-really-long-login-name',
      }),
    )
    await page.setViewportSize(size)
    for (const path of ['/projects/p-alpha/authoring', '/projects/p-alpha/authoring/as-long']) {
      await page.goto(path)
      await expect(page.locator('main').getByText(/^A very long title/).first()).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, path).toBeLessThanOrEqual(0)
      if (path.endsWith('/authoring')) {
        // On the phone the starter moves under the title instead of a column.
        const starter = page.getByText('started by a-person-with-a-really-long-login-name')
        if (size.width < 640) await expect(starter).toBeVisible()
        else await expect(starter).toBeHidden()
        const wrap = await page.locator('.table-wrap').evaluate((el) => el.scrollWidth - el.clientWidth)
        expect(wrap).toBeLessThanOrEqual(0)
      }
    }
  })

  test(`US7 S7.5 setup surfaces have no horizontal scroll (${size.width}x${size.height})`, async ({ page }) => {
    const mock = await mockApi(page)
    mock.projects.push({ ...mock.projects[0], id: 'p-beta', name: `Beta ${'project '.repeat(8)}` })
    await page.setViewportSize(size)
    for (const path of ['/orgs', '/projects/p-alpha/authoring/as-setup']) {
      await page.goto(path)
      await expect(page.locator('main h1')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0)
    }
  })
}

const SETUP = `${LIST}/as-setup`
const SESSION = `${LIST}/as-open`
const posted = (mock: Awaited<ReturnType<typeof mockApi>>, path: string) =>
  mock.requests.filter((r) => r.method === 'POST' && r.url.pathname === path)
const writeCard = (page: Page) => page.getByRole('region', { name: 'Write plan' })
const proposeSetup = (mock: Awaited<ReturnType<typeof mockApi>>) => { mock.findAuthoring('as-setup').state = 'proposed' }

test('US8 S8.1 write plan shows counts, repository groups, previews and verification', async ({ page }) => {
  const mock = await mockApi(page)
  proposeSetup(mock)
  await page.goto('/projects/p-alpha/authoring/as-setup')
  const plan = writeCard(page)
  await expect(plan.getByRole('heading', { name: 'Write plan' })).toBeVisible()
  await expect(plan.getByText('4 files in 2 repositories, labels in 2')).toBeVisible()
  const groups = plan.locator('.write-plan__repo')
  await expect(groups).toHaveCount(2)
  await expect(groups.nth(0).getByRole('heading')).toHaveText('acme/web')
  await expect(groups.nth(0)).toContainText('docs: add web contributor guidance')
  await expect(groups.nth(1).getByRole('heading')).toHaveText('acme/alpha-autopilot')
  await expect(groups.nth(1)).toContainText('chore: add the Autop control scaffold')

  const files = plan.locator('.write-plan__files > li')
  await expect(files).toHaveCount(4)
  await expect(files.nth(0)).toContainText('AGENTS.md new file')
  await expect(files.nth(2)).toContainText('AGENTS.md replaces existing')
  await files.nth(0).locator('summary').click()
  const preview = files.nth(0).locator('pre')
  await expect(preview).toContainText('Run `npm test`')
  await expect(preview).toContainText('<b>This stays text.</b>')
  await expect(preview.locator('b')).toHaveCount(0)
  const verification = files.nth(0).getByRole('list', { name: 'Verification for AGENTS.md' })
  await expect(verification.getByRole('listitem')).toHaveText([
    'npm test✓ exit 0',
    'npm run lint✕ exit 2',
    'npm run build– not run',
  ])
  await expect(verification.locator('.write-plan__verify--ok')).toHaveText('✓ exit 0')
  await expect(verification.locator('.write-plan__verify--bad')).toHaveText('✕ exit 2')
  await expect(plan.getByText(/Labels autop, epic, needs-human/)).toHaveCount(2)
  await expect(plan.getByText('Control scaffold version 1')).toBeVisible()
  await expect(plan.locator('input, textarea, select, [contenteditable]')).toHaveCount(0)
})

test('US8 S8.1 control repository file writes show the scaffold version without a bootstrap entry', async ({ page }) => {
  const mock = await mockApi(page)
  mock.plans['as-setup'] = {
    plan: 1,
    discarded: false,
    validation: [],
    writes: [{
      index: 0,
      kind: 'file',
      repo: 'acme/alpha-autopilot',
      path: 'AGENTS.md',
      content: '# Updated control instructions\n',
      replaces: true,
      pr: { title: 'docs: update control instructions', body: 'Updates the control repository guidance.' },
    }],
  }
  proposeSetup(mock)

  await page.goto('/projects/p-alpha/authoring/as-setup')

  const control = writeCard(page).locator('.write-plan__repo').filter({ hasText: 'acme/alpha-autopilot' })
  await expect(control.getByText('Control scaffold version 1')).toBeVisible()
})

test('US8 S8.2 confirm names repositories and polls writing through done links', async ({ page }) => {
  const mock = await mockApi(page)
  proposeSetup(mock)
  await page.goto('/projects/p-alpha/authoring/as-setup')
  await page.getByRole('button', { name: 'Write 4 files', exact: true }).click()
  const yes = page.getByRole('button', {
    name: 'Write in acme/web and acme/alpha-autopilot; Autop Coder opens one pull request per repository',
  })
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Keep', exact: true })).toBeFocused()
  await yes.click()
  await expect.poll(() => posted(mock, `${SETUP}/confirm`).map((request) => request.headers['x-csrf-token'])).toEqual([CSRF])
  expect(mock.writingPlans['as-setup']).toEqual([['acme/web', 'acme/alpha-autopilot']])
  await expect(page.locator('.page-header .badge')).toHaveText('writing')
  await expect(writeCard(page).getByRole('list', { name: 'Repository progress' }).locator('.badge', { hasText: 'pending' })).toHaveCount(2)
  await expect(page.getByLabel('Message')).toHaveCount(0)

  mock.writeRepos('as-setup', { 'acme/web': { pr: 'acme/web#41' } })
  await expect(writeCard(page).getByRole('link', { name: 'acme/web#41' })).toHaveAttribute('href', 'https://github.com/acme/web/pull/41', { timeout: 5000 })
  mock.writeRepos('as-setup', { 'acme/alpha-autopilot': { pr: 'acme/alpha-autopilot#12' } })
  await expect(writeCard(page).getByRole('link', { name: 'acme/alpha-autopilot#12' })).toHaveAttribute(
    'href',
    'https://github.com/acme/alpha-autopilot/pull/12',
    { timeout: 5000 },
  )
  await expect(page.locator('.page-header .badge')).toHaveText('done')
  await expect(page.getByText('The pull requests are ready.')).toBeVisible()
  await expect(page.getByLabel('Message')).toHaveCount(0)
})

test('US8 S8.2 labels-only repository stays pending until labels succeed', async ({ page }) => {
  const mock = await mockApi(page)
  mock.plans['as-setup'] = {
    plan: 1,
    discarded: false,
    validation: [],
    writes: [{ index: 0, kind: 'labels', repo: 'acme/web' }],
  }
  mock.filings['as-setup'] = { repos: { '8002': { pr: null } }, confirmed_by: { login: 'octocat' } }
  mock.findAuthoring('as-setup').state = 'filing'

  await page.goto('/projects/p-alpha/authoring/as-setup')

  const progress = writeCard(page).getByRole('list', { name: 'Repository progress' })
  await expect(progress.getByRole('listitem')).toContainText('acme/web')
  await expect(progress.locator('.badge')).toHaveText('pending')
})

test('US8 S8.2 repository keeps its pull request link while labels are pending', async ({ page }) => {
  const mock = await mockApi(page)
  mock.filings['as-setup'] = {
    repos: {
      '8002': { pr: { ref: 'acme/web#41', url: 'https://github.com/acme/web/pull/41' } },
    },
    confirmed_by: { login: 'octocat' },
  }
  mock.findAuthoring('as-setup').state = 'filing'

  await page.goto('/projects/p-alpha/authoring/as-setup')

  const row = writeCard(page).getByRole('list', { name: 'Repository progress' }).getByRole('listitem').filter({ hasText: 'acme/web' })
  await expect(row.locator('.badge')).toHaveText('pending')
  await expect(row.getByRole('link', { name: 'acme/web#41' })).toHaveAttribute('href', 'https://github.com/acme/web/pull/41')
  await expect(row.getByRole('link', { name: 'acme/web#41' })).toBeVisible()

  await page.reload()
  await expect(row.locator('.badge')).toHaveText('pending')
  await expect(row.getByRole('link', { name: 'acme/web#41' })).toBeVisible()

  mock.writeRepos('as-setup', { 'acme/web': { pr: 'acme/web#41' } })
  await expect(row.locator('.badge')).toHaveText('done', { timeout: 5000 })
  await expect(row.getByRole('link', { name: 'acme/web#41' })).toBeVisible()
})

test('US8 S8.3 repository keeps its pull request link alongside label errors and retry', async ({ page }) => {
  const mock = await mockApi(page)
  mock.filings['as-setup'] = {
    repos: {
      '8002': {
        labels: { error: 'GitHub refused the labels write' },
        pr: { ref: 'acme/web#41', url: 'https://github.com/acme/web/pull/41' },
      },
      '8003': { labels: 'done', pr: { ref: 'acme/alpha-autopilot#12', url: 'https://github.com/acme/alpha-autopilot/pull/12' } },
    },
    confirmed_by: { login: 'octocat' },
  }
  mock.findAuthoring('as-setup').state = 'filing'

  await page.goto('/projects/p-alpha/authoring/as-setup')

  const row = writeCard(page).getByRole('list', { name: 'Repository progress' }).getByRole('listitem').filter({ hasText: 'acme/web' })
  await expect(row.locator('.badge')).toHaveText('failed')
  await expect(row).toContainText('GitHub refused the labels write')
  await expect(row.getByRole('link', { name: 'acme/web#41' })).toHaveAttribute('href', 'https://github.com/acme/web/pull/41')
  await expect(row.getByRole('link', { name: 'acme/web#41' })).toBeVisible()
  await row.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('button', {
    name: 'Write in acme/web; Autop Coder opens one pull request per repository',
  })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Keep', exact: true }).click()
  expect(posted(mock, `${SETUP}/confirm`)).toHaveLength(0)

  await page.reload()
  await expect(row).toContainText('failed GitHub refused the labels write')
  await expect(row.getByRole('link', { name: 'acme/web#41' })).toBeVisible()
  await expect(row.getByRole('button', { name: 'Retry', exact: true })).toBeVisible()
})

test('US8 S8.3 failed repository shows its error and retry plans only that repository', async ({ page }) => {
  const mock = await mockApi(page)
  mock.writeRepos('as-setup', {
    'acme/web': { pr: 'acme/web#41' },
    'acme/alpha-autopilot': { error: 'GitHub refused the control repository write' },
  })
  await page.goto('/projects/p-alpha/authoring/as-setup')
  const progress = writeCard(page).getByRole('list', { name: 'Repository progress' })
  await expect(progress).toContainText('failed GitHub refused the control repository write')
  await expect(progress.getByRole('button', { name: 'Retry' })).toHaveCount(1)
  await progress.getByRole('button', { name: 'Retry' }).click()
  const yes = progress.getByRole('button', {
    name: 'Write in acme/alpha-autopilot; Autop Coder opens one pull request per repository',
  })
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Keep', exact: true })).toBeFocused()
  expect(posted(mock, `${SETUP}/confirm`)).toHaveLength(0)
  await progress.getByRole('button', { name: 'Keep' }).click()
  expect(posted(mock, `${SETUP}/confirm`)).toHaveLength(0)
  await progress.getByRole('button', { name: 'Retry' }).click()
  await yes.click()
  await expect.poll(() => posted(mock, `${SETUP}/confirm`).length).toBe(1)
  expect(mock.writingPlans['as-setup']).toEqual([['acme/alpha-autopilot']])
  await expect(progress.locator('.badge', { hasText: 'pending' })).toHaveCount(1)
  await expect(progress.getByRole('link', { name: 'acme/web#41' })).toBeVisible()
})

test('US8 S8.3 retry confirmation names every failed repository affected', async ({ page }) => {
  const mock = await mockApi(page)
  mock.writeRepos('as-setup', {
    'acme/web': { error: 'GitHub refused the product repository write' },
    'acme/alpha-autopilot': { error: 'GitHub refused the control repository write' },
  })
  await page.goto('/projects/p-alpha/authoring/as-setup')
  const progress = writeCard(page).getByRole('list', { name: 'Repository progress' })
  await expect(progress.getByRole('button', { name: 'Retry' })).toHaveCount(2)

  await progress.getByRole('button', { name: 'Retry' }).first().click()
  const yes = progress.getByRole('button', {
    name: 'Write in acme/web and acme/alpha-autopilot; Autop Coder opens one pull request per repository',
  })
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Keep', exact: true })).toBeFocused()
  await yes.click()

  await expect.poll(() => posted(mock, `${SETUP}/confirm`).length).toBe(1)
  expect(mock.writingPlans['as-setup']).toEqual([['acme/web', 'acme/alpha-autopilot']])
})

test('US8 S8.1 proposed write plan blocks confirmation when setup facts fail', async ({ page }) => {
  const mock = await mockApi(page, {
    failures: { [`GET /api/v1/workspaces/${WS}/projects/p-alpha/setup-facts`]: { status: 503, detail: 'setup facts unavailable' } },
  })
  proposeSetup(mock)
  await page.goto('/projects/p-alpha/authoring/as-setup')

  const plan = writeCard(page)
  await expect(plan.getByText('Setup facts could not be loaded.')).toBeVisible()
  await expect(plan.getByText(/Write confirmation is disabled/)).toBeVisible()
  const control = plan.locator('.write-plan__repo').filter({ hasText: 'acme/alpha-autopilot' })
  await expect(control.getByText('file status unavailable')).toHaveCount(2)
  await expect(control.getByText('Labels unavailable')).toBeVisible()
  await expect(control.getByText('Control scaffold unavailable')).toBeVisible()
  await expect(plan.getByRole('button', { name: 'Write 4 files', exact: true })).toBeDisabled()
  expect(posted(mock, `${SETUP}/confirm`)).toHaveLength(0)
})

test('US8 S8.1 control repository file plan blocks confirmation when setup facts fail', async ({ page }) => {
  const mock = await mockApi(page, {
    failures: { [`GET /api/v1/workspaces/${WS}/projects/p-alpha/setup-facts`]: { status: 503, detail: 'setup facts unavailable' } },
  })
  mock.plans['as-setup'] = {
    plan: 1,
    discarded: false,
    validation: [],
    writes: [{
      index: 0,
      kind: 'file',
      repo: 'acme/alpha-autopilot',
      path: 'AGENTS.md',
      content: '# Updated control instructions\n',
      replaces: true,
      pr: { title: 'docs: update control instructions', body: 'Updates the control repository guidance.' },
    }],
  }
  proposeSetup(mock)

  await page.goto('/projects/p-alpha/authoring/as-setup')

  const plan = writeCard(page)
  await expect(plan.getByText('Setup facts could not be loaded.')).toBeVisible()
  await expect(plan.getByText('Control scaffold unavailable')).toBeVisible()
  await expect(plan.getByRole('button', { name: 'Write 1 file', exact: true })).toBeDisabled()
  expect(posted(mock, `${SETUP}/confirm`)).toHaveLength(0)
})

test('US8 S8.2-S8.3 filing progress survives a setup-facts request failure', async ({ page }) => {
  const mock = await mockApi(page, {
    failures: { [`GET /api/v1/workspaces/${WS}/projects/p-alpha/setup-facts`]: { status: 503, detail: 'setup facts unavailable' } },
  })
  mock.filings['as-setup'] = {
    repos: {
      '8002': { labels: 'done', pr: { ref: 'acme/web#41', url: 'https://github.com/acme/web/pull/41' } },
      '8003': { labels: 'done', pr: { error: 'GitHub refused the control repository write' } },
    },
    confirmed_by: { login: 'octocat' },
  }
  mock.findAuthoring('as-setup').state = 'filing'

  await page.goto('/projects/p-alpha/authoring/as-setup')

  const progress = writeCard(page).getByRole('list', { name: 'Repository progress' })
  await expect(progress.getByRole('link', { name: 'acme/web#41' })).toBeVisible()
  const failed = progress.getByRole('listitem').filter({ hasText: 'acme/alpha-autopilot' })
  await expect(failed).toContainText('failed GitHub refused the control repository write')
  await expect(failed.getByRole('button', { name: 'Retry' })).toBeVisible()
})

test('US8 S8.4 discard collapses the plan to a plane note and restores the hint', async ({ page }) => {
  const mock = await mockApi(page)
  proposeSetup(mock)
  await page.goto('/projects/p-alpha/authoring/as-setup')
  await page.getByRole('button', { name: 'Discard plan', exact: true }).click()
  await page.getByRole('button', { name: 'Yes, discard plan' }).click()
  await expect.poll(() => posted(mock, `${SETUP}/discard`).map((request) => request.headers['x-csrf-token'])).toEqual([CSRF])
  await expect(writeCard(page)).toHaveCount(0)
  const note = page.locator('.message').last()
  await expect(note).toHaveClass(/message--plane/)
  await expect(note).toContainText('The write plan was discarded. Say what should change.')
  await expect(page.getByLabel('Message')).toBeEnabled()
  await expect(page.getByText('Say what should change and Autop proposes again.')).toBeVisible()
})

test('US8 S8.5 write validation reasons stay on the plane note with composer enabled', async ({ page }) => {
  const mock = await mockApi(page)
  mock.findAuthoring('as-setup').state = 'open'
  mock.plans['as-setup'] = mock.writePlan(['writes[1]: replaces_mismatch', 'writes[4]: bootstrap_files'])
  mock.transcripts['as-setup'] = [
    mock.authoringMessage(1, 'assistant', 'I drafted the setup writes.', 2),
    mock.authoringMessage(2, 'plane', 'The plane refused the write plan:', 1),
  ]
  await page.goto('/projects/p-alpha/authoring/as-setup')
  const reasons = page.getByRole('list', { name: 'Refused writes' })
  await expect(reasons.getByRole('listitem')).toHaveText([
    'writes[1]: replaces_mismatch',
    'writes[4]: bootstrap_files',
  ])
  await expect(writeCard(page)).toHaveCount(0)
  await expect(page.getByLabel('Message')).toBeEnabled()
})

for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test(`US8 S8.1 write plan has no horizontal overflow (${size.width}x${size.height})`, async ({ page }) => {
    const mock = await mockApi(page)
    proposeSetup(mock)
    await page.setViewportSize(size)
    await page.goto('/projects/p-alpha/authoring/as-setup')
    await writeCard(page).locator('.write-plan__files summary').first().click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    await writeCard(page).getByRole('button', { name: 'Write 4 files', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Write 4 files confirmation' })).toBeInViewport()
    expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
    await dialog.getByRole('button', { name: 'Keep', exact: true }).click()
    mock.writeRepos('as-setup', {
      'acme/web': { pr: 'acme/web#41' },
      'acme/alpha-autopilot': { error: 'GitHub refused the control repository write' },
    })
    await page.reload()
    await writeCard(page).getByRole('button', { name: 'Retry', exact: true }).click()
    await expect(dialog.getByRole('heading', { name: 'Retry confirmation' })).toBeInViewport()
    expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
  })
}

test('ux052_us31_s1', async ({ page }) => {
  const mock = await mockApi(page)
  mock.transcripts['as-open'] = Array.from({ length: 28 }, (_, i) =>
    mock.authoringMessage(i + 1, i % 2 ? 'assistant' : 'person', `Earlier message ${i + 1} ${'context '.repeat(8)}`, 40 - i),
  )
  mock.liveTurn('as-open', { state: 'running', runner: 'mac-mini' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/projects/p-alpha/authoring/as-open')

  await expect(page.getByRole('heading', { level: 1, name: 'Let runners report disk pressure' })).toBeVisible()
  await expect(page.locator('.page-header')).toContainText('Alpha')
  await expect(page.locator('.message').last()).toBeInViewport()
  const composer = await page.locator('form.composer').boundingBox()
  expect(composer && composer.y + composer.height).toBeLessThanOrEqual(844)

  const scroll = page.locator('.chat-scroll')
  await scroll.evaluate((element) => {
    element.scrollTop = 0
    element.dispatchEvent(new Event('scroll'))
  })
  mock.transcripts['as-open'].push(mock.authoringMessage(
    29,
    'assistant',
    'New **safe** reply with [docs](https://docs.autop.dev/runners), [unsafe](javascript:alert(1)) and <img src=x onerror="window.__pwned=1">.',
    0,
  ))

  await expect(page.locator('.message')).toHaveCount(29, { timeout: 5000 })
  expect(await scroll.evaluate((element) => element.scrollTop)).toBeLessThan(8)
  await expect(page.getByRole('button', { name: '↓ Latest message' })).toBeVisible()
  const latest = page.locator('.message').last()
  await expect(latest.locator('strong')).toHaveText('safe')
  await expect(latest.getByRole('link', { name: 'docs' })).toHaveAttribute('href', 'https://docs.autop.dev/runners')
  await expect(latest.locator('a[href^="javascript"], img')).toHaveCount(0)
})

test('ux052_us31_s2', async ({ page }) => {
  const mock = await mockApi(page)
  const release = mock.hold(`POST ${PROPOSED}/confirm`)
  await page.goto('/projects/p-alpha/authoring/as-proposed')
  const proposal = card(page)
  await expect(proposal.getByText('Read-only proposal')).toBeVisible()
  await expect(proposal.locator('input, textarea, select, [contenteditable]')).toHaveCount(0)

  await page.getByRole('button', { name: 'File 4 issues', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'File 4 issues confirmation' })
  await expect(dialog).toHaveAccessibleDescription('Create 4 issues in acme/api and acme/web from this read-only proposal.')
  const confirm = dialog.getByRole('button', { name: 'File 4 issues in acme/api and acme/web' })
  await confirm.evaluate((button) => {
    if (!(button instanceof HTMLButtonElement)) throw new Error('expected a button')
    button.click()
    button.click()
  })
  await expect(dialog.getByRole('button', { name: 'Filing 4 issues…' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await dialog.getByRole('button', { name: 'Keep' }).dispatchEvent('click')
  await expect(dialog).toBeVisible()
  await expect.poll(() => posted(mock, `${PROPOSED}/confirm`).length).toBe(1)

  release()
  await expect(proposal.locator('.proposal__header .badge')).toHaveText('Filing')
  await expect(proposal.getByRole('heading')).toBeFocused()
  await expect(rows(page).locator('.badge', { hasText: 'pending' })).toHaveCount(4)
  mock.fileItems('as-proposed', {
    0: { issue: 'acme/api#100' },
    1: { issue: 'acme/api#101' },
    2: { error: 'GitHub refused the issue: label P2 missing' },
    3: { issue: 'acme/web#42' },
  })
  await expect(page.getByRole('button', { name: 'Retry filing' })).toBeVisible({ timeout: 5000 })
  await expect(rows(page).nth(2)).toContainText('label P2 missing')
  await expect(proposal.locator('input, textarea, select, [contenteditable]')).toHaveCount(0)

  mock.failures[`POST ${PROPOSED}/confirm`] = { status: 409, detail: 'Filing retry is temporarily unavailable' }
  const retry = page.getByRole('button', { name: 'Retry filing' })
  await retry.click()
  await page.getByRole('button', { name: 'File 1 issue in acme/web' }).click()
  await expect(proposal.getByRole('alert')).toContainText('Filing retry is temporarily unavailable')
  await expect(retry).toBeFocused()
  await expect.poll(() => posted(mock, `${PROPOSED}/confirm`).length).toBe(2)
})

test('ux052_us31_s3', async ({ page, browser }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  mock.failures[`POST ${SESSION}/messages`] = {
    status: 409,
    detail: '<img src=x onerror="window.__pwned=1"> send refused',
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  await page.goto('/projects/p-alpha/authoring/as-open')
  const draft = page.getByLabel('Message', { exact: true })
  await draft.fill('Keep this workspace-scoped draft')
  await draft.press('Enter')
  await expect(draft).toHaveValue('Keep this workspace-scoped draft')
  await expect(draft).toBeFocused()
  await expect(page.getByRole('alert')).toContainText('<img src=x onerror="window.__pwned=1"> send refused')
  await expect(page.locator('main img')).toHaveCount(0)

  await selectWorkspace(page, SHARED_WS)
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeFocused()
  await expect(page.getByText('Keep this workspace-scoped draft')).toHaveCount(0)
  await page.evaluate(() => {
    history.pushState(null, '', '/projects/p-alpha/authoring/as-open')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page.getByRole('heading', { name: 'Read-only workspace' })).toBeVisible()
  await expect(page.getByLabel('Message', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Delete conversation/ })).toHaveCount(0)
  expect(mock.requests.filter((request) => request.url.pathname.includes(`/workspaces/${SHARED_WS}/projects/p-alpha/authoring`))).toEqual([])
  await selectWorkspace(page, WS)

  await page.goto('/projects/p-alpha/authoring/as-missing')
  await expect(page.getByRole('heading', { name: 'Conversation not found' })).toBeVisible()
  const back = page.getByRole('link', { name: '← Chat' })
  await back.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL('/chat')
  await expect(page.getByRole('heading', { level: 1, name: 'What do you want to build?' })).toBeFocused()
  expect(await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }))).toEqual({ local: {}, session: {} })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)

  // A 1280×900 window at 200% zoom lays out a 640×450 CSS-pixel viewport.
  const zoom = await browser.newContext({ viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 })
  const zoomPage = await zoom.newPage()
  await zoomPage.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  await mockApi(zoomPage)
  await zoomPage.goto('/projects/p-alpha/authoring/as-missing')
  await expect(zoomPage.getByRole('link', { name: '← Chat' })).toBeVisible()
  expect(await zoomPage.evaluate(() => devicePixelRatio)).toBe(2)
  expect(await zoomPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  await zoom.close()
})

const deleted = (mock: Awaited<ReturnType<typeof mockApi>>, path: string) =>
  mock.requests.filter((r) => r.method === 'DELETE' && r.url.pathname === path)

// "Delete conversation" sits inside the heading's "⋯" overflow menu (a native
// <details>): open it before reaching the control.
const conversationActions = (page: Page) => page.locator('summary[aria-label="Conversation actions"]')

async function openConversationActions(page: Page) {
  const menu = page.locator('details.overflow')
  if (!(await menu.evaluate((el) => (el as HTMLDetailsElement).open))) await conversationActions(page).click()
  await expect(menu.locator('.overflow__panel')).toBeVisible()
}

/** Press Tab until `target` has focus; fails if it is never reached. */
async function tabTo(page: Page, target: ReturnType<Page['locator']>) {
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab')
    if (await target.evaluate((el) => el === document.activeElement)) return
  }
  throw new Error('the control was not reachable with Tab')
}

/** Open the overflow menu by keyboard and land on the Delete control. */
async function reachDeleteByKeyboard(page: Page, key: 'Enter' | 'Space') {
  const summary = conversationActions(page)
  await page.getByRole('link', { name: '← Chat' }).focus()
  await tabTo(page, summary)
  await page.keyboard.press(key)
  await expect(page.locator('details.overflow')).toHaveJSProperty('open', true)
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Delete conversation' })).toBeFocused()
}

async function openDeleteConfirmation(page: Page) {
  await openConversationActions(page)
  await page.getByRole('button', { name: 'Delete conversation' }).click()
  const confirm = page.getByRole('button', { name: 'Permanently delete conversation' })
  await expect(confirm).toBeFocused()
  await expect(confirm).toHaveAccessibleDescription(
    'This permanently deletes the transcript. Filed GitHub issues, branches and commits remain.',
  )
  return confirm
}

test('S8.1 transcript_roles_markdown_order_and_scroll', async ({ page }) => {
  const mock = await mockApi(page)
  // Fixture timestamps use the worker's startup time; elapsed suite time must
  // not change the exact relative-time assertion. Keep browser timers running.
  await page.clock.setFixedTime(new Date(Date.parse(String(mock.transcripts['as-open'].at(-1)!.created_at)) + 10 * 60_000))
  // Enough history to scroll: the newest message must be in view.
  const older = Array.from({ length: 12 }, (_, i) =>
    mock.authoringMessage(i + 1, i % 2 ? 'assistant' : 'person', `Earlier message ${i + 1}`, 60 - i),
  )
  mock.transcripts['as-open'] = [
    ...older,
    ...mock.transcripts['as-open'].map((m) => ({ ...m, seq: Number(m.seq) + 12 })),
  ]
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/projects/p-alpha/authoring/as-open')
  const items = page.locator('.message')
  await expect(items).toHaveCount(15)
  await expect(items.nth(12)).toHaveClass(/message--person/)
  await expect(items.nth(12).locator('strong')).toHaveText('disk pressure')
  await expect(items.nth(13)).toHaveClass(/message--plane/)
  await expect(items.nth(13)).toContainText('The first turn was retried')
  const autop = items.nth(14)
  await expect(autop).toHaveClass(/message--assistant/)
  await expect(autop.locator('.message__meta')).toContainText('Autop')
  await expect(autop.locator('time')).toHaveText('10m ago')
  await expect(autop.getByRole('link', { name: 'the runner docs' })).toHaveAttribute('href', 'https://docs.autop.dev/runners')
  // Only https: links survive the safe renderer; no raw HTML.
  await expect(autop.locator('a[href^="javascript"]')).toHaveCount(0)
  await expect(autop).toBeInViewport()
})

test('S8.2 send_disables_composer_status_and_reply_within_one_poll', async ({ page }) => {
  const mock = await mockApi(page)
  await page.goto('/projects/p-alpha/authoring/as-open')
  const input = page.getByLabel('Message')
  await expect(input).toBeFocused()
  // Shift+Enter is a newline; Enter sends.
  await input.pressSequentially('Only the runner')
  await input.press('Shift+Enter')
  await input.pressSequentially('and its docs')
  await input.press('Enter')
  const items = page.locator('.message')
  await expect(items.last()).toContainText('Only the runner')
  await expect(input).toBeDisabled()
  await expect(input).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Stop response' })).toBeVisible()
  await expect.poll(() => posted(mock, `${SESSION}/messages`).map((r) => r.body)).toEqual([
    { content: 'Only the runner\nand its docs' },
  ])
  const status = page.getByRole('status')
  await expect(status).toHaveText('Waiting for a runner. Runners')
  await expect(status.getByRole('link', { name: 'Runners' })).toHaveAttribute('href', '/runners')

  mock.liveTurn('as-open', { state: 'running', runner: 'mac-mini' })
  await expect(status).toHaveText('Thinking on mac-mini…', { timeout: 5000 })
  mock.settleTurn('as-open', { reply: 'Filed under **runner** then.' })
  await expect(items.last()).toContainText('Filed under runner then.', { timeout: 5000 })
  await expect(input).toBeEnabled()
  await expect(page.getByRole('status')).toHaveCount(0)
})

test('S8.2 send_button_and_refusal_restores_the_draft', async ({ page }) => {
  await mockApi(page)
  await page.route(`**${SESSION}/messages`, (route) =>
    route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: 'turn live' }) }),
  )
  await page.goto('/projects/p-alpha/authoring/as-open')
  await page.getByLabel('Message').fill('A second thought')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('.form-error, [role="alert"]').first()).toBeVisible()
  await expect(page.getByLabel('Message')).toHaveValue('A second thought')
  await expect(page.locator('.message')).toHaveCount(3)
})

test('S8.2 route_refusal_names_the_reason', async ({ page }) => {
  await mockApi(page)
  // The route broke after the page loaded: ATC answers `{error, reason}`.
  await page.route(`**${SESSION}/messages`, (route) =>
    route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: 'route', reason: REASON }) }),
  )
  await page.goto('/projects/p-alpha/authoring/as-open')
  await page.getByLabel('Message').fill('A second thought')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText(REASON)).toBeVisible()
  await expect(page.getByLabel('Message')).toHaveValue('A second thought')
})

test('S8.3 cancel_a_live_turn', async ({ page }) => {
  const mock = await mockApi(page)
  mock.liveTurn('as-open', { state: 'running', runner: 'mac-mini' })
  await page.goto('/projects/p-alpha/authoring/as-open')
  await expect(page.getByRole('status')).toHaveText('Thinking on mac-mini…')
  await page.getByRole('button', { name: 'Stop response' }).click()
  await expect(page.getByRole('status')).toHaveText('Cancelling…')
  const cancels = posted(mock, `${SESSION}/cancel`)
  expect(cancels.map((r) => r.headers['x-csrf-token'])).toEqual([CSRF])
  mock.settleTurn('as-open', { reply: 'Stopped.' })
  await expect(page.getByLabel('Message')).toBeEnabled({ timeout: 5000 })
})

test('S8.4 choice_button_sends_its_text', async ({ page }) => {
  const mock = await mockApi(page)
  await page.goto('/projects/p-alpha/authoring/as-open')
  // The person can still type freely; a choice leaves the draft alone.
  await page.getByLabel('Message').fill('A draft of my own')
  await page.getByRole('button', { name: 'Only the runner' }).click()
  await expect(page.getByLabel('Message')).toHaveValue('A draft of my own')
  await expect(page.locator('.message').last()).toContainText('Only the runner')
  await expect.poll(() => posted(mock, `${SESSION}/messages`).map((r) => r.body)).toEqual([{ content: 'Only the runner' }])
  await expect(page.getByRole('button', { name: 'Runner and plane' })).toHaveCount(0)
})

test('S8.4 choices_survive_a_following_plane_note', async ({ page }) => {
  const mock = await mockApi(page)
  mock.transcripts['as-open'] = [
    mock.authoringMessage(1, 'person', 'Runners should report disk pressure.', 12),
    mock.authoringMessage(2, 'assistant', 'Which part?', 11, ['Only the runner', 'Runner and plane']),
    mock.authoringMessage(3, 'plane', 'The runner restarted during the turn.', 10),
  ]
  await page.goto('/projects/p-alpha/authoring/as-open')
  await expect(page.locator('.message').last()).toHaveClass(/message--plane/)
  await expect(page.getByRole('button', { name: 'Runner and plane' })).toBeVisible()
  await page.getByRole('button', { name: 'Only the runner' }).click()
  await expect.poll(() => posted(mock, `${SESSION}/messages`).map((r) => r.body)).toEqual([{ content: 'Only the runner' }])
  // Answered: the choices go.
  await expect(page.getByRole('button', { name: 'Runner and plane' })).toHaveCount(0)
})

test('S8.5 failed_session_retry_and_composer_enabled', async ({ page }) => {
  const mock = await mockApi(page)
  mock.settleTurn('as-open', { error: 'The turn failed: the runner went offline.' })
  await page.goto('/projects/p-alpha/authoring/as-open')
  await expect(page.locator('.message').last()).toHaveClass(/message--plane/)
  await expect(page.getByText('The turn failed: the runner went offline.')).toBeVisible()
  await expect(page.getByLabel('Message')).toBeEnabled()
  await page.getByRole('button', { name: 'Retry last message' }).click()
  await expect.poll(() => posted(mock, `${SESSION}/retry`).length).toBe(1)
  await expect(page.getByRole('status')).toBeVisible()
  await expect(page.getByLabel('Message')).toBeDisabled()
})

test('ongoing_failure_keeps_model_hidden', async ({ page }) => {
  const mock = await mockApi(page)
  mock.findAuthoring('as-open').model = 'codex-astra-high'
  mock.settleTurn('as-open', { error: 'The accepted turn failed.' })
  await page.goto('/projects/p-alpha/authoring/as-open')
  await expect(page.getByLabel('Chat model')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Retry last message' })).toBeVisible()
  await page.getByRole('button', { name: 'Retry last message' }).click()
  await expect(page.getByLabel('Chat model')).toHaveCount(0)

  mock.liveTurn('as-open', { state: 'running', runner: 'mac-mini' })
  await page.reload()
  await page.getByRole('button', { name: 'Stop response' }).click()
  mock.transcripts['as-open'].push(mock.authoringMessage(5, 'plane', 'The turn was cancelled.', 0))
  mock.findAuthoring('as-open').state = 'open'
  mock.liveTurns['as-open'] = null
  await page.reload()
  await expect(page.getByLabel('Message')).toBeEnabled()
  await expect(page.getByLabel('Chat model')).toHaveCount(0)
})

test('embedded_send_keyboard_and_busy', async ({ page }) => {
  const mock = await mockApi(page)
  await page.goto('/projects/p-alpha/authoring/as-open')
  const input = page.getByLabel('Message', { exact: true })
  const send = page.getByRole('button', { name: 'Send', exact: true })
  await expect(input).toBeFocused()
  await expect(send).toBeDisabled()

  await input.fill('Composed text')
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true })
  expect(posted(mock, `${SESSION}/messages`)).toHaveLength(0)
  await expect(input).toHaveValue('Composed text')
  await input.press('Shift+Enter')
  await expect(input).toHaveValue('Composed text\n')

  const release = mock.hold(`POST ${SESSION}/messages`)
  await input.press('Enter')
  await expect(input).toBeDisabled()
  await expect(send).toBeDisabled()
  release()
  const stop = page.getByRole('button', { name: 'Stop response' })
  await expect(stop).toBeEnabled()
  const target = await stop.boundingBox()
  expect(target?.width).toBeGreaterThanOrEqual(44)
  expect(target?.height).toBeGreaterThanOrEqual(44)
  const visual = await stop.evaluate((el) => {
    const style = getComputedStyle(el, '::before')
    return [parseFloat(style.width), parseFloat(style.height)]
  })
  expect(visual).toEqual([32, 32])
  await stop.focus()
  await expect(stop).toBeFocused()
  await stop.click()
  await expect.poll(() => posted(mock, `${SESSION}/cancel`).length).toBe(1)
})

test('embedded_send_keyboard_and_busy on welcome', async ({ page }) => {
  const mock = await mockApi(page)
  await page.goto('/chat')
  const input = page.getByLabel('Message', { exact: true })
  const send = page.getByRole('button', { name: 'Send message', exact: true })
  await expect(page.getByRole('heading', { level: 1, name: 'What do you want to build?' })).toBeFocused()
  await expect(send).toBeDisabled()
  await input.fill('Welcome draft')
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true })
  expect(mock.mutations()).toHaveLength(0)
  await input.press('Shift+Enter')
  await expect(input).toHaveValue('Welcome draft\n')
  const release = mock.hold(`POST ${LIST}`)
  await input.press('Enter')
  await expect(input).toBeDisabled()
  await expect(send).toBeDisabled()
  await expect(page.getByLabel('Chat model')).toBeDisabled()
  release()
  await expect(page.getByRole('button', { name: 'Stop response' })).toBeVisible()
  expect(posted(mock, LIST)).toHaveLength(1)
})

test('footnote_removed_confirmation_preserved', async ({ page }) => {
  const mock = await mockApi(page)
  const removed = 'You review and confirm before Autop creates any issues.'
  await page.goto('/chat')
  await expect(page.getByText(removed, { exact: true })).toHaveCount(0)
  await page.goto('/projects/p-alpha/authoring/as-open')
  await expect(page.getByText(removed, { exact: true })).toHaveCount(0)

  await page.goto('/projects/p-alpha/authoring/as-proposed')
  await expect(page.getByText(removed, { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'File 4 issues', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Keep' })).toBeFocused()
  await page.getByRole('button', { name: 'Keep' }).click()
  expect(posted(mock, `${PROPOSED}/confirm`)).toHaveLength(0)
  await page.getByRole('button', { name: 'Discard proposal' }).click()
  await page.getByRole('button', { name: 'Discard it' }).click()
  await expect.poll(() => posted(mock, `${PROPOSED}/discard`).length).toBe(1)
  expect(posted(mock, `${PROPOSED}/confirm`)).toHaveLength(0)
})

test('S8.7 replacement_lines_for_filing_filed_closed', async ({ page }) => {
  const mock = await mockApi(page)
  mock.authoring['p-alpha'].sessions.unshift(
    mock.authoringSession('as-filing', 'Filing now', 'filing', 1),
    mock.authoringSession('as-closed', 'Done', 'closed', 1),
  )
  await page.goto('/projects/p-alpha/authoring/as-filing')
  await expect(page.getByText('Autop is filing the issues')).toBeVisible()
  await expect(page.getByLabel('Message')).toHaveCount(0)
  // Filing is polled: the filed line replaces it without a reload.
  Object.assign(mock.findAuthoring('as-filing'), { state: 'filed', filed: { epic: 'acme/api#95', issues: [] } })
  await expect(page.getByRole('link', { name: 'acme/api#95' })).toBeVisible({ timeout: 5000 })

  await page.goto('/projects/p-alpha/authoring/as-filed')
  const filed = page.locator('.authoring-closed')
  await expect(filed.getByRole('link', { name: 'acme/api#90' })).toHaveAttribute('href', 'https://github.com/acme/api/issues/90')
  await expect(filed.getByRole('link', { name: 'acme/web#40' })).toBeVisible()
  await expect(page.getByLabel('Message')).toHaveCount(0)

  await page.goto('/projects/p-alpha/authoring/as-closed')
  await expect(page.getByText('This conversation is closed.')).toBeVisible()
  await page.getByRole('button', { name: 'Start a new conversation' }).click()
  await expect(page).toHaveURL(/\/projects\/p-alpha\/authoring\/as-new-/)
})

test('delete_conversation_all_idle_states', async ({ page }) => {
  const mock = await mockApi(page)
  mock.authoring['p-alpha'].sessions.push(
    mock.authoringSession('as-failed-delete', 'Failed conversation to delete', 'failed', 80),
    mock.authoringSession('as-closed-delete', 'Closed conversation to delete', 'closed', 90),
    mock.authoringSession('as-kept', 'Conversation that remains', 'open', 100),
  )
  mock.transcripts['as-failed-delete'] = [mock.authoringMessage(1, 'person', 'Failed transcript', 80)]
  mock.transcripts['as-filed'] = [mock.authoringMessage(1, 'person', 'Filed transcript', 80)]
  mock.transcripts['as-closed-delete'] = [mock.authoringMessage(1, 'person', 'Closed transcript', 90)]
  const fixtures = [
    ['as-open', 'Let runners report disk pressure'],
    ['as-failed-delete', 'Failed conversation to delete'],
    ['as-proposed', 'Rate limits for the public API'],
    ['as-filed', 'Sign-in redirect loop on Safari'],
    ['as-closed-delete', 'Closed conversation to delete'],
  ] as const
  const githubArtifacts = [...mock.githubArtifacts]

  for (const [sid, title] of fixtures) {
    const path = `${LIST}/${sid}`
    await page.goto(`/projects/p-alpha/authoring/${sid}`)
    const confirm = await openDeleteConfirmation(page)
    await confirm.click()
    await expect(page).toHaveURL(/\/chat\?project=p-alpha$/)
    await expect.poll(() => deleted(mock, path).length).toBe(1)
    expect(deleted(mock, path)[0].headers['x-csrf-token']).toBe(CSRF)

    const history = page.locator('.chat-history')
    await expect(history.getByRole('link', { name: 'Conversation that remains' })).toBeVisible()
    await expect(history.getByRole('link', { name: title })).toHaveCount(0)
    await page.reload()
    await expect(history.getByRole('link', { name: 'Conversation that remains' })).toBeVisible()
    await expect(history.getByRole('link', { name: title })).toHaveCount(0)

    await page.goto('/projects/p-alpha/authoring')
    await expect(page.getByRole('link', { name: 'Conversation that remains' })).toBeVisible()
    await expect(page.getByRole('link', { name: title })).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('link', { name: 'Conversation that remains' })).toBeVisible()
    await expect(page.getByRole('link', { name: title })).toHaveCount(0)
  }
  expect([...mock.githubArtifacts]).toEqual(githubArtifacts)
})

test('delete_conversation_cancel_and_single_pending_request', async ({ page }) => {
  const mock = await mockApi(page)
  await page.goto('/projects/p-alpha/authoring/as-open')
  await openDeleteConfirmation(page)
  const keep = page.getByRole('button', { name: 'Keep conversation' })
  await keep.click()
  await expect(page.getByRole('button', { name: 'Delete conversation' })).toBeFocused()
  expect(deleted(mock, SESSION)).toHaveLength(0)

  const release = mock.hold(`DELETE ${SESSION}`)
  const confirm = await openDeleteConfirmation(page)
  await confirm.click()
  await expect(page.getByRole('button', { name: 'Deleting conversation…' })).toBeDisabled()
  await expect.poll(() => deleted(mock, SESSION).length).toBe(1)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  expect(deleted(mock, SESSION)).toHaveLength(1)
  release()
  await expect(page).toHaveURL(/\/chat\?project=p-alpha$/)
  expect(deleted(mock, SESSION)).toHaveLength(1)
})

test('delete_conversation_busy_refusal', async ({ page }) => {
  const mock = await mockApi(page)
  mock.liveTurn('as-open', { state: 'running', runner: 'mac-mini' })
  await page.goto('/projects/p-alpha/authoring/as-open')
  await openConversationActions(page)
  await expect(page.getByRole('button', { name: 'Delete conversation' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Delete conversation' })).toHaveAccessibleDescription(
    'Wait for the active turn to finish or stop before deleting this conversation.',
  )

  mock.authoring['p-alpha'].sessions.push(mock.authoringSession('as-filing-delete', 'Filing conversation', 'filing', 70))
  await page.goto('/projects/p-alpha/authoring/as-filing-delete')
  await openConversationActions(page)
  await expect(page.getByRole('button', { name: 'Delete conversation' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Delete conversation' })).toHaveAccessibleDescription(
    'Wait for issue filing to finish before deleting this conversation.',
  )

  mock.authoring['p-alpha'].sessions.push(mock.authoringSession('as-pending-delete', 'Pending action conversation', 'open', 75))
  mock.transcripts['as-pending-delete'] = [mock.authoringMessage(1, 'person', 'Keep this transcript intact.', 75)]
  mock.busyAuthoringDeletes.add('as-pending-delete')
  const pendingPath = `${LIST}/as-pending-delete`
  await page.goto('/projects/p-alpha/authoring/as-pending-delete')
  await (await openDeleteConfirmation(page)).click()
  await expect(page.locator('.form-error')).toContainText('Authoring work is pending; wait for it to finish or stop.')
  await expect(page).toHaveURL(/\/projects\/p-alpha\/authoring\/as-pending-delete$/)
  await expect(page.getByText('Keep this transcript intact.')).toBeVisible()
  expect(deleted(mock, pendingPath)).toHaveLength(1)
  expect(mock.findAuthoring('as-pending-delete').id).toBe('as-pending-delete')
  expect(mock.requests.filter((r) => r.method === 'POST' && /\/(cancel|close)$/.test(r.url.pathname))).toHaveLength(0)
  expect(mock.requests.filter((r) => r.method === 'DELETE')).toHaveLength(1)
})

test('delete_conversation_failure_keeps_transcript', async ({ page }) => {
  const mock = await mockApi(page)
  mock.authoring['p-alpha'].sessions.push(mock.authoringSession('as-closed-failure', 'Closed failure', 'closed', 90))
  mock.transcripts['as-filed'] = [mock.authoringMessage(1, 'person', 'Filed transcript survives failure.', 90)]
  mock.transcripts['as-closed-failure'] = [mock.authoringMessage(1, 'person', 'Closed transcript survives failure.', 90)]
  const fixtures = [
    ['as-proposed', 'Here is the plan:', 'network'],
    ['as-filed', 'Filed transcript survives failure.', 'server'],
    ['as-closed-failure', 'Closed transcript survives failure.', 'server'],
  ] as const

  for (const [sid, transcript, failure] of fixtures) {
    const path = `${LIST}/${sid}`
    const key = `DELETE ${path}`
    if (failure === 'network') mock.aborts.add(key)
    else mock.failures[key] = { status: 500, detail: `could not delete ${sid}` }
    await page.goto(`/projects/p-alpha/authoring/${sid}`)
    await (await openDeleteConfirmation(page)).click()
    await expect(page.locator('.form-error')).toBeVisible()
    await expect(page.getByText(transcript, { exact: false })).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`/projects/p-alpha/authoring/${sid}$`))
    expect(mock.findAuthoring(sid).id).toBe(sid)

    mock.aborts.delete(key)
    delete mock.failures[key]
    await page.getByRole('button', { name: 'Permanently delete conversation' }).click()
    await expect(page).toHaveURL(/\/chat\?project=p-alpha$/)
    expect(deleted(mock, path)).toHaveLength(2)
  }
})

test('delete_conversation_keyboard_desktop', async ({ page }) => {
  const mock = await mockApi(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/projects/p-alpha/authoring/as-open')
  await reachDeleteByKeyboard(page, 'Enter')
  const trigger = page.getByRole('button', { name: 'Delete conversation' })
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Permanently delete conversation' })).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  await page.getByRole('button', { name: 'Keep conversation' }).press('Enter')
  await expect(trigger).toBeFocused()
  await trigger.press('Enter')
  await page.getByRole('button', { name: 'Permanently delete conversation' }).press('Enter')
  await expect(page).toHaveURL(/\/chat\?project=p-alpha$/)
  expect(deleted(mock, SESSION)).toHaveLength(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
})

test('delete_conversation_keyboard_phone_and_no_close', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/projects/p-alpha/authoring/as-open')
  await expect(page.getByRole('button', { name: 'Close conversation' })).toHaveCount(0)
  await reachDeleteByKeyboard(page, 'Space')
  const trigger = page.getByRole('button', { name: 'Delete conversation' })
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Permanently delete conversation' })).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  await page.getByRole('button', { name: 'Keep conversation' }).press('Enter')
  await expect(trigger).toBeFocused()
  await trigger.press('Enter')
  await page.getByRole('button', { name: 'Permanently delete conversation' }).press('Enter')
  await expect(page).toHaveURL(/\/chat\?project=p-alpha$/)

  await selectWorkspace(page, SHARED_WS)
  await page.evaluate(() => {
    history.pushState(null, '', '/projects/p-alpha/authoring/as-proposed')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page.getByRole('heading', { name: 'Read-only workspace' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Delete|Close conversation/ })).toHaveCount(0)
  expect(mock.requests.filter((r) => r.method === 'DELETE' && r.url.pathname.endsWith('/as-proposed'))).toHaveLength(0)
})

test('S8.6 phone_composer_at_the_bottom_44px_no_overflow', async ({ page }) => {
  const mock = await mockApi(page)
  mock.transcripts['as-open'] = Array.from({ length: 20 }, (_, i) =>
    mock.authoringMessage(i + 1, i % 2 ? 'assistant' : 'person', `Message ${i + 1} ${'longword'.repeat(12)}`, 30 - i),
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/projects/p-alpha/authoring/as-open')
  await page.evaluate(() => window.scrollTo(0, 0))
  const box = await page.locator('form.composer').boundingBox()
  expect(box && Math.round(box.y + box.height)).toBeLessThanOrEqual(844)
  expect(box && box.y + box.height).toBeGreaterThan(800)
  const send = await page.getByRole('button', { name: 'Send' }).boundingBox()
  expect(send?.height).toBeGreaterThanOrEqual(44)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

for (const [name, count] of [
  ['empty', 0],
  ['short', 1],
] as const) {
  test(`S8.6 phone_composer_at_the_bottom_${name}_transcript`, async ({ page }) => {
    const mock = await mockApi(page)
    mock.transcripts['as-open'] = Array.from({ length: count }, (_, i) =>
      mock.authoringMessage(i + 1, 'person', `Message ${i + 1}`, 5),
    )
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/projects/p-alpha/authoring/as-open')
    await expect(page.locator('.message')).toHaveCount(count)
    const box = await page.locator('form.composer').boundingBox()
    expect(box && Math.round(box.y + box.height)).toBeLessThanOrEqual(844)
    expect(box && box.y + box.height).toBeGreaterThan(830)
    const scroll = await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight)
    expect(scroll).toBeLessThanOrEqual(0)
  })
}

const PROPOSED = `${LIST}/as-proposed`
const SPEC_URL =
  'https://github.com/acme/alpha-autopilot/blob/4f1c2d3e5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d/specs/007-rate-limits/spec.md'
const card = (page: Page) => page.getByRole('region', { name: /^Proposal/ })
const rows = (page: Page) => card(page).locator('.proposal__row')

test('S9.1 proposal_card_counts_rows_spec_link_and_branch', async ({ page }) => {
  await mockApi(page)
  await page.goto('/projects/p-alpha/authoring/as-proposed')
  const proposal = card(page)
  await expect(proposal.getByRole('heading')).toHaveText('Proposal · 1 epic, 2 stories, 1 issue')
  // Above the composer area, which waits for the decision.
  const [top, closed] = await Promise.all([proposal.boundingBox(), page.locator('.authoring-closed').boundingBox()])
  expect(top && closed && top.y < closed.y).toBe(true)
  await expect(page.getByLabel('Message')).toHaveCount(0)

  // The epic, its two stories indented under it, then the standalone issue.
  const tree = proposal.locator('.proposal__tree')
  await expect(tree.locator(':scope > li')).toHaveCount(2)
  await expect(tree.locator(':scope > li').first().locator('ul .proposal__row')).toHaveCount(2)
  await expect(rows(page).nth(0)).toContainText('Workspace rate limits')
  await expect(rows(page).nth(0).locator('.proposal__meta')).toHaveText(/epic\s*acme\/api\s*P1\s*epic\/007-rate-limits/)
  await expect(rows(page).nth(1).locator('.proposal__meta')).toHaveText(/story\s*acme\/api\s*P1\s*≤ 220 lines\s*~6 min to verify/)
  const blocked = rows(page).nth(2).locator('.proposal__meta')
  await expect(blocked).toContainText('acme/web')
  await expect(blocked).toContainText('P2')
  await expect(blocked).toContainText('≤ 140 lines')
  await expect(blocked).not.toContainText('min to verify')
  await expect(blocked).toContainText('blocked by Token-bucket limiter in the API, acme/api#80')
  await expect(blocked.getByRole('link', { name: 'acme/api#80' })).toHaveAttribute('href', 'https://github.com/acme/api/issues/80')
  await expect(rows(page).nth(3).locator('.proposal__meta')).toHaveText(/issue\s*acme\/web\s*P3\s*≤ 0 lines\s*~1 min to verify/)
  await expect(proposal.locator('.proposal__meta .badge').first()).toHaveText('P1')

  await expect(proposal.getByRole('link', { name: 'specs/007-rate-limits/spec.md' })).toHaveAttribute('href', SPEC_URL)
  await expect(proposal.getByText('at 4f1c2d3')).toBeVisible()
  await expect(proposal.locator('code', { hasText: 'authoring/as-proposed' })).toBeVisible()
})

test('S9.1 proposal_card_single_issue_count', async ({ page }) => {
  const mock = await mockApi(page)
  const single = (mock.proposal().items as Record<string, unknown>[])[3]
  mock.proposals['as-proposed'] = mock.proposal([{ ...single, index: 0 }])
  await page.goto('/projects/p-alpha/authoring/as-proposed')
  await expect(card(page).getByRole('heading')).toHaveText('Proposal · 1 issue')
  await expect(page.getByRole('button', { name: 'File 1 issue', exact: true })).toBeVisible()
})

test('proposal card shows assignees or Unassigned and nothing when absent', async ({ page }) => {
  const mock = await mockApi(page)
  const items = mock.proposal().items as Record<string, unknown>[]
  items[0] = { ...items[0], assignees: ['alice', 'carol'] }
  items[1] = { ...items[1], assignees: [] }
  items[3] = { ...items[3], assignees: ['alice'] }
  mock.proposals['as-proposed'] = mock.proposal(items)
  await page.goto('/projects/p-alpha/authoring/as-proposed')

  await expect(rows(page).nth(0).locator('.proposal__meta')).toContainText('Assignees: @alice, @carol')
  await expect(rows(page).nth(1).locator('.proposal__meta')).toContainText('Unassigned')
  await expect(rows(page).nth(2).locator('.proposal__meta')).not.toContainText(/Assign/)
  await expect(rows(page).nth(3).locator('.proposal__meta')).toContainText('Assignee: @alice')
})

test('S9.2 body_expands_safely_and_card_is_read_only', async ({ page }) => {
  await mockApi(page)
  await page.goto('/projects/p-alpha/authoring/as-proposed')
  const title = card(page).getByRole('button', { name: 'Show the limit on the workspace page' })
  await expect(title).toHaveAttribute('aria-expanded', 'false')
  await title.click()
  await expect(title).toHaveAttribute('aria-expanded', 'true')
  const body = rows(page).nth(2).locator('.proposal__body')
  await expect(body).toContainText('The console shows the remaining budget.')
  await expect(body).toContainText('Spec: specs/007-rate-limits/spec.md#user-story-2')
  await expect(body).toContainText('Blocked-by: Token-bucket limiter in the API, acme/api#80')
  await title.click()
  await expect(body).toHaveCount(0)

  // The epic's body: https: links only, raw HTML stays text.
  await card(page).getByRole('button', { name: 'Workspace rate limits' }).click()
  const epic = rows(page).nth(0).locator('.proposal__body')
  await expect(epic.getByRole('link', { name: 'the design' })).toHaveAttribute('href', 'https://github.com/acme/alpha-autopilot')
  await expect(epic).toContainText('<b>no markup</b>')
  await expect(epic.locator('b')).toHaveCount(0)
  // Nothing on the card is editable.
  await expect(card(page).locator('input, textarea, select, [contenteditable]')).toHaveCount(0)
})

test('S9.2 body_footer_shows_the_item_anchor_and_blockers_despite_body_lines', async ({ page }) => {
  const mock = await mockApi(page)
  const items = mock.proposal().items as Record<string, unknown>[]
  // A stale `Spec:` line and a `Blocked-by:` line inside a code block.
  items[2] = { ...items[2], body: 'Spec: specs/001-old/spec.md#user-story-9\n\n```\nBlocked-by: nothing\n```' }
  // A body that already carries the exact line shows it once.
  items[3] = { ...items[3], body: 'A docs page.\n\nSpec: specs/007-rate-limits/spec.md#user-story-3' }
  mock.proposals['as-proposed'] = mock.proposal(items)
  await page.goto('/projects/p-alpha/authoring/as-proposed')
  await card(page).getByRole('button', { name: 'Show the limit on the workspace page' }).click()
  const footer = rows(page).nth(2).locator('.proposal__footer')
  await expect(footer).toHaveText([
    'Spec: specs/007-rate-limits/spec.md#user-story-2',
    'Blocked-by: Token-bucket limiter in the API, acme/api#80',
  ])
  await card(page).getByRole('button', { name: 'Document the rate limits' }).click()
  const docs = rows(page).nth(3).locator('.proposal__body')
  await expect(docs).toContainText('Spec: specs/007-rate-limits/spec.md#user-story-3')
  await expect(docs.locator('.proposal__footer')).toHaveCount(0)
})

test('S9.3 file_confirmation_filing_progress_then_filed_links', async ({ page }) => {
  const mock = await mockApi(page)
  await page.goto('/projects/p-alpha/authoring/as-proposed')
  await page.getByRole('button', { name: 'File 4 issues', exact: true }).click()
  const yes = page.getByRole('button', { name: 'File 4 issues in acme/api and acme/web' })
  await expect(page.getByRole('button', { name: 'Keep' })).toBeFocused()
  await yes.click()
  await expect.poll(() => posted(mock, `${PROPOSED}/confirm`).map((r) => r.headers['x-csrf-token'])).toEqual([CSRF])
  expect(mock.filingPlans['as-proposed']).toEqual([[0, 1, 2, 3]])
  await expect(page.locator('.page-header .badge')).toHaveText('filing')
  await expect(rows(page).locator('.badge', { hasText: 'pending' })).toHaveCount(4)
  await expect(page.getByLabel('Message')).toHaveCount(0)

  // Progress refreshes with the poll.
  mock.fileItems('as-proposed', { 0: { issue: 'acme/api#100' }, 1: { issue: 'acme/api#101' } })
  await expect(rows(page).nth(0).getByRole('link', { name: 'acme/api#100' })).toBeVisible({ timeout: 5000 })
  await expect(rows(page).locator('.badge', { hasText: 'pending' })).toHaveCount(2)

  mock.fileItems('as-proposed', { 2: { issue: 'acme/web#41' }, 3: { issue: 'acme/web#42' } })
  await expect(rows(page).nth(3).getByRole('link', { name: 'acme/web#42' })).toHaveAttribute(
    'href',
    'https://github.com/acme/web/issues/42',
    { timeout: 5000 },
  )
  await expect(card(page).getByRole('link', { name: 'Project board' })).toHaveAttribute('href', 'https://github.com/orgs/acme/projects/1')
  await expect(rows(page).locator('.badge', { hasText: 'pending' })).toHaveCount(0)
  // The composer is replaced by the filed state (US8).
  await expect(page.locator('.authoring-closed').getByRole('link', { name: 'acme/api#100' })).toBeVisible()
  await expect(page.getByLabel('Message')).toHaveCount(0)
  await expect(card(page).getByRole('button', { name: /File|Discard|Retry/ })).toHaveCount(0)
})

test('filing view shows not-assigned logins and the assign error', async ({ page }) => {
  const mock = await mockApi(page)
  mock.fileItems('as-proposed', {
    0: { issue: 'acme/api#100', assignees: ['alice'], not_assigned: ['zed'] },
    1: { issue: 'acme/api#101', assignees: [], assign_error: 'GitHub refused the assignee request' },
  })
  await page.goto('/projects/p-alpha/authoring/as-proposed')

  await expect(rows(page).nth(0).getByRole('link', { name: 'acme/api#100' })).toBeVisible()
  await expect(rows(page).nth(0)).toContainText('Not assigned: @zed')
  await expect(rows(page).nth(1).getByRole('link', { name: 'acme/api#101' })).toBeVisible()
  await expect(rows(page).nth(1)).toContainText('GitHub refused the assignee request')
})

test('S9.4 failed_item_shows_error_and_retry_files_only_the_missing', async ({ page }) => {
  const mock = await mockApi(page)
  mock.fileItems('as-proposed', {
    0: { issue: 'acme/api#100' },
    1: { issue: 'acme/api#101' },
    2: { error: 'GitHub refused the issue: label P2 missing' },
    3: { issue: 'acme/web#42' },
  })
  await page.goto('/projects/p-alpha/authoring/as-proposed')
  await expect(rows(page).nth(2)).toContainText('failed GitHub refused the issue: label P2 missing')
  await expect(rows(page).nth(0).getByRole('link', { name: 'acme/api#100' })).toBeVisible()
  // Retry re-confirms: nothing is sent until the confirmation is accepted.
  await page.getByRole('button', { name: 'Retry filing' }).click()
  const yes = page.getByRole('button', { name: 'File 1 issue in acme/web' })
  await expect(page.getByRole('button', { name: 'Keep' })).toBeFocused()
  expect(posted(mock, `${PROPOSED}/confirm`)).toHaveLength(0)
  await page.getByRole('button', { name: 'Keep' }).click()
  expect(posted(mock, `${PROPOSED}/confirm`)).toHaveLength(0)
  await page.getByRole('button', { name: 'Retry filing' }).click()
  await yes.click()
  await expect.poll(() => posted(mock, `${PROPOSED}/confirm`).map((r) => r.headers['x-csrf-token'])).toEqual([CSRF])
  expect(mock.filingPlans['as-proposed']).toEqual([[2]])
  await expect(rows(page).nth(2).locator('.badge')).toContainText(['P2', 'pending'])
  await expect(page.getByRole('button', { name: 'Retry filing' })).toHaveCount(0)
  mock.fileItems('as-proposed', { 2: { issue: 'acme/web#43' } })
  await expect(rows(page).nth(2).getByRole('link', { name: 'acme/web#43' })).toBeVisible({ timeout: 5000 })
})

test('S9.4 filed_item_with_a_link_error_keeps_its_issue_and_offers_no_retry', async ({ page }) => {
  const mock = await mockApi(page)
  mock.fileItems('as-proposed', {
    0: { issue: 'acme/api#100' },
    1: { issue: 'acme/api#101', error: 'acme/api#101 is not linked yet (GitHub 502)' },
  })
  await page.goto('/projects/p-alpha/authoring/as-proposed')
  await expect(rows(page).nth(1).getByRole('link', { name: 'acme/api#101' })).toHaveAttribute('href', 'https://github.com/acme/api/issues/101')
  await expect(rows(page).nth(1)).toContainText('acme/api#101 is not linked yet (GitHub 502)')
  await expect(rows(page).nth(1).locator('.badge', { hasText: 'failed' })).toHaveCount(0)
  // Nothing is left to file; the plane retries the links on its own.
  await expect(page.getByRole('button', { name: 'Retry filing' })).toHaveCount(0)
})

test('S9.5 discard_collapses_to_a_plane_note_and_reenables_the_composer', async ({ page }) => {
  const mock = await mockApi(page)
  await page.goto('/projects/p-alpha/authoring/as-proposed')
  await page.getByRole('button', { name: 'Discard proposal' }).click()
  await page.getByRole('button', { name: 'Discard it' }).click()
  await expect.poll(() => posted(mock, `${PROPOSED}/discard`).map((r) => r.headers['x-csrf-token'])).toEqual([CSRF])
  await expect(card(page)).toHaveCount(0)
  const note = page.locator('.message').last()
  await expect(note).toHaveClass(/message--plane/)
  await expect(note).toContainText('The proposal was discarded and its branch deleted.')
  const input = page.getByLabel('Message')
  await expect(input).toBeEnabled()
  await expect(input).toBeFocused()
  await expect(page.getByText('Say what should change and Autop proposes again.')).toBeVisible()
  await expect(input).toHaveAttribute('aria-describedby', 'authoring-hint')
  expect(posted(mock, `${PROPOSED}/confirm`)).toHaveLength(0)
})

test('S9.6 validation_reasons_listed_on_the_plane_note', async ({ page }) => {
  const mock = await mockApi(page)
  mock.proposals['as-open'] = mock.proposal(undefined, ['items[1]: size_over_300', 'items[2]: blocked_by_cycle'])
  mock.transcripts['as-open'].push(mock.authoringMessage(4, 'plane', 'The plane refused the proposal:', 1))
  await page.goto('/projects/p-alpha/authoring/as-open')
  const note = page.locator('.message').last()
  await expect(note).toHaveClass(/message--plane/)
  await expect(note.getByRole('list', { name: 'Refused items' }).getByRole('listitem')).toHaveText([
    'items[1]: size_over_300',
    'items[2]: blocked_by_cycle',
  ])
  await expect(card(page)).toHaveCount(0)
  await expect(page.getByLabel('Message')).toBeEnabled()
})

test('S9.6 validation_reasons_stay_on_the_refusal_note_after_later_notes', async ({ page }) => {
  const mock = await mockApi(page)
  mock.proposals['as-open'] = mock.proposal(undefined, ['items[1]: size_over_300'])
  mock.transcripts['as-open'].push(
    mock.authoringMessage(4, 'plane', 'The plane refused the proposal:', 3),
    mock.authoringMessage(5, 'person', 'Split the limiter story.', 2),
    mock.authoringMessage(6, 'plane', 'The turn was cancelled.', 1),
  )
  await page.goto('/projects/p-alpha/authoring/as-open')
  const lists = page.getByRole('list', { name: 'Refused items' })
  await expect(lists).toHaveCount(1)
  const refusal = page.locator('.message', { hasText: 'The plane refused the proposal:' })
  await expect(refusal.getByRole('list', { name: 'Refused items' }).getByRole('listitem')).toHaveText(['items[1]: size_over_300'])
  const last = page.locator('.message').last()
  await expect(last).toContainText('The turn was cancelled.')
  await expect(last.getByRole('list')).toHaveCount(0)
  await expect(page.getByLabel('Message')).toBeEnabled()
})

test('S9.6 validation_reasons_stay_on_the_refusal_note_after_a_later_reply', async ({ page }) => {
  const mock = await mockApi(page)
  mock.proposals['as-open'] = mock.proposal(undefined, ['items[1]: size_over_300'])
  mock.transcripts['as-open'].push(
    mock.authoringMessage(4, 'plane', 'The plane refused the proposal:', 3),
    mock.authoringMessage(5, 'person', 'Split the limiter story.', 2),
    mock.authoringMessage(6, 'assistant', 'Should the split follow the endpoints?', 1, ['Yes', 'No']),
  )
  await page.goto('/projects/p-alpha/authoring/as-open')
  const lists = page.getByRole('list', { name: 'Refused items' })
  await expect(lists).toHaveCount(1)
  const refusal = page.locator('.message', { hasText: 'The plane refused the proposal:' })
  await expect(refusal.getByRole('list', { name: 'Refused items' }).getByRole('listitem')).toHaveText(['items[1]: size_over_300'])
  const last = page.locator('.message').last()
  await expect(last).toContainText('Should the split follow the endpoints?')
  await expect(last.getByRole('button', { name: 'Yes' })).toBeVisible()
  await expect(page.getByLabel('Message')).toBeEnabled()
})

for (const size of [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`S9.1 proposal_card_no_horizontal_scroll (${size.width}x${size.height})`, async ({ page }) => {
    const mock = await mockApi(page)
    const items = mock.proposal().items as Record<string, unknown>[]
    items[2] = { ...items[2], repo: 'acme/a-repository-with-a-very-long-name-indeed', title: 'longword'.repeat(12) }
    mock.proposals['as-proposed'] = mock.proposal(items)
    await page.setViewportSize(size)
    await page.goto('/projects/p-alpha/authoring/as-proposed')
    await card(page).getByRole('button', { name: 'longword', exact: false }).click()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })
}

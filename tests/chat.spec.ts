import { expect, test, type Locator, type Page } from '@playwright/test'

import { addLongLabels, addSharedWorkspace, AUTHORING_CHOICES, mockApi, SHARED_WS, WS } from './support/mockApi'
import { closeAccountMenu, openAccountMenu, selectWorkspace } from './support/shell'

const LIST = `/api/v1/workspaces/${WS}/projects/p-alpha/authoring`
const HISTORY = `/api/v1/workspaces/${WS}/authoring`
const PROJECTS = `/api/v1/workspaces/${WS}/projects`

const navWidth = async (page: Page) => {
  const bounds = await page.getByRole('navigation', { name: 'Main' }).boundingBox()
  expect(bounds).not.toBeNull()
  return bounds!.width
}

const expectWidthsWithinOnePixel = (widths: number[]) => {
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1)
}

const expectNoHorizontalPageOverflow = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
}

const activateByKeyboard = async (page: Page, locator: Locator) => {
  await locator.focus()
  await expect(locator).toBeFocused()
  expect(await locator.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
  await page.keyboard.press('Enter')
}

const keyboardRouteWidths = async (page: Page, historyBesideMain: boolean) => {
  const widths = [await navWidth(page)]
  await expectNoHorizontalPageOverflow(page)

  await activateByKeyboard(page, page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Chat', exact: true }))
  await expect(page.getByRole('heading', { name: 'What do you want to build?' })).toBeVisible()
  widths.push(await navWidth(page))
  await expectNoHorizontalPageOverflow(page)

  const disclosure = page.locator('.chat-panel summary')
  if (await disclosure.isVisible()) await activateByKeyboard(page, disclosure)
  const history = page.getByRole('complementary', { name: 'Chat history' })
  if (historyBesideMain) {
    const historyBounds = await history.boundingBox()
    const mainBounds = await page.locator('main').boundingBox()
    expect(historyBounds).not.toBeNull()
    expect(mainBounds).not.toBeNull()
    expect(historyBounds!.x).toBeGreaterThanOrEqual(mainBounds!.x + mainBounds!.width - 1)
    expect(historyBounds!.width).toBeGreaterThan(0)
  }
  await activateByKeyboard(page, history.getByRole('link', { name: 'Let runners report disk pressure' }))
  await expect(page).toHaveURL(/\/projects\/p-alpha\/authoring\/as-open$/)
  await expect(page.locator('main h1')).toBeVisible()
  widths.push(await navWidth(page))
  await expectNoHorizontalPageOverflow(page)

  await activateByKeyboard(page, page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Overview', exact: true }))
  await expect(page).toHaveURL('/')
  await expectNoHorizontalPageOverflow(page)
  return widths
}

const setSidebarCollapsedByKeyboard = async (page: Page, collapsed: boolean) => {
  // Session loading renders no shell. Wait for either state before deciding
  // whether the saved preference already matches the requested state.
  await expect(page.getByRole('button', { name: /^(Expand|Collapse) menu$/ })).toBeVisible()
  const current = page.getByRole('button', { name: collapsed ? 'Expand menu' : 'Collapse menu' })
  if (await current.isVisible()) return current

  const toggle = page.getByRole('button', { name: collapsed ? 'Collapse menu' : 'Expand menu' })
  await activateByKeyboard(page, toggle)
  await expect(current).toBeVisible()
  await expect(current).toBeFocused()
  return current
}

test('chat_starts_at_conversation_heading', async ({ page }) => {
  const mock = await mockApi(page)
  await page.goto('/chat')
  const welcome = page.getByRole('heading', { level: 1, name: 'What do you want to build?' })
  await expect(page.getByText('Autop Chat', { exact: true })).toHaveCount(0)
  await expect(page.locator('main .chat-toolbar')).toHaveCount(0)
  await expect(page.locator('main :is(h1, h2)').first()).toHaveText('What do you want to build?')
  await expect(welcome).toBeFocused()

  await page.goto('/chat?project=missing')
  const choose = page.getByRole('heading', { level: 1, name: 'Choose a project to start chatting' })
  await expect(page.locator('main :is(h1, h2)').first()).toHaveText('Choose a project to start chatting')
  await expect(choose).toBeFocused()

  mock.projects = []
  await page.goto('/chat?empty=1')
  const connect = page.getByRole('heading', { level: 1, name: 'Connect a project to start chatting' })
  await expect(page.locator('main :is(h1, h2)').first()).toHaveText('Connect a project to start chatting')
  await expect(connect).toBeFocused()
})

test('global_new_chat_location', async ({ page }) => {
  await mockApi(page)
  for (const [path, href] of [
    ['/', '/chat'],
    ['/projects/new', '/chat'],
    ['/projects/p-alpha', '/chat?project=p-alpha'],
    ['/projects/p-alpha/advanced', '/chat?project=p-alpha'],
    ['/projects/p-alpha/pulls', '/chat?project=p-alpha'],
    ['/projects/p-alpha/jobs', '/chat?project=p-alpha'],
    ['/chat?project=p-alpha', '/chat?project=p-alpha'],
    ['/projects/p-alpha/authoring/as-open', '/chat?project=p-alpha'],
  ]) {
    await page.goto(path)
    await expect(page.locator('main h1')).toBeVisible()
    const global = page.locator('.account').getByRole('link', { name: 'New Task' })
    await expect(global).toHaveCount(1)
    await expect(global).toHaveAttribute('href', href)
    await expect(page.locator('main').getByRole('link', { name: 'New Task' })).toHaveCount(0)
    await expect(page.locator('.chat-history').getByRole('link', { name: 'New Task' })).toHaveCount(0)
    await expect(page.getByText('Console', { exact: true })).toHaveCount(0)
  }
})

test('new_chat_context_and_reset', async ({ page }) => {
  const mock = await mockApi(page)
  mock.projects.push({ ...mock.projects[0], id: 'p-beta', name: 'Beta', slug: 'beta' })
  await page.goto('/projects/p-alpha/authoring/as-open')
  const global = page.locator('.account').getByRole('link', { name: 'New Task' })
  await global.click()
  await expect(page).toHaveURL(/\/chat\?project=p-alpha&new=\d+$/)
  const input = page.getByLabel('Message', { exact: true })
  await expect(page.getByRole('heading', { level: 1, name: 'What do you want to build?' })).toBeFocused()
  await expect(input).toHaveValue('')
  await expect(page.getByLabel('Project', { exact: true })).toHaveValue('p-alpha')
  await expect(page.locator('.composer__actions').getByLabel('Project', { exact: true })).toBeVisible()
  await expect(page.locator('.composer__actions').getByLabel('Chat model')).toBeVisible()
  const subtitles = page.locator('.chat-history__project')
  await expect(subtitles.first()).toHaveText('Alpha')
  await expect(page.locator('.nav__link[href="/chat"]')).toHaveCSS('border-bottom-left-radius', '8px')

  await input.fill('A draft that must be cleared')
  const firstReset = page.url()
  await page.waitForTimeout(2)
  await global.click()
  await expect(page).not.toHaveURL(firstReset)
  await expect(page.getByRole('heading', { level: 1, name: 'What do you want to build?' })).toBeFocused()
  await expect(input).toHaveValue('')

  await page.getByLabel('Project', { exact: true }).selectOption('p-beta')
  await expect(page).toHaveURL('/chat?project=p-beta')
  await expect(global).toHaveAttribute('href', '/chat?project=p-beta')
  await page.getByLabel('Message', { exact: true }).fill('Beta draft')
  await global.click()
  await expect(page).toHaveURL(/\/chat\?project=p-beta&new=\d+$/)
  await expect(page.getByLabel('Project', { exact: true })).toHaveValue('p-beta')
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('')

  const beforeModifiedClick = page.url()
  for (const modifier of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey']) {
    const prevented = await global.evaluate((link, key) => {
      let handled = true
      // Observe after React's delegated handler, then suppress the browser's
      // native action so this check is independent of headless tab handling.
      document.addEventListener('click', (event) => {
        handled = event.defaultPrevented
        event.preventDefault()
      }, { once: true })
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, [key]: true }))
      return handled
    }, modifier)
    expect(prevented, modifier).toBe(false)
  }
  await expect(page).toHaveURL(beforeModifiedClick)
  expect(mock.mutations()).toHaveLength(0)

  await page.goto('/')
  await expect(global).toHaveAttribute('href', '/chat')
  await global.click()
  await expect(page).toHaveURL(/\/chat\?new=\d+$/)
  await expect(page.getByLabel('Project', { exact: true })).toHaveValue('p-alpha')

  mock.projects = []
  await page.goto('/chat?new=no-projects')
  await expect(page.getByRole('heading', { name: 'Connect a project to start chatting' })).toBeVisible()

  mock.failures[`GET ${PROJECTS}`] = { status: 500, detail: 'could not load projects' }
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('could not load projects')
  await page.getByRole('button', { name: 'Retry Projects' }).click()
  await expect(page.getByRole('alert')).toContainText('could not load projects')
  delete mock.failures[`GET ${PROJECTS}`]
  await page.getByRole('button', { name: 'Retry Projects' }).click()
  await expect(page.getByRole('heading', { name: 'Connect a project to start chatting' })).toBeVisible()
  expect(mock.mutations()).toHaveLength(0)
})

test('ux052_us7_s1 invalid explicit projects require deliberate recovery', async ({ page }) => {
  const mock = await mockApi(page)
  // A 1280×900 window at 200% zoom has a 640×450 CSS viewport.
  await page.setViewportSize({ width: 640, height: 450 })
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })

  for (const query of ['project=stale-project', 'project=', 'project=deleted-project', 'project=inaccessible-project']) {
    const requestStart = mock.requests.length
    await page.goto(`/chat?${query}`)
    await expect(page.getByRole('heading', { name: 'Choose a project to start chatting' })).toBeVisible()
    await expect(page.getByLabel('Project', { exact: true })).toHaveValue('')
    await expect(page.getByRole('heading', { level: 1, name: 'Choose a project to start chatting' })).toBeFocused()
    expect(await page.getByRole('heading', { level: 1, name: 'Choose a project to start chatting' })
      .evaluate((element) => element.matches(':focus-visible'))).toBe(true)
    await expect(page.getByLabel('Message', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Send message' })).toHaveCount(0)
    expect(mock.requests.slice(requestStart).filter((request) =>
      request.url.pathname.includes('/projects/') && request.url.pathname.endsWith('/authoring'),
    )).toHaveLength(0)
    expect(mock.mutations()).toHaveLength(0)
    await expectNoHorizontalPageOverflow(page)
  }
  expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
})

test('ux052_us7_s2 recovery names the chosen project and preserves the selected model', async ({ page }) => {
  const mock = await mockApi(page)
  mock.projects.push({ ...mock.projects[0], id: 'p-beta', name: 'Beta', slug: 'beta' })
  mock.authoring['p-beta'] = {
    route: { ok: false, provider: null, model: null, reason: 'Unsupported project default', choices: AUTHORING_CHOICES.slice(1) },
    sessions: [],
  }

  await page.goto('/chat?project=deleted-project')
  const recovery = page.getByLabel('Project', { exact: true })
  await recovery.selectOption('p-beta')
  await expect(page).toHaveURL('/chat?project=p-beta')
  await expect(page.getByLabel('Project', { exact: true })).toHaveValue('p-beta')
  await expect(page.getByLabel('Project', { exact: true }).locator('option:checked')).toHaveText('Beta')

  await page.getByLabel('Chat model').selectOption('codex-astra-high')
  await page.getByLabel('Message', { exact: true }).fill('Plan the recovered project')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page).toHaveURL(/\/projects\/p-beta\/authoring\/as-new-\d+$/)
  const message = mock.requests.find((request) =>
    request.method === 'POST' && request.url.pathname.match(/\/projects\/p-beta\/authoring\/[^/]+\/messages$/),
  )
  expect(message?.body).toEqual({ content: 'Plan the recovered project', model: 'codex-astra-high' })
})

test('ux052_us7_s3 implicit, empty and workspace-switched contexts reset safely', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock, 'owner')
  mock.projects.push({ ...mock.projects[0], id: 'p-beta', name: 'Beta', slug: 'beta' })
  mock.authoring['p-beta'] = {
    route: { ok: true, provider: 'claude', model: 'fable', reason: null },
    sessions: [],
  }

  await page.goto('/chat')
  await expect(page.getByLabel('Project', { exact: true })).toHaveValue('p-alpha')
  await page.getByLabel('Project', { exact: true }).selectOption('p-beta')
  await page.getByLabel('Message', { exact: true }).fill('Previous workspace draft')

  await selectWorkspace(page, SHARED_WS)
  await expect(page).toHaveURL('/')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Chat', exact: true }).click()
  await expect(page).toHaveURL('/chat')
  await expect(page.getByLabel('Project', { exact: true })).toHaveValue('p-alpha')
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('')

  mock.projects = []
  await page.goto('/')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Chat', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Connect a project to start chatting' })).toBeVisible()
  await expect(page.getByLabel('Message', { exact: true })).toHaveCount(0)
  expect(mock.mutations()).toHaveLength(0)
})

test('model_only_before_first_message', async ({ page }) => {
  const mock = await mockApi(page)

  await page.goto('/chat?project=p-alpha&new=profile')
  const picker = page.getByLabel('Chat model')
  await expect(picker.locator('option')).toHaveText([
    'Project default (claude fable, think-hard)',
    'claude-opus-high (claude opus, think-hard)',
    'codex-astra-high (codex gpt-6-astra, high)',
  ])
  expect(await picker.locator('option').evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value))).toEqual([
    '', 'claude-opus-high', 'codex-astra-high',
  ])
  await expect(picker).toHaveValue('')
  await picker.selectOption('codex-astra-high')
  await page.getByLabel('Message', { exact: true }).fill('Plan with the Codex profile')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page).toHaveURL(/\/projects\/p-alpha\/authoring\/as-new-\d+$/)
  const sid = page.url().split('/').at(-1)!
  await expect(page.getByLabel('Chat model')).toHaveCount(0)
  expect(mock.requests.filter((r) => r.url.pathname.endsWith(`/${sid}/messages`)).at(-1)?.body).toEqual({
    content: 'Plan with the Codex profile',
    model: 'codex-astra-high',
  })

  mock.settleTurn(sid, { reply: 'Ready for a follow-up.' })
  await page.reload()
  await expect(page.getByLabel('Chat model')).toHaveCount(0)
  await page.getByLabel('Message', { exact: true }).fill('Follow up with the Codex profile')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  expect(mock.requests.filter((r) => r.url.pathname.endsWith(`/${sid}/messages`)).at(-1)?.body).toEqual({
    content: 'Follow up with the Codex profile',
    model: 'codex-astra-high',
  })

  await page.goto('/chat?project=p-alpha&new=default')
  await expect(page.getByLabel('Chat model')).toHaveValue('')
  await page.getByLabel('Message', { exact: true }).fill('Plan with the project default')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page).toHaveURL(/\/projects\/p-alpha\/authoring\/as-new-\d+$/)
  const defaultSid = page.url().split('/').at(-1)!
  expect(mock.requests.filter((r) => r.url.pathname.endsWith(`/${defaultSid}/messages`)).at(-1)?.body).toEqual({
    content: 'Plan with the project default',
  })

  mock.authoring['p-alpha'].sessions.unshift(
    mock.authoringSession('as-empty', '', 'open', 0, { model: 'codex-astra-high' }),
    mock.authoringSession('as-plane-only', '', 'open', 0, { model: 'claude-opus-high' }),
  )
  mock.transcripts['as-plane-only'] = [mock.authoringMessage(1, 'plane', 'The runner restarted before a message was accepted.', 1)]
  await page.goto('/projects/p-alpha/authoring/as-empty')
  await expect(page.getByLabel('Chat model')).toHaveValue('codex-astra-high')
  await page.getByLabel('Message', { exact: true }).fill('Start the direct empty session')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  expect(mock.requests.filter((r) => r.url.pathname === `${LIST}/as-empty/messages`).at(-1)?.body).toEqual({
    content: 'Start the direct empty session',
    model: 'codex-astra-high',
  })
  await expect(page.getByLabel('Chat model')).toHaveCount(0)
  await page.goto('/projects/p-alpha/authoring/as-plane-only')
  await expect(page.getByLabel('Chat model')).toHaveValue('claude-opus-high')

  const legacy = mock.findAuthoring('as-open')
  delete legacy.model
  mock.authoring['p-alpha'].route.choices = AUTHORING_CHOICES
    .filter((choice) => choice.id)
    .map((choice) => ({ ...choice, default: choice.id === 'claude-opus-high' }))
  await page.goto('/projects/p-alpha/authoring/as-open')
  await expect(page.getByLabel('Chat model')).toHaveCount(0)
  await page.getByLabel('Message', { exact: true }).fill('Legacy follow-up')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect.poll(() => mock.requests.filter((r) => r.url.pathname === `${LIST}/as-open/messages`).at(-1)?.body).toEqual({
    content: 'Legacy follow-up',
  })
})

test('first_send_refusal_keeps_choice', async ({ page }) => {
  const mock = await mockApi(page)
  const refused = new Set<string>()
  await page.route(`**${LIST}/*/messages`, async (route) => {
    const path = new URL(route.request().url()).pathname
    if (!refused.has(path)) {
      refused.add(path)
      await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: 'Please try again' }) })
    } else await route.fallback()
  })

  await page.goto('/chat')
  await page.getByLabel('Chat model').selectOption('codex-astra-high')
  const welcome = page.getByLabel('Message', { exact: true })
  await welcome.fill('Make search fast')
  await welcome.press('Enter')
  await expect(page.getByRole('alert')).toContainText('Please try again')
  await expect(welcome).toHaveValue('Make search fast')
  await expect(page.getByLabel('Chat model')).toHaveValue('codex-astra-high')
  await welcome.press('Enter')
  await expect(page).toHaveURL(/\/authoring\/as-new-4$/)
  expect(mock.requests.filter((r) => r.method === 'POST' && r.url.pathname === LIST)).toHaveLength(1)

  mock.authoring['p-alpha'].sessions.unshift(mock.authoringSession('as-direct-empty', '', 'open', 0))
  await page.goto('/projects/p-alpha/authoring/as-direct-empty')
  await page.getByLabel('Chat model').selectOption('codex-astra-high')
  const direct = page.getByLabel('Message', { exact: true })
  await direct.fill('Direct draft')
  await direct.press('Enter')
  await expect(page.getByRole('alert')).toContainText('Please try again')
  await expect(direct).toHaveValue('Direct draft')
  await expect(page.getByLabel('Chat model')).toHaveValue('codex-astra-high')
  await direct.press('Enter')
  await expect(page.getByRole('button', { name: 'Stop response' })).toBeVisible()
  await expect(page.getByLabel('Chat model')).toHaveCount(0)
})

test('ux052_us30_s1 entry history and collection retain project and model intent', async ({ page }) => {
  const mock = await mockApi(page)
  mock.projects.push({ ...mock.projects[0], id: 'p-beta', name: 'Beta', slug: 'beta' })
  mock.authoring['p-beta'] = {
    route: { ok: false, provider: null, model: null, reason: 'Unsupported project default', choices: AUTHORING_CHOICES.slice(1) },
    sessions: [mock.authoringSession('as-beta', 'Plan Beta', 'open', 1)],
  }

  await page.goto('/chat?project=missing')
  await expect(page.getByRole('heading', { name: 'Choose a project to start chatting' })).toBeVisible()
  await expect(page.getByLabel('Message', { exact: true })).toHaveCount(0)
  await page.getByLabel('Project', { exact: true }).selectOption('p-beta')
  await expect(page.getByLabel('Project', { exact: true })).toHaveValue('p-beta')
  await expect(page.getByLabel('Project', { exact: true }).locator('option:checked')).toHaveText('Beta')
  await expect(page.getByLabel('Chat model')).toBeVisible()
  await expect(page.locator('.chat-history').getByText('Beta', { exact: true })).toBeVisible()

  await page.getByLabel('Chat model').selectOption('codex-astra-high')
  await page.getByLabel('Message', { exact: true }).fill('Use the recovered context')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page).toHaveURL(/\/projects\/p-beta\/authoring\/as-new-\d+$/)
  expect(mock.requests.find((request) =>
    request.method === 'POST' && request.url.pathname.match(/\/projects\/p-beta\/authoring\/[^/]+\/messages$/),
  )?.body).toEqual({ content: 'Use the recovered context', model: 'codex-astra-high' })

  await page.goto('/projects/p-beta/authoring')
  await expect(page.getByRole('link', { name: '← Projects' })).toHaveAttribute('href', '/projects')
  await expect(page.getByText(/Showing 2 conversations returned for this project\./)).toBeVisible()
})

test('ux052_us30_s2 failures recover drafts sessions and honestly described samples', async ({ page }) => {
  const mock = await mockApi(page)
  let refused = false
  await page.route(`**${LIST}/*/messages`, async (route) => {
    if (!refused) {
      refused = true
      await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: 'First send refused' }) })
    } else await route.fallback()
  })

  await page.goto('/chat?project=p-alpha')
  const draft = page.getByLabel('Message', { exact: true })
  await page.getByLabel('Chat model').selectOption('codex-astra-high')
  await draft.fill('Keep this draft in memory')
  await draft.press('Enter')
  await expect(page.getByRole('alert')).toContainText('First send refused')
  await expect(draft).toHaveValue('Keep this draft in memory')
  await expect(page.getByLabel('Chat model')).toHaveValue('codex-astra-high')
  await draft.press('Enter')
  await expect(page).toHaveURL(/\/authoring\/as-new-4$/)
  expect(mock.requests.filter((request) => request.method === 'POST' && request.url.pathname === LIST)).toHaveLength(1)

  mock.failures[`GET ${HISTORY}`] = { status: 500, detail: 'history unavailable' }
  await page.goto('/chat?project=p-alpha')
  await expect(page.getByRole('heading', { name: 'Chat history unavailable' })).toBeVisible()
  const retryHistory = page.getByRole('button', { name: 'Retry Chat history' })
  await expect(retryHistory).toBeVisible()
  delete mock.failures[`GET ${HISTORY}`]
  await retryHistory.click()
  await expect(page.locator('.chat-history li')).toHaveCount(5)
  await expect(page.locator('.chat-history')).not.toContainText(/all conversations|total/i)

  mock.failures[`GET ${LIST}`] = { status: 500, detail: 'project conversations unavailable' }
  await page.goto('/projects/p-alpha/authoring')
  await expect(page.getByRole('heading', { level: 2, name: 'Conversations unavailable' })).toBeVisible()
  const retryList = page.getByRole('button', { name: 'Retry Conversations' })
  delete mock.failures[`GET ${LIST}`]
  await retryList.click()
  await expect(page.getByText('Showing 5 conversations returned for this project.')).toBeVisible()
})

test('ux052_us30_s3 owner boundary workspace reset and accessible chat traversal', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })

  await page.goto('/projects/p-alpha/work')
  await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Chats', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Project conversations' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeVisible()
  await page.goto('/chat?project=p-alpha')
  await expect(page.getByRole('heading', { level: 1, name: 'What do you want to build?' })).toBeFocused()
  const disclosure = page.locator('.chat-panel summary')
  await activateByKeyboard(page, disclosure)
  await expect(page.locator('.chat-panel details')).toHaveAttribute('open', '')
  await expectNoHorizontalPageOverflow(page)

  await selectWorkspace(page, SHARED_WS)
  await expect(page).toHaveURL('/')
  await page.evaluate(() => {
    history.pushState(null, '', '/chat')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page.getByRole('heading', { name: 'Read-only workspace' })).toBeVisible()
  await expect(page.getByLabel('Message', { exact: true })).toHaveCount(0)
  expect(mock.requests.filter((request) =>
    request.url.pathname.includes(`/workspaces/${SHARED_WS}/authoring`),
  )).toEqual([])

  await selectWorkspace(page, WS)
  await page.setViewportSize({ width: 640, height: 450 })
  await page.goto('/chat')
  await expect(page.getByRole('heading', { level: 1, name: 'What do you want to build?' })).toBeFocused()
  await expect(page.getByLabel('Project', { exact: true }).locator('option:checked')).toHaveText('Alpha')
  await expectNoHorizontalPageOverflow(page)
  expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
})

test('Chat opens directly from the sidebar and creates only on first send', async ({ page }) => {
  const mock = await mockApi(page)
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: 'Main' })
  await expect(nav.locator('.nav__link').first()).toHaveText('Chat')
  await nav.getByRole('link', { name: 'Chat', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'What do you want to build?' })).toBeVisible()
  await expect(page.getByLabel('Project', { exact: true })).toHaveValue('p-alpha')
  await expect(page.getByRole('heading', { level: 1, name: 'What do you want to build?' })).toBeFocused()
  expect(mock.requests.filter((r) => r.method === 'POST' && r.url.pathname === LIST)).toHaveLength(0)
  await page.getByRole('button', { name: 'Plan a new feature' }).click()
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('Plan a new feature: ')
  await page.getByLabel('Message', { exact: true }).fill('Help me plan a search page')
  await page.getByLabel('Message', { exact: true }).press('Shift+Enter')
  await page.getByLabel('Message', { exact: true }).press('Enter')
  await expect(page).toHaveURL(/\/authoring\/as-new-4$/)
  await expect(page.locator('.message--person')).toContainText('Help me plan a search page')
  await expect(page.getByRole('button', { name: 'Stop response' })).toBeVisible()
  await expect(nav.locator('.nav__link[aria-current="page"]')).toHaveText('Chat')
  await expect(page.locator('.chat-history a[aria-current="true"] .chat-history__title')).toHaveText('Help me plan a search page')
  expect(mock.requests.filter((r) => r.method === 'POST' && r.url.pathname === LIST)).toHaveLength(1)
})

test('chat_nav_expanded_width_matches_shell', async ({ page }) => {
  await mockApi(page)

  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await setSidebarCollapsedByKeyboard(page, false)
    expectWidthsWithinOnePixel(await keyboardRouteWidths(page, true))
  }
})

test('chat_nav_collapsed_and_intermediate_width_matches_shell', async ({ page }) => {
  await mockApi(page)

  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await setSidebarCollapsedByKeyboard(page, true)
    await page.reload()
    await expect(page.getByRole('button', { name: 'Expand menu' })).toBeVisible()
    await expectNoHorizontalPageOverflow(page)
    expectWidthsWithinOnePixel(await keyboardRouteWidths(page, true))
  }

  await page.setViewportSize({ width: 800, height: 900 })
  for (const collapsed of [false, true]) {
    await page.goto('/')
    await setSidebarCollapsedByKeyboard(page, collapsed)
    await page.reload()
    await expect(page.getByRole('button', { name: collapsed ? 'Expand menu' : 'Collapse menu' })).toBeVisible()
    await expectNoHorizontalPageOverflow(page)
    expectWidthsWithinOnePixel(await keyboardRouteWidths(page, false))
  }
})

test('chat_nav_phone_drawer_keyboard_no_overflow', async ({ page }) => {
  await mockApi(page)
  await page.setViewportSize({ width: 390, height: 844 })

  for (const path of ['/', '/chat?project=p-alpha']) {
    await page.goto(path)
    await expect(page.locator('main h1')).toBeVisible()
    const menu = page.getByRole('button', { name: 'Menu', exact: true })
    await menu.focus()
    await page.keyboard.press('Enter')
    // The drawer's first focusable is its first link (the workspace picker
    // lives in the account menu now).
    const first = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Chat', exact: true })
    await expect(first).toBeFocused()
    expect(await first.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    await page.keyboard.press('Escape')
    await expect(menu).toBeFocused()
    expect(await menu.evaluate((element) => element.matches(':focus-visible'))).toBe(true)

    if (path !== '/') {
      const disclosure = page.locator('.chat-panel summary')
      await disclosure.focus()
      await page.keyboard.press('Enter')
      await expect(page.locator('.chat-history').getByRole('heading', { name: 'Chats' })).toBeVisible()
      expect(await disclosure.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    }
  }
})

test('New replies do not pull the reader away from earlier messages', async ({ page }) => {
  const mock = await mockApi(page)
  mock.transcripts['as-open'] = Array.from({ length: 35 }, (_, i) => mock.authoringMessage(i + 1, i % 2 ? 'assistant' : 'person', `Earlier ${i + 1}`, 50 - i))
  mock.liveTurn('as-open', { state: 'running', runner: 'mini', runner_available: true })
  await page.goto('/projects/p-alpha/authoring/as-open')
  const scroller = page.getByRole('region', { name: 'Conversation', exact: true })
  await expect(scroller.locator('.message').last()).toBeInViewport()
  await scroller.evaluate((el) => { el.scrollTop = 0 })
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(0)
  mock.settleTurn('as-open', { reply: 'A new reply', choices: [] })
  await expect(page.getByRole('button', { name: 'Latest message' })).toBeVisible({ timeout: 6000 })
  expect(await scroller.evaluate((el) => el.scrollTop)).toBe(0)
  await page.getByRole('button', { name: 'Latest message' }).click()
  await expect(scroller.locator('.message').last()).toBeInViewport()
})

test('workspace_chat_history_all_projects_order', async ({ page }) => {
  const mock = await mockApi(page)
  mock.projects.push({ ...mock.projects[0], id: 'p-beta', name: 'Beta', slug: 'beta' })
  mock.authoring['p-alpha'].sessions = [
    mock.authoringSession('as-alpha-new', 'Alpha newest', 'open', 1),
    mock.authoringSession('as-z-tie', 'Tie Z', 'closed', 3),
  ]
  mock.authoring['p-beta'] = {
    route: { ok: true, provider: 'claude', model: 'fable', reason: null },
    sessions: [
      mock.authoringSession('as-beta-middle', 'Beta middle', 'filed', 2),
      mock.authoringSession('as-a-tie', 'Tie A', 'failed', 3),
    ],
  }
  const expected = ['Alpha newest', 'Beta middle', 'Tie A', 'Tie Z']

  await page.goto('/chat?project=p-alpha')
  const history = page.locator('.chat-history')
  await expect(history.locator('.chat-history__title')).toHaveText(expected)
  await expect(history.locator('.chat-history__project')).toHaveText(['Alpha', 'Beta', 'Beta', 'Alpha'])
  await expect(history).not.toContainText('Workspace conversation history')
  await expect(history).not.toContainText(/Showing .* returned for this workspace/)
  await page.getByLabel('Project', { exact: true }).selectOption('p-beta')
  await expect(page).toHaveURL('/chat?project=p-beta')
  await expect(history.locator('.chat-history__title')).toHaveText(expected)

  await page.goto('/projects/p-beta/authoring/as-beta-middle')
  await expect(history.locator('.chat-history__title')).toHaveText(expected)
  await page.goto('/projects/p-alpha/authoring/as-alpha-new')
  await expect(history.locator('.chat-history__title')).toHaveText(expected)
  await expect(history.getByRole('link', { name: 'All conversations' })).toHaveCount(0)
})

test('workspace_chat_history_all_rows_and_owned_links', async ({ page }) => {
  const mock = await mockApi(page)
  mock.projects.push({ ...mock.projects[0], id: 'p-beta', name: 'Beta', slug: 'beta' })
  mock.authoring['p-alpha'].sessions = []
  mock.authoring['p-beta'] = {
    route: { ok: true, provider: 'claude', model: 'fable', reason: null },
    sessions: [],
  }
  for (let i = 0; i < 26; i += 1) {
    const projectId = i % 2 === 0 ? 'p-alpha' : 'p-beta'
    const title = i < 2 ? 'Duplicate title' : `Conversation ${String(i).padStart(2, '0')}`
    mock.authoring[projectId].sessions.push(mock.authoringSession(`as-bulk-${String(i).padStart(2, '0')}`, title, 'open', i))
  }

  await page.goto('/chat')
  const history = page.locator('.chat-history')
  await expect(history.locator('li')).toHaveCount(26)
  await expect(history.locator('a[title="Duplicate title"]')).toHaveCount(2)
  await expect(history.locator('a[href="/projects/p-alpha/authoring/as-bulk-00"]')).toHaveCount(1)
  const oldest = history.locator('a[href="/projects/p-beta/authoring/as-bulk-25"]')
  await expect(oldest).toBeVisible()
  await oldest.click()
  await expect(page).toHaveURL('/projects/p-beta/authoring/as-bulk-25')
  await expect(history.locator('a[aria-current="true"]')).toHaveCount(1)
  await expect(history.locator('a[aria-current="true"]')).toHaveAttribute('href', '/projects/p-beta/authoring/as-bulk-25')
})

test('workspace_chat_history_loading_empty_retry', async ({ page }) => {
  const mock = await mockApi(page)
  mock.authoring['p-alpha'].sessions = []
  const release = mock.hold(`GET ${HISTORY}`)
  await page.goto('/chat')
  const history = page.locator('.chat-history')
  await expect(history).toContainText('Loading Chat history…')
  release()
  await expect(history).toContainText('Your conversations will appear here.')

  mock.authoring['p-alpha'].sessions = [mock.authoringSession('as-restored', 'Restored conversation', 'open', 0)]
  mock.failures[`GET ${HISTORY}`] = { status: 500, detail: 'history unavailable' }
  await page.reload()
  await expect(history).toContainText('Chat history unavailable')
  await expect(history.getByRole('button', { name: 'Retry Chat history' })).toBeVisible()
  delete mock.failures[`GET ${HISTORY}`]
  await history.getByRole('button', { name: 'Retry Chat history' }).click()
  await expect(history.getByRole('link', { name: 'Restored conversation' })).toBeVisible()
})

test('workspace_chat_history_rejects_late_foreign_response', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock, 'owner')
  mock.workspaceHistories[SHARED_WS] = [{
    id: 'as-shared',
    project_id: 'p-shared',
    project_name: 'Shared project',
    title: 'Shared workspace conversation',
    state: 'open',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }]
  const releaseOld = mock.hold(`GET ${HISTORY}`)
  await page.goto('/chat')
  await expect(page.locator('.chat-history')).toContainText('Loading Chat history…')
  await selectWorkspace(page, SHARED_WS)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Chat', exact: true }).click()
  await expect(page.locator('.chat-history')).toContainText('Shared workspace conversation')
  const oldResponse = page.waitForResponse((response) => new URL(response.url()).pathname === HISTORY)
  releaseOld()
  await oldResponse
  await expect(page.locator('.chat-history')).not.toContainText('Let runners report disk pressure')
  await expect(page.locator('.chat-history')).toContainText('Shared workspace conversation')
})

test('workspace_chat_history_refresh_and_phone_navigation', async ({ page }) => {
  const mock = await mockApi(page)
  mock.projects.push({ ...mock.projects[0], id: 'p-beta', name: 'Beta', slug: 'beta' })
  mock.authoring['p-beta'] = {
    route: { ok: true, provider: 'claude', model: 'fable', reason: null },
    sessions: [
      mock.authoringSession('as-beta-open', 'Beta conversation', 'open', 1),
      mock.authoringSession('as-beta-deleted', 'Delete on refresh', 'closed', 3),
    ],
  }

  for (const [name, viewport, phone] of [
    ['desktop', { width: 1280, height: 900 }, false],
    ['phone', { width: 390, height: 844 }, true],
  ] as const) {
    await test.step(`${name} history is keyboard reachable`, async () => {
      await page.setViewportSize(viewport)
      await page.goto('/chat')
      const details = page.locator('.chat-panel details')
      const history = page.locator('.chat-history')
      await expect(history.locator('a[href="/projects/p-beta/authoring/as-beta-open"]')).toHaveCount(1)
      if (phone) {
        const disclosure = details.locator('summary')
        await disclosure.focus()
        await expect(disclosure).toBeFocused()
        await page.keyboard.press('Enter')
      }
      await expect(details).toHaveAttribute('open', '')

      const conversation = history.getByRole('link', { name: 'Beta conversation' })
      await conversation.focus()
      await expect(conversation).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL('/projects/p-beta/authoring/as-beta-open')
      if (phone) await expect(details).not.toHaveAttribute('open', '')
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    })
  }

  mock.authoring['p-alpha'].sessions[0].updated_at = new Date(Date.now() + 60_000).toISOString()
  mock.authoring['p-beta'].sessions = mock.authoring['p-beta'].sessions.filter((session) => session.id !== 'as-beta-deleted')
  const newChat = page.locator('.account').getByRole('link', { name: 'New Task' })
  await newChat.focus()
  await page.keyboard.press('Enter')
  const details = page.locator('.chat-panel details')
  const disclosure = details.locator('summary')
  const history = page.locator('.chat-history')
  await expect(history.locator('.chat-history__title').first()).toHaveText('Let runners report disk pressure')
  await disclosure.focus()
  await expect(disclosure).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(details).toHaveAttribute('open', '')
  await expect(history).not.toContainText('Delete on refresh')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  for (const route of ['/chat?project=p-alpha', '/projects/p-alpha/authoring/as-open']) {
    test(`chat composer retains keyboard focus ring in forced colors at ${viewport.width}px on ${route}`, async ({ page }) => {
      await mockApi(page)
      await page.setViewportSize(viewport)
      await page.emulateMedia({ forcedColors: 'active' })
      await page.goto(route)
      expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)

      const message = page.getByLabel('Message', { exact: true })
      const surface = page.locator('.composer__input')
      await expect(message).toBeEnabled()
      // Start immediately before the textarea, then enter it with Tab.
      await message.focus()
      await page.keyboard.press('Shift+Tab')
      await expect(surface).toHaveCSS('outline-style', 'none')
      await page.keyboard.press('Tab')
      await expect(message).toBeFocused()
      expect(await message.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
      await expect(surface).toHaveCSS('box-shadow', 'none')
      await expect(surface).toHaveCSS('outline-style', 'solid')
      await expect(surface).toHaveCSS('outline-width', '2px')
      await expect(surface).toHaveCSS('outline-offset', '2px')
      const colors = await surface.evaluate((element) => {
        const style = getComputedStyle(element)
        return { outline: style.outlineColor, background: style.backgroundColor }
      })
      expect(colors.outline).not.toBe(colors.background)
      expect(colors.outline).not.toBe('rgba(0, 0, 0, 0)')
      await page.keyboard.press('Shift+Tab')
      await expect(surface).toHaveCSS('outline-style', 'none')
    })
  }
}

test('chat_controls_responsive', async ({ page }) => {
  const mock = await mockApi(page)
  addLongLabels(mock)

  const assertComposer = async (buttonName: 'Send message' | 'Send' | 'Stop response') => {
    const surface = await page.locator('.composer__input').boundingBox()
    const control = page.getByRole('button', { name: buttonName, exact: true })
    const target = await control.boundingBox()
    expect(target!.width).toBeGreaterThanOrEqual(44)
    expect(target!.height).toBeGreaterThanOrEqual(44)
    expect(target!.x).toBeGreaterThanOrEqual(surface!.x)
    expect(target!.y).toBeGreaterThanOrEqual(surface!.y)
    expect(target!.x + target!.width).toBeLessThanOrEqual(surface!.x + surface!.width + 0.5)
    expect(target!.y + target!.height).toBeLessThanOrEqual(surface!.y + surface!.height + 0.5)
    // The 32px visual sits in a 44px target at the input's bottom corner. The
    // textarea keeps that column free; before the first message the pills row
    // (Project, Model) shares the bottom with it and keeps the column too.
    const geometry = await control.evaluate((el) => {
      const visual = getComputedStyle(el, '::before')
      const box = el.closest('.composer__input')!
      const input = getComputedStyle(box.querySelector('textarea')!)
      const row = box.querySelector('.composer__actions')
      const actions = row && getComputedStyle(row)
      return {
        visualWidth: parseFloat(visual.width),
        visualHeight: parseFloat(visual.height),
        paddingRight: parseFloat(input.paddingRight),
        paddingBottom: parseFloat(input.paddingBottom),
        actions: actions && { paddingRight: parseFloat(actions.paddingRight), minHeight: parseFloat(actions.minHeight) },
      }
    })
    expect(geometry).toEqual({
      visualWidth: 32,
      visualHeight: 32,
      paddingRight: 48,
      paddingBottom: 4,
      actions: buttonName === 'Send message' ? { paddingRight: 48, minHeight: 40 } : null,
    })
    await control.focus()
    await expect(control).toBeFocused()
  }

  for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/chat?project=p-alpha')
    // The task action stays in the bar; profile actions live in the sidebar.
    const fresh = page.locator('.account').getByRole('link', { name: 'New Task' })
    await expect(fresh).toBeVisible()
    const profile = await openAccountMenu(page)
    await expect(profile.getByRole('button', { name: 'Sign out' })).toBeVisible()
    await closeAccountMenu(page)
    await expect(profile.getByRole('button', { name: 'Sign out' })).toBeHidden()
    await page.getByLabel('Message', { exact: true }).fill(`Plan ${'a long cross-repository change '.repeat(12)}`)
    await assertComposer('Send message')
    await expect(page.getByLabel('Chat model')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    const welcomeComposer = await page.locator('.composer').boundingBox()
    expect(welcomeComposer!.y + welcomeComposer!.height).toBeLessThanOrEqual(size.height)

    await page.goto('/projects/p-alpha/authoring/as-open')
    await page.getByLabel('Message', { exact: true }).fill('A long follow-up '.repeat(30))
    await assertComposer('Send')
    await expect(page.getByLabel('Chat model')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

    mock.liveTurn('as-open', { state: 'running', runner: 'mini', runner_available: true })
    await page.reload()
    await assertComposer('Stop response')
    await expect(page.locator('.chat-thinking')).toContainText('Thinking on mini')
    await expect(page.locator('.chat-thinking')).toBeInViewport()
    expect(await page.locator('.typing-dots i').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('none')
    const composer = await page.locator('.composer').boundingBox()
    expect(composer!.y + composer!.height).toBeLessThanOrEqual(size.height)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

    if (size.width < 640) {
      const menu = page.getByRole('button', { name: 'Menu', exact: true })
      await menu.click()
      await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Chat' })).toBeVisible()
      await menu.click()
      await page.locator('.chat-panel summary').click()
      await expect(page.locator('.chat-history').getByRole('heading', { name: 'Chats' })).toBeVisible()
    } else {
      await expect(page.locator('.chat-history').getByRole('heading', { name: 'Chats' })).toBeVisible()
    }
    mock.settleTurn('as-open', { reply: 'Done.' })
  }
})

test('default_profile_and_unusable_default_preselect', async ({ page }) => {
  const mock = await mockApi(page)
  const profile = { id: 'claude-opus-high', provider: 'claude', model: 'opus', reasoning: 'think-hard', default: true }
  mock.authoring['p-alpha'].route = { ok: true, provider: 'claude', model: 'opus', reason: null, choices: [profile] }
  await page.goto('/chat?new=profile-default')
  await expect(page.getByLabel('Chat model')).toHaveValue('claude-opus-high')
  await page.getByLabel('Message', { exact: true }).fill('Plan with the default profile')
  await page.getByLabel('Send message', { exact: true }).click()
  await expect(page).toHaveURL(/authoring\/as-new-\d+$/)
  expect(mock.requests.filter((r) => r.method === 'POST' && r.url.pathname.endsWith('/messages')).at(-1)?.body).toEqual({
    content: 'Plan with the default profile',
    model: 'claude-opus-high',
  })

  mock.authoring['p-alpha'].route = {
    ok: false,
    provider: null,
    model: null,
    reason: 'Unsupported project default',
    choices: [{ ...profile, default: false }],
  }
  await page.goto('/chat?new=unusable-default')
  await expect(page.getByLabel('Chat model')).toHaveValue('claude-opus-high')
  await expect(page.getByLabel('Message', { exact: true })).toBeEnabled()
  await page.getByLabel('Message', { exact: true }).fill('Use the available profile')
  await page.getByLabel('Send message', { exact: true }).click()
  await expect(page).toHaveURL(/authoring\/as-new-\d+$/)
  expect(mock.requests.filter((r) => r.method === 'POST' && r.url.pathname.endsWith('/messages')).at(-1)?.body).toEqual({
    content: 'Use the available profile',
    model: 'claude-opus-high',
  })
})

test('older_plane_without_choices_offers_only_the_default', async ({ page }) => {
  const mock = await mockApi(page)
  mock.authoring['p-alpha'].route = { ok: true, provider: 'claude', model: 'fable', reason: null }
  await page.goto('/chat?new=older-plane')
  const picker = page.getByLabel('Chat model')
  await expect(picker.locator('option')).toHaveText(['Project default (claude fable)'])
  expect(await picker.locator('option').evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value))).toEqual([''])
  await page.getByLabel('Message', { exact: true }).fill('Use the older plane default')
  await page.getByLabel('Send message', { exact: true }).click()
  await expect(page).toHaveURL(/authoring\/as-new-\d+$/)
  expect(mock.requests.filter((r) => r.method === 'POST' && r.url.pathname.endsWith('/messages')).at(-1)?.body).toEqual({
    content: 'Use the older plane default',
  })

  mock.authoring['p-alpha'].route = { ok: false, provider: null, model: null, reason: 'Unsupported project default' }
  await page.goto('/chat?new=older-plane-refused')
  await expect(page.locator('#chat-model')).toHaveCount(0)
})

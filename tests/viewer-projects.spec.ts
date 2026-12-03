import { expect, type Page, test } from '@playwright/test'

import {
  addEmptySharedWorkspace,
  addPausedSharedWorkspace,
  addSharedWorkspace,
  mockApi,
  SHARED_WS,
  type MockApi,
  WS,
} from './support/mockApi'
import { selectWorkspace } from './support/shell'

async function selectViewer(page: Page, mock: MockApi): Promise<void> {
  if (!mock.workspaces.some((workspace) => workspace.id === SHARED_WS)) addSharedWorkspace(mock)
  await page.goto('/')
  // The workspace switcher lives behind the account menu at every width.
  await selectWorkspace(page, SHARED_WS)
  await expect(page.locator('#workspace-select option:checked')).toContainText('(viewer)')
}

async function navigateInApp(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => {
    history.pushState(null, '', to)
    dispatchEvent(new PopStateEvent('popstate'))
  }, path)
}

async function expectNoProjectManagement(page: Page): Promise<void> {
  for (const name of ['Pause', 'Resume', 'Sweep now', 'Settings', 'Implement', 'Implement issue', 'Delete project', 'Chat', 'New Task']) {
    await expect(page.getByRole('button', { name, exact: true }).or(page.getByRole('link', { name, exact: true }))).toHaveCount(0)
  }
  await expect(page.getByRole('form', { name: 'Implement an issue' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Plan work' })).toHaveCount(0)
}

test('viewer_project_org_action_inventory', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  await selectViewer(page, mock)

  await expect(page.getByRole('heading', { name: 'Needs attention' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Beta' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Getting started' })).toHaveCount(0)
  await expect(page.getByText(/in this workspace/)).toBeVisible()

  const orgFailure = `GET /api/v1/workspaces/${SHARED_WS}/orgs`
  mock.failures[orgFailure] = { status: 500, detail: 'temporary organisation read failure' }
  await navigateInApp(page, '/orgs')
  await expect(page.getByText('temporary organisation read failure')).toBeVisible()
  delete mock.failures[orgFailure]
  await page.getByRole('button', { name: 'Retry Organisations' }).click()
  await expect(page.getByRole('link', { name: /acme ready Workspace owner verified as an organisation owner/ })).toBeVisible()
  await navigateInApp(page, '/orgs/800')
  const acme = page.getByRole('region', { name: 'acme', exact: true })
  await expect(acme.getByText('The workspace owner is verified as an organisation owner')).toBeVisible()
  await expect(acme.getByRole('link', { name: /^acme \(opens GitHub\)$/ })).toBeVisible()
  await expect(acme.getByRole('link', { name: /^acme\/api \(opens GitHub\)$/ })).toBeVisible()
  for (const name of [/Link another organisation/, /New project/, /Choose an organisation and install/, /^Install /, /^Configure /, /Verify ownership/, /^Unlink$/, /^add acme\//i]) {
    await expect(page.getByRole('link', { name }).or(page.getByRole('button', { name }))).toHaveCount(0)
  }

  expect(mock.requests.filter((request) => request.url.pathname.includes(`/workspaces/${SHARED_WS}/org-candidates`))).toEqual([])

  await navigateInApp(page, '/projects')
  await expect(page.getByRole('link', { name: /^Alpha/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /board #1/ })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'New project' })).toHaveCount(0)

  // A project opens on Jobs. The viewer has no management tabs or actions.
  await navigateInApp(page, '/projects/p-alpha')
  await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'GitHub board (opens GitHub)', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Queue' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Pull requests' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Recent jobs' })).toBeVisible()
  await expectNoProjectManagement(page)
  const sections = page.getByRole('navigation', { name: 'Project sections' })
  await expect(sections.getByRole('link')).toHaveText(['Jobs', 'Pull requests'])
  await expect(sections.getByRole('link', { name: 'Jobs', exact: true })).toHaveAttribute('aria-current', 'page')
  await sections.getByRole('link', { name: 'Pull requests', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Pull requests' })).toBeVisible()
  await expectNoProjectManagement(page)

  await navigateInApp(page, '/projects/p-alpha/about')
  await expect(page).toHaveURL('/projects/p-alpha/jobs')
  await expect(page.getByRole('region', { name: 'Summary' })).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL('/projects/p-alpha/pulls')

  await expect(page.locator('.page-header').getByRole('link', { name: 'GitHub board (opens GitHub)' })).toHaveAttribute('href', 'https://github.com/orgs/acme/projects/1')
  expect(mock.requests.filter((request) => request.url.pathname.includes(`/workspaces/${SHARED_WS}/`) && request.url.pathname.includes('/authoring'))).toEqual([])
  expect(mock.mutations()).toEqual([])
})

test('viewer_direct_management_route_denial', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  await selectViewer(page, mock)

  for (const path of ['/setup?installation_id=123', '/projects/new', '/projects/p-alpha/runners',
    '/projects/p-alpha/members', '/projects/p-alpha/settings', '/projects/p-alpha/advanced',
    '/chat', '/projects/p-alpha/authoring', '/projects/p-alpha/authoring/as-open']) {
    const mark = mock.requests.length
    await navigateInApp(page, path)
    await expect(page).toHaveURL(new RegExp(path.split('?')[0].replaceAll('/', '\\/')))
    await expect(page.getByRole('heading', { name: 'Read-only workspace' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Return to the workspace overview' })).toHaveAttribute('href', '/')
    await expect(page.locator('main form')).toHaveCount(0)
    expect(mock.requests.slice(mark).filter((request) => request.url.pathname.includes('/workspaces/'))).toEqual([])
  }
  expect(mock.mutations()).toEqual([])

  mock.workspaces = [{ id: WS, name: 'Unknown role', is_default: true }]
  const mark = mock.requests.length
  await page.reload()
  await navigateInApp(page, '/projects/new')
  await expect(page.getByRole('heading', { name: 'Workspace access unavailable' })).toBeVisible()
  await expect(page.locator('main form')).toHaveCount(0)
  expect(mock.requests.slice(mark).filter((request) => request.url.pathname.includes('/workspaces/'))).toEqual([])
})

test('empty_shared_and_owner_regression', async ({ browser }) => {
  const viewer = await browser.newPage()
  const shared = await mockApi(viewer)
  addEmptySharedWorkspace(shared)
  await selectViewer(viewer, shared)
  await expect(viewer.getByText('No items to display.')).toBeVisible()
  await expect(viewer.getByRole('heading', { name: 'Getting started' })).toHaveCount(0)
  await navigateInApp(viewer, '/orgs')
  await expect(viewer.getByRole('heading', { name: 'No organisations linked' })).toBeVisible()
  await expect(viewer.getByText('Install all three Autop Apps')).toHaveCount(0)
  expect(shared.mutations()).toEqual([])
  await viewer.close()

  const pausedPage = await browser.newPage()
  const paused = await mockApi(pausedPage)
  const pausedId = addPausedSharedWorkspace(paused)
  await selectViewer(pausedPage, paused)
  await navigateInApp(pausedPage, `/projects/${pausedId}/about`)
  await expect(pausedPage).toHaveURL(`/projects/${pausedId}/jobs`)
  await expect(pausedPage.getByRole('heading', { name: 'Waiting for App access to acme/beta-autopilot' })).toBeVisible()
  await expect(pausedPage.getByRole('button', { name: 'Refresh' })).toBeVisible()
  await expect(pausedPage.getByRole('link', { name: /Add acme\/beta-autopilot/ })).toHaveCount(0)
  await expectNoProjectManagement(pausedPage)
  const beforeRefresh = paused.requests.length
  await pausedPage.getByRole('button', { name: 'Refresh' }).click()
  await expect.poll(() => paused.requests.length).toBeGreaterThan(beforeRefresh)
  expect(paused.mutations()).toEqual([])
  await pausedPage.close()

  const owner = await browser.newPage()
  await mockApi(owner)
  await owner.goto('/orgs')
  await expect(owner.getByRole('link', { name: 'Link another organisation' })).toBeVisible()
  await expect(owner.getByRole('link', { name: 'New project' })).toHaveCount(0)
  await owner.goto('/orgs/800')
  await expect(owner.getByRole('button', { name: 'Verify ownership' })).toBeVisible()
  await owner.goto('/projects')
  await expect(owner.getByRole('link', { name: 'New project' })).toBeVisible()
  await owner.goto('/projects/p-alpha')
  // Sweep now sits in the project heading; pausing remains a Settings task.
  await expect(owner.locator('.page-header').getByRole('button', { name: 'Sweep now' })).toBeVisible()
  await expect(owner.getByRole('button', { name: 'Pause' })).toHaveCount(0)
  await expect(owner.getByRole('button', { name: 'Implement issue' })).toBeVisible()
  await expect(owner.getByRole('link', { name: 'Settings' })).toBeVisible()
  await expect(owner.getByRole('heading', { name: 'Delete project' })).toHaveCount(0)
  await owner.getByRole('link', { name: 'Settings' }).click()
  await expect(owner.getByRole('heading', { name: 'Summary' })).toBeVisible()
  await expect(owner.getByRole('heading', { name: 'Delete project' })).toHaveCount(0)
  await expect(owner.getByRole('region', { name: 'Dispatch' }).getByRole('button', { name: 'Pause project' })).toBeVisible()
  await owner.getByRole('link', { name: 'Advanced' }).click()
  await expect(owner.getByRole('heading', { name: 'Delete project' })).toBeVisible()
  await owner.getByRole('navigation', { name: 'Project sections' })
    .getByRole('link', { name: 'Jobs', exact: true }).click()
  await expect(owner.getByRole('button', { name: 'Implement issue' })).toBeVisible()
  await owner.close()

  const emptyOwner = await browser.newPage()
  await mockApi(emptyOwner, { empty: true })
  await emptyOwner.goto('/orgs')
  await expect(emptyOwner.getByRole('heading', { name: 'Missing an organisation?' })).toBeVisible()
  await expect(emptyOwner.getByRole('link', { name: 'Choose an organisation and install Autop ATC' })).toBeVisible()
  await emptyOwner.close()
})

test('viewer_project_keyboard_and_screenshots', async ({ browser }, testInfo) => {
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport })
    const mock = await mockApi(page)
    addSharedWorkspace(mock)
    await selectViewer(page, mock)
    await navigateInApp(page, '/projects/p-alpha')

    const heading = page.getByRole('heading', { level: 1, name: 'Alpha' })
    await expect(heading).toBeVisible()
    await expect(page.locator('#workspace-select option:checked')).toContainText('(viewer)')
    await page.keyboard.press('Tab')
    const focused = page.locator(':focus')
    await expect(focused).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const style = await focused.evaluate((element) => {
      const computed = getComputedStyle(element)
      return `${computed.outlineStyle} ${computed.outlineWidth} ${computed.boxShadow}`
    })
    expect(style).not.toBe('none 0px none')
    if (process.env.SCREENSHOTS) {
      await testInfo.attach(`viewer-project-${viewport.width}x${viewport.height}`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: 'image/png',
      })
    }
    await page.close()
  }
})

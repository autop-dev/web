import { expect, type Page, test } from '@playwright/test'

import {
  addLoginEscalation,
  addMemberWorkspace,
  addSharedWorkspace,
  mockApi,
  SHARED_WS,
  type MockApi,
} from './support/mockApi'
import { closeAccountMenu, selectWorkspace, workspacePicker } from './support/shell'

async function navigateInApp(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => {
    history.pushState(null, '', to)
    dispatchEvent(new PopStateEvent('popstate'))
  }, path)
}

async function selectMember(page: Page, mock: MockApi): Promise<void> {
  if (!mock.workspaces.some((workspace) => workspace.id === SHARED_WS)) addMemberWorkspace(mock)
  await page.goto('/')
  await selectWorkspace(page, SHARED_WS)
  await expect(page.locator('#workspace-select option:checked')).toContainText('(member)')
}

function sharedRequests(mock: MockApi) {
  const prefix = `/api/v1/workspaces/${SHARED_WS}`
  return mock.requests.filter((request) => request.url.pathname.startsWith(prefix))
}

async function expectMemberUnavailable(page: Page, path: string): Promise<void> {
  await navigateInApp(page, path)
  await expect(page.getByRole('heading', { name: 'Not available to project members' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Go to Projects' })).toHaveAttribute('href', '/projects')
  await expect(page.locator('main form')).toHaveCount(0)
}

test('member_project_controls_match_owner', async ({ page }) => {
  const mock = await mockApi(page)
  addMemberWorkspace(mock)
  await selectMember(page, mock)

  await navigateInApp(page, '/projects')
  await expect(page.locator('.project-list__link')).toHaveCount(1)
  await expect(page.getByRole('link', { name: /^Alpha/ })).toBeVisible()
  await expect(page.getByRole('link', { name: 'New project' })).toHaveCount(0)

  await navigateInApp(page, '/jobs')
  await expect(page.locator('tbody tr:not(.job-group)')).toHaveCount(mock.jobs.length)
  await expect(page.getByRole('link', { name: 'implement' }).first()).toBeVisible()

  await navigateInApp(page, '/')
  await expect(page.getByRole('link', { name: 'Alpha' }).first()).toBeVisible()
  await expect(page.getByText(/ci-fix-attempt-cap/)).toBeVisible()

  await navigateInApp(page, '/projects/p-alpha')
  const sections = page.getByRole('navigation', { name: 'Project sections' })
  await expect(sections.getByRole('link')).toHaveText([
    'Jobs',
    'Pull requests',
    'Chats',
    'Runners',
    'Settings',
    'Advanced',
  ])
  await expect(sections.getByRole('link', { name: 'Jobs', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible()
  await expect(page.locator('.page-header').getByRole('button', { name: 'Sweep now' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Implement issue' })).toBeDisabled()

  await sections.getByRole('link', { name: 'Chats' }).click()
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Set up' })).toBeVisible()
  await page.getByRole('link', { name: 'Let runners report disk pressure' }).click()
  await expect(page.getByLabel('Message', { exact: true })).toBeVisible()
  await expect(page.locator('summary[aria-label="Conversation actions"]')).toBeVisible()

  await navigateInApp(page, '/projects/p-alpha/about')
  await expect(page).toHaveURL('/projects/p-alpha/settings')
  await expect(page.getByRole('heading', { name: 'Summary' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'General' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Dispatch' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Members' })).toHaveCount(0)
  const memberReads = sharedRequests(mock).filter((request) => request.url.pathname.endsWith('/projects/p-alpha/members')).length
  await navigateInApp(page, '/projects/p-alpha/members')
  await expect(page.getByRole('heading', { name: 'Not available to project members' })).toBeVisible()
  expect(sharedRequests(mock).filter((request) => request.url.pathname.endsWith('/projects/p-alpha/members'))).toHaveLength(memberReads)
  await navigateInApp(page, '/projects/p-alpha/advanced')
  await expect(page.getByRole('heading', { name: 'Advanced configuration' })).toBeVisible()

  await navigateInApp(page, '/jobs/j-live')
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible()
  await navigateInApp(page, '/jobs/j-review')
  await expect(page.getByRole('button', { name: 'Re-run', exact: true })).toBeVisible()
})

test('member_workspace_routes_unavailable_and_no_workspace_requests', async ({ page }) => {
  const mock = await mockApi(page)
  addMemberWorkspace(mock)
  await selectMember(page, mock)

  const nav = page.getByRole('navigation', { name: 'Main' })
  for (const name of ['Chat', 'Runners', 'Organisations']) {
    await expect(nav.getByRole('link', { name, exact: true })).toHaveCount(0)
  }
  await expect(page.getByRole('link', { name: 'New Task' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Open escalations' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Paused projects' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Offline runners' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Getting started' })).toHaveCount(0)

  await navigateInApp(page, '/projects')
  await expect(page.getByRole('link', { name: /^Alpha/ })).toBeVisible()
  await navigateInApp(page, '/projects/p-alpha/runners')
  await expect(page.getByRole('heading', { name: 'Runners' })).toBeVisible()
  await expect.poll(() => sharedRequests(mock).map((request) => request.url.pathname)).toContain(
    `/api/v1/workspaces/${SHARED_WS}/projects/p-alpha/runners`,
  )

  for (const path of [
    '/runners',
    '/runners/new',
    '/runners/r-mini',
    '/orgs',
    '/orgs/800',
    '/projects/new',
    '/chat',
  ]) {
    const mark = mock.requests.length
    await expectMemberUnavailable(page, path)
    expect(mock.requests.slice(mark).filter((request) => request.url.pathname.includes('/workspaces/'))).toEqual([])
  }

  const requests = sharedRequests(mock).map((request) => request.url.pathname)
  expect(requests.some((path) => /\/orgs\/\d+\/repos$/.test(path))).toBe(false)
  expect(requests.some((path) => /^\/api\/v1\/workspaces\/[^/]+\/(?:orgs$|org-candidates(?:\/|$)|runners(?:\/|$))/.test(path))).toBe(false)
})

test('owner_viewer_unknown_role_regression', async ({ browser }) => {
  const owner = await browser.newPage()
  await mockApi(owner)
  await owner.goto('/')
  await expect(owner.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Chat' })).toBeVisible()
  await expect(owner.getByRole('link', { name: 'New Task' })).toBeVisible()
  await owner.goto('/runners')
  await expect(owner.getByRole('link', { name: 'New runner' })).toBeVisible()
  await owner.close()

  const viewer = await browser.newPage()
  const viewerMock = await mockApi(viewer)
  addSharedWorkspace(viewerMock)
  addLoginEscalation(viewerMock)
  await viewer.goto('/')
  await selectWorkspace(viewer, SHARED_WS)
  const viewerNav = viewer.getByRole('navigation', { name: 'Main' })
  await expect(viewerNav.getByRole('link', { name: 'Runners' })).toBeAttached()
  await expect(viewerNav.getByRole('link', { name: 'Organisations' })).toBeAttached()
  await expect(viewerNav.getByRole('link', { name: 'Chat' })).toHaveCount(0)
  await expect(viewer.getByRole('region', { name: 'Offline runners' })).toBeVisible()
  await expect(viewer.getByRole('link', { name: 'laptop', exact: true })).toHaveAttribute('href', '/runners/r-old')
  await expect(viewer.getByRole('link', { name: 'runner macmini-1 · codex login failed' })).toHaveAttribute('href', '/runners')
  await expect.poll(() => sharedRequests(viewerMock).map((request) => request.url.pathname)).toEqual(
    expect.arrayContaining([
      `/api/v1/workspaces/${SHARED_WS}/orgs`,
      `/api/v1/workspaces/${SHARED_WS}/runners`,
    ]),
  )
  await navigateInApp(viewer, '/projects/p-alpha/settings')
  await expect(viewer.getByRole('heading', { name: 'Read-only workspace' })).toBeVisible()
  await viewer.close()

  const member = await browser.newPage()
  const memberMock = await mockApi(member)
  addMemberWorkspace(memberMock)
  await selectMember(member, memberMock)
  await expectMemberUnavailable(member, '/projects/new')
  await member.close()

  const unknown = await browser.newPage()
  const unknownMock = await mockApi(unknown)
  addSharedWorkspace(unknownMock, 'maintainer')
  await unknown.goto('/')
  await selectWorkspace(unknown, SHARED_WS)
  const mark = unknownMock.requests.length
  await expect(unknown.getByRole('heading', { name: 'Workspace access unavailable' })).toBeVisible()
  await expect(unknown.getByRole('button', { name: 'Retry' })).toBeVisible()
  await navigateInApp(unknown, '/runners')
  await expect(unknown.getByRole('heading', { name: 'Workspace access unavailable' })).toBeVisible()
  expect(unknownMock.requests.slice(mark).filter((request) => request.url.pathname.includes('/workspaces/'))).toEqual([])
  await unknown.close()
})

test('member_keyboard_and_screenshots', async ({ browser }, testInfo) => {
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport })
    const mock = await mockApi(page)
    addMemberWorkspace(mock)
    await selectMember(page, mock)

    const selector = await workspacePicker(page)
    await expect(selector).toBeVisible()
    await expect(selector.locator('option:checked')).toContainText('(member)')
    await closeAccountMenu(page)

    for (const [name, path] of [['overview', '/'], ['project', '/projects/p-alpha']] as const) {
      await navigateInApp(page, path)
      await expect(page.locator('main h1')).toBeVisible()
      await page.keyboard.press('Tab')
      const focused = page.locator(':focus')
      await expect(focused).toBeVisible()
      const focusStyle = await focused.evaluate((element) => {
        const style = getComputedStyle(element)
        return `${style.outlineStyle} ${style.outlineWidth} ${style.boxShadow}`
      })
      expect(focusStyle).not.toBe('none 0px none')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      if (process.env.SCREENSHOTS) {
        await testInfo.attach(`member-${name}-${viewport.width}x${viewport.height}`, {
          body: await page.screenshot({ fullPage: true }),
          contentType: 'image/png',
        })
      }
    }
    await page.close()
  }
})

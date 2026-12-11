import { expect, type Page, test } from '@playwright/test'

import { CSRF, mockApi, type MockApi } from './support/mockApi'

const LIST = '/api/v1/admin/members'
const approvePath = (id: number) => `${LIST}/pending/${id}/approve`
const levelPath = (id: string) => `${LIST}/${id}/level`
const revokePath = (id: string) => `${LIST}/${id}/revoke`

async function openMembers(page: Page, mock: MockApi) {
  mock.platformAdmin = true
  await page.goto('/admin/members')
  await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible()
}

test('S3.1 members navigation redirect hint and non-admin concealment', async ({ page }) => {
  const mock = await mockApi(page)
  await openMembers(page, mock)
  const nav = page.getByRole('navigation', { name: 'Main' })
  await expect(nav.getByRole('link', { name: 'Members', exact: true })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Waitlist' })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Pending' })).toHaveAttribute('aria-selected', 'true')

  await page.goto('/admin/waitlist')
  await expect(page).toHaveURL('/admin/members')
  await page.goto('/projects/p-alpha/members')
  await expect(page.getByRole('region', { name: 'Members' }).getByRole('link', { name: 'Open Members' }))
    .toHaveAttribute('href', '/admin/members')

  mock.platformAdmin = false
  await page.goto('/')
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Members' })).toHaveCount(0)
  for (const path of ['/admin/members', '/admin/waitlist']) {
    const mark = mock.requests.length
    await page.goto(path)
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
    expect(mock.requests.slice(mark).filter((request) => request.url.pathname.startsWith('/api/v1/admin/'))).toEqual([])
  }
})

test('S3.2 approves pending and handles revoked and missing entries', async ({ page }) => {
  const mock = await mockApi(page)
  await openMembers(page, mock)
  const pending = page.getByRole('tabpanel')
  await expect(pending.getByRole('row').filter({ hasText: 'hubot' })).toContainText('previously approved')
  const octocat = pending.getByRole('row').filter({ hasText: 'octocat' })
  await octocat.getByRole('button', { name: 'Approve' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Keep' }).click()
  expect(mock.requests.filter((request) => request.method === 'POST' && request.url.pathname === approvePath(101))).toHaveLength(0)
  await octocat.getByRole('button', { name: 'Approve' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click()
  await expect(octocat).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('octocat now has Member access')
  const approval = mock.requests.filter((request) => request.method === 'POST' && request.url.pathname === approvePath(101))
  expect(approval).toHaveLength(1)
  expect(approval[0].headers['x-csrf-token']).toBe(CSRF)

  await page.getByRole('button', { name: 'Refresh' }).click()
  await page.getByRole('tab', { name: 'Approved' }).click()
  await expect(page.getByRole('row').filter({ hasText: 'octocat' })).toBeVisible()

  // A different administrator revokes the account after this page approved it.
  mock.approvedMembers = mock.approvedMembers.filter((member) => member.github_user_id !== 101)
  mock.waitlist.push({
    github_user_id: 101,
    login: 'octocat',
    name: 'The Octocat',
    avatar_url: null,
    attempts: 0,
    first_seen_at: new Date().toISOString(),
    last_seen_at: new Date().toISOString(),
    previously_approved: true,
  })
  await page.getByRole('button', { name: 'Refresh' }).click()
  await page.getByRole('tab', { name: 'Pending' }).click()
  await expect(page.getByRole('row').filter({ hasText: 'octocat' })).toContainText('previously approved')

  mock.failures[`POST ${approvePath(202)}`] = { status: 404, detail: 'not found' }
  mock.waitlist = mock.waitlist.filter((entry) => entry.github_user_id !== 202)
  const hubot = page.getByRole('row').filter({ hasText: 'hubot' })
  await hubot.getByRole('button', { name: 'Approve' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click()
  await expect(hubot).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('hubot is no longer waiting')
})

test('S3.3 approved columns and protected rows have no actions', async ({ page }) => {
  const mock = await mockApi(page)
  await openMembers(page, mock)
  await page.getByRole('tab', { name: 'Approved' }).click()
  const table = page.getByRole('table', { name: 'Approved accounts' })
  for (const heading of ['Login', 'Name', 'Level', 'Registered', 'Approved', 'Approver']) {
    await expect(table.getByRole('columnheader', { name: heading })).toBeVisible()
  }
  const alice = table.getByRole('row').filter({ hasText: 'alice' })
  await expect(alice).toContainText('Alice Example')
  await expect(alice).toContainText('Member')
  await expect(alice.getByRole('time')).toHaveCount(2)
  await expect(alice).toContainText('maria')
  await expect(alice.getByRole('button', { name: 'Make admin' })).toBeVisible()
  await expect(alice.getByRole('button', { name: 'Revoke' })).toBeVisible()
  for (const login of ['maria', 'operator']) {
    const row = table.getByRole('rowheader', { name: login, exact: true }).locator('..')
    await expect(row).toContainText('No actions')
    await expect(row.getByRole('button')).toHaveCount(0)
  }
})

test('FR-011 approval after administrator demotion shows not found and keeps the pending row', async ({ page }) => {
  const mock = await mockApi(page)
  await openMembers(page, mock)
  const octocat = page.getByRole('row').filter({ hasText: 'octocat' })
  await octocat.getByRole('button', { name: 'Approve' }).click()
  mock.platformAdmin = false
  const mark = mock.requests.length
  await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click()

  await expect(page.getByRole('alert')).toContainText('Not found')
  await expect(octocat).toBeVisible()
  await expect(page.getByRole('status')).toHaveCount(0)
  expect(mock.waitlist.some((entry) => entry.github_user_id === 101)).toBe(true)
  expect(mock.requests.slice(mark).filter((request) => request.url.pathname.startsWith(LIST))
    .map((request) => `${request.method} ${request.url.pathname}`)).toEqual([
      `POST ${approvePath(101)}`, `GET ${LIST}`,
    ])
})

test('FR-013 stale refresh preserves confirmed level changes and later refresh stays authoritative', async ({ page }) => {
  const mock = await mockApi(page)
  await openMembers(page, mock)
  await page.getByRole('tab', { name: 'Approved' }).click()
  const alice = page.getByRole('row').filter({ hasText: 'alice' })

  for (const next of ['admin', 'member']) {
    const snapshot = JSON.stringify({ pending: mock.waitlist, approved: mock.approvedMembers })
    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })
    await page.route(`**${LIST}`, async (route) => {
      await held
      await route.fulfill({
        status: 200,
        headers: {
          'content-type': 'application/json',
          'access-control-allow-origin': new URL(page.url()).origin,
          'access-control-allow-credentials': 'true',
        },
        body: snapshot,
      })
    }, { times: 1 })
    const refresh = page.waitForRequest((request) => new URL(request.url()).pathname === LIST)
    await page.getByRole('button', { name: 'Refresh', exact: true }).click()
    await refresh
    await alice.getByRole('button', { name: `Make ${next}` }).click()
    await page.getByRole('dialog').getByRole('button', { name: `Make ${next}` }).click()
    const level = next === 'admin' ? 'Admin' : 'Member'
    await expect(page.getByRole('status')).toHaveText(`alice now has ${level} access.`)
    release()
    await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled()
    await expect(alice.getByRole('cell', { name: level, exact: true })).toBeVisible()
    await expect(alice.getByRole('button', { name: next === 'admin' ? 'Make member' : 'Make admin' })).toBeVisible()
  }

  // A later refresh must still reflect a change made by another administrator.
  mock.approvedMembers.find((member) => member.tenant_id === 'tenant-alice')!.access_level = 'admin'
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(alice.getByRole('button', { name: 'Make member' })).toBeVisible()
})

test('S3.4 changes level revokes and preserves a refused row', async ({ page }) => {
  const mock = await mockApi(page)
  await openMembers(page, mock)
  await page.getByRole('tab', { name: 'Approved' }).click()
  const alice = page.getByRole('row').filter({ hasText: 'alice' })

  mock.failures[`PUT ${levelPath('tenant-alice')}`] = { status: 422, detail: 'level change refused' }
  await alice.getByRole('button', { name: 'Make admin' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Make admin' }).click()
  await expect(page.getByRole('alert')).toContainText('level change refused')
  await expect(alice).toContainText('Member')
  delete mock.failures[`PUT ${levelPath('tenant-alice')}`]

  await alice.getByRole('button', { name: 'Make admin' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Make admin' }).click()
  await expect(alice).toContainText('Admin')
  await alice.getByRole('button', { name: 'Make member' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Make member' }).click()
  await expect(alice).toContainText('Member')

  await alice.getByRole('button', { name: 'Revoke' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Revoke' }).click()
  await expect(page.getByRole('tab', { name: 'Pending' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('row').filter({ hasText: 'alice' })).toContainText('previously approved')
  await expect(page.getByRole('status')).toContainText("alice lost access and was removed from other owners' projects")
  expect(mock.requests.some((request) => request.method === 'POST' && request.url.pathname === revokePath('tenant-alice'))).toBe(true)
})

test('S3.5 empty states and mobile keyboard tabs', async ({ page }) => {
  const mock = await mockApi(page)
  mock.waitlist = []
  mock.approvedMembers = []
  await page.setViewportSize({ width: 390, height: 844 })
  await openMembers(page, mock)
  await expect(page.getByText('No one is waiting for access.')).toBeVisible()
  const pending = page.getByRole('tab', { name: 'Pending' })
  const approved = page.getByRole('tab', { name: 'Approved' })
  await pending.focus()
  await expect(pending).toHaveCSS('outline-style', 'solid')
  await page.keyboard.press('Tab')
  await expect(approved).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL('/admin/members?tab=approved')
  await expect(page.getByText('No approved accounts yet.')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
})

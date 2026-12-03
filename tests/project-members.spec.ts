import { expect, type Page, test } from '@playwright/test'

import { CSRF, mockApi, type MockApi, WS } from './support/mockApi'

const membersPath = `/api/v1/workspaces/${WS}/projects/p-alpha/members`

async function openMembers(page: Page) {
  await page.goto('/projects/p-alpha/members')
  await expect(page).toHaveURL('/projects/p-alpha/members')
  await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible()
}

function addSecondMember(mock: MockApi) {
  const candidate = mock.memberCandidates['p-alpha'].find((item) => item.login === 'hubot')!
  candidate.member = true
  mock.members['p-alpha'].push({
    tenant_id: candidate.tenant_id,
    github_user_id: candidate.github_user_id,
    login: candidate.login,
    name: candidate.name,
    avatar_url: candidate.avatar_url,
    granted_at: new Date().toISOString(),
  })
}

test('owner_adds_member_by_exact_username', async ({ page }) => {
  const mock = await mockApi(page)
  await openMembers(page)

  const section = page.getByRole('region', { name: 'Members' })
  await expect(section).toContainText('octocat')
  await expect(section.getByRole('time')).toHaveCount(1)
  const input = section.getByLabel('GitHub username')
  await expect(input).toHaveAccessibleDescription(/exact GitHub username of an account approved for Autop/)
  await expect(section.getByRole('combobox')).toHaveCount(0)
  const add = section.getByRole('button', { name: 'Add', exact: true })
  await expect(add).toBeDisabled()
  const keystrokes = mock.requests.length
  // monalisa was approved by someone else: any owner can still add her.
  await input.fill('  MonaLisa ')
  expect(mock.requests.slice(keystrokes).filter((request) => request.url.pathname === membersPath)).toEqual([])
  await add.evaluate((button) => {
    if (!(button instanceof HTMLButtonElement)) throw new Error('expected button')
    button.click()
    button.click()
  })

  await expect(section).toContainText('monalisa')
  await expect(input).toHaveValue('')
  const posts = mock.requests.filter((request) => request.method === 'POST' && request.url.pathname === membersPath)
  expect(posts).toHaveLength(1)
  expect(posts[0].body).toEqual({ login: 'MonaLisa' })
  expect(posts[0].headers['x-csrf-token']).toBe(CSRF)

  await page.reload()
  await expect(page.getByRole('region', { name: 'Members' })).toContainText('monalisa')
})

test('unavailable_or_invalid_username_keeps_input_and_members', async ({ page }) => {
  const mock = await mockApi(page)
  await openMembers(page)
  const section = page.getByRole('region', { name: 'Members' })
  const input = section.getByLabel('GitHub username')
  const add = section.getByRole('button', { name: 'Add', exact: true })

  for (const invalid of ['   ', '@hubot', 'hu bot', '-hubot', 'https://github.com/hubot']) {
    await input.fill(invalid)
    await expect(add).toBeDisabled()
    await input.press('Enter')
  }
  expect(mock.requests.filter((request) => request.method === 'POST')).toHaveLength(0)

  await input.fill('nobody')
  await input.press('Enter')
  await expect(section.getByRole('alert')).toContainText('No account approved for Autop has the GitHub username nobody.')
  await expect(input).toHaveValue('nobody')
  await expect(section.getByRole('listitem')).toHaveCount(1)
  await expect(section).toContainText('octocat')

  // An existing member stays one row on the idempotent answer.
  await input.fill('octocat')
  await add.click()
  await expect(input).toHaveValue('')
  await expect(section.getByRole('listitem')).toHaveCount(1)
})

test('owner_removes_member_with_confirmation', async ({ page }) => {
  const mock = await mockApi(page)
  addSecondMember(mock)
  await openMembers(page)
  const section = page.getByRole('region', { name: 'Members' })

  await section.getByRole('button', { name: 'Remove hubot' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Keep' }).click()
  expect(mock.requests.filter((request) => request.method === 'DELETE')).toHaveLength(0)

  await section.getByRole('button', { name: 'Remove hubot' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(section.getByRole('button', { name: 'Remove hubot' })).toHaveCount(0)
  expect(mock.requests.filter((request) =>
    request.method === 'DELETE' && request.url.pathname === `${membersPath}/tenant-hubot`,
  )).toHaveLength(1)

  mock.failures[`DELETE ${membersPath}/tenant-octocat`] = { status: 404, detail: 'not found' }
  await section.getByRole('button', { name: 'Remove octocat' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(section.getByRole('alert')).toBeVisible()
  await expect(section).toContainText('octocat')
})

test('empty_members_and_role_visibility', async ({ page }) => {
  const mock = await mockApi(page)
  mock.members['p-alpha'] = []
  mock.memberCandidates['p-alpha'] = []
  await openMembers(page)
  const section = page.getByRole('region', { name: 'Members' })
  await expect(section.getByLabel('GitHub username')).toBeVisible()
  await expect(section.getByRole('link', { name: 'Open Waitlist' })).toHaveCount(0)
  await expect(section).toContainText('No one else is a member')

  mock.platformAdmin = true
  await page.reload()
  await expect(page.getByRole('region', { name: 'Members' }).getByRole('link', { name: 'Open Waitlist' }))
    .toHaveAttribute('href', '/admin/waitlist')

  await page.goto('/projects/p-alpha/settings')
  await expect(page.getByRole('heading', { name: 'Members' })).toHaveCount(0)

  mock.workspaces[0].role = 'member'
  const memberMark = mock.requests.length
  await page.goto('/projects/p-alpha/members')
  await expect(page.getByRole('heading', { name: 'Not available to project members' })).toBeVisible()
  expect(mock.requests.slice(memberMark).filter((request) => request.url.pathname === membersPath)).toEqual([])

  mock.workspaces[0].role = 'viewer'
  const mark = mock.requests.length
  await page.goto('/projects/p-alpha/members')
  await expect(page.getByRole('heading', { name: 'Read-only workspace' })).toBeVisible()
  expect(mock.requests.slice(mark).filter((request) => request.url.pathname === membersPath)).toEqual([])
})

test('members_keyboard_and_screenshots', async ({ page }) => {
  await mockApi(page)
  for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size)
    await openMembers(page)
    const section = page.getByRole('region', { name: 'Members' })
    const input = section.getByLabel('GitHub username')
    await input.fill('hubot')
    await input.focus()
    await expect(input).toBeFocused()
    await expect(input).toHaveCSS('outline-style', 'solid')
    await page.keyboard.press('Tab')
    await expect(section.getByRole('button', { name: 'Add', exact: true })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(section.getByRole('button', { name: 'Remove octocat' })).toBeFocused()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('button', { name: 'Keep' })).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(dialog.getByRole('button', { name: 'Remove', exact: true })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(dialog.getByRole('button', { name: 'Keep' })).toBeFocused()
    await page.keyboard.press('Escape')
    await input.fill('nobody')
    await input.press('Enter')
    await expect(section.getByRole('alert')).toBeVisible()
    await page.screenshot({ path: `test-results/project-members-username-${size.width}.png`, fullPage: true })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${size.width}px overflow`)
      .toBeLessThanOrEqual(0)
  }
})

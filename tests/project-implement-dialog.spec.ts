import { expect, type Page, test } from '@playwright/test'

import {
  addMemberWorkspace,
  addSharedWorkspace,
  addWaitingProject,
  CSRF,
  mockApi,
  SHARED_WS,
  WS,
} from './support/mockApi'
import { selectWorkspace } from './support/shell'

const reposPath = `/api/v1/workspaces/${WS}/orgs/800/repos`
const jobsPath = `/api/v1/workspaces/${WS}/projects/p-alpha/jobs`

async function openDialog(page: Page) {
  const trigger = page.getByRole('button', { name: 'Implement issue' })
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: 'Implement an issue' })
  await expect(dialog).toBeVisible()
  return { trigger, dialog }
}

test('implement_dialog_opens_from_heading_and_submits', async ({ page }) => {
  const mock = await mockApi(page)
  await page.goto('/projects/p-alpha')
  await expect(page.getByRole('heading', { name: 'Implement an issue' })).toHaveCount(0)
  const readsBefore = mock.requests.filter((request) => request.url.pathname === reposPath).length
  const { dialog } = await openDialog(page)

  await expect(dialog).toContainText('Queue an implement job for one issue now, without waiting for the board sweep.')
  const form = dialog.getByRole('form', { name: 'Implement an issue' })
  const repository = form.getByLabel('Repository')
  const issue = form.getByLabel('Issue number')
  const submit = dialog.getByRole('button', { name: 'Implement', exact: true })
  await expect(repository.locator('option')).toHaveText(['acme/api', 'acme/web'])
  await expect(repository).toHaveValue('8001')
  await expect(repository).toBeFocused()
  await expect(issue).toHaveValue('')
  await expect(submit).toBeDisabled()
  expect(mock.requests.filter((request) => request.url.pathname === reposPath)).toHaveLength(readsBefore + 1)

  await issue.fill('abc')
  await expect(issue).toHaveAttribute('aria-invalid', 'true')
  await expect(form.locator('#impl-issue-error')).toBeVisible()
  await expect(submit).toBeDisabled()
  await form.evaluate((element: HTMLFormElement) => element.requestSubmit())
  expect(mock.mutations()).toEqual([])

  await issue.fill('167')
  await submit.click()
  await expect(page).toHaveURL('/jobs/j-new')
  const creates = mock.requests.filter((request) => request.method === 'POST' && request.url.pathname === jobsPath)
  expect(creates).toHaveLength(1)
  expect(creates[0].body).toEqual({ kind: 'implement', repo_id: 8001, issue: 167 })
  expect(creates[0].headers['x-csrf-token']).toBe(CSRF)
})

test('implement_dialog_keyboard_dismiss_and_pending', async ({ page }) => {
  const mock = await mockApi(page)
  await page.goto('/projects/p-alpha')
  let { trigger, dialog } = await openDialog(page)
  const repository = dialog.getByLabel('Repository')
  const issue = dialog.getByLabel('Issue number')
  const cancel = dialog.getByRole('button', { name: 'Cancel' })
  const submit = dialog.getByRole('button', { name: 'Implement', exact: true })
  await issue.fill('167')
  await repository.focus()
  for (const next of [issue, cancel, submit, repository]) {
    await page.keyboard.press('Tab')
    await expect(next).toBeFocused()
  }

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
  ;({ trigger, dialog } = await openDialog(page))
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
  ;({ trigger, dialog } = await openDialog(page))
  await dialog.click({ position: { x: 1, y: 1 } })
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
  expect(mock.mutations()).toEqual([])

  ;({ dialog } = await openDialog(page))
  await dialog.getByLabel('Issue number').fill('167')
  const release = mock.hold(`POST ${jobsPath}`)
  await dialog.getByRole('button', { name: 'Implement', exact: true }).click()
  await expect.poll(() => mock.requests.filter((request) => request.method === 'POST' && request.url.pathname === jobsPath)).toHaveLength(1)
  await expect(dialog).toHaveAttribute('aria-busy', 'true')
  await page.keyboard.press('Escape')
  await dialog.click({ position: { x: 1, y: 1 } })
  await dialog.getByRole('form', { name: 'Implement an issue' }).evaluate((form: HTMLFormElement) => form.requestSubmit())
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Implement', exact: true })).toBeDisabled()
  expect(mock.requests.filter((request) => request.method === 'POST' && request.url.pathname === jobsPath)).toHaveLength(1)
  release()
  await expect(page).toHaveURL('/jobs/j-new')
})

test('implement_dialog_repository_error_and_retry', async ({ page }) => {
  const mock = await mockApi(page, {
    failures: { [`GET ${reposPath}`]: { status: 503, detail: 'repository source unavailable' } },
  })
  await page.goto('/projects/p-alpha')
  await expect.poll(() => mock.requests.filter((request) => request.url.pathname === reposPath).length).toBeGreaterThan(0)
  const readsBefore = mock.requests.filter((request) => request.url.pathname === reposPath).length
  const { dialog } = await openDialog(page)
  await expect(dialog.getByRole('alert')).toContainText('Repositories could not be loaded.')
  await expect(dialog.getByRole('alert')).toContainText('Autop is temporarily unavailable')
  const repository = dialog.getByLabel('Repository')
  await expect(repository).toBeDisabled()
  await expect(dialog.getByRole('status')).toHaveText('No repositories are available.')
  await expect(dialog.getByRole('button', { name: 'Implement', exact: true })).toBeDisabled()
  expect(mock.requests.filter((request) => request.url.pathname === reposPath)).toHaveLength(readsBefore + 1)

  delete mock.failures[`GET ${reposPath}`]
  await dialog.getByRole('button', { name: 'Retry repositories' }).click()
  await expect(repository).toHaveValue('8001')
  await expect(repository.locator('option')).toHaveText(['acme/api', 'acme/web'])
  expect(mock.requests.filter((request) => request.url.pathname === reposPath)).toHaveLength(readsBefore + 2)
  await dialog.getByLabel('Issue number').fill('167')
  await expect(dialog.getByRole('button', { name: 'Implement', exact: true })).toBeEnabled()
})

test('implement_button_by_role_and_status', async ({ browser }) => {
  const memberPage = await browser.newPage()
  const member = await mockApi(memberPage)
  addMemberWorkspace(member)
  await memberPage.goto('/')
  await selectWorkspace(memberPage, SHARED_WS)
  await memberPage.goto('/projects/p-alpha')
  await expect(memberPage.getByRole('button', { name: 'Resume' })).toBeVisible()
  await expect(memberPage.getByRole('button', { name: 'Implement issue' })).toBeDisabled()
  await memberPage.close()

  const ownerPage = await browser.newPage()
  const owner = await mockApi(ownerPage)
  addWaitingProject(owner)
  await ownerPage.goto('/projects/p-waiting')
  await expect(ownerPage.getByRole('button', { name: 'Implement issue' })).toBeDisabled()
  await expect(ownerPage.getByRole('button', { name: 'Resume' })).toHaveCount(0)
  await ownerPage.close()

  const viewerPage = await browser.newPage()
  const viewer = await mockApi(viewerPage)
  addSharedWorkspace(viewer)
  await viewerPage.goto('/')
  await selectWorkspace(viewerPage, SHARED_WS)
  await viewerPage.goto('/projects/p-alpha')
  await expect(viewerPage.locator('.page-header').getByRole('button')).toHaveCount(0)
  await expect(viewerPage.getByRole('form', { name: 'Implement an issue' })).toHaveCount(0)
  await viewerPage.close()
})

test('implement_dialog_no_overflow', async ({ browser }) => {
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport })
    await mockApi(page)
    await page.goto('/projects/p-alpha')
    const { dialog } = await openDialog(page)
    await expect(dialog.getByLabel('Repository')).toBeVisible()
    await expect(dialog.getByLabel('Issue number')).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Implement', exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
    await page.close()
  }
})

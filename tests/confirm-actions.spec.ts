import { expect, test } from '@playwright/test'

import { mockApi, WS } from './support/mockApi'

const cancelPath = `/api/v1/workspaces/${WS}/jobs/j-live/cancel`
const cancelKey = `POST ${cancelPath}`
const projectPath = `/api/v1/workspaces/${WS}/projects/p-alpha`
const projectKey = `PATCH ${projectPath}`

test('ux052_us5_s1 pending confirmation is visible and single-flight', async ({ page }) => {
  const mock = await mockApi(page)
  const release = mock.hold(cancelKey)
  await page.goto('/jobs/j-live')

  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  const confirmation = page.getByRole('dialog', { name: 'Cancel confirmation' })
  const confirm = confirmation.locator('button[aria-live="polite"]')
  const keep = confirmation.getByRole('button', { name: 'Keep' })
  await expect(page.getByText('Request cancellation of implement for acme/api#42.')).toBeVisible()

  await confirm.evaluate((button) => {
    if (!(button instanceof HTMLButtonElement)) throw new Error('expected a button')
    button.click()
    button.click()
  })

  await expect(confirm).toBeDisabled()
  await expect(confirm).toHaveText('Requesting cancellation…')
  await expect(confirm).toHaveAttribute('aria-busy', 'true')
  await expect(keep).toBeDisabled()
  await expect.poll(
    () => mock.requests.filter((request) => request.method === 'POST' && request.url.pathname === cancelPath).length,
  ).toBe(1)

  release()
  await expect(page.getByText('cancellation requested')).toBeVisible()
})

test('ux052_us5_s3 delayed cancellation focuses the resulting status through reload', async ({ page }) => {
  const mock = await mockApi(page)
  const releaseCancel = mock.hold(cancelKey)
  await page.goto('/jobs/j-live')
  const invoker = page.getByRole('button', { name: 'Cancel', exact: true })
  await invoker.click()
  const releaseReload = mock.hold(`GET /api/v1/workspaces/${WS}/jobs/j-live`)
  await page.getByRole('button', { name: 'Cancel job', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Requesting cancellation…' })).toBeDisabled()

  releaseCancel()
  const status = page.getByRole('region', { name: 'Outcome', exact: true }).locator('.headline__state')
  await expect(status).toBeFocused()
  releaseReload()
  await expect(status).toContainText('cancellation requested')
  await expect(invoker).toHaveCount(0)
  await expect(status).toBeFocused()
})

test('ux052_us5_s2 pending confirmation resists escape dismissal and reentry', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  const mock = await mockApi(page)
  const rerunPath = `/api/v1/workspaces/${WS}/jobs/j-review/rerun`
  const release = mock.hold(`POST ${rerunPath}`)
  await page.goto('/jobs/j-review')

  const invoker = page.getByRole('button', { name: 'Re-run', exact: true })
  const originalInvoker = await invoker.elementHandle()
  await invoker.focus()
  await page.keyboard.press('Enter')
  const confirmation = page.getByRole('dialog', { name: 'Re-run confirmation' })
  const confirm = confirmation.locator('button[aria-live="polite"]')
  await expect(confirmation.getByRole('button', { name: 'Keep' })).toBeFocused()
  await confirm.click()
  await expect(confirm).toHaveText('Starting new run…')

  await page.keyboard.press('Escape')
  await confirmation.getByRole('button', { name: 'Keep' }).dispatchEvent('click')
  await confirm.dispatchEvent('click')
  await originalInvoker?.evaluate((button) => {
    if (!(button instanceof HTMLButtonElement)) throw new Error('expected a button')
    button.click()
  })

  await expect(confirm).toHaveText('Starting new run…')
  await expect(confirmation.getByRole('button', { name: 'Keep' })).toBeDisabled()
  await expect.poll(
    () => mock.requests.filter((request) => request.method === 'POST' && request.url.pathname === rerunPath).length,
  ).toBe(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)

  release()
  await expect(page).toHaveURL(/\/jobs\/j-rerun$/)
})

test('ux052_us5_s3 settled confirmation restores focus, preserves safe errors and roles', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 450 })
  const mock = await mockApi(page)
  await page.goto('/jobs/j-live')

  const invoker = page.getByRole('button', { name: 'Cancel', exact: true })
  await invoker.click()
  await page.getByRole('button', { name: 'Keep' }).click()
  await expect(invoker).toBeFocused()

  const refusal = '<img src=x onerror="window.__pwned=1"> cancellation refused by lease fence'
  mock.failures[cancelKey] = { status: 409, detail: refusal }
  await invoker.click()
  await page.getByRole('button', { name: 'Cancel job' }).click()
  await expect(page.getByRole('alert')).toContainText(refusal)
  await expect(page.locator('main img')).toHaveCount(0)
  await expect(invoker).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)

  // Pausing lives in the Settings page's Dispatch panel.
  await page.goto('/projects/p-alpha/settings')
  const dispatch = page.locator('section[aria-labelledby="dispatch"]')
  await dispatch.getByRole('button', { name: 'Pause project' }).click()
  await page.getByRole('dialog', { name: 'Pause project confirmation' }).getByRole('button', { name: 'Pause project' }).click()
  await expect(dispatch.getByRole('status').filter({ hasText: 'Project paused' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pause project' })).toHaveCount(0)
  await expect(dispatch.getByRole('button', { name: 'Resume project' })).toBeFocused()

  mock.workspaces[0].role = 'viewer'
  await page.reload()
  await expect(page.getByRole('button', { name: 'Resume project' })).toHaveCount(0)
  await page.goto('/projects/p-alpha')
  await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toHaveCount(0)

  await page.goto('/jobs/j-live')
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0)

  await page.goto('/jobs/j-review')
  await expect(page.getByRole('button', { name: 'Re-run', exact: true })).toHaveCount(0)

  mock.workspaces[0].role = 'owner'
  await page.goto('/runners/r-mini')
  const reenroll = page.getByRole('button', { name: 'Re-enroll', exact: true })
  await reenroll.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Keep' })).toBeFocused()
  await page.getByRole('button', { name: 'Issue a new token' }).click()
  await expect(page.getByTestId('enrollment')).toBeVisible()
  await expect(reenroll).toBeFocused()
})

test('ux052_us17_s1 native confirmation contains focus and restores its invoker', async ({ page }) => {
  await mockApi(page)
  await page.goto('/jobs/j-live')

  const invoker = page.getByRole('button', { name: 'Cancel', exact: true })
  await invoker.focus()
  await page.keyboard.press('Enter')
  const confirmation = page.getByRole('dialog', { name: 'Cancel confirmation' })
  const keep = confirmation.getByRole('button', { name: 'Keep' })
  const destructive = confirmation.getByRole('button', { name: 'Cancel job' })

  await expect(confirmation).toHaveAccessibleDescription('Request cancellation of implement for acme/api#42.')
  await expect(keep).toBeFocused()
  await expect(destructive).not.toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(destructive).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(keep).toBeFocused()
  await page.keyboard.press('Escape')

  await expect(confirmation).toBeHidden()
  await expect(invoker).toBeFocused()

  await invoker.click()
  await expect(confirmation).toBeVisible()
  await confirmation.evaluate((dialog) => {
    if (!(dialog instanceof HTMLDialogElement)) throw new Error('expected a dialog')
    dialog.click()
  })
  await expect(confirmation).toBeHidden()
  await expect(invoker).toBeFocused()

  await page.goto('/projects/p-alpha/settings')
  const pauseInvoker = page.locator('section[aria-labelledby="dispatch"]').getByRole('button', { name: 'Pause project' })
  await pauseInvoker.click()
  await page.getByRole('dialog', { name: 'Pause project confirmation' }).getByRole('button', { name: 'Keep' }).click()
  await expect(pauseInvoker).toBeFocused()
})

test('ux052_us17_s2 pending native confirmation locks dismissal and restores settled focus', async ({ page }) => {
  const mock = await mockApi(page)
  const release = mock.hold(cancelKey)
  await page.goto('/jobs/j-live')

  const invoker = page.getByRole('button', { name: 'Cancel', exact: true })
  await invoker.click()
  const confirmation = page.getByRole('dialog', { name: 'Cancel confirmation' })
  const confirm = confirmation.locator('button[aria-live="polite"]')
  const keep = confirmation.getByRole('button', { name: 'Keep' })
  await confirm.evaluate((button) => {
    if (!(button instanceof HTMLButtonElement)) throw new Error('expected a button')
    button.click()
    button.click()
  })
  await expect(confirm).toHaveText('Requesting cancellation…')

  await page.keyboard.press('Escape')
  await confirmation.evaluate((dialog) => {
    if (!(dialog instanceof HTMLDialogElement)) throw new Error('expected a dialog')
    dialog.click()
  })
  await confirmation.evaluate((dialog) => {
    if (!(dialog instanceof HTMLDialogElement)) throw new Error('expected a dialog')
    dialog.close()
  })
  await keep.dispatchEvent('click')
  await confirm.dispatchEvent('click')

  await expect(confirmation).toBeVisible()
  await expect(keep).toBeDisabled()
  await expect.poll(
    () => mock.requests.filter((request) => request.method === 'POST' && request.url.pathname === cancelPath).length,
  ).toBe(1)

  mock.failures[cancelKey] = { status: 409, detail: 'Cancellation refused by the current lease.' }
  release()
  await expect(page.getByRole('alert')).toContainText('Cancellation refused by the current lease.')
  await expect(invoker).toBeFocused()

  await page.goto('/projects/p-alpha/settings')
  mock.failures[projectKey] = { status: 409, detail: 'Project pause refused by the current lease.' }
  const dispatch = page.locator('section[aria-labelledby="dispatch"]')
  const pauseInvoker = dispatch.getByRole('button', { name: 'Pause project' })
  const pauseConfirm = page.getByRole('dialog', { name: 'Pause project confirmation' }).getByRole('button', { name: 'Pause project' })
  await pauseInvoker.click()
  await pauseConfirm.click()
  await expect(page.getByRole('alert')).toContainText('Project pause refused by the current lease.')
  await expect(pauseInvoker).toBeFocused()

  delete mock.failures[projectKey]
  await pauseInvoker.click()
  await pauseConfirm.click()
  await expect(dispatch.getByRole('status').filter({ hasText: 'Project paused' })).toBeVisible()
  await expect(dispatch.getByRole('button', { name: 'Resume project' })).toBeFocused()
})

test('ux052_us17_s3 unsupported native dialog retains the pending-safe inline fallback', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true,
      value: undefined,
    })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  const mock = await mockApi(page)
  const release = mock.hold(cancelKey)
  const response = await page.goto('/jobs/j-live')

  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  const fallback = page.getByRole('group', { name: 'Cancel confirmation' })
  const keep = fallback.getByRole('button', { name: 'Keep' })
  const confirm = fallback.locator('button[aria-live="polite"]')
  await expect(fallback).toHaveAttribute('data-native-dialog-fallback', '')
  await expect(fallback).toHaveAccessibleDescription('Request cancellation of implement for acme/api#42.')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(keep).toBeFocused()

  await confirm.evaluate((button) => {
    if (!(button instanceof HTMLButtonElement)) throw new Error('expected a button')
    button.click()
    button.click()
  })
  await page.keyboard.press('Escape')
  await keep.dispatchEvent('click')
  await confirm.dispatchEvent('click')
  await expect(fallback).toBeVisible()
  await expect(keep).toBeDisabled()
  await expect.poll(
    () => mock.requests.filter((request) => request.method === 'POST' && request.url.pathname === cancelPath).length,
  ).toBe(1)

  expect(response?.headers()['content-security-policy']).not.toContain("'unsafe-inline'")
  await expect(page.locator('style, [style], .ant-modal, .ant-wave')).toHaveCount(0)
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)

  release()
  await expect(page.getByText('cancellation requested')).toBeVisible()

  // A 1280×900 window at 200% zoom lays out a 640×450 CSS-pixel viewport.
  await page.setViewportSize({ width: 640, height: 450 })
  await page.goto('/jobs/j-review')
  await page.getByRole('button', { name: 'Re-run', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Re-run confirmation' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
})

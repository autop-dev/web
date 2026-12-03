import { expect, test, type Page } from '@playwright/test'

import { ENROLL_TOKEN, mockApi } from './support/mockApi'

const STANDARD_INSTALL = 'curl -fsSL https://autop.dev/install.sh | sh'
const MOBILE_INSTALL = `${STANDARD_INSTALL} -s -- --profile mobile --execution direct-host`
const MOBILE_SETUP = 'autop runner setup --url http://127.0.0.1:8000 --profile mobile --execution direct-host'

async function createEnrollment(page: Page) {
  await page.goto('/runners/new')
  await page.getByLabel('Name').fill('mobile-builder')
  await page.getByRole('button', { name: 'Create runner' }).click()
  return page.getByTestId('enrollment')
}

test('standard is selected and the panel is unchanged', async ({ page }) => {
  await mockApi(page)
  const panel = await createEnrollment(page)

  const machine = panel.getByRole('group', { name: 'Machine' })
  await expect(machine.getByRole('radio', { name: 'Standard' })).toBeChecked()
  await expect(machine.getByRole('radio', { name: 'Mobile (macOS)' })).not.toBeChecked()
  await expect(panel.locator('pre.code').first()).toHaveText(STANDARD_INSTALL)
  await expect(panel.getByText('Manual install')).toBeVisible()
  await expect(panel.locator('ol.steps > li')).toHaveCount(4)
  await expect(panel).toContainText('Install the Autop runner (package autop-runner, command autop)')
  await expect(panel).toContainText('Describe the runner in ~/.autop/runner.json (no secrets in it)')
  await expect(panel).toContainText('Enroll, and paste the token at the hidden prompt')
  await expect(panel.locator('ol.steps pre.code').last()).toHaveText('autop runner enroll --url http://127.0.0.1:8000')
  await expect(panel).toContainText('Start it: autop runner run')
})

test('mobile shows the mobile command and replaces the manual steps', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await mockApi(page)
  const panel = await createEnrollment(page)
  await panel.getByRole('radio', { name: 'Mobile (macOS)' }).check()

  await expect(panel.locator('pre.code')).toHaveText([MOBILE_INSTALL, MOBILE_SETUP])
  await expect(panel.getByText('Manual install')).toHaveCount(0)
  await expect(panel).not.toContainText('Describe the runner in ~/.autop/runner.json')
  await panel.getByRole('button', { name: 'Copy command' }).first().click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(MOBILE_INSTALL)
  await panel.getByText('Already have autop on this Mac?').click()
  await panel.getByRole('button', { name: 'Copy command' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(MOBILE_SETUP)
})

test('mobile lists the person-only steps, the follow-up and the two statements', async ({ page }) => {
  await mockApi(page)
  const panel = await createEnrollment(page)
  await panel.getByRole('radio', { name: 'Mobile (macOS)' }).check()

  for (const text of [
    'Install Xcode from the App Store and open it once.',
    'sudo xcodebuild -license accept',
    'xcodebuild -runFirstLaunch',
    'Install an iOS simulator runtime (Xcode → Settings → Components).',
    'Install Homebrew.',
    'Keep this user logged in (automatic login), so simulators can start.',
    'autop runner doctor shows what is ready.',
    "Add the repository under runner_requires in the project's advanced configuration last.",
    'Jobs run directly on this Mac, without the container sandbox.',
    "Builds are unsigned; signing and store uploads stay in your repository's CI.",
  ]) await expect(panel).toContainText(text)
})

test('no command carries the token and the choice sends nothing', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const mock = await mockApi(page)
  const panel = await createEnrollment(page)
  const mutationCount = mock.mutations().length

  expect((await panel.locator('pre').allTextContents()).join('\n')).not.toContain(ENROLL_TOKEN)
  await panel.getByRole('button', { name: 'Copy command' }).first().click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).not.toContain(ENROLL_TOKEN)
  await panel.getByText('Manual install').click()
  await panel.getByRole('button', { name: 'Copy config' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).not.toContain(ENROLL_TOKEN)
  await panel.locator('details').getByRole('button', { name: 'Copy command' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).not.toContain(ENROLL_TOKEN)

  await panel.getByRole('radio', { name: 'Mobile (macOS)' }).check()
  expect((await panel.locator('pre').allTextContents()).join('\n')).not.toContain(ENROLL_TOKEN)
  await panel.getByRole('button', { name: 'Copy command' }).first().click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(MOBILE_INSTALL)
  await panel.getByText('Already have autop on this Mac?').click()
  await panel.getByRole('button', { name: 'Copy command' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(MOBILE_SETUP)

  await panel.getByRole('radio', { name: 'Standard' }).check()
  expect(mock.mutations()).toHaveLength(mutationCount)
  expect(page.url()).not.toContain(ENROLL_TOKEN)
  expect(await page.evaluate(() => ({ ...localStorage, ...sessionStorage }))).toEqual({})
})

test('mobile wraps at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockApi(page)
  const panel = await createEnrollment(page)
  await panel.getByRole('radio', { name: 'Mobile (macOS)' }).check()

  await expect(panel.locator('pre.code').first()).toHaveText(MOBILE_INSTALL)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
})

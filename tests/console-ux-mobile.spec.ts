import { readFileSync } from 'node:fs'

import { expect, type Page, test } from '@playwright/test'

import { CONSOLE_ORIGIN } from './support/consolePort'
import { addSharedWorkspace, mockApi, SHARED_WS, type MockApi, WS } from './support/mockApi'
import { accountToggle, workspacePicker } from './support/shell'

const ACTIVE_JOBS = '/jobs?project=p-alpha&state=active&kind=implement'
const JOBS = `/api/v1/workspaces/${WS}/jobs`
const PROJECTS = `/api/v1/workspaces/${WS}/projects`
const evidenceDocument = readFileSync(
  new URL('../docs/ux-audit/052-console-ux-implementation/mobile-filters.md', import.meta.url),
  'utf8',
)

test('drawer_links_keyboard_and_workspace_switch', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  await page.goto('/jobs')

  const menu = page.getByRole('button', { name: 'Menu', exact: true })
  await menu.click()
  const drawer = page.getByRole('navigation', { name: 'Main' })
  const firstLink = drawer.getByRole('link').first()
  await expect(firstLink).toHaveText('Chat')
  await expect(drawer.locator('select, a, button').first()).toBeFocused()
  await expect(firstLink).toBeFocused()
  const picker = drawer.getByLabel('Workspace', { exact: true })
  await expect(picker).toBeHidden()
  await workspacePicker(page)
  await expect(page.locator('.account-menu__panel #workspace-select')).toHaveCount(1)
  await page.keyboard.press('Tab')
  await expect(drawer.getByRole('button', { name: 'Sign out' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(firstLink).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(drawer.getByRole('button', { name: 'Sign out' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(accountToggle(page)).toBeFocused()
  await expect(picker).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await expect(drawer).toBeHidden()

  await workspacePicker(page)
  await expect(picker).toBeFocused()
  await picker.selectOption(SHARED_WS)
  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator('.workspace-announcement')).toHaveText(
    'Workspace changed to Acme shared. Overview is now open.',
  )
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeFocused()
  await expect(drawer).toBeHidden()
})

type DensityEvidence = {
  mode: string
  viewport: { width: number; height: number }
  deviceScaleFactor: number
  fixture: string
  firstResultY: number
  threshold: number
  thresholdMet: boolean
}

async function measureExpandedFixture(
  page: Page,
  mock: MockApi,
  mode: string,
  viewport: { width: number; height: number },
  deviceScaleFactor: number,
): Promise<DensityEvidence> {
  await page.goto(`${CONSOLE_ORIGIN}${ACTIVE_JOBS}`)
  const disclosure = page.locator('.jobs-filters-disclosure')
  const summary = disclosure.locator('summary')
  await summary.focus()
  await page.keyboard.press('Enter')
  await expect(disclosure).toHaveJSProperty('open', true)
  await summary.evaluate((element) => { (element as HTMLElement).hidden = true })
  await expect(summary).toBeHidden()

  const firstResult = page.locator('.table--jobs tbody tr:not(.job-group) th a').first()
  await expect(firstResult).toBeAttached()
  const firstResultY = Math.round((await firstResult.boundingBox())!.y)
  const result = {
    mode,
    viewport,
    deviceScaleFactor,
    fixture: ACTIVE_JOBS,
    firstResultY,
    threshold: viewport.height,
    thresholdMet: firstResultY > viewport.height,
  }

  await test.info().attach(`${mode}-expanded-loaded`, {
    body: await page.screenshot({ fullPage: true }),
    contentType: 'image/png',
  })

  mock.failures[`GET ${PROJECTS}`] = { status: 503, detail: 'fictional project source unavailable' }
  mock.failures[`GET ${JOBS}`] = { status: 503, detail: 'fictional jobs source unavailable' }
  await page.reload()
  await expect(page.getByText('Projects could not load; project choices are unavailable.')).toBeVisible()
  await expect(page.getByText('Jobs could not load, so they are missing below.')).toBeVisible()
  await test.info().attach(`${mode}-source-errors`, {
    body: await page.screenshot({ fullPage: true }),
    contentType: 'image/png',
  })

  return result
}

test('ux052_us13_s1 records the reproduced mobile Jobs density threshold', async ({ browser }) => {
  const results: DensityEvidence[] = []
  for (const mode of [
    { name: 'phone-390x844', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
    { name: 'desktop-200-percent-zoom', viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 },
  ]) {
    await test.step(mode.name, async () => {
      const context = await browser.newContext({
        viewport: mode.viewport,
        deviceScaleFactor: mode.deviceScaleFactor,
      })
      const page = await context.newPage()
      const mock = await mockApi(page)
      const result = await measureExpandedFixture(page, mock, mode.name, mode.viewport, mode.deviceScaleFactor)
      results.push(result)
      console.log(`[ux052_us13_s1] ${JSON.stringify(result)}`)
      await context.close()
    })
  }

  expect(results).toHaveLength(2)
  expect(results.map((result) => result.thresholdMet)).toEqual([false, true])
})

test('ux052_us13_s2 keeps active state outside the keyboard-operable phone disclosure', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  await mockApi(page)
  await page.goto(ACTIVE_JOBS)

  const disclosure = page.locator('.jobs-filters-disclosure')
  const summary = disclosure.locator('summary')
  const project = page.getByLabel('Project')
  const state = page.getByLabel('State')
  const kind = page.getByLabel('Kind')
  await expect(disclosure).toHaveJSProperty('open', false)
  await expect(project).toBeHidden()
  await expect(page.locator('.jobs-filter-summary')).toContainText('3 active filters:')
  await expect(page.locator('.jobs-filter-summary')).toContainText('Project: Alpha; State: Queued or running; Kind: implement')
  await expect(page.getByRole('button', { name: 'Clear all' })).toBeVisible()

  await summary.focus()
  await expect(summary).toBeFocused()
  expect(await summary.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none')
  await page.keyboard.press('Enter')
  await expect(disclosure).toHaveJSProperty('open', true)
  await expect(project).toBeVisible()
  await expect(project).toHaveValue('p-alpha')
  await expect(state).toHaveValue('active')
  await expect(kind).toHaveValue('implement')

  await project.focus()
  await page.keyboard.press('Tab')
  await expect(state).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(kind).toBeFocused()
  await summary.focus()
  await page.keyboard.press('Enter')
  await expect(disclosure).toHaveJSProperty('open', false)
  await page.keyboard.press('Enter')
  await expect(project).toHaveValue('p-alpha')
  await expect(state).toHaveValue('active')
  await expect(kind).toHaveValue('implement')
  await summary.focus()
  await page.keyboard.press('Enter')

  const firstResult = page.locator('.table--jobs tbody tr:not(.job-group) th a').first()
  await expect(firstResult).toBeAttached()
  expect(Math.round((await firstResult.boundingBox())!.y)).toBeLessThan(844)
  await firstResult.scrollIntoViewIfNeeded()
  await expect(firstResult).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
})

test('ux052_us13_s3 keeps desktop filters expanded and binds the conditional UI to recorded evidence', async ({ page }) => {
  expect(evidenceDocument).toContain('Disposition: confirmed')
  expect(evidenceDocument).toContain('390×844')
  expect(evidenceDocument).toMatch(/first\s+available job link/)

  await page.setViewportSize({ width: 1280, height: 900 })
  await mockApi(page)
  await page.goto(ACTIVE_JOBS)

  const disclosure = page.locator('.jobs-filters-disclosure')
  await expect(disclosure).toHaveJSProperty('open', true)
  await expect(disclosure.locator('summary')).toBeHidden()
  await expect(page.getByLabel('Project')).toBeVisible()
  await expect(page.getByLabel('State')).toBeVisible()
  await expect(page.getByLabel('Kind')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

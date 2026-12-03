import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { expect, type Locator, type Page, test } from '@playwright/test'

import { contentSecurityPolicy } from '../vite.config'
import {
  ADMITTED_ANT_COMPONENTS,
  ANT_CANDIDATE_VERSIONS,
  assertAntComponentAdmitted,
  assertMinimumAntSubsetAdmitted,
  REJECTED_ANT_COMPONENTS,
} from '../src/design/theme'
import { addRunnerStates, API, mockApi } from './support/mockApi'

const root = join(import.meta.dirname, '..')
const candidatePath = '/ant-candidate.html'
const admitted = [...ADMITTED_ANT_COMPONENTS]
const rejected = Object.keys(REJECTED_ANT_COMPONENTS)

function rgb(value: string): [number, number, number] {
  const channels = value.match(/[\d.]+/g)?.slice(0, 3).map(Number)
  if (!channels || channels.length !== 3) throw new Error(`Expected an RGB color, received ${value}`)
  return channels as [number, number, number]
}

function contrast(first: string, second: string): number {
  const luminance = (color: string) => {
    const channels = rgb(color).map((channel) => {
      const normalized = channel / 255
      return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
  }
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a)
  return (values[0] + 0.05) / (values[1] + 0.05)
}

async function colors(locator: Locator): Promise<{
  background: string
  border: string
  color: string
  outline: string
}> {
  return locator.evaluate((element) => {
    const style = getComputedStyle(element)
    let background = style.backgroundColor
    let parent = element.parentElement
    while (/rgba?\(0, 0, 0(?:, 0)?\)/.test(background) && parent) {
      background = getComputedStyle(parent).backgroundColor
      parent = parent.parentElement
    }
    return {
      background,
      border: style.borderTopColor,
      color: style.color,
      outline: style.outlineColor,
    }
  })
}

async function installPolicyAudit(page: Page): Promise<string[]> {
  const messages: string[] = []
  page.on('console', (message) => {
    if (/Content Security Policy|Refused to apply inline style/i.test(message.text())) messages.push(message.text())
  })
  await page.addInitScript(() => {
    const target = window as typeof window & {
      __antCspViolations?: string[]
      __antProhibitedMutations?: string[]
    }
    target.__antCspViolations = []
    target.__antProhibitedMutations = []
    addEventListener('securitypolicyviolation', (event) => target.__antCspViolations!.push(event.violatedDirective))
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes') {
          target.__antProhibitedMutations!.push(`style attribute changed on ${(record.target as Element).tagName}`)
          continue
        }
        for (const added of record.addedNodes) {
          if (!(added instanceof Element)) continue
          if (added.matches('style')) target.__antProhibitedMutations!.push('style element inserted')
          for (const style of added.querySelectorAll('style')) {
            target.__antProhibitedMutations!.push(`style element inserted in ${style.parentElement?.tagName ?? 'unknown'}`)
          }
          if (added.matches('[style]')) target.__antProhibitedMutations!.push(`inline style inserted on ${added.tagName}`)
          for (const styled of added.querySelectorAll('[style]')) {
            target.__antProhibitedMutations!.push(`inline style inserted on ${styled.tagName}`)
          }
        }
      }
    }).observe(document, { attributes: true, attributeFilter: ['style'], childList: true, subtree: true })
  })
  return messages
}

async function browserPolicyViolations(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as typeof window & { __antCspViolations?: string[] }).__antCspViolations ?? [])
}

async function browserProhibitedMutations(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    (window as typeof window & { __antProhibitedMutations?: string[] }).__antProhibitedMutations ?? [],
  )
}

async function expectCleanPolicyAudit(page: Page, consoleViolations: string[]): Promise<void> {
  expect(consoleViolations).toEqual([])
  expect(await browserPolicyViolations(page)).toEqual([])
  expect(await browserProhibitedMutations(page)).toEqual([])
}

async function expectStaticCandidate(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'Ant compatibility candidate' })).toBeVisible()
  await expect(page.locator('[data-admitted]')).toHaveAttribute('data-admitted', admitted.join(','))
  await expect(page.locator('[data-rejected]')).toHaveAttribute('data-rejected', rejected.join(','))
  const runtimeStyles = await page.locator('style').evaluateAll((nodes) => nodes.map((node) => ({
    attributes: Object.fromEntries([...node.attributes].map((attribute) => [attribute.name, attribute.value])),
    text: node.textContent?.slice(0, 160),
  })))
  expect(runtimeStyles).toEqual([])
  expect(await page.locator('[style]').count()).toBe(0)
}

async function exerciseCandidateInteractions(page: Page): Promise<void> {
  await expectStaticCandidate(page)
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()

  const input = page.getByLabel('Candidate name')
  const submit = page.getByRole('button', { name: 'Run candidate action' })
  await submit.focus()
  await page.keyboard.press('Enter')
  await expect(input).toBeFocused()
  await expect(input).toHaveAccessibleDescription('Enter a candidate name')
  await input.fill('compatibility proof')
  await page.keyboard.press('Enter')
  await expect(submit).toBeDisabled()
  await expect(page.getByRole('status')).toHaveText('Candidate action pending')
  await expect(page.getByText('Candidate action complete')).toBeVisible()

  const nativeSelect = page.getByLabel('Native Select alternative')
  await nativeSelect.focus()
  await page.keyboard.press('ArrowDown')
  await expect(nativeSelect).toHaveValue('native')

  const dialogTrigger = page.getByRole('button', { name: 'Open native dialog alternative' })
  await dialogTrigger.focus()
  await page.keyboard.press('Enter')
  const nativeDialog = page.getByRole('dialog', { name: 'Native dialog alternative' })
  const cancelDialog = page.getByRole('button', { name: 'Cancel dialog' })
  const confirmDialog = page.getByRole('button', { name: 'Confirm dialog' })
  await expect(nativeDialog).toBeVisible()
  await expect(nativeDialog).toHaveAccessibleDescription('This confirmation path remains independent of rejected Ant overlays.')
  await expect(cancelDialog).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(confirmDialog).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(cancelDialog).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(nativeDialog).toBeHidden()
  await expect(dialogTrigger).toBeFocused()
  await expectStaticCandidate(page)
}

test('ux052_us1_s1 production candidate renders and responds under unchanged CSP', async ({ page }) => {
  const violations = await installPolicyAudit(page)
  const requestedOrigins = new Set<string>()
  page.on('request', (request) => requestedOrigins.add(new URL(request.url()).origin))

  const response = await page.goto(candidatePath)
  expect(response?.headers()['content-security-policy']).toBe(contentSecurityPolicy(API))
  await expectStaticCandidate(page)
  const assets = await page.locator('link[rel="stylesheet"], script[src]').evaluateAll((nodes) =>
    nodes.map((node) => new URL((node as HTMLLinkElement).href || (node as HTMLScriptElement).src).origin),
  )
  expect(new Set(assets)).toEqual(new Set([new URL(page.url()).origin]))

  await page.getByLabel('Candidate name').fill('static proof')
  await page.getByRole('button', { name: 'Run candidate action' }).click()
  await expect(page.getByRole('status')).toHaveText('Candidate action pending')
  await expect(page.getByText('Candidate action complete')).toBeVisible()
  await expectStaticCandidate(page)
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  await expectCleanPolicyAudit(page, violations)
  expect([...requestedOrigins]).toEqual([new URL(page.url()).origin])
})

test('ux052_us1_s2 keyboard pending focus and accessibility modes retain native alternatives', async ({ page, browser }) => {
  const violations = await installPolicyAudit(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(candidatePath)
  await exerciseCandidateInteractions(page)
  await expectCleanPolicyAudit(page, violations)

  for (const mode of [
    { name: 'phone', width: 390, height: 844, scale: 1, media: {} },
    { name: '200% zoom', width: 640, height: 450, scale: 2, media: {} },
    { name: 'reduced motion', width: 1280, height: 900, scale: 1, media: { reducedMotion: 'reduce' as const } },
    { name: 'forced colors', width: 1280, height: 900, scale: 1, media: { forcedColors: 'active' as const } },
  ]) {
    await test.step(mode.name, async () => {
      const context = await browser.newContext({
        viewport: { width: mode.width, height: mode.height },
        deviceScaleFactor: mode.scale,
      })
      const modePage = await context.newPage()
      const modeViolations = await installPolicyAudit(modePage)
      const requestedOrigins = new Set<string>()
      modePage.on('request', (request) => requestedOrigins.add(new URL(request.url()).origin))
      await modePage.emulateMedia(mode.media)
      const response = await modePage.goto(candidatePath)
      expect(response?.headers()['content-security-policy']).toBe(contentSecurityPolicy(API))
      await exerciseCandidateInteractions(modePage)
      expect(await modePage.evaluate(() => devicePixelRatio)).toBe(mode.scale)
      if (mode.name === 'reduced motion') {
        expect(await modePage.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
      }
      if (mode.name === 'forced colors') {
        expect(await modePage.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)
      }
      expect(await modePage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
      expect(await modePage.evaluate(() => document.getAnimations().length)).toBe(0)
      const modeSubmit = modePage.getByRole('button', { name: 'Run candidate action' })
      await modeSubmit.focus()
      expect(await modeSubmit.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none')
      const box = await modeSubmit.boundingBox()
      expect(box?.height).toBeGreaterThanOrEqual(44)
      await expectCleanPolicyAudit(modePage, modeViolations)
      expect([...requestedOrigins]).toEqual([new URL(modePage.url()).origin])
      await context.close()
    })
  }

  await mockApi(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const menu = page.getByRole('button', { name: 'Menu', exact: true })
  await menu.click()
  const drawerControls = page.getByRole('navigation', { name: 'Main' }).locator('select:visible, a:visible, button:visible')
  await expect(drawerControls.first()).toBeFocused()
  await drawerControls.last().focus()
  await page.keyboard.press('Tab')
  await expect(drawerControls.first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
})

test('ux052_us1_s3 rejected overlays fail closed without policy or migration changes', async ({ page }) => {
  const consoleViolations = await installPolicyAudit(page)
  const firebase = JSON.parse(readFileSync(join(root, 'firebase.json'), 'utf8')) as {
    hosting: { headers: { source: string; headers: { key: string; value: string }[] }[] }
  }
  const headers = firebase.hosting.headers.find((entry) => entry.source === '**')!.headers
  const productionCsp = headers.find((header) => header.key === 'Content-Security-Policy')!.value
  expect(productionCsp).toBe(contentSecurityPolicy('https://api.autop.dev'))
  expect(productionCsp).not.toMatch(/unsafe-inline|unsafe-eval/)

  for (const component of ['Select', 'Modal', 'Drawer']) {
    consoleViolations.length = 0
    await page.goto(`${candidatePath}?probe=${component}`)
    await expect(page.getByRole('heading', { name: `Ant ${component} probe` })).toBeVisible()
    expect(await page.locator('[style]').count(), component).toBeGreaterThan(0)
    expect(consoleViolations.length + (await browserPolicyViolations(page)).length, component).toBeGreaterThan(0)
  }

  const appHtml = readFileSync(join(root, 'dist', 'index.html'), 'utf8')
  expect(appHtml).not.toMatch(/ant-candidate(?:\.css|\.js)/)
  const migrated = readdirSync(join(root, 'src'), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && entry.name !== 'antCandidate.tsx')
    .map((entry) => ({ path: join(entry.parentPath, entry.name), source: readFileSync(join(entry.parentPath, entry.name), 'utf8') }))
    .filter(({ path, source }) => !path.includes(`${join('src', 'design')}/`) && /from ['"]antd['"]/.test(source))
  expect(migrated.map(({ path }) => path.slice(root.length + 1)).sort()).toEqual([
    join('src', 'components', 'ActionButton.tsx'),
    join('src', 'components', 'ui.tsx'),
  ])

  await page.goto(candidatePath)
  await expectStaticCandidate(page)
})

test('ux052_us18_s1 real console uses the fixed static cream and gold theme', async ({ page }) => {
  const violations = await installPolicyAudit(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockApi(page)
  const response = await page.goto('/orgs')
  expect(response?.headers()['content-security-policy']).toBe(contentSecurityPolicy(API))
  await expect(page.getByRole('heading', { level: 1, name: 'Organisations' })).toBeVisible()

  const stylesheetOrigins = await page.locator('link[rel="stylesheet"]').evaluateAll((nodes) =>
    nodes.map((node) => new URL((node as HTMLLinkElement).href).origin),
  )
  expect(stylesheetOrigins.length).toBeGreaterThan(0)
  expect(new Set(stylesheetOrigins)).toEqual(new Set([new URL(page.url()).origin]))
  expect(await page.locator('style').count()).toBe(0)
  expect(await page.locator('[style]').count()).toBe(0)

  const theme = await page.evaluate(() => ({
    accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
    brand: getComputedStyle(document.documentElement).getPropertyValue('--brand').trim(),
    canvas: getComputedStyle(document.body).backgroundColor,
    surface: getComputedStyle(document.querySelector('.org-list__item')!).backgroundColor,
  }))
  expect(theme).toEqual({ accent: '#426322', brand: '#ebc077', canvas: 'rgb(245, 245, 239)', surface: 'rgb(255, 254, 250)' })
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  await expectCleanPolicyAudit(page, violations)
})

test('ux052_us18_s2 actual text semantic boundary and focus colors meet contrast contracts', async ({ page, browser }) => {
  const mock = await mockApi(page)
  addRunnerStates(mock)
  await page.goto('/runners')
  await expect(page.getByRole('heading', { level: 1, name: 'Runners' })).toBeVisible()

  for (const tone of ['ok', 'info', 'warn', 'bad']) {
    const badge = page.locator(`.badge--${tone}`).first()
    await expect(badge).not.toBeEmpty()
    const badgeColors = await colors(badge)
    expect(contrast(badgeColors.color, badgeColors.background), tone).toBeGreaterThanOrEqual(4.5)
    expect(await badge.evaluate((element) => getComputedStyle(element).borderStyle), tone).toBe('solid')
  }

  const body = await colors(page.locator('body'))
  expect(contrast(body.color, body.background)).toBeGreaterThanOrEqual(4.5)

  const runnerLink = await colors(page.locator('.card__title a').first())
  expect(contrast(runnerLink.color, runnerLink.background)).toBeGreaterThanOrEqual(4.5)

  const headingColors = await colors(page.getByRole('heading', { level: 1, name: 'Runners' }))
  expect(contrast(headingColors.color, headingColors.background)).toBeGreaterThanOrEqual(3)

  const control = page.getByRole('link', { name: 'New runner' })
  const controlColors = await colors(control)
  expect(contrast(controlColors.background, body.background)).toBeGreaterThanOrEqual(3)
  await control.focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(control).toBeFocused()
  const focused = await colors(control)
  expect(await control.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none')
  expect(contrast(focused.outline, body.background)).toBeGreaterThanOrEqual(3)

  await page.emulateMedia({ forcedColors: 'active' })
  await control.focus()
  expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)
  expect(await control.evaluate((element) => ({
    style: getComputedStyle(element).outlineStyle,
    width: getComputedStyle(element).outlineWidth,
  }))).toEqual({ style: 'solid', width: '3px' })

  const zoomContext = await browser.newContext({ viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 })
  const zoomPage = await zoomContext.newPage()
  const zoomMock = await mockApi(zoomPage)
  addRunnerStates(zoomMock)
  await zoomPage.goto('/runners')
  await expect(zoomPage.getByRole('heading', { level: 1, name: 'Runners' })).toBeVisible()
  expect(await zoomPage.evaluate(() => devicePixelRatio)).toBe(2)
  expect(await zoomPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await zoomContext.close()
})

test('ux052_us18_s3 unadmitted adoption fails with a named reason and unchanged policy', async () => {
  const failedMinimumAdmission = ADMITTED_ANT_COMPONENTS.filter((name) => name !== 'Button')
  expect(() => assertMinimumAntSubsetAdmitted(failedMinimumAdmission)).toThrow(
    'Ant adoption blocked [minimum-subset-failed]: ux052_us1 did not admit required components: Button',
  )

  expect(() => assertAntComponentAdmitted('Modal')).toThrow(
    'Ant adoption blocked [inline-overlay-positioning]: Modal was not admitted by ux052_us1',
  )
  expect(() => assertAntComponentAdmitted('Carousel')).toThrow(
    'Ant adoption blocked [not-admitted-by-us1]: Carousel was not admitted by ux052_us1',
  )
  expect(() => assertAntComponentAdmitted('Button')).not.toThrow()

  const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    dependencies: Record<string, string>
    devDependencies: Record<string, string>
  }
  expect(packageJson.dependencies.antd).toBe(ANT_CANDIDATE_VERSIONS.antd)
  expect(packageJson.devDependencies['@ant-design/static-style-extract']).toBe(ANT_CANDIDATE_VERSIONS.extractor)

  const firebase = JSON.parse(readFileSync(join(root, 'firebase.json'), 'utf8')) as {
    hosting: { headers: { source: string; headers: { key: string; value: string }[] }[] }
  }
  const productionCsp = firebase.hosting.headers.find((entry) => entry.source === '**')!.headers
    .find((header) => header.key === 'Content-Security-Policy')!.value
  expect(productionCsp).toBe(contentSecurityPolicy('https://api.autop.dev'))
  expect(productionCsp).not.toMatch(/unsafe-inline|unsafe-eval/)
})

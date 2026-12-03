import { expect, type Page, test } from '@playwright/test'

import { addMemberWorkspace, addSharedWorkspace, mockApi, SHARED_WS, WS } from './support/mockApi'
import { closeAccountMenu, selectWorkspace, signOut } from './support/shell'

// A 1280×900 window at 200% zoom lays out a 640×450 CSS-pixel viewport.
test.use({ viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 })

const backToJobs = (page: Page) => page.locator('a.back-link')
const ownerNav = ['Chat', 'Overview', 'Projects', 'Jobs', 'Runners', 'Organisations']
const sectionTab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name, exact: true })

async function expectNav(page: Page, labels: string[]): Promise<void> {
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveText(labels)
}

test('shell_panel_pinned', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const mock = await mockApi(page)
  const template = mock.jobs[0]!
  mock.jobs = Array.from({ length: 72 }, (_, index) => ({
    ...template,
    id: `j-shell-${index}`,
    target: `acme/api#${index + 100}`,
    updated_at: new Date(Date.now() - index * 60_000).toISOString(),
  }))
  await page.goto('/jobs')
  await expect(page.locator('.table--jobs tbody tr:not(.job-group)')).toHaveCount(72)

  const nav = page.getByRole('navigation', { name: 'Main' })
  const firstLink = nav.getByRole('link').first()
  const lastLink = nav.getByRole('link').last()
  const inViewport = async (locator: ReturnType<Page['locator']>) => {
    const bounds = await locator.boundingBox()
    // Bounding boxes use fractional CSS pixels. Permit one rendered pixel at
    // the viewport edge so DPR rounding does not report a clipped control.
    const edgeTolerance = 1 / await page.evaluate(() => window.devicePixelRatio)
    expect(bounds).not.toBeNull()
    expect(bounds!.y).toBeGreaterThanOrEqual(-edgeTolerance)
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height + edgeTolerance)
  }

  await page.locator('main').evaluate((element) => element.scrollTo(0, element.scrollHeight))
  await expect(nav.locator('select')).toHaveCount(1)
  await inViewport(firstLink)
  await inViewport(lastLink)
  await inViewport(page.getByRole('button', { name: 'Collapse menu' }))
  await page.getByRole('button', { name: 'Collapse menu' }).click()
  await inViewport(firstLink)
  await inViewport(lastLink)
  await inViewport(page.getByRole('button', { name: 'Expand menu' }))
  expect((await nav.boundingBox())!.height).toBeLessThanOrEqual(900)
  await page.getByRole('button', { name: 'Expand menu' }).click()

  await page.setViewportSize({ width: 1280, height: 400 })
  await page.reload()
  // Reload finishes before session and job data render. Wait for the long
  // page before scrolling, or scrollTo can run on the short sign-in screen.
  await expect(page.locator('.table--jobs tbody tr:not(.job-group)')).toHaveCount(72)
  const shortNav = page.getByRole('navigation', { name: 'Main' })
  const shortCollapse = page.getByRole('button', { name: 'Collapse menu' })
  await page.locator('main').evaluate((element) => element.scrollTo(0, 100))
  await expect.poll(() => page.locator('main').evaluate((element) => element.scrollTop)).toBe(100)
  const windowY = await page.evaluate(() => window.scrollY)
  await shortCollapse.scrollIntoViewIfNeeded()
  expect(await shortNav.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  expect(await page.evaluate(() => window.scrollY)).toBe(windowY)
  await inViewport(shortCollapse)
})

test('nav_without_projects', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/')
  await expectNav(page, ownerNav)

  await page.getByRole('button', { name: 'Collapse menu' }).click()
  await expectNav(page, ownerNav)
  await page.getByRole('button', { name: 'Expand menu' }).click()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await expectNav(page, ownerNav)
  await expect(page.getByRole('navigation', { name: 'Main' }).locator('select')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await selectWorkspace(page, SHARED_WS)
  await expect(page).toHaveURL(/\/$/)
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await expectNav(page, ownerNav.slice(1))
  await page.keyboard.press('Escape')

  await page.setViewportSize({ width: 1280, height: 900 })
  await expectNav(page, ownerNav.slice(1))
  await page.getByRole('button', { name: 'Collapse menu' }).click()
  await expectNav(page, ownerNav.slice(1))
})

test('projects_list_page', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const mock = await mockApi(page)
  await page.goto('/projects')
  await expect(page).toHaveURL(/\/projects$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Projects', exact: true }))
    .toHaveAttribute('aria-current', 'page')
  const list = page.locator('ul.project-list[aria-label="Projects"]')
  await expect(list.locator('.project-list__link')).toHaveCount(mock.projects.length)
  const alpha = list.locator('.project-list__link', { hasText: 'Alpha' })
  await expect(alpha).toHaveAttribute('href', '/projects/p-alpha')
  await expect(alpha).toContainText('active')
  await expect(alpha).toContainText('acme')
  await expect(alpha).toContainText(/\d+ repositor(y|ies)/)
  await expect(page.getByRole('link', { name: 'New project' })).toHaveAttribute('href', '/projects/new')

  // A plain page: no redirect, so Back from it returns to the previous page.
  await page.goto('/jobs')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Projects', exact: true }).click()
  await expect(page).toHaveURL(/\/projects$/)
  await alpha.click()
  await expect(page).toHaveURL(/\/projects\/p-alpha$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/projects$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/jobs$/)

  mock.projects = []
  await page.goto('/projects')
  await expect(page.getByRole('heading', { name: 'No projects yet' })).toBeVisible()
  await expect(list).toHaveCount(0)

  await page.goto('/projects/does-not-exist/extra')
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
  await page.goto('/projects/new')
  await expect(page.getByRole('heading', { level: 1, name: 'New project' })).toBeVisible()
})

test('ux052_us6_s1 restores unfiltered and allowlisted Jobs collection filters', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  await mockApi(page)
  await page.goto('/jobs')

  const review = page.getByRole('link', { name: 'pr review', exact: true })
  await review.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/jobs\/j-review\?return_to=%2Fjobs$/)
  await backToJobs(page).focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/jobs$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeFocused()
  await expect(page.getByLabel('Project')).toHaveValue('')
  await page.locator('.jobs-filters-disclosure summary').click()

  await page.getByLabel('State').selectOption('attention')
  await page.getByLabel('Kind').selectOption('ci_fix')
  await page.getByRole('link', { name: 'ci fix', exact: true }).click()
  await expect(backToJobs(page)).toHaveAttribute('href', '/jobs?state=attention&kind=ci_fix')
  await backToJobs(page).click()
  await expect(page).toHaveURL(/\/jobs\?state=attention&kind=ci_fix$/)
  await expect(page.getByLabel('Project')).toHaveValue('')
  await expect(page.getByLabel('State')).toHaveValue('attention')
  await expect(page.getByLabel('Kind')).toHaveValue('ci_fix')

  await page.locator('.jobs-filters-disclosure summary').click()
  await page.getByLabel('Project').selectOption('p-alpha')
  await page.getByRole('link', { name: 'ci fix', exact: true }).click()
  await expect(backToJobs(page)).toHaveAttribute('href', '/jobs?project=p-alpha&state=attention&kind=ci_fix')
  await backToJobs(page).click()
  await expect(page).toHaveURL(/\/jobs\?project=p-alpha&state=attention&kind=ci_fix$/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('ux052_us6_s2 rejects unsafe and malformed return_to values', async ({ page }) => {
  await mockApi(page)
  const unsafe = [
    'https://evil.example/jobs',
    '//evil.example/jobs',
    '/%2Fevil.example/jobs',
    '%2F%2Fevil.example/jobs',
    'https://user:secret@evil.example/jobs',
    '/jobs@evil.example',
    '/jobs?project=%ZZ',
    '/projects/p-alpha',
    '/jobs#credentials',
    '/jobs?project=p-alpha&next=%2Fprojects',
  ]

  for (const candidate of unsafe) {
    await page.goto(`/jobs/j-review?return_to=${encodeURIComponent(candidate)}`)
    const back = backToJobs(page)
    await expect(back).toHaveAttribute('href', '/jobs?project=p-alpha')
    await back.click()
    await expect(page).toHaveURL(/\/jobs\?project=p-alpha$/)
    await expect(page.getByLabel('Project')).toHaveValue('p-alpha')
  }
})

test('ux052_us6_s3 keeps direct fallback and clears detail context on workspace change', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock)
  await page.goto('/jobs/j-review')
  await expect(backToJobs(page)).toHaveAttribute('href', '/jobs?project=p-alpha')
  await backToJobs(page).click()
  await expect(page).toHaveURL(/\/jobs\?project=p-alpha$/)

  await page.goto('/jobs?state=succeeded')
  await page.getByRole('link', { name: 'pr review', exact: true }).click()
  await expect(backToJobs(page)).toHaveAttribute('href', '/jobs?state=succeeded')
  await selectWorkspace(page, SHARED_WS)
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeFocused()
  await expect(page.locator('a.back-link')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('ux052_us11_s1 keeps project identity, collection return and role-aware local sections', async ({ page }) => {
  const mock = await mockApi(page)
  await page.setViewportSize({ width: 1280, height: 900 })

  for (const [path, selected] of [
    ['/projects/p-alpha', 'Jobs'],
    ['/projects/p-alpha/work', 'Jobs'],
    ['/projects/p-alpha/pulls', 'Pull requests'],
    ['/projects/p-alpha/jobs', 'Jobs'],
    ['/projects/p-alpha/runners', 'Runners'],
    ['/projects/p-alpha/members', 'Members'],
    ['/projects/p-alpha/advanced', 'Advanced'],
  ] as const) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('.page-header')).toContainText('Alpha')
    await expect(page.locator('a.back-link')).toHaveText('← Projects')
    await expect(page.locator('a.back-link')).toHaveAttribute('href', '/projects')
    await expect(sectionTab(page, selected)).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('navigation', { name: 'Project sections' }).locator('select')).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Projects' }))
      .toHaveAttribute('aria-current', 'page')
    await expect(sectionTab(page, 'Settings')).toBeVisible()
  }

  mock.workspaces[0].role = 'viewer'
  await page.goto('/projects/p-alpha/work')
  await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()
  await expect(page.locator('a.back-link')).toHaveText('← Projects')
  await expect(sectionTab(page, 'Settings')).toHaveCount(0)
  await expect(sectionTab(page, 'Chats')).toHaveCount(0)
})

test('legacy_work_hashes_are_ignored', async ({ page }) => {
  await mockApi(page)
  await page.clock.install()
  for (const [path, expected] of [
    ['/projects/p-alpha#implement', '/projects/p-alpha#implement'],
    ['/projects/p-alpha#queue', '/projects/p-alpha#queue'],
    ['/projects/p-alpha/work#pulls', '/projects/p-alpha/jobs'],
    ['/projects/p-alpha#plan-work', '/projects/p-alpha#plan-work'],
  ]) {
    await page.goto(path)
    await expect(page).toHaveURL(expected)
    await expect(sectionTab(page, 'Jobs')).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('#queue')).toBeVisible()
    await expect(page.locator('#recent-jobs')).toBeVisible()
    const settled = page.url()
    await page.clock.fastForward(2000)
    expect(page.url()).toBe(settled)
  }
})

test('retired_about_route_replaces_history_for_owner_and_member', async ({ browser }) => {
  for (const role of ['owner', 'member'] as const) {
    const page = await browser.newPage()
    const mock = await mockApi(page)
    if (role === 'member') {
      addMemberWorkspace(mock)
      await page.goto('/')
      await selectWorkspace(page, SHARED_WS)
    } else {
      await page.goto('/projects')
    }
    await page.evaluate(() => {
      history.pushState(null, '', '/projects/p-alpha/about')
      dispatchEvent(new PopStateEvent('popstate'))
    })
    await expect(page).toHaveURL('/projects/p-alpha/settings')
    await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Summary' })).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(role === 'member' ? '/' : '/projects')
    await page.close()
  }
})

test('ux052_us11_s3 preserves Jobs order, recovery, decisions and responsive focus', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  const mock = await mockApi(page)
  mock.failures[`GET /api/v1/workspaces/${WS}/orgs/800/repos`] = {
    status: 503,
    detail: 'repository source unavailable',
  }
  await page.goto('/projects/p-alpha/about')
  await expect(page).toHaveURL('/projects/p-alpha/settings')
  await sectionTab(page, 'Jobs').focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL('/projects/p-alpha/jobs')
  await expect(sectionTab(page, 'Jobs')).toHaveAttribute('aria-current', 'page')
  await expect(sectionTab(page, 'Jobs')).toBeFocused()
  await expect(page.getByText('Repositories could not be loaded.')).toBeVisible()

  const headings = await page.locator('main h2:visible').allTextContents()
  expect(headings.map((heading) => heading.replace(/ \(\d+\)$/, ''))).toEqual([
    'Queue',
    'Recent jobs',
  ])
  await expect(page.getByRole('region', { name: /^Queue/ }).getByRole('button', { name: 'Sweep now' })).toHaveCount(0)
  await expect(page.locator('.page-header').getByRole('button')).toHaveText(['Sweep now', 'Implement issue'])
  await expect(page.getByText('On hold: credential hold')).toBeVisible()
  await expect(page.getByRole('table', { name: 'Work waiting to start, in start order' }).locator('tbody tr').first())
    .toContainText('acme/api#42')
  await sectionTab(page, 'Pull requests').click()
  await expect(page.getByRole('table', { name: /Pull requests and the plane's merge decision/ }))
    .toContainText('merge-failed')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  await expect(page.locator('.page-header').getByRole('link', { name: 'GitHub board (opens GitHub)' })).toHaveAttribute('href', 'https://github.com/orgs/acme/projects/1')
})

async function editSettingsDraft(page: Page, marker: string): Promise<void> {
  const editor = page.getByLabel('Configuration (JSON)')
  await expect(editor).toBeVisible()
  await editor.fill(`{"scheduler":{"engine":"${marker}"}}`)
}

test('ux052_us4_s1', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  await mockApi(page)
  await page.goto('/projects')
  await page.locator('a[href="/projects/p-alpha"]').click()
  await sectionTab(page, 'Advanced').click()

  const menu = page.getByRole('button', { name: 'Menu', exact: true })
  await menu.click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Jobs' }).click()
  await expect(page).toHaveURL(/\/jobs$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/projects\/p-alpha\/advanced$/)
  await editSettingsDraft(page, 'guarded-draft')

  await menu.focus()
  await page.keyboard.press('Enter')
  const organisationsLink = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Organisations' })
  await organisationsLink.focus()
  await page.keyboard.press('Enter')
  const warning = page.getByRole('alert').filter({ hasText: 'Discard unsaved settings?' })
  await expect(warning).toBeVisible()
  await expect(warning.getByRole('button', { name: 'Stay' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/projects\/p-alpha\/advanced$/)
  await expect(page.getByLabel('Configuration (JSON)')).toHaveValue(/guarded-draft/)

  await page.goBack()
  await expect(warning).toBeVisible()
  await warning.getByRole('button', { name: 'Stay' }).click()
  await expect(page).toHaveURL(/\/projects\/p-alpha\/advanced$/)

  await page.goForward()
  await expect(warning).toBeVisible()
  await warning.getByRole('button', { name: 'Stay' }).click()
  await expect(page).toHaveURL(/\/projects\/p-alpha\/advanced$/)

  const dialogPromise = page.waitForEvent('dialog')
  const reload = page.evaluate(() => window.location.reload())
  const dialog = await dialogPromise
  expect(dialog.type()).toBe('beforeunload')
  await dialog.dismiss()
  await reload
  await expect(page).toHaveURL(/\/projects\/p-alpha\/advanced$/)
  await expect(page.getByLabel('Configuration (JSON)')).toHaveValue(/guarded-draft/)

  await page.goBack()
  await expect(warning.getByRole('button', { name: 'Stay' })).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/projects\/p-alpha$/)

  await page.goBack()
  await expect(page).toHaveURL(/\/projects$/)
  await page.goForward()
  await expect(page).toHaveURL(/\/projects\/p-alpha$/)
  await page.goForward()
  await expect(page).toHaveURL(/\/projects\/p-alpha\/advanced$/)
  await page.goForward()
  await expect(page).toHaveURL(/\/jobs$/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('ux052_us4_s1 guards unsaved General settings through links and Back', async ({ page }) => {
  await mockApi(page)
  await page.goto('/projects')
  await page.locator('a[href="/projects/p-alpha"]').click()
  await sectionTab(page, 'Settings').click()

  const name = page.getByLabel('Project name')
  await name.fill('Unsaved General name')

  const menu = page.getByRole('button', { name: 'Menu', exact: true })
  await menu.click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Organisations' }).click()
  const warning = page.getByRole('alert').filter({ hasText: 'Discard unsaved settings?' })
  await expect(warning).toBeVisible()
  await warning.getByRole('button', { name: 'Stay' }).click()
  await expect(page).toHaveURL(/\/projects\/p-alpha\/settings$/)
  await expect(name).toHaveValue('Unsaved General name')

  await page.goBack()
  await expect(warning).toBeVisible()
  await warning.getByRole('button', { name: 'Stay' }).click()
  await expect(page).toHaveURL(/\/projects\/p-alpha\/settings$/)
  await expect(name).toHaveValue('Unsaved General name')

  await page.goBack()
  await warning.getByRole('button', { name: 'Discard and leave' }).click()
  await expect(page).toHaveURL(/\/projects\/p-alpha$/)
})

test('ux052_us4_s1 restores a blocked traversal across native fragment entries', async ({ page }) => {
  await mockApi(page)
  await page.goto('/projects')
  await page.locator('a[href="/projects/p-alpha"]').click()
  await sectionTab(page, 'Advanced').click()
  await editSettingsDraft(page, 'fragment-history-draft')

  await page.evaluate(() => {
    window.location.hash = 'general-settings'
  })
  await expect(page).toHaveURL(/#general-settings$/)
  await page.evaluate(() => {
    window.location.hash = 'advanced-settings'
  })
  await expect(page).toHaveURL(/#advanced-settings$/)

  await page.evaluate(() => window.history.go(-4))
  const warning = page.getByRole('alert').filter({ hasText: 'Discard unsaved settings?' })
  await expect(warning).toBeVisible()
  await expect(page).toHaveURL(/\/projects\/p-alpha\/advanced#advanced-settings$/)
  await expect(page.getByLabel('Configuration (JSON)')).toHaveValue(/fragment-history-draft/)

  await warning.getByRole('button', { name: 'Discard and leave' }).click()
  await expect(page).toHaveURL(/\/projects$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeFocused()
})

test('ux052_us4_s1 serializes repeated Back while restoring Stay and Discard', async ({ page }) => {
  await mockApi(page)
  await page.goto('/projects')
  await page.locator('a[href="/projects/p-alpha"]').click()
  await sectionTab(page, 'Advanced').click()
  await editSettingsDraft(page, 'repeated-back-draft')

  const warning = page.getByRole('alert').filter({ hasText: 'Discard unsaved settings?' })
  const delayRestoration = () => page.evaluate(() => {
    const nativeGo = window.history.go.bind(window.history)
    let queuedDelta: number | null = null
    window.history.go = (delta = 0) => {
      queuedDelta = delta
    }
    ;(window as Window & { releaseRouterTraversal?: () => void }).releaseRouterTraversal = () => {
      if (queuedDelta === null) throw new Error('router traversal was not queued')
      window.history.go = nativeGo
      nativeGo(queuedDelta)
    }
  })
  const releaseRestoration = () => page.evaluate(() => {
    ;(window as Window & { releaseRouterTraversal?: () => void }).releaseRouterTraversal?.()
  })

  await delayRestoration()
  await page.goBack()
  await expect(warning).toBeVisible()
  await page.goBack()
  await releaseRestoration()
  await expect(page).toHaveURL(/\/projects\/p-alpha\/advanced$/)
  await warning.getByRole('button', { name: 'Stay' }).click()
  await expect(page.getByLabel('Configuration (JSON)')).toHaveValue(/repeated-back-draft/)

  await delayRestoration()
  await page.goBack()
  await expect(warning).toBeVisible()
  await page.goBack()
  await releaseRestoration()
  await expect(page).toHaveURL(/\/projects\/p-alpha\/advanced$/)
  await warning.getByRole('button', { name: 'Discard and leave' }).click()
  await expect(page).toHaveURL(/\/projects\/p-alpha$/)
})

test('ux052_us4_s1 serializes an approved link behind a pending Back restoration', async ({ page }) => {
  await mockApi(page)
  await page.goto('/projects')
  await page.locator('a[href="/projects/p-alpha"]').click()
  await sectionTab(page, 'Advanced').click()
  await editSettingsDraft(page, 'link-during-restoration')

  await page.evaluate(() => {
    const nativeGo = window.history.go.bind(window.history)
    let queuedDelta: number | null = null
    window.history.go = (delta = 0) => {
      queuedDelta = delta
    }
    ;(window as Window & { releaseRouterTraversal?: () => void }).releaseRouterTraversal = () => {
      if (queuedDelta === null) throw new Error('router traversal was not queued')
      window.history.go = nativeGo
      nativeGo(queuedDelta)
    }
  })

  await page.goBack()
  const warning = page.getByRole('alert').filter({ hasText: 'Discard unsaved settings?' })
  await expect(warning).toBeVisible()
  await warning.getByRole('button', { name: 'Stay' }).click()

  await page.locator('nav[aria-label="Main"] a[href="/orgs"]').evaluate((link: HTMLAnchorElement) => link.click())
  await expect(warning).toBeVisible()
  await warning.getByRole('button', { name: 'Discard and leave' }).click()
  await expect(page).toHaveURL(/\/projects\/p-alpha$/)

  await page.evaluate(() => {
    ;(window as Window & { releaseRouterTraversal?: () => void }).releaseRouterTraversal?.()
  })
  await expect(page).toHaveURL(/\/orgs$/)

  await page.goBack()
  await expect(page).toHaveURL(/\/projects\/p-alpha\/advanced$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/projects\/p-alpha$/)
})

test('ux052_us4_s2', async ({ page }) => {
  const mock = await mockApi(page)
  const release = mock.hold(`PATCH /api/v1/workspaces/${WS}/projects/p-alpha`)
  await page.goto('/projects/p-alpha/advanced')
  await editSettingsDraft(page, 'pending-save')
  await page.locator('a.back-link').click()
  const warning = page.getByRole('alert').filter({ hasText: 'Discard unsaved settings?' })
  await expect(warning).toBeVisible()
  await page.getByRole('button', { name: 'Save configuration' }).click()
  await expect.poll(() => mock.requests.filter((request) => request.method === 'PATCH')).toHaveLength(1)

  await warning.getByRole('button', { name: 'Discard and leave' }).click()
  await expect(page).toHaveURL(/\/projects\/p-alpha\/advanced$/)
  await expect(page.getByRole('status').filter({ hasText: 'Saving settings' })).toBeVisible()
  release()
  await expect(page.getByText(/Saved as version/)).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Saving settings' })).toHaveCount(0)
  await expect(page).toHaveURL(/\/projects\/p-alpha\/advanced$/)
})

test('ux052_us4_s3', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock, 'owner')
  const originalWorkspaces = [...mock.workspaces]
  await page.goto('/projects/p-alpha/advanced')
  await editSettingsDraft(page, 'old-workspace-draft')

  await selectWorkspace(page, SHARED_WS)
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByLabel('Configuration (JSON)')).toHaveCount(0)
  await selectWorkspace(page, WS)
  await closeAccountMenu(page)
  await page.goto('/projects/p-alpha/advanced')
  await expect(page.getByLabel('Configuration (JSON)')).not.toHaveValue(/old-workspace-draft/)

  await editSettingsDraft(page, 'revoked-draft')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  mock.workspaces = mock.workspaces.filter((workspace) => workspace.id !== WS)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByLabel('Configuration (JSON)')).toHaveCount(0)
  await expect(page.getByText('revoked-draft')).toHaveCount(0)
  await expect(page.getByRole('alert').filter({ hasText: 'Discard unsaved settings?' })).toHaveCount(0)
  await expect(page.getByLabel('Workspace')).toHaveValue(SHARED_WS)
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeFocused()
  await expect(page.getByText('Access to the selected workspace was removed.')).toBeVisible()

  mock.workspaces = originalWorkspaces
  await page.reload()
  await page.goto('/projects/p-alpha/advanced')
  await editSettingsDraft(page, 'sign-out-draft')
  await signOut(page)
  await expect(page).toHaveURL(/\/signin\?signed_out=1$/)
  await expect(page.getByText('sign-out-draft')).toHaveCount(0)
  await expect(page.getByRole('alert').filter({ hasText: 'Discard unsaved settings?' })).toHaveCount(0)
})

test('ux052_us4_s3 keeps access revocation ahead of a queued Back restoration', async ({ page }) => {
  const mock = await mockApi(page)
  addSharedWorkspace(mock, 'owner')
  await page.goto('/projects')
  await page.locator('a[href="/projects/p-alpha"]').click()
  await sectionTab(page, 'Advanced').click()
  await editSettingsDraft(page, 'revoked-during-back')

  await page.evaluate(() => {
    const nativeGo = window.history.go.bind(window.history)
    let queuedDelta: number | null = null
    window.history.go = (delta = 0) => {
      queuedDelta = delta
    }
    ;(window as Window & { releaseRouterTraversal?: () => void }).releaseRouterTraversal = () => {
      if (queuedDelta === null) throw new Error('router traversal was not queued')
      nativeGo(queuedDelta)
    }
  })

  await page.goBack()
  const warning = page.getByRole('alert').filter({ hasText: 'Discard unsaved settings?' })
  await expect(warning).toBeVisible()
  await expect(page).toHaveURL(/\/projects\/p-alpha$/)

  mock.workspaces = mock.workspaces.filter((workspace) => workspace.id !== WS)
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
  })
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeFocused()
  await expect(warning).toHaveCount(0)

  await page.evaluate(() => {
    ;(window as Window & { releaseRouterTraversal?: () => void }).releaseRouterTraversal?.()
  })
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeFocused()
  await expect(page.getByText('revoked-during-back')).toHaveCount(0)
})

test('ux052_us11_s3 guards dirty Settings through project section navigation', async ({ page }) => {
  await mockApi(page)
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/projects/p-alpha/advanced')
    await editSettingsDraft(page, 'local-section-draft')
    const sections = page.getByRole('navigation', { name: 'Project sections' })
    await expect(sections.locator('select')).toHaveCount(0)
    const leave = () => sections.getByRole('link', { name: 'Jobs', exact: true }).click()
    await leave()
    const warning = page.getByRole('alert').filter({ hasText: 'Discard unsaved settings?' })
    await expect(warning.getByRole('button', { name: 'Stay' })).toBeFocused()
    await warning.getByRole('button', { name: 'Stay' }).click()
    await expect(page).toHaveURL(/\/projects\/p-alpha\/advanced$/)
    await expect(page.getByLabel('Configuration (JSON)')).toHaveValue(/local-section-draft/)
    await leave()
    await warning.getByRole('button', { name: 'Discard and leave' }).click()
    await expect(page).toHaveURL(/\/projects\/p-alpha\/jobs$/)
    await expect(sectionTab(page, 'Jobs')).toBeFocused()
  }
})

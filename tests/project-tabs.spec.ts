import { expect, test } from '@playwright/test'

import { mockApi, WS } from './support/mockApi'

test('project_opens_on_jobs_with_queue_first', async ({ page }) => {
  const mock = await mockApi(page)
  const projectRoot = `/api/v1/workspaces/${WS}/projects/p-alpha`
  const queueReads = () => mock.requests.filter(({ url }) => url.pathname === `${projectRoot}/queue`).length
  const jobReads = () => mock.requests.filter(({ url }) =>
    url.pathname === `/api/v1/workspaces/${WS}/jobs` &&
    url.searchParams.get('project_id') === 'p-alpha' &&
    url.searchParams.has('exclude_kind'),
  ).length
  const pullReads = () => mock.requests.filter(({ url }) => url.pathname === `${projectRoot}/pulls`).length

  await page.clock.install()
  await page.goto('/projects/p-alpha')
  await expect(page).toHaveURL('/projects/p-alpha')
  const tabs = page.getByRole('navigation', { name: 'Project sections' })
  await expect(tabs.getByRole('link', { name: 'Jobs', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('main h2:visible')).toHaveText(['Queue (4)', 'Recent jobs'])
  const queue = page.getByRole('region', { name: 'Queue (4)' })
  await expect(queue.getByRole('table', { name: 'Work waiting to start, in start order' })).toBeVisible()
  await expect(queue.locator('.panel__header').getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Recent jobs' }).getByRole('table', { name: 'Jobs' })).toBeVisible()
  expect(mock.requests.filter(({ url }) => url.pathname === projectRoot)).toHaveLength(1)

  const initialQueue = queueReads()
  const initialJobs = jobReads()
  expect(initialQueue).toBe(1)
  expect(initialJobs).toBe(1)
  expect(pullReads()).toBe(0)
  await page.clock.fastForward(11000)
  await expect.poll(queueReads).toBeGreaterThan(initialQueue)
  await expect.poll(jobReads).toBeGreaterThan(initialJobs)
  expect(pullReads()).toBe(0)

  await tabs.getByRole('link', { name: 'Pull requests', exact: true }).click()
  await expect(page.getByRole('region', { name: /^Pull requests/ }).getByRole('row')).toHaveCount(5)
  const queueAtPulls = queueReads()
  const jobsAtPulls = jobReads()
  await page.clock.fastForward(11000)
  expect(queueReads()).toBe(queueAtPulls)
  expect(jobReads()).toBe(jobsAtPulls)
})

test('work_redirects_to_jobs', async ({ page }) => {
  await mockApi(page)
  await page.goto('/projects')
  await page.evaluate(() => {
    history.pushState(null, '', '/projects/p-alpha/work')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page).toHaveURL('/projects/p-alpha/jobs')
  await expect(page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Jobs', exact: true }))
    .toHaveAttribute('aria-current', 'page')
  await expect(page.locator('main h2:visible')).toHaveText(['Queue (4)', 'Recent jobs'])
  await page.goBack()
  await expect(page).toHaveURL('/projects')
})

test('project tab changes keep header and navigation mounted with actions below tabs', async ({ page }) => {
  const mock = await mockApi(page)
  await page.goto('/projects/p-alpha')
  const header = page.locator('.page-header')
  const tabs = page.getByRole('navigation', { name: 'Project sections' })
  await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible()
  await header.evaluate((element) => element.setAttribute('data-mount-proof', 'original'))
  await tabs.evaluate((element) => element.setAttribute('data-mount-proof', 'original'))
  const originalText = await header.innerText()
  const originalBounds = await header.boundingBox()
  const documents: string[] = []
  page.on('request', (request) => { if (request.resourceType() === 'document') documents.push(request.url()) })
  for (const section of ['Pull requests', 'Chats', 'Runners', 'Members', 'Settings', 'Advanced', 'Jobs']) {
    await tabs.getByRole('link', { name: section, exact: true }).click()
    await expect(tabs.getByRole('link', { name: section, exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(header).toHaveAttribute('data-mount-proof', 'original')
    await expect(tabs).toHaveAttribute('data-mount-proof', 'original')
    expect(await header.innerText()).toBe(originalText)
    expect(await header.boundingBox()).toEqual(originalBounds)
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Projects', exact: true }))
      .toHaveAttribute('aria-current', 'page')
  }
  expect(documents).toEqual([])
  expect(mock.requests.filter(({ url }) => url.pathname === `/api/v1/workspaces/${WS}/projects/p-alpha`)).toHaveLength(1)
})

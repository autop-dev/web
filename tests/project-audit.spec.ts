// Spec 035 US7: project settings show the latest project audit and run one;
// the audit's job page shows its report and offers a re-run. The stubbed API
// carries the three settings states (finished, live, none) via `addAudit`.

import { expect, type Page, test } from '@playwright/test'

import { addAudit, CSRF, mockApi, WS } from './support/mockApi'

test.use({ locale: 'en-GB', timezoneId: 'UTC' })

const panel = (page: Page) => page.getByRole('region', { name: 'Project audit' })
const runAudit = (page: Page) => panel(page).getByRole('button', { name: 'Run audit' })

/** The value the panel's `dt` named `term` labels. */
const fact = (page: Page, term: string) =>
  panel(page).locator('dt', { hasText: new RegExp(`^${term}$`) }).locator('xpath=following-sibling::dd[1]')

test.describe('project audit', () => {
  test('settings shows the last audit with counts, filed count and link', async ({ page }) => {
    const mock = await mockApi(page)
    const id = addAudit(mock, 'finished')
    await page.goto('/projects/p-alpha/settings')

    await expect(fact(page, 'State')).toHaveText('succeeded')
    await expect(fact(page, 'Finished').locator('time')).toHaveAttribute('datetime', /^\d{4}-/)
    await expect(page.getByTestId('audit-counts')).toHaveText('S1 0 · S2 2 · S3 5 · S4 1')
    // Three done `audit_file` actions; the failed one and the summary do not count.
    await expect(page.getByTestId('audit-filed')).toHaveText('3 findings filed or already on file')
    await expect(panel(page).getByRole('link', { name: 'Open the audit job' })).toHaveAttribute('href', `/jobs/${id}`)
    await expect(runAudit(page)).toBeEnabled()
    await expect(panel(page).getByText('No audit has run yet')).toHaveCount(0)

    // The facts lead the task groups, with the audit first after General.
    const headings = await page.locator('main h2:visible').allInnerTexts()
    expect(headings).toEqual([
      'Summary',
      'Flows',
      'General',
      'Project audit',
      'Board connection',
      'Commit identity and automation',
      'Dispatch',
    ])
    // It asked for the latest audit of this project only.
    const list = mock.requests.find((r) => r.url.pathname === `/api/v1/workspaces/${WS}/jobs`)
    expect(Object.fromEntries(list!.url.searchParams)).toEqual({
      project_id: 'p-alpha',
      kind: 'project_audit',
      limit: '1',
    })
    // The configuration keys name `audit` in the separate Advanced tab.
    await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Advanced', exact: true }).click()
    await expect(page.getByRole('form', { name: 'Advanced configuration' }).locator('code', { hasText: /^audit$/ })).toBeVisible()
  })

  test('settings says no audit yet and runs one', async ({ page }) => {
    const mock = await mockApi(page)
    addAudit(mock, 'none')
    await page.goto('/projects/p-alpha/settings')

    await expect(panel(page)).toContainText('No audit has run yet.')
    await expect(runAudit(page)).toBeEnabled()
    await runAudit(page).click()
    await expect(page).toHaveURL(/\/jobs\/j-new$/)
    await expect(page.locator('main h1')).toContainText('project audit')

    const posts = mock.mutations()
    expect(posts).toHaveLength(1)
    expect(posts[0].method).toBe('POST')
    expect(posts[0].url.pathname).toBe(`/api/v1/workspaces/${WS}/projects/p-alpha/jobs`)
    expect(posts[0].body).toEqual({ kind: 'project_audit' })
    expect(posts[0].headers['x-csrf-token']).toBe(CSRF)
  })

  test('settings disables the action while an audit runs and when paused', async ({ page }) => {
    const mock = await mockApi(page)
    addAudit(mock, 'live')
    await page.goto('/projects/p-alpha/settings')
    await expect(fact(page, 'State')).toHaveText('leased')
    await expect(fact(page, 'Finished')).toHaveText('Not finished')
    await expect(page.getByTestId('audit-counts')).toHaveText('none reported')
    await expect(runAudit(page)).toBeDisabled()
    await expect(panel(page)).toContainText('An audit is running.')
    await expect(runAudit(page)).toHaveAccessibleDescription('An audit is running.')

    // A paused project with no live audit: disabled, and the panel says why.
    mock.jobs = mock.jobs.filter((j) => j.kind !== 'project_audit')
    addAudit(mock, 'finished')
    Object.assign(mock.projects[0], { status: 'paused', paused_reason: 'paused from the console' })
    await page.reload()
    await expect(fact(page, 'State')).toHaveText('succeeded')
    await expect(runAudit(page)).toBeDisabled()
    await expect(panel(page)).toContainText('Resume the project to run an audit.')
    await expect(panel(page)).not.toContainText('An audit is running')
    expect(mock.mutations()).toHaveLength(0)
  })

  test('job page renders the report and offers re-run', async ({ page }) => {
    const mock = await mockApi(page)
    const id = addAudit(mock, 'finished')
    await page.goto(`/jobs/${id}`)

    const outcome = page.getByRole('region', { name: 'Outcome' })
    await expect(outcome.getByText('Audit report', { exact: true })).toBeVisible()
    const report = outcome.getByTestId('outcome-text').last()
    // Headings are emphasised paragraphs: the panel keeps its one heading.
    await expect(report.locator('.markdown__heading strong').first()).toHaveText('Project audit: Alpha')
    await expect(outcome.locator('h1, h3, h4, h5, h6')).toHaveCount(0)
    await expect(outcome.locator('h2')).toHaveText(['Outcome'])
    await expect(report.locator('li')).toHaveCount(2)
    // Only https: links are active; raw HTML stays text.
    await expect(report.getByRole('link', { name: 'the guide' })).toHaveAttribute('href', 'https://autop.dev/docs/audit')
    await expect(report.getByRole('link', { name: 'a script link' })).toHaveCount(0)
    await expect(report).toContainText('a script link')
    await expect(report).toContainText('<img src=x onerror="window.__pwned=1"> stays text')
    expect(await page.evaluate(() => (window as { __pwned?: number }).__pwned)).toBeUndefined()
    // The report sits below the state.
    const stateBox = await outcome.getByTestId('outcome-state').boundingBox()
    const reportBox = await report.boundingBox()
    expect(reportBox!.y).toBeGreaterThan(stateBox!.y)
    // The attempt table still shows the raw outcome.
    const attempts = page.getByRole('region', { name: 'Attempts' })
    await attempts.locator('summary').click()
    await expect(attempts.locator('pre')).toContainText('"counts"')
    await expect(attempts.locator('pre')).toContainText('"report"')

    await page.getByRole('button', { name: 'Re-run' }).click()
    await page.getByRole('button', { name: 'Start again' }).click()
    await expect(page).toHaveURL(/\/jobs\/j-rerun$/)
    expect(mock.mutations().map((r) => r.url.pathname)).toEqual([`/api/v1/workspaces/${WS}/jobs/${id}/rerun`])
  })
})
